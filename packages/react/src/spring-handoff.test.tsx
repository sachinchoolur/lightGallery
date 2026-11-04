/**
 * The compositor hand-off: a release is sampled once and handed to the
 * browser as a Web Animation per element, so a busy main thread cannot
 * stall it. jsdom has no `Element.animate`, so a stub records what the
 * runner hands over and finishes on the fake clock; the rest of the
 * suite runs the frame-loop fallback.
 */
import { setMotionHandOff } from '@lightgallery/headless';
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LightGallery } from './LightGallery';
import type { GalleryItem } from './types';

interface StubAnimation {
    el: HTMLElement;
    keyframes: Keyframe[];
    options: KeyframeAnimationOptions;
    cancelled: boolean;
    playbackRate: number;
    readonly currentTime: number;
    onfinish: (() => void) | null;
    cancel(): void;
}

const animations: StubAnimation[] = [];

function installAnimate(): void {
    (Element.prototype as unknown as { animate: unknown }).animate = function (
        this: HTMLElement,
        keyframes: Keyframe[],
        options: KeyframeAnimationOptions,
    ) {
        const startedAt = Date.now();
        const animation: StubAnimation = {
            el: this,
            keyframes,
            options,
            cancelled: false,
            playbackRate: 1,
            get currentTime() {
                return Math.min(
                    (Date.now() - startedAt) * animation.playbackRate,
                    Number(options.duration),
                );
            },
            onfinish: null,
            cancel() {
                animation.cancelled = true;
            },
        };
        setTimeout(() => {
            if (!animation.cancelled) {
                animation.onfinish?.();
            }
        }, Number(options.duration) / animation.playbackRate);
        animations.push(animation);
        return animation;
    };
}

const slides: GalleryItem[] = [
    { src: 'a.jpg', alt: 'a', caption: 'Caption 0' },
    { src: 'b.jpg', alt: 'b', caption: 'Caption 1' },
    { src: 'c.jpg', alt: 'c', caption: 'Caption 2' },
];

function tick(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
}

function firePointer(
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup',
    x: number,
) {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: 100,
    });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'pointerType', { value: 'touch' });
    Object.defineProperty(event, 'isPrimary', { value: true });
    act(() => {
        target.dispatchEvent(event);
    });
}

const item = (index: number): HTMLElement =>
    document.querySelectorAll<HTMLElement>('.lg-item')[index]!;
const byEl = (el: Element) => animations.filter((a) => a.el === el);
const counter = () =>
    document.querySelector('.lg-counter-current')?.textContent;

