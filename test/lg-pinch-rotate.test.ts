/**
 * The two-finger twist: the zoom plugin's pinch measures the finger
 * line and, with the rotate plugin loaded, turns the wrapper live past
 * the lock, pans so the image point stays between the fingers, and on
 * release settles on the nearest quarter turn with the rotate event at
 * rest. Under the lock a pinch is a pinch; without the rotate plugin
 * the twist is ignored; a cancel springs back.
 */
import '@testing-library/jest-dom';

import lightGallery from '../src';
import { LightGallery } from '../src/lightgallery';
import { lgQuery } from '../src/lgQuery';
import Rotate from '../src/plugins/rotate/lg-rotate';
import Zoom from '../src/plugins/zoom/lg-zoom';

const parseRotate = (
    transform: string,
): { angle: number; scaleX: number; scaleY: number } | null => {
    const match =
        /^rotate\(([-\d.e]+)deg\) scale3d\(([-\d.e]+), ([-\d.e]+), 1\)$/.exec(
            transform,
        );
    return match
        ? {
              angle: Number(match[1]),
              scaleX: Number(match[2]),
              scaleY: Number(match[3]),
          }
        : null;
};

describe('pinch to rotate', () => {
    let lg: LightGallery | undefined;
    let spies: jest.SpyInstance[];

    const build = (
        plugins: Array<typeof Zoom | typeof Rotate>,
        settings: Record<string, unknown> = {},
    ): LightGallery => {
        document.body.innerHTML = `<div id="lightGallery">${[0, 1, 2]
            .map(
                (i) =>
                    `<a href="img-${i}.jpg" data-lg-size="1600-1067"><img src="thumb-${i}.jpg" alt="Photo ${i}" /></a>`,
            )
            .join('')}</div>`;
        lg = lightGallery(
            document.getElementById('lightGallery') as HTMLElement,
            {
                plugins,
                zoomFromOrigin: false,
                speed: 400,
                backdropDuration: 300,
                resetScrollPosition: false,
                ...settings,
            },
        );
        return lg;
    };
    const image = (): HTMLElement =>
        document.querySelector('.lg-item.lg-current .lg-image')!;
    const wrap = (): HTMLElement =>
        document.querySelector('.lg-item.lg-current .lg-img-wrap')!;
    const wrapper = (): HTMLElement =>
        document.querySelector('.lg-item.lg-current .lg-img-rotate')!;
    const scaleOf = (el: HTMLElement): number | null => {
        const match = /^scale3d\(([-\d.e]+), [-\d.e]+, 1\)$/.exec(
            el.style.transform,
        );
        return match ? Number(match[1]) : null;
    };
    const panOf = (el: HTMLElement): { x: number; y: number } | null => {
        const match = /^translate3d\(([-\d.e]+)px, ([-\d.e]+)px, 0\)$/.exec(
            el.style.transform,
        );
        return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
    };
    const open = () => {
        (document.querySelector('#lightGallery a') as HTMLElement).click();
        jest.advanceTimersByTime(600);
        const photo = document.querySelector(
            '.lg-item.lg-current .lg-object',
        ) as HTMLElement;
        photo.dataset.loaded = '1';
        photo.dispatchEvent(new Event('load'));
        jest.advanceTimersByTime(1200);
    };
    // jsdom has no Touch: a plain event carrying a touches array is what
    // the plugin reads.
    const touch = (
        type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
        points: Array<{ x: number; y: number }>,
    ) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', {
            value: points.map((p) => ({
                pageX: p.x,
                pageY: p.y,
                clientX: p.x,
                clientY: p.y,
            })),
        });
        image().dispatchEvent(event);
    };
    // Two fingers 100 px apart about `mid`, their line at `angle`.
    const fingers = (
        mid: { x: number; y: number },
        angle: number,
        spread = 100,
    ) => {
        const r = (angle * Math.PI) / 180;
        const dx = (Math.cos(r) * spread) / 2;
        const dy = (Math.sin(r) * spread) / 2;
        return [
            { x: mid.x - dx, y: mid.y - dy },
            { x: mid.x + dx, y: mid.y + dy },
        ];
    };

    beforeEach(() => {
        jest.useFakeTimers();
        spies = [
            jest.spyOn(lgQuery.prototype, 'width').mockReturnValue(800),
            jest
                .spyOn(lgQuery.prototype, 'height')
                .mockImplementation(function (this: lgQuery) {
                    return this.hasClass('lg-outer') ? 600 : 0;
                }),
            // An 800 × 600 stage at the origin; the fitted photo 800 × 533.
            jest
                .spyOn(Element.prototype, 'getBoundingClientRect')
                .mockImplementation(function (this: Element) {
                    const isImage = this.classList.contains('lg-image');
                    const box = isImage
                        ? { left: 0, top: 33.5, width: 800, height: 533 }
                        : { left: 0, top: 0, width: 800, height: 600 };
                    return {
                        ...box,
                        right: box.left + box.width,
                        bottom: box.top + box.height,
                        x: box.left,
                        y: box.top,
                        toJSON: () => ({}),
                    } as DOMRect;
                }),
        ];
        Object.defineProperty(HTMLImageElement.prototype, 'offsetWidth', {
            configurable: true,
            get: () => 800,
        });
        Object.defineProperty(HTMLImageElement.prototype, 'offsetHeight', {
            configurable: true,
            get: () => 533,
        });
    });
    afterEach(() => {
        lg?.destroy();
        lg = undefined;
        spies.forEach((spy) => spy.mockRestore());
        (['offsetWidth', 'offsetHeight'] as const).forEach((name) => {
            delete (
                HTMLImageElement.prototype as unknown as Record<string, unknown>
            )[name];
        });
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        document.body.innerHTML = '';
    });

    it('registers the twist on the core with the rotate plugin, off by setting', () => {
        build([Zoom, Rotate]);
        expect(lg!.rotateGesture).toBeDefined();
        lg!.destroy();
        expect(lg!.rotateGesture).toBeUndefined();
        build([Zoom, Rotate], { pinchToRotate: false });
        expect(lg!.rotateGesture).toBeUndefined();
    });

    it('turns the wrapper with the fingers past the lock and lands on the quarter turn', () => {
        build([Zoom, Rotate]);
        open();
        const events: Array<{ rotate: number; gesture?: boolean }> = [];
        lg!.LGel.on('lgRotateRight', (event: CustomEvent) =>
            events.push(event.detail),
        );
        const mid = { x: 400, y: 300 };
        touch('touchstart', fingers(mid, 0));
        expect(lg!.touchAction).toBe('pinch');
        // Under the lock: no turn (the wrapper is not even touched), and
        // no pinch either (the spread holds).
        touch('touchmove', fingers(mid, 8));
        expect(wrapper().style.transform).toBe('');
        expect(scaleOf(image())).toBeNull();
        // The lock re-bases: the photo leaves rest from here and catches
        // up the turn it left out, so it ends under the fingers' line.
        touch('touchmove', fingers(mid, 25));
        expect(parseRotate(wrapper().style.transform)!.angle).toBe(0);
        touch('touchmove', fingers(mid, 85));
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            85,
            6,
        );
        expect(wrapper().style.transitionProperty).toBe('none');
        // The spread held, so the scale stays at fit and the pan at the
        // centre (the fingers are on it).
        expect(scaleOf(image())).toBe(1);
        expect(panOf(wrap())).toEqual({ x: 0, y: 0 });
        jest.advanceTimersByTime(200);
        touch('touchend', []);
        expect(lg!.touchAction).toBeUndefined();
        // The release springs the rest of the way to 90 (jsdom lays
        // nothing out, so the quarter turn's refit reads as 1).
        jest.advanceTimersByTime(100);
        const running = parseRotate(wrapper().style.transform)!;
        expect(running.angle).toBeGreaterThan(60);
        expect(running.angle).toBeLessThan(90);
        expect(events).toEqual([]);
        jest.advanceTimersByTime(1500);
        expect(parseRotate(wrapper().style.transform)).toEqual({
            angle: 90,
            scaleX: 1,
            scaleY: 1,
        });
        expect(wrapper().style.transitionProperty).toBe('');
        expect(events).toEqual([{ rotate: 90, gesture: true }]);
        // The next press continues from the quarter the twist kept.
        document.getElementById('lg-rotate-right')!.click();
        jest.advanceTimersByTime(1500);
        expect(parseRotate(wrapper().style.transform)!.angle).toBe(180);
    });

    it('returns to rest when the twist lets go before a quarter, no event', () => {
        build([Zoom, Rotate]);
        open();
        const events: string[] = [];
        lg!.LGel.on('lgRotateRight', () => events.push('right'));
        lg!.LGel.on('lgRotateLeft', () => events.push('left'));
        const mid = { x: 400, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, -22));
        touch('touchmove', fingers(mid, -42));
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            -42,
            6,
        );
        jest.advanceTimersByTime(200);
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        // At rest the wrapper carries no transform at all.
        expect(wrapper().style.transform).toBe('');
        expect(events).toEqual([]);
    });

    it('keeps the image point between the fingers while turning off-centre', () => {
        build([Zoom, Rotate]);
        open();
        // Fingers 100 px right of the stage centre; a quarter turn
        // clockwise about them swings the centre to 100 px above them.
        const mid = { x: 500, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, 22));
        touch('touchmove', fingers(mid, 90));
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            90,
            6,
        );
        const pan = panOf(wrap())!;
        expect(pan.x).toBeCloseTo(100, 4);
        expect(pan.y).toBeCloseTo(-100, 4);
    });

    it('keeps the pan free while twisting zoomed: no wall pulls the photo off the fingers', () => {
        build([Zoom, Rotate]);
        open();
        // Fingers 300 px right of the stage centre: lock the pinch, double
        // the spread (scale 2), then a quarter turn.
        const mid = { x: 700, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, 0, 110));
        touch('touchmove', fingers(mid, 0, 220));
        expect(scaleOf(image())).toBeCloseTo(2, 3);
        touch('touchmove', fingers(mid, 22, 220));
        touch('touchmove', fingers(mid, 90, 220));
        // The centre, 600 px from the fingers at scale 2, swings to 600 px
        // above them: past the stage's bounds, and not walled.
        expect(panOf(wrap())!.x).toBeCloseTo(300, 2);
        expect(panOf(wrap())!.y).toBeCloseTo(-600, 2);
    });

    it('carries the walled pan into the free one when the twist locks', () => {
        build([Zoom, Rotate]);
        open();
        // Zoom to 2 about a point 300 px right of the centre: the focal
        // projection asks for a pan of -300, the wall allows 400 on x,
        // so it passes; then a twist locks and the pan must not move.
        const mid = { x: 700, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, 0, 110));
        touch('touchmove', fingers(mid, 0, 220));
        const walled = panOf(wrap())!;
        expect(walled.x).toBeCloseTo(-300, 2);
        touch('touchmove', fingers(mid, 22, 220));
        expect(parseRotate(wrapper().style.transform)!.angle).toBe(0);
        const atLock = panOf(wrap())!;
        expect(atLock.x).toBeCloseTo(walled.x, 2);
        expect(atLock.y).toBeCloseTo(walled.y, 2);
        // From the lock the centre swings about the fingers: with the
        // photo a quarter on (the catch-up included), the image centre,
        // 600 px left of them, sits 600 px above.
        touch('touchmove', fingers(mid, 90, 220));
        expect(panOf(wrap())!.x).toBeCloseTo(300, 2);
        expect(panOf(wrap())!.y).toBeCloseTo(-600, 2);
    });

    it('releases a drifting pinch with the photo still: no wobble from the drift', () => {
        build([Zoom, Rotate]);
        open();
        const mid = { x: 400, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, 6, 110));
        touch('touchmove', fingers(mid, 12, 160));
        touch('touchend', []);
        // Under the lock the wrapper is never touched: no transform, no
        // transition override, nothing to spring.
        expect(wrapper().style.transform).toBe('');
        expect(wrapper().style.transitionProperty).toBe('');
        jest.advanceTimersByTime(100);
        expect(wrapper().style.transform).toBe('');
    });

    it('keeps a shrink under fit free when a twist locks on it, and springs to fit on release', () => {
        build([Zoom, Rotate]);
        open();
        const closes = jest.spyOn(lg!, 'closeGalleryFrom');
        const mid = { x: 400, y: 300 };
        // Pinch down from fit with the close armed: the shrink is free.
        touch('touchstart', fingers(mid, 0, 100));
        touch('touchmove', fingers(mid, 0, 90));
        touch('touchmove', fingers(mid, 0, 54));
        expect(scaleOf(image())).toBeCloseTo(0.6, 3);
        // The twist locks: the close is disarmed, the band stays free,
        // the photo stays where the fingers hold it.
        touch('touchmove', fingers(mid, 22, 54));
        expect(scaleOf(image())).toBeCloseTo(0.6, 3);
        touch('touchmove', fingers(mid, 60, 54));
        expect(scaleOf(image())).toBeCloseTo(0.6, 3);
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            60,
            6,
        );
        jest.advanceTimersByTime(200);
        touch('touchend', []);
        expect(closes).not.toHaveBeenCalled();
        // The release springs back to fit and lands the quarter turn.
        jest.advanceTimersByTime(1500);
        expect(image().style.transform).toBe('');
        expect(parseRotate(wrapper().style.transform)!.angle).toBe(90);
        expect(lg!.lgOpened).toBe(true);
    });

    it('is a plain pinch without the rotate plugin', () => {
        build([Zoom]);
        open();
        const mid = { x: 400, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, 60));
        // No wrapper, no turn, and the twist alone starts no pinch.
        expect(document.querySelector('.lg-img-rotate')).toBeNull();
        expect(scaleOf(image())).toBeNull();
        // The spread locks the pinch (and re-bases), then doubles.
        touch('touchmove', fingers(mid, 60, 110));
        touch('touchmove', fingers(mid, 60, 220));
        expect(scaleOf(image())).toBeCloseTo(2, 3);
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        expect(lg!.touchAction).toBeUndefined();
    });

    it('disarms pinch-to-close once the twist locks', () => {
        build([Zoom, Rotate]);
        open();
        const closes = jest.spyOn(lg!, 'closeGalleryFrom');
        const mid = { x: 400, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, 30));
        // Squeezed under fit while turned: a turn, not a dismissal.
        touch('touchmove', fingers(mid, 60, 60));
        expect(scaleOf(image())).toBeLessThan(1);
        touch('touchend', []);
        expect(closes).not.toHaveBeenCalled();
        // The squeeze springs back to fit and the zoom styles strip.
        jest.advanceTimersByTime(1500);
        expect(image().style.transform).toBe('');
        expect(lg!.lgOpened).toBe(true);
    });

    it('springs back to the resting pose on a cancel', () => {
        build([Zoom, Rotate]);
        open();
        const events: string[] = [];
        lg!.LGel.on('lgRotateRight', () => events.push('right'));
        const mid = { x: 400, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, 22));
        touch('touchmove', fingers(mid, 60));
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            60,
            6,
        );
        touch('touchcancel', []);
        jest.advanceTimersByTime(1500);
        expect(wrapper().style.transform).toBe('');
        expect(events).toEqual([]);
    });

    it('turns through the seam of the finger line', () => {
        build([Zoom, Rotate]);
        open();
        const mid = { x: 400, y: 300 };
        // The line at 170° turns clockwise through 180°: -165° is 25° on.
        touch('touchstart', fingers(mid, 170));
        touch('touchmove', fingers(mid, -165));
        expect(parseRotate(wrapper().style.transform)!.angle).toBe(0);
        touch('touchmove', fingers(mid, -120));
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            70,
            6,
        );
        touch('touchmove', fingers(mid, -60));
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            130,
            6,
        );
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        expect(parseRotate(wrapper().style.transform)!.angle).toBe(90);
    });

    it('keeps counting past a full turn, and flips on the axes of the rest', () => {
        build([Zoom, Rotate]);
        open();
        const events: number[] = [];
        lg!.LGel.on('lgRotateRight', (event: CustomEvent) =>
            events.push(event.detail.rotate),
        );
        const mid = { x: 400, y: 300 };
        touch('touchstart', fingers(mid, 0));
        for (const angle of [22, 100, 200, 300, 370]) {
            touch('touchmove', fingers(mid, angle));
        }
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            370,
            6,
        );
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        expect(parseRotate(wrapper().style.transform)).toEqual({
            angle: 360,
            scaleX: 1,
            scaleY: 1,
        });
        expect(events).toEqual([360]);
        // A full turn is the rest orientation: a horizontal flip flips x.
        document.getElementById('lg-flip-hor')!.click();
        jest.advanceTimersByTime(1500);
        expect(parseRotate(wrapper().style.transform)).toEqual({
            angle: 360,
            scaleX: -1,
            scaleY: 1,
        });
    });

    it('lands the twist when a third finger lifts, and the pair left down turns no further', () => {
        build([Zoom, Rotate]);
        open();
        const mid = { x: 400, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, 22));
        touch('touchmove', fingers(mid, 60));
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            60,
            6,
        );
        // A third finger: the pinch reads two fingers only, so the twist
        // holds while three are down.
        touch('touchstart', [...fingers(mid, 60), { x: 100, y: 100 }]);
        touch('touchmove', [...fingers(mid, 80), { x: 100, y: 100 }]);
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            60,
            6,
        );
        // Its lift is the release (the core's pinch ends on any lift):
        // the turn snaps, and the pair still down is not a new gesture.
        touch('touchend', fingers(mid, 80));
        expect(lg!.touchAction).toBeUndefined();
        touch('touchmove', fingers(mid, 140));
        jest.advanceTimersByTime(1500);
        expect(parseRotate(wrapper().style.transform)!.angle).toBe(90);
        touch('touchend', []);
        jest.advanceTimersByTime(100);
        expect(parseRotate(wrapper().style.transform)!.angle).toBe(90);
    });

    it('takes over a button turn in flight and continues from its target', () => {
        build([Zoom, Rotate]);
        open();
        const events: number[] = [];
        lg!.LGel.on('lgRotateRight', (event: CustomEvent) =>
            events.push(event.detail.rotate),
        );
        document.getElementById('lg-rotate-right')!.click();
        jest.advanceTimersByTime(120);
        const running = parseRotate(wrapper().style.transform)!.angle;
        expect(running).toBeGreaterThan(0);
        expect(running).toBeLessThan(90);
        const mid = { x: 400, y: 300 };
        // The second finger takes the turn over where it is: no jump to
        // 90, and the press's event waits for the twist's own landing.
        touch('touchstart', fingers(mid, 0));
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            running,
            6,
        );
        expect(events).toEqual([]);
        touch('touchmove', fingers(mid, 22));
        touch('touchmove', fingers(mid, 120));
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            running + 120,
            6,
        );
        // Released at running + 120 (between 135 and 210): 180, one
        // quarter past the 90 the press had stored. Both events fire at
        // rest, the press's first.
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        expect(parseRotate(wrapper().style.transform)!.angle).toBe(180);
        expect(events).toEqual([90, 180]);
    });

    it('keeps a flip through the twist', () => {
        build([Zoom, Rotate]);
        open();
        document.getElementById('lg-flip-hor')!.click();
        jest.advanceTimersByTime(1500);
        expect(parseRotate(wrapper().style.transform)).toEqual({
            angle: 0,
            scaleX: -1,
            scaleY: 1,
        });
        const mid = { x: 400, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, 22));
        touch('touchmove', fingers(mid, 60));
        const live = parseRotate(wrapper().style.transform)!;
        expect(live.angle).toBeCloseTo(60, 6);
        expect(live.scaleX).toBe(-1);
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        expect(parseRotate(wrapper().style.transform)).toEqual({
            angle: 90,
            scaleX: -1,
            scaleY: 1,
        });
    });

    it('holds the fit of a quarter turn while twisting and refits on the release', () => {
        build([Zoom, Rotate]);
        open();
        // A stage the rotated 800 × 533 photo does not fit: 600/800 = 0.75.
        Object.defineProperty(wrapper(), 'clientWidth', { value: 800 });
        Object.defineProperty(wrapper(), 'clientHeight', { value: 600 });
        document.getElementById('lg-rotate-right')!.click();
        jest.advanceTimersByTime(1500);
        expect(parseRotate(wrapper().style.transform)).toEqual({
            angle: 90,
            scaleX: 0.75,
            scaleY: 0.75,
        });
        const mid = { x: 400, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, 22));
        touch('touchmove', fingers(mid, 60));
        const live = parseRotate(wrapper().style.transform)!;
        expect(live.angle).toBeCloseTo(150, 6);
        expect(live.scaleX).toBe(0.75);
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        // At 180 the photo fits as laid out: the refit springs with the turn.
        expect(parseRotate(wrapper().style.transform)).toEqual({
            angle: 180,
            scaleX: 1,
            scaleY: 1,
        });
        // Back at fit the zoom strips its styles: no pan left over.
        expect(wrap().style.transform).toBe('');
    });

    it('lands at once with motion reduced', () => {
        build([Zoom, Rotate], { motion: 'reduced' });
        open();
        const events: number[] = [];
        lg!.LGel.on('lgRotateRight', (event: CustomEvent) =>
            events.push(event.detail.rotate),
        );
        const mid = { x: 400, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, 22));
        touch('touchmove', fingers(mid, 60));
        expect(parseRotate(wrapper().style.transform)!.angle).toBeCloseTo(
            60,
            6,
        );
        touch('touchend', []);
        expect(parseRotate(wrapper().style.transform)).toEqual({
            angle: 90,
            scaleX: 1,
            scaleY: 1,
        });
        expect(wrapper().style.transitionProperty).toBe('');
        expect(events).toEqual([360 - 270]);
    });

    it('survives the gallery closing under the fingers', () => {
        build([Zoom, Rotate]);
        open();
        const mid = { x: 400, y: 300 };
        touch('touchstart', fingers(mid, 0));
        touch('touchmove', fingers(mid, 22));
        touch('touchmove', fingers(mid, 60));
        lg!.closeGallery();
        jest.advanceTimersByTime(100);
        expect(() => touch('touchend', [])).not.toThrow();
        jest.advanceTimersByTime(1500);
        expect(lg!.touchAction).toBeUndefined();
        expect(lg!.lgOpened).toBe(false);
    });
});
