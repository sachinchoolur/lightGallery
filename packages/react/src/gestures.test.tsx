import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LightGallery, type GalleryItem } from './index';

const slides: GalleryItem[] = [
    { src: 'a.jpg', alt: 'a' },
    { src: 'b.jpg', alt: 'b' },
    { src: 'c.jpg', alt: 'c' },
    { src: 'd.jpg', alt: 'd' },
    { src: 'e.jpg', alt: 'e' },
];

function tick(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
}

/**
 * jsdom has no PointerEvent constructor; a MouseEvent with the pointer
 * fields defined on it walks and quacks enough for both React's synthetic
 * pointer events and our window-level listeners.
 */
function firePointer(
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    init: { x?: number; y?: number; pointerId?: number; pointerType?: string },
) {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: init.x ?? 0,
        clientY: init.y ?? 0,
    });
    Object.defineProperty(event, 'pointerId', {
        value: init.pointerId ?? 1,
    });
    Object.defineProperty(event, 'pointerType', {
        value: init.pointerType ?? 'touch',
    });
    Object.defineProperty(event, 'isPrimary', {
        value: (init.pointerId ?? 1) === 1,
    });
    act(() => {
        target.dispatchEvent(event);
    });
}

function Harness({
    onClose,
    ...rest
}: Record<string, unknown> & { onClose?: () => void }) {
    const [open, setOpen] = useState(true);
    return (
        <LightGallery
            slides={slides}
            open={open}
            onClose={() => {
                setOpen(false);
                (onClose as (() => void) | undefined)?.();
            }}
            {...rest}
        />
    );
}

function openAndLoad(extraProps: Record<string, unknown> = {}) {
    const utils = render(<Harness {...extraProps} />);
    tick(450);
    fireEvent.load(screen.getByAltText('a'));
    return utils;
}

function currentSlide(): HTMLElement {
    return document.querySelector<HTMLElement>('.lg-item.lg-current')!;
}

function counterText(): string | undefined {
    return (
        document.querySelector('.lg-counter-current')?.textContent ?? undefined
    );
}

beforeEach(() => {
    // The gesture code reads performance.now for the release velocity.
    // Faking it with the timers pins the clock, so a slow machine cannot
    // turn a plain drag into a fling.
    vi.useFakeTimers({
        toFake: [
            'setTimeout',
            'clearTimeout',
            'setInterval',
            'clearInterval',
            'setImmediate',
            'clearImmediate',
            'Date',
            'performance',
        ],
    });
});

afterEach(() => {
    act(() => {
        vi.runOnlyPendingTimers();
    });
    vi.useRealTimers();
});

describe('tap release vs origin flight', () => {
    it('spares a flight-owned slide, still cleans the rest', () => {
        openAndLoad();
        const cur = currentSlide();
        const other =
            document.querySelectorAll<HTMLElement>('.lg-item')[1] ?? cur;
        // Simulate the backdrop-tap close interleave: the closing
        // transform is already painted (real events drain microtasks
        // between the outer closeOnTap listener and this window
        // release) when the tap's restore runs.
        cur.classList.add('lg-start-end-progress');
        cur.style.transform =
            'translate3d(-100px, -50px, 0) scale3d(0.2, 0.2, 1)';
        if (other !== cur) {
            other.style.transform = 'translate3d(50px, 0, 0)';
        }

        firePointer(cur, 'pointerdown', { x: 40, y: 200 });
        firePointer(window, 'pointerup', { x: 40, y: 200 });

        // The flight keeps its transform; stray drag leftovers clear.
        expect(cur.style.transform).toContain('scale3d(0.2');
        if (other !== cur) {
            expect(other.style.transform).toBe('');
        }
        cur.classList.remove('lg-start-end-progress');
        cur.style.transform = '';
    });
});

