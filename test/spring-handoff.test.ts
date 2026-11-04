/**
 * The compositor hand-off: a release is sampled once and handed to the
 * browser as a Web Animation per element, so a busy main thread cannot
 * stall it. jsdom has no `Element.animate`, so a stub records what the
 * runner hands over and finishes on the fake clock; the rest of the
 * suite runs the frame-loop fallback.
 */
import '@testing-library/jest-dom';

import { setMotionHandOff } from '@lightgallery/headless';

import lightGallery from '../src';
import { LightGallery } from '../src/lightgallery';

interface StubAnimation {
    el: HTMLElement;
    keyframes: Keyframe[];
    options: KeyframeAnimationOptions;
    startedAt: number;
    cancelled: boolean;
    playbackRate: number;
    currentTime: number;
    onfinish: (() => void) | null;
    cancel(): void;
}

const animations: StubAnimation[] = [];

function installAnimate(): void {
    (
        Element.prototype as unknown as {
            animate: (
                keyframes: Keyframe[],
                options: KeyframeAnimationOptions,
            ) => StubAnimation;
        }
    ).animate = function (
        this: HTMLElement,
        keyframes: Keyframe[],
        options: KeyframeAnimationOptions,
    ) {
        const startedAt = Date.now();
        const animation: StubAnimation = {
            el: this,
            keyframes,
            options,
            startedAt,
            cancelled: false,
            playbackRate: 1,
            get currentTime() {
                return Math.min(
                    (Date.now() - startedAt) * animation.playbackRate,
                    Number(options.duration),
                );
            },
            set currentTime(_value: number) {
                /* read-only in the stub */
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

const fireTouch = (target: Element, type: string, pageX: number) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    const touch = { pageX, pageY: 200 };
    Object.defineProperty(event, 'touches', {
        value: type === 'touchend' ? [] : [touch],
    });
    Object.defineProperty(event, 'changedTouches', { value: [touch] });
    target.dispatchEvent(event);
};

const position = (lg: LightGallery): number =>
    (lg as unknown as { position: { state: { position: number } } }).position
        .state.position;

describe('compositor hand-off', () => {
    let lg: LightGallery;
    const open = (settings: Record<string, unknown> = {}): LightGallery => {
        document.body.innerHTML = `<div id="lightGallery">${[0, 1, 2]
            .map(
                (i) =>
                    `<a href="img-${i}.jpg" data-sub-html="<h4>Caption ${i}</h4>"><img src="thumb-${i}.jpg" /></a>`,
            )
            .join('')}</div>`;
        lg = lightGallery(
            document.getElementById('lightGallery') as HTMLElement,
            {
                zoomFromOrigin: false,
                speed: 400,
                backdropDuration: 0,
                startAnimationDuration: 0,
                ...settings,
            },
        );
        lg.openGallery(0);
        jest.advanceTimersByTime(500);
        animations.length = 0;
        return lg;
    };
    const slide = (index: number): HTMLElement => lg.getSlideItem(index).get();
    const byEl = (el: Element) => animations.filter((a) => a.el === el);

    beforeEach(() => {
        jest.useFakeTimers();
        jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(
            400,
        );
        installAnimate();
        setMotionHandOff(true);
    });
    afterEach(() => {
        delete (Element.prototype as unknown as { animate?: unknown }).animate;
        jest.restoreAllMocks();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        document.body.innerHTML = '';
        animations.length = 0;
    });

    it('hands a press to the compositor: one linear animation per element, from the start frame to rest', () => {
        open();
        lg.goToNextSlide();
        // Sampled and handed over synchronously, at the press.
        const outgoing = byEl(slide(0));
        const arriving = byEl(slide(1));
        expect(outgoing).toHaveLength(1);
        expect(arriving).toHaveLength(1);
        const run = outgoing[0]!;
        expect(run.options.easing).toBe('linear');
        expect(run.options.fill).toBe('forwards');
        // Dense where the spring bends, coarser along its tail: between
        // a sample every 32 ms and one every 8 ms, offsets rising to 1.
        const duration = Number(run.options.duration);
        expect(run.keyframes.length).toBeGreaterThan(duration / 32);
        expect(run.keyframes.length).toBeLessThanOrEqual(duration / 8 + 1);
        expect(run.keyframes[0]!.offset).toBe(0);
        expect(run.keyframes[1]!.offset).toBeCloseTo(8 / duration, 10);
        expect(run.keyframes[run.keyframes.length - 1]!.offset).toBe(1);
        expect(run.keyframes[0]!.transform).toBe('translate3d(0px, 0px, 0px)');
        // The outgoing slide rests one commit distance away (lg-slide:
        // 400 · 115 / 110), the arriving one centred.
        const last = run.keyframes[run.keyframes.length - 1]!;
        expect(last.transform).toMatch(
            /translate3d\(-418\.18\d*px, 0px, 0px\)/,
        );
        const arrived = /translate3d\((-?[\d.e-]+)px/.exec(
            String(
                arriving[0]!.keyframes[arriving[0]!.keyframes.length - 1]!
                    .transform,
            ),
        )!;
        expect(Math.abs(Number(arrived[1]))).toBeLessThan(0.001);
        // The caption bar is handed over too, with opacity and rise.
        const caption = document.querySelector('.lg-components .lg-sub-html')!;
        expect(byEl(caption)).toHaveLength(1);
        expect(byEl(caption)[0]!.keyframes[0]!.opacity).toBe('1');
        // Inline styles hold the first frame, not the last sample.
        expect(slide(0).style.transform).toBe('translate3d(0px, 0px, 0px)');
        expect(caption.getAttribute('style')).toContain('opacity: 1');
    });

    it('commits the index from the engine on the animation clock and settles on finish', () => {
        open();
        lg.goToNextSlide();
        const run = byEl(slide(0))[0]!;
        jest.advanceTimersByTime(100);
        expect(lg.index).toBe(0);
        // Past the midpoint the index commits; the picture stays the
        // compositor's (no inline write mid-flight).
        for (let t = 0; t < 1000 && lg.index !== 1; t += 16) {
            jest.advanceTimersByTime(16);
        }
        expect(lg.index).toBe(1);
        expect(run.cancelled).toBe(false);
        expect(slide(0).style.transform).toBe('translate3d(0px, 0px, 0px)');
        // On finish: the animations are released, the classes land, the
        // inline frame is handed back.
        jest.advanceTimersByTime(Number(run.options.duration) + 50);
        expect(run.cancelled).toBe(true);
        expect(slide(1)).toHaveClass('lg-current');
        expect(slide(1).style.transform).toBe('');
        expect(lg.lgBusy).toBe(false);
    });

    it('a catch reads the animation clock: the inline frame is the spring there, nothing jumps', () => {
        open();
        lg.goToNextSlide();
        const run = byEl(slide(0))[0]!;
        // Before the midpoint: 56 ms in, a whole sample (8 ms apart).
        jest.advanceTimersByTime(56);
        // The sample the compositor shows at this instant (still in the
        // dense first stretch: one every 8 ms).
        const sampled = /translate3d\((-?[\d.e-]+)px/.exec(
            String(run.keyframes[run.currentTime / 8]!.transform),
        )!;
        const expected = -Number(sampled[1]) / ((400 * 115) / 110);
        const item = slide(0);
        fireTouch(item, 'touchstart', 200);
        expect(run.cancelled).toBe(true);
        expect(position(lg)).toBeCloseTo(expected, 3);
        // The frame written at the catch is the spring's at that time
        // (lg-slide: −commit · position).
        const x = /translate3d\((-?[\d.]+)px/.exec(item.style.transform)!;
        expect(Number(x[1])).toBeCloseTo((-expected * (400 * 115)) / 110, 1);
        fireTouch(item, 'touchend', 200);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(0);
    });

    it('steps frame by frame when the hand-off is off', () => {
        setMotionHandOff(false);
        open();
        lg.goToNextSlide();
        expect(animations).toHaveLength(0);
        jest.advanceTimersByTime(48);
        expect(slide(0).style.transform).not.toBe('translate3d(0px, 0px, 0px)');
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
            open({ mode: 'lg-stack' });
            const item = slide(0);
            fireTouch(item, 'touchstart', 200);
            fireTouch(item, 'touchmove', 150);
            fireTouch(item, 'touchmove', 100);
            fireTouch(item, 'touchend', 100);
            jest.advanceTimersByTime(20);
            const arriving = byEl(slide(1))[0]!;
            const shades = arriving.keyframes.map((k) =>
                Number(k['--lg-shade']),
            );
            // Leaves with the drag's shade, lands with none.
            expect(shades[0]).toBeGreaterThan(0);
            expect(shades[shades.length - 1]).toBe(0);
            expect(byEl(item)[0]!.keyframes[0]!['--lg-shade']).toBe('0');
        } finally {
            (globalThis as { CSS?: unknown }).CSS = css;
        }
    });

    it('keeps the shade out of the keyframes where the property cannot register', () => {
        const css = (globalThis as { CSS?: unknown }).CSS;
        delete (globalThis as { CSS?: unknown }).CSS;
        try {
            open({ mode: 'lg-stack' });
            const item = slide(0);
            fireTouch(item, 'touchstart', 200);
            fireTouch(item, 'touchmove', 150);
            fireTouch(item, 'touchmove', 100);
            fireTouch(item, 'touchend', 100);
            jest.advanceTimersByTime(20);
            const arriving = byEl(slide(1))[0]!;
            expect(arriving.keyframes[0]!['--lg-shade']).toBeUndefined();
            expect(arriving.keyframes[0]!.transform).toBeDefined();
        } finally {
            (globalThis as { CSS?: unknown }).CSS = css;
        }
    });

    it('hands the swipe-to-close fling to the compositor with its backdrop', () => {
        open();
        const item = slide(0);
        fireTouch(item, 'touchstart', 200);
        const start = new Event('touchmove', {
            bubbles: true,
            cancelable: true,
        });
        Object.defineProperty(start, 'touches', {
            value: [{ pageX: 200, pageY: 300 }],
        });
        item.dispatchEvent(start);
        const end = new Event('touchmove', { bubbles: true, cancelable: true });
        Object.defineProperty(end, 'touches', {
            value: [{ pageX: 200, pageY: 520 }],
        });
        item.dispatchEvent(end);
        const lift = new Event('touchend', { bubbles: true, cancelable: true });
        Object.defineProperty(lift, 'touches', { value: [] });
        Object.defineProperty(lift, 'changedTouches', {
            value: [{ pageX: 200, pageY: 520 }],
        });
        item.dispatchEvent(lift);
        jest.advanceTimersByTime(20);
        const backdrop = document.querySelector('.lg-backdrop')!;
        expect(byEl(item).length).toBeGreaterThanOrEqual(1);
        expect(byEl(backdrop)).toHaveLength(1);
        expect(byEl(backdrop)[0]!.keyframes[0]!.transform).toBeUndefined();
        expect(byEl(backdrop)[0]!.keyframes[0]!.opacity).toBeDefined();
    });
});
