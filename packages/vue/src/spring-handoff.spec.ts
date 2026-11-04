/**
 * The compositor hand-off: a release is sampled once and handed to the
 * browser as a Web Animation per element. jsdom has no `Element.animate`,
 * so a stub records what the runner hands over and finishes on the fake
 * clock; the rest of the suite runs the frame-loop fallback.
 */
import { setMotionHandOff } from '@lightgallery/headless';
import { mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LightGallery from './LightGallery.vue';
import type { LgGalleryItem } from './types';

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

const ITEMS: LgGalleryItem[] = [
    { src: 'a.jpg', alt: 'a', caption: 'Caption 0' },
    { src: 'b.jpg', alt: 'b', caption: 'Caption 1' },
    { src: 'c.jpg', alt: 'c', caption: 'Caption 2' },
];

const Host = defineComponent({
    components: { LightGallery },
    setup: () => ({ items: ITEMS }),
    template: `<LightGallery :slides="items" :zoom-from-origin="false" />`,
});

function firePointer(
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup',
    x: number,
): void {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: 100,
    });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'pointerType', { value: 'touch' });
    target.dispatchEvent(event);
}

async function advance(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms);
    await nextTick();
}

const item = (index: number): HTMLElement =>
    document.querySelectorAll<HTMLElement>('.lg-item')[index]!;
const byEl = (el: Element) => animations.filter((a) => a.el === el);
const counter = () =>
    document.querySelector('.lg-counter-current')?.textContent?.trim();

describe('compositor hand-off (Vue)', () => {
    let wrapper: VueWrapper;
    const gallery = () =>
        wrapper.findComponent(LightGallery).vm as unknown as {
            openGallery(index: number): void;
            nextSlide(): void;
        };

    beforeEach(async () => {
        vi.useFakeTimers();
        installAnimate();
        setMotionHandOff(true);
        wrapper = mount(Host, { attachTo: document.body });
        gallery().openGallery(0);
        await nextTick();
        await advance(450);
        document
            .querySelector<HTMLImageElement>('img.lg-image[data-index="0"]')
            ?.dispatchEvent(new Event('load'));
        await nextTick();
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
        wrapper.unmount();
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
        animations.length = 0;
    });

    it('hands a press to the compositor once the positioning render has landed', async () => {
        gallery().nextSlide();
        await nextTick();
        expect(animations).toHaveLength(0);
        await advance(20);
        const caption = document.querySelector('.lg-components .lg-sub-html')!;
        expect(byEl(item(0))).toHaveLength(1);
        expect(byEl(item(1))).toHaveLength(1);
        expect(byEl(caption)).toHaveLength(1);
        const run = byEl(item(0))[0]!;
        expect(run.options.easing).toBe('linear');
        expect(run.options.fill).toBe('forwards');
        expect(run.keyframes[0]!.offset).toBe(0);
        expect(run.keyframes[run.keyframes.length - 1]!.offset).toBe(1);
        expect(run.keyframes[0]!.transform).toBe('translate3d(0px, 0px, 0px)');
        expect(item(0).style.transform).toBe('translate3d(0px, 0px, 0px)');
    });

    it('commits from the engine on the animation clock and settles on finish', async () => {
        gallery().nextSlide();
        await nextTick();
        await advance(20);
        const run = byEl(item(0))[0]!;
        for (let t = 0; t < 1000 && counter() !== '2'; t += 16) {
            await advance(16);
        }
        expect(counter()).toBe('2');
        expect(run.cancelled).toBe(false);
        expect(item(0).style.transform).toBe('translate3d(0px, 0px, 0px)');
        await advance(Number(run.options.duration) + 100);
        expect(run.cancelled).toBe(true);
        expect(item(1).classList.contains('lg-current')).toBe(true);
        expect(item(1).style.transform).toBe('');
    });

    it('a catch reads the animation clock: the inline frame is the sample there', async () => {
        gallery().nextSlide();
        await nextTick();
        await advance(16);
        const run = byEl(item(0))[0]!;
        await advance(56);
        // Land on a whole sample of the dense first stretch (8 ms apart).
        const pad = (8 - (run.currentTime % 8)) % 8;
        await advance(pad);
        expect(run.currentTime % 8).toBe(0);
        expect(run.currentTime).toBeLessThan(160);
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
        await advance(1500);
        expect(counter()).toBe('1');
    });

    it('steps frame by frame when the hand-off is off', async () => {
        setMotionHandOff(false);
        gallery().nextSlide();
        await nextTick();
        await advance(64);
        expect(animations).toHaveLength(0);
        expect(item(0).style.transform).not.toBe('translate3d(0px, 0px, 0px)');
        expect(item(0).style.transform).not.toBe('');
    });
});