describe('horizontal swipe', () => {
    it('follows the finger with ref-written transforms and navigates past the threshold', () => {
        const onAfterSlide = vi.fn();
        openAndLoad({ onAfterSlide });

        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        // Drag start assigns neighbor position classes for the drag.
        expect(document.querySelector('.lg-item.lg-next-slide')).not.toBeNull();

        firePointer(window, 'pointermove', { x: 180, y: 100 });
        expect(item.style.transform).toBe('translate3d(-20px, 0px, 0px)');
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-dragging');

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });

        // Inline transforms and drag classes are handed back to React.
        expect(item.style.transform).toBe('');
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-dragging',
        );
        expect(counterText()).toBe('2');

        tick(550);
        expect(onAfterSlide).toHaveBeenCalledWith({
            index: 1,
            prevIndex: 0,
            fromTouch: true,
            fromThumb: false,
        });
    });

    it('springs the slide change and restores the forced slide mode at settle', () => {
        // A custom transition does not follow the finger: the commit must force
        // lg-slide for the flight and hand it back only when the spring
        // settles (not on a timer).
        openAndLoad({ mode: 'lg-custom' });
        const item = currentSlide();
        // jsdom measures 0 — a real width routes the release through the
        // navigation spring instead of the degenerate fallback.
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });

        // Navigation commits immediately...
        expect(counterText()).toBe('2');
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-slide');
        // ...while the spring still owns the visuals: the outgoing slide
        // keeps its inline transform, transitions are opted out inline.
        expect(item.style.transform).not.toBe('');
        expect(item.style.transitionProperty).toBe('none');

        tick(2000);
        // Settle hands everything back to React.
        expect(item.style.transform).toBe('');
        expect(item.style.transitionProperty).toBe('');
        expect(document.querySelector('.lg-outer')).not.toHaveClass('lg-slide');
    });

    it('scrubs a crossfade mode under the finger and springs it home in its own geometry', () => {
        // lg-fade follows the finger: opacity moves between the current
        // slide and the one the drag reveals, lg-slide is never forced,
        // and the release spring lands on the mode's own resting state.
        openAndLoad({ mode: 'lg-fade' });
        const item = currentSlide();
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        const next = document.querySelector<HTMLElement>(
            '.lg-item.lg-next-slide',
        )!;
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        expect(item.style.opacity).toBe('0.8');
        expect(item.style.transform).toBe('translate3d(-3.5%, 0%, 0)');
        expect(next.style.opacity).toBe('0.2');
        expect(next.style.transform).toBe('translate3d(14%, 0%, 0)');
        expect(document.querySelector('.lg-outer')).not.toHaveClass('lg-slide');

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        expect(counterText()).toBe('2');
        expect(document.querySelector('.lg-outer')).not.toHaveClass('lg-slide');
        expect(item.style.transitionProperty).toBe('none');

        tick(2000);
        expect(item.style.opacity).toBe('');
        expect(next.style.opacity).toBe('');
        expect(item.style.transform).toBe('');
        expect(document.querySelector('.lg-outer')).not.toHaveClass('lg-slide');
    });

    it('moves the parallax frame with the finger and its photo at half speed, home at rest', () => {
        // lg-parallax: the slide frame is pinned to the finger and the
        // photo wrap inside counters half of it; the neighbour's photo
        // rests half a width toward the centre. At rest the wraps go
        // back to the stylesheet with the slides.
        openAndLoad({ mode: 'lg-parallax' });
        const item = currentSlide();
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        const wrap = item.querySelector<HTMLElement>('.lg-img-wrap')!;
        expect(wrap).not.toBeNull();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        const next = document.querySelector<HTMLElement>(
            '.lg-item.lg-next-slide',
        )!;
        const nextWrap = next.querySelector<HTMLElement>('.lg-img-wrap')!;
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        expect(item.style.transform).toBe('translate3d(-10%, 0%, 0)');
        expect(wrap.style.transform).toBe('translate3d(5%, 0%, 0)');
        expect(next.style.transform).toBe('translate3d(90%, 0%, 0)');
        expect(nextWrap.style.transform).toBe('translate3d(-45%, 0%, 0)');
        expect(document.querySelector('.lg-outer')).not.toHaveClass('lg-slide');

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        expect(counterText()).toBe('2');

        tick(2000);
        expect(item.style.transform).toBe('');
        expect(wrap.style.transform).toBe('');
        expect(next.style.transform).toBe('');
        expect(nextWrap.style.transform).toBe('');
    });

    it('wipes the next photo in behind a lit cut in lg-wipe, the photo still, home at rest', () => {
        // lg-wipe: the next card is a window pinned to the finger whose
        // photo wrap counters all of its travel; the cut's edge is lit
        // through --lg-shade. The current photo drifts and dims in
        // place, its wrap at the identity. At rest every inline style
        // is gone, wraps and edge with it.
        openAndLoad({ mode: 'lg-wipe' });
        const item = currentSlide();
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        const wrap = item.querySelector<HTMLElement>('.lg-img-wrap')!;
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        const next = document.querySelector<HTMLElement>(
            '.lg-item.lg-next-slide',
        )!;
        const nextWrap = next.querySelector<HTMLElement>('.lg-img-wrap')!;
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        expect(item.style.transform).toBe('translate3d(-1.5%, 0%, 0)');
        expect(item.style.opacity).toBe('0.96');
        expect(wrap.style.transform).toBe('translate3d(0%, 0%, 0)');
        expect(item.style.getPropertyValue('--lg-shade')).toBe('0');
        expect(next.style.transform).toBe('translate3d(90%, 0%, 0)');
        expect(nextWrap.style.transform).toBe('translate3d(-90%, 0%, 0)');
        expect(next.style.getPropertyValue('--lg-shade')).toBe('1');
        expect(document.querySelector('.lg-outer')).not.toHaveClass('lg-slide');

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        expect(counterText()).toBe('2');

        tick(2000);
        expect(item.style.transform).toBe('');
        expect(wrap.style.transform).toBe('');
        expect(next.style.transform).toBe('');
        expect(nextWrap.style.transform).toBe('');
        expect(next.style.getPropertyValue('--lg-shade')).toBe('');
    });

    it('slides the next card over the current one in lg-stack, shade and all, home at rest', () => {
        // lg-stack: the next card is pinned to the finger and casts the
        // edge shade (the --lg-shade property the stylesheet draws from);
        // the current card drifts, shrinks and dims toward its covered
        // rest. At rest every inline style is gone, the shade with it.
        openAndLoad({ mode: 'lg-stack' });
        const item = currentSlide();
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        const next = document.querySelector<HTMLElement>(
            '.lg-item.lg-next-slide',
        )!;
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        expect(item.style.transform).toBe(
            'scale3d(0.994, 0.994, 1) translate3d(-2.2%, 0%, 0)',
        );
        expect(item.style.opacity).toBe('0.95');
        expect(item.style.getPropertyValue('--lg-shade')).toBe('0');
        expect(next.style.transform).toBe(
            'scale3d(1, 1, 1) translate3d(90%, 0%, 0)',
        );
        expect(next.style.getPropertyValue('--lg-shade')).toBe('0.3');
        expect(document.querySelector('.lg-outer')).not.toHaveClass('lg-slide');

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        expect(counterText()).toBe('2');

        tick(2000);
        expect(item.style.transform).toBe('');
        expect(item.style.getPropertyValue('--lg-shade')).toBe('');
        expect(next.style.transform).toBe('');
        expect(next.style.getPropertyValue('--lg-shade')).toBe('');
    });

    it('does not spring a vertical drag when the gallery cannot close', () => {
        // closable:false (the inline setup) forces swipeToClose off, so
        // the drag applied nothing; springing would jump the slide to the
        // drag offset and animate it back.
        openAndLoad({ closable: false });
        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 200, y: 260 });
        expect(item.style.transform).toBe('');
        firePointer(window, 'pointerup', { x: 200, y: 260 });
        expect(item.style.transform).toBe('');
        tick(2000);
        expect(item.style.transform).toBe('');
    });

    it('still springs a vertical drag back when it can close', () => {
        openAndLoad();
        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 200, y: 260 });
        expect(item.style.transform).not.toBe('');
        firePointer(window, 'pointerup', { x: 200, y: 260 });
        expect(item.style.transform).not.toBe('');
        tick(2000);
        expect(item.style.transform).toBe('');
    });

    it('snaps the released slide home before transitions come back', () => {
        // The inline transform has to go while transition-property is
        // still none. Handing back first animates the snap, and the
        // outgoing slide is seen drifting toward the centre while its
        // fade is still running.
        // A custom transition does not follow the finger: the forced lg-slide
        // geometry must be gone by the hand-back too, or the slides animate
        // between the two modes.
        openAndLoad({ mode: 'lg-custom' });
        const item = currentSlide();
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });

        const outer = document.querySelector('.lg-outer')!;
        let transformAtHandback: string | undefined;
        let slideModeAtHandback: boolean | undefined;
        const realRemove = outer.classList.remove.bind(outer.classList);
        vi.spyOn(outer.classList, 'remove').mockImplementation(
            (...names: string[]) => {
                if (names.includes('lg-dragging')) {
                    transformAtHandback = item.style.transform;
                    slideModeAtHandback = outer.classList.contains('lg-slide');
                }
                realRemove(...names);
            },
        );

        tick(2000);
        expect(transformAtHandback).toBe('');
        expect(slideModeAtHandback).toBe(false);
        expect(item.style.transform).toBe('');
    });

    it('snaps back below the threshold', () => {
        openAndLoad();
        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        // 18px: past the axis commit (10) but under both swipeThreshold and
        // the flick minimum distance — must snap back.
        firePointer(window, 'pointermove', { x: 182, y: 100 });
        firePointer(window, 'pointerup', { x: 182, y: 100 });
        expect(counterText()).toBe('1');
        expect(item.style.transform).toBe('');
    });

    it('ignores drags that do not start on a slide', () => {
        openAndLoad();
        const toolbar = document.querySelector('.lg-toolbar')!;
        firePointer(toolbar, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 100, y: 100 });
        firePointer(window, 'pointerup', { x: 100, y: 100 });
        expect(counterText()).toBe('1');
    });

    it('a second pointer suspends the swipe (reserved for pinch)', () => {
        openAndLoad();
        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100, pointerId: 1 });
        firePointer(item, 'pointerdown', { x: 240, y: 100, pointerId: 2 });
        firePointer(window, 'pointermove', { x: 80, y: 100, pointerId: 1 });
        expect(item.style.transform).toBe('');
        firePointer(window, 'pointerup', { x: 80, y: 100, pointerId: 1 });
        firePointer(window, 'pointerup', { x: 240, y: 100, pointerId: 2 });
        expect(counterText()).toBe('1');
    });

    it('respects enableSwipe=false for touch but still allows mouse drag', () => {
        const onDragStart = vi.fn();
        openAndLoad({ enableSwipe: false, onDragStart });
        const item = currentSlide();

        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 100, y: 100 });
        firePointer(window, 'pointerup', { x: 100, y: 100 });
        expect(counterText()).toBe('1');

        firePointer(item, 'pointerdown', {
            x: 200,
            y: 100,
            pointerType: 'mouse',
        });
        expect(onDragStart).toHaveBeenCalledTimes(1);
        firePointer(window, 'pointermove', {
            x: 100,
            y: 100,
            pointerType: 'mouse',
        });
        firePointer(window, 'pointerup', {
            x: 100,
            y: 100,
            pointerType: 'mouse',
        });
        expect(counterText()).toBe('2');
    });

    it('emits the mouse drag lifecycle callbacks', () => {
        const onDragStart = vi.fn();
        const onDragMove = vi.fn();
        const onDragEnd = vi.fn();
        openAndLoad({ onDragStart, onDragMove, onDragEnd });
        const item = currentSlide();

        firePointer(item, 'pointerdown', {
            x: 200,
            y: 100,
            pointerType: 'mouse',
        });
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-grabbing');
        firePointer(window, 'pointermove', {
            x: 150,
            y: 100,
            pointerType: 'mouse',
        });
        firePointer(window, 'pointerup', {
            x: 150,
            y: 100,
            pointerType: 'mouse',
        });
        expect(onDragStart).toHaveBeenCalledTimes(1);
        expect(onDragMove).toHaveBeenCalled();
        expect(onDragEnd).toHaveBeenCalledTimes(1);
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-grab');
    });
});