describe('compositor hand-off (React)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        installAnimate();
        setMotionHandOff(true);
        render(
            <LightGallery
                slides={slides}
                open={true}
                onClose={() => undefined}
            />,
        );
        tick(450);
        fireEvent.load(screen.getByAltText('a'));
        document.querySelectorAll<HTMLElement>('.lg-item').forEach((el) => {
            Object.defineProperty(el, 'offsetWidth', {
                value: 400,
                configurable: true,
            });
        });
        animations.length = 0;
    });
    afterEach(() => {
        delete (Element.prototype as unknown as { animate?: unknown }).animate;
        act(() => {
            vi.runOnlyPendingTimers();
        });
        vi.useRealTimers();
        animations.length = 0;
    });

    it('hands a press to the compositor once the positioning render has landed', () => {
        fireEvent.click(screen.getByLabelText('Next slide'));
        // The flight starts on the next frame, with the arriving slide
        // positioned: one linear animation per element, trio and caption.
        expect(animations).toHaveLength(0);
        tick(20);
        const outgoing = byEl(item(0));
        const arriving = byEl(item(1));
        const caption = document.querySelector('.lg-components .lg-sub-html')!;
        expect(outgoing).toHaveLength(1);
        expect(arriving).toHaveLength(1);
        expect(byEl(caption)).toHaveLength(1);
        const run = outgoing[0]!;
        expect(run.options.easing).toBe('linear');
        expect(run.options.fill).toBe('forwards');
        expect(run.keyframes[0]!.offset).toBe(0);
        expect(run.keyframes[run.keyframes.length - 1]!.offset).toBe(1);
        expect(run.keyframes[0]!.transform).toBe('translate3d(0px, 0px, 0px)');
        expect(
            String(run.keyframes[run.keyframes.length - 1]!.transform),
        ).toMatch(/translate3d\(-418\.18\d*px, 0px, 0px\)/);
        // Inline styles hold the first frame while the compositor plays.
        expect(item(0).style.transform).toBe('translate3d(0px, 0px, 0px)');
    });

    it('commits from the engine on the animation clock and settles on finish', () => {
        fireEvent.click(screen.getByLabelText('Next slide'));
        tick(20);
        const run = byEl(item(0))[0]!;
        for (let t = 0; t < 1000 && counter() !== '2'; t += 16) {
            tick(16);
        }
        expect(counter()).toBe('2');
        expect(run.cancelled).toBe(false);
        expect(item(0).style.transform).toBe('translate3d(0px, 0px, 0px)');
        tick(Number(run.options.duration) + 100);
        expect(run.cancelled).toBe(true);
        expect(item(1)).toHaveClass('lg-current');
        expect(item(1).style.transform).toBe('');
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-dragging',
        );
    });

    it('a catch reads the animation clock: the inline frame is the sample there', () => {
        fireEvent.click(screen.getByLabelText('Next slide'));
        // The flight starts on the frame at 16 ms; 56 ms later is a whole
        // sample in the dense first stretch (one every 8 ms).
        tick(16);
        const run = byEl(item(0))[0]!;
        tick(56);
        expect(run.currentTime).toBe(56);
        const sampled = /translate3d\((-?[\d.e-]+)px/.exec(
            String(run.keyframes[run.currentTime / 8]!.transform),
        )!;
        firePointer(item(0), 'pointerdown', 200);
        expect(run.cancelled).toBe(true);
        const inline = /translate3d\((-?[\d.e-]+)px/.exec(
            item(0).style.transform,
        )!;
        expect(Number(inline[1])).toBeCloseTo(Number(sampled[1]), 1);
        firePointer(window, 'pointerup', 200);
        tick(1500);
        expect(counter()).toBe('1');
    });

    it('steps frame by frame when the hand-off is off', () => {
        setMotionHandOff(false);
        fireEvent.click(screen.getByLabelText('Next slide'));
        tick(64);
        expect(animations).toHaveLength(0);
        expect(item(0).style.transform).not.toBe('translate3d(0px, 0px, 0px)');
        expect(item(0).style.transform).not.toBe('');
    });

    it('hands the stack shade to the compositor where the property registers', () => {
        // The edge shade is a custom property per slide; it interpolates
        // only once registered (the stylesheet's @property), so the
        // recorder keys its keyframes on that support.
        const css = (globalThis as { CSS?: unknown }).CSS;
        (globalThis as { CSS?: unknown }).CSS = {
            registerProperty: () => undefined,
        };
        try {
            cleanup();
            render(
                <LightGallery
                    slides={slides}
                    open={true}
                    mode="lg-stack"
                    onClose={() => undefined}
                />,
            );
            tick(450);
            fireEvent.load(screen.getByAltText('a'));
            document.querySelectorAll<HTMLElement>('.lg-item').forEach((el) => {
                Object.defineProperty(el, 'offsetWidth', {
                    value: 400,
                    configurable: true,
                });
            });
            animations.length = 0;
            firePointer(item(0), 'pointerdown', 200);
            firePointer(window, 'pointermove', 150);
            firePointer(window, 'pointermove', 100);
            firePointer(window, 'pointerup', 100);
            const arriving = byEl(item(1))[0]!;
            const shades = arriving.keyframes.map((k) =>
                Number(k['--lg-shade']),
            );
            // Leaves with the drag's shade, lands with none.
            expect(shades[0]).toBeGreaterThan(0);
            expect(shades[shades.length - 1]).toBe(0);
            expect(byEl(item(0))[0]!.keyframes[0]!['--lg-shade']).toBe('0');
        } finally {
            (globalThis as { CSS?: unknown }).CSS = css;
        }
    });

    it('hands a swipe release to the compositor with the caption bar', () => {
        firePointer(item(0), 'pointerdown', 200);
        firePointer(window, 'pointermove', 150);
        firePointer(window, 'pointermove', 100);
        firePointer(window, 'pointerup', 100);
        const caption = document.querySelector('.lg-components .lg-sub-html')!;
        expect(byEl(item(0)).length).toBeGreaterThanOrEqual(1);
        expect(byEl(caption).length).toBeGreaterThanOrEqual(1);
        expect(byEl(item(0))[0]!.options.easing).toBe('linear');
    });
});