describe('vertical drag-to-close', () => {
    it('fades the backdrop with the drag and closes past the projected ratio', () => {
        const onClose = vi.fn();
        openAndLoad({ onClose });
        const item = currentSlide();
        const backdrop = document.querySelector<HTMLElement>('.lg-backdrop')!;

        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 200, y: 150 });
        expect(backdrop.style.opacity).not.toBe('');
        expect(item.style.transform).toContain('scale3d');

        firePointer(window, 'pointermove', { x: 200, y: 460 });
        expect(document.querySelector('.lg-outer')).toHaveClass(
            'lg-hide-items',
        );

        firePointer(window, 'pointerup', { x: 200, y: 460 });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('restores everything on a sub-threshold vertical drag', () => {
        const onClose = vi.fn();
        openAndLoad({ onClose });
        const item = currentSlide();
        const backdrop = document.querySelector<HTMLElement>('.lg-backdrop')!;

        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 200, y: 160 });
        firePointer(window, 'pointerup', { x: 200, y: 160 });

        expect(onClose).not.toHaveBeenCalled();
        // The release spring glides everything home, then restores.
        tick(2000);
        expect(backdrop.style.opacity).toBe('');
        expect(item.style.transform).toBe('');
    });

    it('never closes from a drag when swipeToClose is off', () => {
        const onClose = vi.fn();
        openAndLoad({ onClose, swipeToClose: false });
        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 200, y: 300 });
        firePointer(window, 'pointerup', { x: 200, y: 300 });
        expect(onClose).not.toHaveBeenCalled();
    });
});

describe('mousewheel', () => {
    it('navigates on wheel and throttles to one slide per second', () => {
        openAndLoad({ mousewheel: true });
        const outer = document.querySelector('.lg-outer')!;

        fireEvent.wheel(outer, { deltaY: 100 });
        // A press flies the slides on the position engine: the index
        // commits at the flight's midpoint, a few frames in.
        tick(150);
        expect(counterText()).toBe('2');
        tick(550);

        // Within the 1s throttle window: ignored.
        fireEvent.wheel(outer, { deltaY: 100 });
        // A press flies the slides on the position engine: the index
        // commits at the flight's midpoint, a few frames in.
        tick(150);
        expect(counterText()).toBe('2');

        tick(600);
        fireEvent.wheel(outer, { deltaY: -100 });
        // The index commits at the flight's midpoint, a few frames in.
        tick(150);
        expect(counterText()).toBe('1');
        tick(550);
    });

    it('does nothing when mousewheel is off (default)', () => {
        openAndLoad();
        fireEvent.wheel(document.querySelector('.lg-outer')!, {
            deltaY: 100,
        });
        expect(counterText()).toBe('1');
    });
});

describe('keyboard', () => {
    it('navigates with arrow keys when keyPress is on', () => {
        openAndLoad();
        fireEvent.keyDown(document, { key: 'ArrowRight' });
        // A press flies the slides on the position engine: the index
        // commits at the flight's midpoint, a few frames in.
        tick(150);
        expect(counterText()).toBe('2');
        tick(550);
        fireEvent.keyDown(document, { key: 'ArrowLeft' });
        // The index commits at the flight's midpoint, a few frames in.
        tick(150);
        expect(counterText()).toBe('1');
        tick(550);
    });

    it('ignores arrows when keyPress is off', () => {
        openAndLoad({ keyPress: false });
        fireEvent.keyDown(document, { key: 'ArrowRight' });
        expect(counterText()).toBe('1');
    });

    it('mirrors the physical arrows and stamps dir in rtl', () => {
        openAndLoad({ direction: 'rtl' });
        expect(
            document.querySelector('.lg-container')!.getAttribute('dir'),
        ).toBe('rtl');
        // ArrowLeft advances in RTL (the strip flows right-to-left).
        fireEvent.keyDown(document, { key: 'ArrowLeft' });
        // A press flies the slides on the position engine: the index
        // commits at the flight's midpoint, a few frames in.
        tick(150);
        expect(counterText()).toBe('2');
        tick(550);
        fireEvent.keyDown(document, { key: 'ArrowRight' });
        // The index commits at the flight's midpoint, a few frames in.
        tick(150);
        expect(counterText()).toBe('1');
        tick(550);
    });
});

describe('performance and cleanup', () => {
    it('does not re-render React on pointermove', () => {
        let renders = 0;
        function Probe() {
            renders++;
            return null;
        }
        render(
            <LightGallery slides={slides} open={true} onClose={() => undefined}>
                <Probe />
            </LightGallery>,
        );
        tick(450);
        fireEvent.load(screen.getByAltText('a'));

        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        const rendersAfterDown = renders;
        for (let i = 0; i < 5; i++) {
            firePointer(window, 'pointermove', { x: 180 - i * 10, y: 100 });
        }
        expect(renders).toBe(rendersAfterDown);
        firePointer(window, 'pointerup', { x: 130, y: 100 });
    });

    it('unmounting mid-drag removes the window pointer listeners', () => {
        const winAdd = vi.spyOn(window, 'addEventListener');
        const winRemove = vi.spyOn(window, 'removeEventListener');

        const { unmount } = openAndLoad();
        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 150, y: 100 });

        unmount();

        const pointerTypes = ['pointermove', 'pointerup', 'pointercancel'];
        const added = winAdd.mock.calls
            .map(([type]) => type)
            .filter((type) => pointerTypes.includes(type));
        const removed = winRemove.mock.calls
            .map(([type]) => type)
            .filter((type) => pointerTypes.includes(type));
        expect(removed.sort()).toEqual(added.sort());

        winAdd.mockRestore();
        winRemove.mockRestore();
    });

    it('pointercancel aborts the gesture cleanly', () => {
        openAndLoad();
        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 100, y: 100 });
        firePointer(window, 'pointercancel', { x: 100, y: 100 });
        expect(item.style.transform).toBe('');
        expect(counterText()).toBe('1');
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-dragging',
        );
    });
});

describe('removed transition modes', () => {
    it('renders a mode removed in 3.1 as lg-slide and warns once', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        openAndLoad({ mode: 'lg-tube' });
        const outer = document.querySelector('.lg-outer')!;
        expect(outer).toHaveClass('lg-slide');
        expect(outer).not.toHaveClass('lg-tube');
        const removed = warn.mock.calls.filter((call) =>
            String(call[0]).includes('"lg-tube"'),
        );
        expect(removed).toHaveLength(1);
        expect(String(removed[0]![0])).toContain(
            'https://www.lightgalleryjs.com/docs/migration/#transition-modes',
        );
        warn.mockRestore();
    });
});

describe('catch mid-flight', () => {
    // A press flies the slides on the position engine; the finger can
    // land on the flight and drag it on or back from where it is.
    const widen = () => {
        document.querySelectorAll<HTMLElement>('.lg-item').forEach((item) => {
            Object.defineProperty(item, 'offsetWidth', {
                value: 400,
                configurable: true,
            });
        });
    };
    const press = () => fireEvent.click(screen.getByLabelText('Next slide'));
    const untilCounter = (text: string) => {
        for (let t = 0; t < 1200 && counterText() !== text; t += 16) {
            tick(16);
        }
    };

    it('takes a flight over where it is, without a jump, and lets it go home', () => {
        const before = vi.fn();
        const after = vi.fn();
        openAndLoad({ onBeforeSlide: before, onAfterSlide: after });
        widen();
        press();
        tick(100);
        expect(counterText()).toBe('1');
        const item = currentSlide();
        const frame = item.style.transform;
        expect(frame).not.toBe('');

        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        tick(48);
        expect(item.style.transform).toBe(frame);
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-dragging');

        // Dragging back (toward the slide it left) moves the frame.
        firePointer(window, 'pointermove', { x: 260, y: 100 });
        expect(item.style.transform).not.toBe(frame);
        firePointer(window, 'pointerup', { x: 260, y: 100 });
        tick(2000);
        expect(counterText()).toBe('1');
        expect(item).toHaveClass('lg-current');
        expect(item.style.transform).toBe('');
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-dragging',
        );
        expect(before).not.toHaveBeenCalled();
        expect(after).not.toHaveBeenCalled();
    });

    it('dragged back across the midpoint after the commit, navigates back', () => {
        const before = vi.fn();
        const after = vi.fn();
        openAndLoad({ onBeforeSlide: before, onAfterSlide: after });
        widen();
        const item = currentSlide();
        press();
        untilCounter('2');
        expect(counterText()).toBe('2');
        expect(before).toHaveBeenCalledTimes(1);

        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 500, y: 100 });
        // Back across the midpoint: the index commits back at once.
        expect(counterText()).toBe('1');
        expect(before).toHaveBeenCalledTimes(2);
        expect(before).toHaveBeenLastCalledWith(
            expect.objectContaining({
                prevIndex: 1,
                index: 0,
                fromTouch: false,
            }),
        );
        expect(after).not.toHaveBeenCalled();

        firePointer(window, 'pointerup', { x: 500, y: 100 });
        tick(2000);
        expect(counterText()).toBe('1');
        expect(item).toHaveClass('lg-current');
        expect(after).toHaveBeenCalledTimes(1);
        expect(after).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 0 }),
        );
        expect(item.style.transform).toBe('');
    });

    it('catches on the stage between the slides while a flight runs', () => {
        openAndLoad();
        widen();
        const outgoing = currentSlide();
        press();
        tick(100);
        // The gutter between two moving slides is under the finger: the
        // pointer lands on the stage itself, and still catches the flight.
        const stage = document.querySelector<HTMLElement>('.lg-inner')!;
        firePointer(stage, 'pointerdown', { x: 200, y: 100 });
        tick(48);
        const frame = outgoing.style.transform;
        expect(frame).not.toBe('');
        firePointer(window, 'pointermove', { x: 200, y: 100 });
        expect(outgoing.style.transform).toBe(frame);
        firePointer(window, 'pointermove', { x: 240, y: 100 });
        expect(outgoing.style.transform).not.toBe(frame);
        firePointer(window, 'pointerup', { x: 240, y: 100 });
        tick(2000);
        expect(outgoing.style.transform).toBe('');
    });

    it('thrown on, goes beyond the slide it was heading for', () => {
        const after = vi.fn();
        openAndLoad({ onAfterSlide: after });
        widen();
        const item = currentSlide();
        press();
        tick(100);
        // A swipe of the finger's own during the flight counts one more
        // slide from the one the flight was heading for: the flight lands
        // there and a new one leaves for the slide beyond.
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointermove', { x: 40, y: 100 });
        firePointer(window, 'pointerup', { x: 40, y: 100 });
        tick(2500);
        expect(counterText()).toBe('3');
        expect(currentSlide().style.transform).toBe('');
        expect(after).toHaveBeenCalledTimes(2);
        expect(after).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({ prevIndex: 0, index: 1 }),
        );
        expect(after).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 2 }),
        );
    });

    it('scrubs the caption bar with the travel', () => {
        openAndLoad({
            slides: [
                { src: 'a.jpg', alt: 'a', caption: 'Caption 0' },
                { src: 'b.jpg', alt: 'b', caption: 'Caption 1' },
                { src: 'c.jpg', alt: 'c', caption: 'Caption 2' },
            ],
        });
        widen();
        const caption = document.querySelector<HTMLElement>(
            '.lg-components .lg-sub-html',
        )!;
        expect(caption.textContent).toContain('Caption 0');
        press();
        tick(100);
        // Before the midpoint: the old caption fades, no rise.
        expect(counterText()).toBe('1');
        const fading = parseFloat(caption.style.opacity);
        expect(fading).toBeGreaterThan(0);
        expect(fading).toBeLessThan(1);
        expect(caption.style.transform).toBe('');
        expect(caption.textContent).toContain('Caption 0');

        untilCounter('2');
        // After it: the new caption rises in.
        expect(caption.textContent).toContain('Caption 1');
        expect(parseFloat(caption.style.opacity)).toBeLessThan(1);
        expect(caption.style.transform).toMatch(
            /translate3d\(0, [\d.]+px, 0\)/,
        );

        tick(2000);
        expect(caption.style.opacity).toBe('');
        expect(caption.style.transform).toBe('');
        expect(caption.textContent).toContain('Caption 1');
    });
});

describe('catching a release spring', () => {
    // The spring after a swipe's release is a navigation in flight too:
    // a pointer takes it over where it is, and the drag goes on from
    // there with the flight's rules.
    const widen = () => {
        document.querySelectorAll<HTMLElement>('.lg-item').forEach((item) => {
            Object.defineProperty(item, 'offsetWidth', {
                value: 400,
                configurable: true,
            });
        });
    };
    const swipeToNext = (item: HTMLElement) => {
        firePointer(item, 'pointerdown', { x: 300, y: 100 });
        firePointer(window, 'pointermove', { x: 240, y: 100 });
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        firePointer(window, 'pointerup', { x: 160, y: 100 });
    };

    it('swiped on, a caught spring goes to the slide beyond', () => {
        const after = vi.fn();
        openAndLoad({ onAfterSlide: after });
        widen();
        swipeToNext(currentSlide());
        // Past the midpoint: the arriving slide is the one on screen.
        tick(200);
        expect(counterText()).toBe('2');
        const arriving = currentSlide();
        // A second swipe, caught and carried on: a drag past the
        // threshold in the same direction.
        firePointer(arriving, 'pointerdown', { x: 300, y: 100 });
        tick(16);
        firePointer(window, 'pointermove', { x: 240, y: 100 });
        tick(16);
        firePointer(window, 'pointermove', { x: 180, y: 100 });
        firePointer(window, 'pointerup', { x: 180, y: 100 });
        tick(2500);
        // Not the wall at the end of the pair: the slide beyond.
        expect(counterText()).toBe('3');
        expect(currentSlide().style.transform).toBe('');
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-dragging',
        );
        expect(after).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 2 }),
        );
    });

    it('takes the spring over where it is and lets the drag go on', () => {
        const after = vi.fn();
        openAndLoad({ onAfterSlide: after });
        widen();
        const outgoing = currentSlide();
        swipeToNext(outgoing);
        // The swipe committed; the spring is carrying the slides home.
        expect(counterText()).toBe('2');
        tick(40);
        const frame = outgoing.style.transform;
        expect(frame).not.toBe('');

        // A pointer mid-spring: the frame holds, the drag is live.
        firePointer(outgoing, 'pointerdown', { x: 200, y: 100 });
        tick(48);
        expect(outgoing.style.transform).toBe(frame);
        firePointer(window, 'pointermove', { x: 200, y: 100 });
        expect(outgoing.style.transform).toBe(frame);
        // Thrown back: it lands on the slide the swipe left.
        firePointer(window, 'pointermove', { x: 360, y: 100 });
        firePointer(window, 'pointermove', { x: 520, y: 100 });
        firePointer(window, 'pointerup', { x: 520, y: 100 });
        tick(2000);
        expect(counterText()).toBe('1');
        expect(outgoing).toHaveClass('lg-current');
        expect(outgoing.style.transform).toBe('');
        expect(after).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 0 }),
        );
    });

    it('swiped back twice, a flight sent back goes behind the slide it left', () => {
        const after = vi.fn();
        openAndLoad({ onAfterSlide: after });
        widen();
        const swipe = (from: number, to: number) => {
            firePointer(currentSlide(), 'pointerdown', { x: from, y: 100 });
            tick(16);
            firePointer(window, 'pointermove', { x: (from + to) / 2, y: 100 });
            tick(16);
            firePointer(window, 'pointermove', { x: to, y: 100 });
            firePointer(window, 'pointerup', { x: to, y: 100 });
        };
        swipeToNext(currentSlide());
        tick(200);
        // A second swipe on: the flight goes beyond, to slide 3.
        swipe(300, 180);
        tick(200);
        expect(counterText()).toBe('3');
        // A swipe back, caught with slide 3 on screen: the flight turns
        // around toward slide 2.
        swipe(100, 220);
        tick(150);
        expect(counterText()).toBe('2');
        // Another swipe back while it flies back: not the wall at slide 2
        // but the slide behind it.
        swipe(100, 220);
        tick(2500);
        expect(counterText()).toBe('1');
        expect(currentSlide().style.transform).toBe('');
        expect(after).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 0 }),
        );
    });

    it('let go short of the midpoint, a caught snap-back goes home', () => {
        openAndLoad();
        widen();
        const item = currentSlide();
        // A small drag that snaps back.
        firePointer(item, 'pointerdown', { x: 300, y: 100 });
        firePointer(window, 'pointermove', { x: 280, y: 100 });
        firePointer(window, 'pointermove', { x: 270, y: 100 });
        firePointer(window, 'pointerup', { x: 270, y: 100 });
        tick(16);
        expect(counterText()).toBe('1');
        // Caught and released without moving: still home.
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 201, y: 100 });
        firePointer(window, 'pointerup', { x: 201, y: 100 });
        tick(2000);
        expect(counterText()).toBe('1');
        expect(item.style.transform).toBe('');
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-dragging',
        );
    });
});
