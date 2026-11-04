/**
 * v2 zoom wiring around the shared @lightgallery/headless math. The math
 * itself is canonically tested in packages/headless/src/zoom-math.test.ts,
 * and headless-ratchet.test.ts guards against local reimplementations —
 * these cover the v2-side adapters.
 */
import '@testing-library/jest-dom';

import lightGallery from '../src';
import { LightGallery } from '../src/lightgallery';
import { lgQuery } from '../src/lgQuery';
import Zoom from '../src/plugins/zoom/lg-zoom';

const clampPinchPan = Zoom.prototype.clampPinchPan as (
    this: unknown,
    pan: { x: number; y: number },
    scale: number,
) => { x: number; y: number };

const makeClampThis = (bottom: number, rotateTransform?: string) => ({
    core: {
        getSlideItem: () => ({
            find: () => ({
                first: () => ({
                    get: () => ({
                        offsetWidth: 800,
                        offsetHeight: 600,
                        getBoundingClientRect: () => ({
                            width: 800,
                            height: 600,
                        }),
                        closest: () =>
                            rotateTransform
                                ? { style: { transform: rotateTransform } }
                                : null,
                    }),
                }),
            }),
        }),
        mediaContainerPosition: { top: 0, bottom },
    },
    containerRect: { width: 1000, height: 800 },
    // Private helpers, borrowed off the prototype like the adapter.
    getImageBox: (Zoom.prototype as unknown as Record<string, unknown>)[
        'getImageBox'
    ],
    clampPanToStage: (Zoom.prototype as unknown as Record<string, unknown>)[
        'clampPanToStage'
    ],
    getVisualImageSize: Zoom.prototype.getVisualImageSize,
});
const clampThis = makeClampThis(0);

const actualSizeScale = Zoom.prototype.getActualSizeScale as (
    this: unknown,
    naturalWidth: number,
    width: number,
) => number;

describe('pinch pan clamp adapter', () => {
    it('measures the layout size and clamps via the shared bounds', () => {
        // 800x600 at x2 in a 1000x800 stage → bounds ±300 x, ±200 y.
        expect(clampPinchPan.call(clampThis, { x: 500, y: -500 }, 2)).toEqual({
            x: 300,
            y: -200,
        });
        expect(clampPinchPan.call(clampThis, { x: 100, y: 50 }, 2)).toEqual({
            x: 100,
            y: 50,
        });
        expect(clampPinchPan.call(clampThis, { x: 50, y: 40 }, 1)).toEqual({
            x: 0,
            y: 0,
        });
    });

    it('extends the pan-up floor by the vacated components strip', () => {
        // Same geometry with a 120px strip below the content box: the
        // pan-up floor sits 120px earlier — the image's bottom edge
        // stops flush with the SCREEN bottom (content bottom + strip)
        // instead of exposing the vacated strip; the downward bound is
        // unchanged.
        const stageThis = makeClampThis(120);
        expect(clampPinchPan.call(stageThis, { x: 0, y: -500 }, 2)).toEqual({
            x: 0,
            y: -80,
        });
        expect(clampPinchPan.call(stageThis, { x: 0, y: 500 }, 2)).toEqual({
            x: 0,
            y: 200,
        });
    });

    it('clamps against the rotated visual box at quarter turns', () => {
        // Same 800x600 layout, quarter-turned with a folded 0.5 fit
        // scale: visually 300x400. At x4 that is 1200x1600 in the
        // 1000x800 stage → bounds ±100 x, ±400 y — the unrotated math
        // would have allowed ±1100 x and clipped y at ±800.
        const rotatedThis = makeClampThis(
            0,
            'rotate(90deg) scale3d(0.5, 0.5, 1)',
        );
        expect(clampPinchPan.call(rotatedThis, { x: 500, y: -500 }, 4)).toEqual(
            {
                x: 100,
                y: -400,
            },
        );
    });
});

describe('actual-size scale adapter', () => {
    it('delegates the shared math and keeps the 2.x upscale floor', () => {
        expect(actualSizeScale.call(null, 1600, 800)).toBe(2);
        expect(actualSizeScale.call(null, 1600, 0)).toBe(2);
        // Documented deviation: rendered above natural never dips below 1.
        expect(actualSizeScale.call(null, 400, 800)).toBe(1);
    });
});

describe('getCurrentImageActualSizeScale fallbacks', () => {
    const getScale = Zoom.prototype.getCurrentImageActualSizeScale as (
        this: unknown,
    ) => number;

    const makeScaleThis = (overrides: {
        currentImageSize?: { width: number; height: number };
        actualSizeMode?: boolean;
        containerRect?: { width: number; height: number };
    }) => ({
        core: {
            index: 0,
            currentImageSize: overrides.currentImageSize,
            getSlideItem: () => ({
                find: () => ({
                    first: () => ({
                        get: () => ({
                            offsetWidth: overrides.actualSizeMode
                                ? 1600 // post-swap layout IS natural px
                                : 800,
                            naturalWidth: 1600,
                            naturalHeight: 1067,
                        }),
                    }),
                }),
            }),
            outer: {
                hasClass: (name: string) =>
                    name === 'lg-actual-size' && !!overrides.actualSizeMode,
            },
        },
        containerRect: overrides.containerRect ?? null,
        setZoomEssentials(): void {
            (this as { containerRect: unknown }).containerRect =
                overrides.containerRect;
        },
        getNaturalWidth: () => 1600,
        getActualSizeScale: (natural: number, width: number) => natural / width,
    });

    it('prefers the tracked fitted size in every mode', () => {
        expect(
            getScale.call(
                makeScaleThis({
                    currentImageSize: { width: 925, height: 617 },
                    actualSizeMode: true,
                }),
            ),
        ).toBeCloseTo(1600 / 925, 4);
    });

    it('reads the layout width before the natural-px swap', () => {
        expect(getScale.call(makeScaleThis({}))).toBe(2);
    });

    it('recomputes the contain-fit when the swap replaced the layout', () => {
        // zoomFromOrigin:false / dynamic / no lg-size: currentImageSize
        // was never set, and offsetWidth now reads naturalWidth — the
        // old fallback returned scale 1 and a tap fully un-zoomed.
        const scale = getScale.call(
            makeScaleThis({
                actualSizeMode: true,
                containerRect: { width: 1280, height: 720 },
            }),
        );
        // Height-constrained contain-fit: scale = naturalH / stageH.
        expect(scale).toBeCloseTo(1067 / 720, 4);
        expect(scale).not.toBe(1);
    });
});

describe('close while zoomed', () => {
    const closeGallery = Zoom.prototype.closeGallery as (this: unknown) => void;

    const makeCloseThis = (imageReset: boolean) => {
        const calls: string[] = [];
        return {
            calls,
            imageReset,
            core: { index: 3 },
            resetImageTranslate(index: number): void {
                calls.push(`resetImageTranslate:${index}`);
            },
            resetZoom(): void {
                calls.push('resetZoom');
            },
        };
    };

    it('clears the actual-size natural-px swap before the style strip', () => {
        // Without this, resetZoom's removeAttr leaves the image at its
        // natural width (reset-transition max-width:none) and the
        // zoom-from-origin close shrinks toward the wrong rect.
        const ctx = makeCloseThis(true);
        closeGallery.call(ctx);
        expect(ctx.calls).toEqual(['resetImageTranslate:3', 'resetZoom']);
    });

    it('skips the swap cleanup when no actual-size swap happened', () => {
        const ctx = makeCloseThis(false);
        closeGallery.call(ctx);
        expect(ctx.calls).toEqual(['resetZoom']);
    });
});

describe('zoom reposition clamp', () => {
    // A repositioning zoom has to land inside the SAME bounds the
    // release settle and every pinch use. The plugin's own window is
    // wider on an axis the image barely overflows, so a zoom aimed near
    // an edge parked the image where the next tap yanked it back from:
    // a wide, short image zoomed near its bottom edge jumped up on the
    // following tap. The clamped target is what the springs aim at.
    const zoomImage = Zoom.prototype.zoomImage as (
        this: unknown,
        scale: number,
        scaleDiff: number,
        reposition: boolean,
        resetToMax: boolean,
    ) => void;

    const makeThis = () => {
        const targets: {
            x: number;
            y: number;
            scale: number;
            swap: boolean;
        }[] = [];
        const clampCalls: { pan: { x: number; y: number }; scale: number }[] =
            [];
        return {
            targets,
            clampCalls,
            containerRect: { width: 620, height: 277, left: 0, top: 0 },
            scrollTop: 0,
            scale: 1,
            left: 0,
            top: 0,
            pageX: 310,
            pageY: 430,
            positionChanged: false,
            clampPinchPan(pan: { x: number; y: number }, scale: number) {
                clampCalls.push({ pan, scale });
                return { x: 4, y: 7 };
            },
            zoomTo(
                target: { x: number; y: number; scale: number },
                swap: boolean,
            ) {
                targets.push({ ...target, swap });
            },
        };
    };

    it('lands a repositioning zoom on the shared clamp', () => {
        const ctx = makeThis();
        zoomImage.call(ctx, 1.45, 0.45, true, false);
        expect(ctx.clampCalls).toHaveLength(1);
        expect(ctx.clampCalls[0]!.scale).toBe(1.45);
        expect(ctx.targets).toEqual([{ x: 4, y: 7, scale: 1.45, swap: false }]);
    });

    it('leaves a non-repositioning zoom unclamped', () => {
        const ctx = makeThis();
        zoomImage.call(ctx, 1.45, 0.45, false, true);
        expect(ctx.clampCalls).toHaveLength(0);
        expect(ctx.targets[0]).toMatchObject({ scale: 1.45, swap: true });
    });
});

describe('zoom toggles on springs', () => {
    let lg: LightGallery | undefined;
    let spies: jest.SpyInstance[];
    const descriptors: PropertyDescriptor[] = [];

    const build = (settings: Record<string, unknown> = {}): LightGallery => {
        document.body.innerHTML = `<div id="lightGallery">${[0, 1, 2]
            .map(
                (i) =>
                    `<a href="img-${i}.jpg" data-lg-size="1600-1067"><img src="thumb-${i}.jpg" alt="Photo ${i}" /></a>`,
            )
            .join('')}</div>`;
        lg = lightGallery(
            document.getElementById('lightGallery') as HTMLElement,
            {
                plugins: [Zoom],
                zoomFromOrigin: false,
                speed: 400,
                backdropDuration: 300,
                resetScrollPosition: false,
                showZoomInOutIcons: true,
                ...settings,
            },
        );
        return lg;
    };
    const outer = (): HTMLElement => document.querySelector('.lg-outer')!;
    const image = (): HTMLElement =>
        document.querySelector('.lg-item.lg-current .lg-image')!;
    const wrap = (): HTMLElement =>
        document.querySelector('.lg-item.lg-current .lg-img-wrap')!;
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
        // jsdom never loads the photo: the load event stands in for it
        // (slideItemLoad), and the zoom styles follow enableZoomAfter.
        loadPhoto();
        jest.advanceTimersByTime(1200);
    };
    const loadPhoto = () => {
        const photo = document.querySelector(
            '.lg-item.lg-current .lg-object',
        ) as HTMLElement;
        photo.dataset.loaded = '1';
        photo.dispatchEvent(new Event('load'));
    };
    const doubleClick = (clientX = 500, clientY = 300) => {
        image().dispatchEvent(
            new MouseEvent('dblclick', { bubbles: true, clientX, clientY }),
        );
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
            // The stage is 800 × 600, the fitted photo 800 × 533 (the
            // item's 1600 × 1067 at half size: actual size is scale 2).
            jest
                .spyOn(Element.prototype, 'getBoundingClientRect')
                .mockImplementation(function (this: Element) {
                    // The photo's box (the dummy's too) follows its
                    // inline scale, as a transformed rect does in a
                    // browser; a real image that has not loaded has none.
                    const isImage = this.classList.contains('lg-image');
                    const photo =
                        this.classList.contains('lg-dummy-img') ||
                        (isImage && !!(this as HTMLElement).dataset.loaded);
                    const scale = photo
                        ? Number(
                              /scale3d\(([\d.]+)/.exec(
                                  (this as HTMLElement).style.transform,
                              )?.[1] ?? 1,
                          )
                        : 0;
                    const box = scale
                        ? {
                              left: 400 - 400 * scale,
                              top: 300 - 266.5 * scale,
                              width: 800 * scale,
                              height: 533 * scale,
                          }
                        : isImage
                        ? { left: 0, top: 0, width: 0, height: 0 }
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
        (['offsetWidth', 'offsetHeight'] as const).forEach((name, i) => {
            descriptors[i] = Object.getOwnPropertyDescriptor(
                HTMLElement.prototype,
                name,
            )!;
            Object.defineProperty(HTMLImageElement.prototype, name, {
                configurable: true,
                get(this: HTMLImageElement) {
                    // No layout before the load.
                    if (
                        this.classList.contains('lg-image') &&
                        !this.dataset.loaded
                    ) {
                        return 0;
                    }
                    return name === 'offsetWidth' ? 800 : 533;
                },
            });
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

    it('zooms to actual size on glide from the tap, the natural-px swap at rest', () => {
        build();
        open();
        doubleClick(500, 300);
        // The toggle's state lands at once; the first frame is fit.
        expect(outer().classList.contains('lg-zoomed')).toBe(true);
        expect(scaleOf(image())).toBe(1);
        expect(panOf(wrap())).toEqual({ x: 0, y: 0 });
        jest.advanceTimersByTime(100);
        const mid = scaleOf(image())!;
        expect(mid).toBeGreaterThan(1.1);
        expect(mid).toBeLessThan(1.9);
        // Anchored at the tap, 100 px right of the stage centre: the
        // pan heads to -100 so that point stays under the pointer.
        const midPan = panOf(wrap())!;
        expect(midPan.x).toBeLessThan(-10);
        expect(midPan.x).toBeGreaterThan(-90);
        expect(midPan.y).toBe(0);
        expect(outer().classList.contains('lg-actual-size')).toBe(false);
        jest.advanceTimersByTime(900);
        expect(scaleOf(image())).toBe(2);
        expect(panOf(wrap())).toEqual({ x: -100, y: 0 });
        // At rest the image swaps to its natural pixels.
        expect(outer().classList.contains('lg-actual-size')).toBe(true);
        expect(image().style.width).toBe('1600px');
    });

    it('continues from the pose and velocity when a second double-click interrupts', () => {
        build();
        open();
        doubleClick(500, 300);
        jest.advanceTimersByTime(120);
        const running = scaleOf(image())!;
        const runningPan = panOf(wrap())!;
        expect(running).toBeGreaterThan(1);
        expect(running).toBeLessThan(2);
        doubleClick(500, 300);
        // Back to fit, from where the image is: no restart, no jump.
        expect(outer().classList.contains('lg-zoomed')).toBe(false);
        expect(scaleOf(image())).toBeCloseTo(running, 6);
        expect(panOf(wrap())!.x).toBeCloseTo(runningPan.x, 6);
        jest.advanceTimersByTime(16);
        // The carried velocity keeps it growing for a moment first.
        expect(scaleOf(image())).toBeGreaterThan(running);
        jest.advanceTimersByTime(1500);
        // At rest the zoom styles are stripped: fit is the stylesheet's.
        expect(image().style.transform).toBe('');
        expect(wrap().style.transform).toBe('');
        expect(outer().classList.contains('lg-actual-size')).toBe(false);
    });

    it('steps the zoom buttons on the same spring, a press mid-flight continuing', () => {
        build();
        open();
        (document.querySelector('.lg-zoom-in') as HTMLElement).click();
        expect(outer().classList.contains('lg-zoomed')).toBe(true);
        expect(scaleOf(image())).toBe(1);
        jest.advanceTimersByTime(100);
        const running = scaleOf(image())!;
        expect(running).toBeGreaterThan(1.1);
        expect(running).toBeLessThan(1.9);
        // Centred: the buttons zoom about the stage centre.
        expect(panOf(wrap())).toEqual({ x: 0, y: 0 });
        (document.querySelector('.lg-zoom-out') as HTMLElement).click();
        expect(outer().classList.contains('lg-zoomed')).toBe(false);
        expect(scaleOf(image())).toBeCloseTo(running, 6);
        // A centred zoom moves the scale alone: it rests on the scale
        // band, not the pixel band, so the last frames glide instead
        // of jumping from 1.3 to 1.
        const scales: number[] = [];
        for (let i = 0; i < 90; i++) {
            jest.advanceTimersByTime(16);
            const scale = scaleOf(image());
            if (scale !== null) {
                scales.push(scale);
            }
        }
        expect(scales.some((s) => s > 1.05 && s < 1.15)).toBe(true);
        expect(scales.some((s) => s > 1.005 && s < 1.03)).toBe(true);
        const steps = scales.slice(1).map((s, i) => Math.abs(s - scales[i]!));
        expect(Math.max(...steps.slice(-20))).toBeLessThan(0.01);
        expect(image().style.transform).toBe('');
    });

    it('holds a toggle under a press and lets a click finish it', () => {
        build();
        open();
        doubleClick(400, 300);
        jest.advanceTimersByTime(100);
        const held = scaleOf(image())!;
        expect(held).toBeGreaterThan(1.1);
        // A mousedown on the zoomed photo stops the spring where it is.
        image().dispatchEvent(
            new MouseEvent('mousedown', {
                bubbles: true,
                clientX: 400,
                clientY: 300,
            }),
        );
        jest.advanceTimersByTime(100);
        expect(scaleOf(image())).toBeCloseTo(held, 6);
        // No drag: the click lets the toggle finish toward its target.
        window.dispatchEvent(
            new MouseEvent('mouseup', { clientX: 400, clientY: 300 }),
        );
        jest.advanceTimersByTime(16);
        expect(scaleOf(image())).toBeGreaterThan(held);
        jest.advanceTimersByTime(1200);
        expect(scaleOf(image())).toBe(2);
        expect(outer().classList.contains('lg-actual-size')).toBe(true);
    });

    it('ends a toggle when the slide changes, stripping the slide it ran on', () => {
        build();
        open();
        doubleClick(400, 300);
        jest.advanceTimersByTime(100);
        const zooming = image();
        expect(scaleOf(zooming)).toBeGreaterThan(1.1);
        lg!.slide(1, false, false);
        jest.advanceTimersByTime(1000);
        expect(zooming.style.transform).toBe('');
        expect(outer().classList.contains('lg-zoomed')).toBe(false);
        jest.advanceTimersByTime(1000);
        expect(zooming.style.transform).toBe('');
    });

    // jsdom has no Touch: a plain event carrying a touches array is what
    // the plugin reads (touches[0].pageX, touches.length).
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

    it('zooms back to fit when the second tap lifts, a slide under the tap slop allowed', () => {
        build();
        open();
        doubleClick(400, 300);
        jest.advanceTimersByTime(1500);
        expect(scaleOf(image())).toBe(2);
        // Tap one: a pan session that never moves.
        touch('touchstart', [{ x: 400, y: 300 }]);
        touch('touchend', []);
        jest.advanceTimersByTime(120);
        // Tap two, within the double-tap window: nothing toggles while
        // it is down (it may still turn into a pan); an 8 px slide is
        // still a tap, and the lift toggles to fit.
        touch('touchstart', [{ x: 400, y: 300 }]);
        expect(outer().classList.contains('lg-zoomed')).toBe(true);
        touch('touchmove', [{ x: 408, y: 300 }]);
        jest.advanceTimersByTime(40);
        touch('touchend', []);
        expect(outer().classList.contains('lg-zoomed')).toBe(false);
        expect(lg!.touchAction).toBeUndefined();
        jest.advanceTimersByTime(60);
        const mid = scaleOf(image())!;
        expect(mid).toBeLessThan(2);
        expect(mid).toBeGreaterThan(1);
        jest.advanceTimersByTime(1500);
        expect(image().style.transform).toBe('');
        expect(wrap().style.transform).toBe('');
    });

    it('pans instead of toggling when a tap is followed by a pan', () => {
        build();
        open();
        doubleClick(500, 300);
        jest.advanceTimersByTime(1500);
        expect(scaleOf(image())).toBe(2);
        expect(panOf(wrap())).toEqual({ x: -100, y: 0 });
        // A tap (one that stops a glide, say), then a finger landing on
        // the same spot 120 ms later that pans: a pan, not a double tap.
        touch('touchstart', [{ x: 400, y: 300 }]);
        touch('touchend', []);
        jest.advanceTimersByTime(120);
        touch('touchstart', [{ x: 400, y: 300 }]);
        jest.advanceTimersByTime(16);
        touch('touchmove', [{ x: 440, y: 300 }]);
        // 40 px past the start, re-based by the 15 px slop.
        expect(panOf(wrap())).toEqual({ x: -75, y: 0 });
        jest.advanceTimersByTime(16);
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        expect(scaleOf(image())).toBe(2);
        expect(outer().classList.contains('lg-zoomed')).toBe(true);
    });

    it('never doubles a touch that panned, a press, or a tap far away', () => {
        build();
        open();
        doubleClick(400, 300);
        jest.advanceTimersByTime(1500);
        expect(scaleOf(image())).toBe(2);
        // A pan, then a tap 120 ms after it lifts: the pan was no tap.
        touch('touchstart', [{ x: 400, y: 300 }]);
        jest.advanceTimersByTime(16);
        touch('touchmove', [{ x: 440, y: 300 }]);
        touch('touchend', []);
        jest.advanceTimersByTime(120);
        touch('touchstart', [{ x: 440, y: 300 }]);
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        expect(scaleOf(image())).toBe(2);
        // A tap, then a tap 100 px away: two taps, not a double tap.
        touch('touchstart', [{ x: 300, y: 300 }]);
        touch('touchend', []);
        jest.advanceTimersByTime(120);
        touch('touchstart', [{ x: 400, y: 300 }]);
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        expect(scaleOf(image())).toBe(2);
        // A tap, then a touch that stays down past the window: a press.
        touch('touchstart', [{ x: 400, y: 300 }]);
        touch('touchend', []);
        jest.advanceTimersByTime(120);
        touch('touchstart', [{ x: 400, y: 300 }]);
        jest.advanceTimersByTime(400);
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        expect(scaleOf(image())).toBe(2);
    });

    it('starts a pan from where the photo is once the slop is crossed', () => {
        build();
        open();
        doubleClick(500, 300);
        jest.advanceTimersByTime(1500);
        expect(panOf(wrap())).toEqual({ x: -100, y: 0 });
        touch('touchstart', [{ x: 400, y: 300 }]);
        jest.advanceTimersByTime(16);
        // Under the slop nothing moves.
        touch('touchmove', [{ x: 410, y: 300 }]);
        expect(panOf(wrap())).toEqual({ x: -100, y: 0 });
        jest.advanceTimersByTime(16);
        // 30 px past the start: the origin re-bases by the 15 px slop,
        // so the photo moves 15, not 30.
        touch('touchmove', [{ x: 430, y: 300 }]);
        expect(panOf(wrap())).toEqual({ x: -85, y: 0 });
        jest.advanceTimersByTime(16);
        touch('touchmove', [{ x: 450, y: 300 }]);
        expect(panOf(wrap())).toEqual({ x: -65, y: 0 });
        jest.advanceTimersByTime(16);
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        // The release settles inside the bounds (±400 at scale 2).
        expect(panOf(wrap())!.x).toBeGreaterThan(-100);
        expect(scaleOf(image())).toBe(2);
    });

    it('finishes a caught toggle at the release of the drag that took its pan', () => {
        build();
        open();
        doubleClick(500, 300);
        jest.advanceTimersByTime(100);
        const held = scaleOf(image())!;
        expect(held).toBeGreaterThan(1);
        expect(held).toBeLessThan(2);
        const heldLeft = panOf(wrap())!.x;
        touch('touchstart', [{ x: 400, y: 300 }]);
        jest.advanceTimersByTime(16);
        // 40 px past the start: the drag locks, re-based by the slop.
        touch('touchmove', [{ x: 440, y: 300 }]);
        expect(panOf(wrap())!.x).toBeCloseTo(heldLeft + 25, 4);
        // Held still before the lift: no momentum.
        jest.advanceTimersByTime(200);
        touch('touchend', []);
        jest.advanceTimersByTime(2000);
        // The scale finishes to the toggle's target, the pan carried
        // along (the image point under the stage centre kept) and
        // clamped at that scale (±400 at scale 2).
        expect(scaleOf(image())).toBe(2);
        expect(panOf(wrap())!.x).toBeCloseTo(
            Math.max(-400, Math.min(400, ((heldLeft + 25) * 2) / held)),
            2,
        );
        expect(outer().classList.contains('lg-zoomed')).toBe(true);
    });

    it('lets two fingers that never pinch finish a caught toggle', () => {
        build();
        open();
        doubleClick(400, 300);
        jest.advanceTimersByTime(100);
        const held = scaleOf(image())!;
        expect(held).toBeGreaterThan(1);
        expect(held).toBeLessThan(2);
        touch('touchstart', [
            { x: 350, y: 300 },
            { x: 450, y: 300 },
        ]);
        expect(lg!.touchAction).toBe('pinch');
        touch('touchend', []);
        expect(lg!.touchAction).toBeUndefined();
        jest.advanceTimersByTime(2000);
        expect(scaleOf(image())).toBe(2);
        expect(outer().classList.contains('lg-zoomed')).toBe(true);
    });

    it('meets the edge wall live while pinching past the stage bounds', () => {
        build();
        open();
        // A 400 × 300 photo in a 400 × 300 stage at the origin.
        const content = document.querySelector('.lg-content') as HTMLElement;
        jest.spyOn(content, 'getBoundingClientRect').mockReturnValue({
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            right: 400,
            bottom: 300,
            width: 400,
            height: 300,
            toJSON: () => ({}),
        } as DOMRect);
        Object.defineProperty(image(), 'offsetWidth', { value: 400 });
        Object.defineProperty(image(), 'offsetHeight', { value: 300 });
        // Lock at a 110 spread about a midpoint 250 px below the stage
        // centre (and 50 left of it), then out to 200: the focal
        // projection would put the image 204 px up, past the 123 px
        // bound at that scale.
        touch('touchstart', [
            { x: 100, y: 400 },
            { x: 200, y: 400 },
        ]);
        touch('touchmove', [
            { x: 95, y: 400 },
            { x: 205, y: 400 },
        ]);
        touch('touchmove', [
            { x: 50, y: 400 },
            { x: 250, y: 400 },
        ]);
        const ratio = 200 / 110;
        expect(scaleOf(image())).toBeCloseTo(ratio, 3);
        const bound = (300 * ratio - 300) / 2;
        const free = 250 * (1 - ratio);
        const live = panOf(wrap())!;
        expect(live.y).toBeGreaterThan(free + 1);
        expect(live.y).toBeLessThan(-bound - 1);
        // The scale is written to four decimals: a hair off.
        expect(live.x).toBeCloseTo(-50 * (1 - ratio), 1);
        // The release settles the rest, onto the bound.
        jest.advanceTimersByTime(200);
        touch('touchend', []);
        jest.advanceTimersByTime(2000);
        expect(panOf(wrap())!.y).toBeCloseTo(-bound, 2);
        expect(panOf(wrap())!.x).toBeCloseTo(-50 * (1 - ratio), 2);
    });

    it('treats a cancelled pan or pinch as a release without momentum', () => {
        build();
        open();
        doubleClick(400, 300);
        jest.advanceTimersByTime(1500);
        expect(scaleOf(image())).toBe(2);
        // A pan the system takes mid-drag: the photo settles where the
        // finger left it, nothing stays armed, the next pan works.
        touch('touchstart', [{ x: 400, y: 300 }]);
        jest.advanceTimersByTime(16);
        touch('touchmove', [{ x: 440, y: 300 }]);
        expect(lg!.touchAction).toBe('zoomSwipe');
        touch('touchcancel', []);
        expect(lg!.touchAction).toBeUndefined();
        expect(outer().classList.contains('lg-zoom-dragging')).toBe(false);
        jest.advanceTimersByTime(1500);
        expect(scaleOf(image())).toBe(2);
        const settled = panOf(wrap())!.x;
        touch('touchstart', [{ x: 400, y: 300 }]);
        jest.advanceTimersByTime(16);
        touch('touchmove', [{ x: 360, y: 300 }]);
        expect(panOf(wrap())!.x).toBeCloseTo(settled - 25, 4);
        jest.advanceTimersByTime(200);
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        // A pinch the system takes mid-gesture: it ends where it is,
        // without momentum and never as a close; nothing stays armed.
        touch('touchstart', [
            { x: 350, y: 300 },
            { x: 450, y: 300 },
        ]);
        touch('touchmove', [
            { x: 345, y: 300 },
            { x: 455, y: 300 },
        ]);
        touch('touchmove', [
            { x: 370, y: 300 },
            { x: 430, y: 300 },
        ]);
        expect(lg!.touchAction).toBe('pinch');
        touch('touchcancel', []);
        expect(lg!.touchAction).toBeUndefined();
        jest.advanceTimersByTime(2000);
        expect(document.querySelector('.lg-container.lg-show')).not.toBeNull();
        expect(outer().classList.contains('lg-zoom-dragging')).toBe(false);
        const scale = scaleOf(image())!;
        expect(scale).toBeGreaterThanOrEqual(1);
        expect(outer().classList.contains('lg-zoomed')).toBe(scale > 1);
    });

    it('keeps a pinch made during a flight on the slide it lands on', () => {
        build();
        open();
        lg!.slide(1, false, false);
        // Past the midpoint the flight has committed to slide 1 and is
        // still landing on it.
        for (let t = 0; t < 1200 && lg!.index !== 1; t += 16) {
            jest.advanceTimersByTime(16);
        }
        expect(lg!.index).toBe(1);
        // The pinch, on the slide the flight is landing on: the lock
        // at a 110 spread, then out to 200.
        touch('touchstart', [
            { x: 350, y: 300 },
            { x: 450, y: 300 },
        ]);
        touch('touchmove', [
            { x: 345, y: 300 },
            { x: 455, y: 300 },
        ]);
        touch('touchmove', [
            { x: 300, y: 300 },
            { x: 500, y: 300 },
        ]);
        touch('touchend', []);
        jest.advanceTimersByTime(2000);
        // The landing keeps it: the plugin's state and the slide agree,
        // and only the slide left behind is stripped.
        expect(lg!.index).toBe(1);
        expect(outer().classList.contains('lg-zoomed')).toBe(true);
        expect(scaleOf(image())).toBeGreaterThan(1);
        expect(
            lg!.getSlideItem(0).find('.lg-image').first().get().style.transform,
        ).toBe('');
        // A double tap takes it back to fit, as any zoom.
        doubleClick(400, 300);
        jest.advanceTimersByTime(1500);
        expect(image().style.transform).toBe('');
        expect(outer().classList.contains('lg-zoomed')).toBe(false);
    });

    it('ignores a pinch with a finger off the stage, leaving nothing armed', () => {
        build();
        open();
        const event = new Event('touchstart', {
            bubbles: true,
            cancelable: true,
        });
        const onToolbar = document.querySelector('.lg-toolbar')!;
        Object.defineProperty(event, 'touches', {
            value: [
                {
                    pageX: 30,
                    pageY: 20,
                    clientX: 30,
                    clientY: 20,
                    target: onToolbar,
                },
                {
                    pageX: 400,
                    pageY: 300,
                    clientX: 400,
                    clientY: 300,
                    target: image(),
                },
            ],
        });
        image().dispatchEvent(event);
        expect(lg!.touchAction).toBeUndefined();
        expect(outer().classList.contains('lg-zoom-dragging')).toBe(false);
        // Both on the photo: the pinch arms as before.
        touch('touchstart', [
            { x: 350, y: 300 },
            { x: 450, y: 300 },
        ]);
        expect(lg!.touchAction).toBe('pinch');
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
    });

    it('starts a pinch from the scale shown once the spread crosses the slop', () => {
        build();
        open();
        const spread = (d: number) => [
            { x: 400 - d / 2, y: 300 },
            { x: 400 + d / 2, y: 300 },
        ];
        touch('touchstart', spread(100));
        expect(lg!.touchAction).toBe('pinch');
        jest.advanceTimersByTime(16);
        // Under the slop nothing happens.
        touch('touchmove', spread(104));
        expect(image().style.transform).toBe('');
        jest.advanceTimersByTime(16);
        // 10 px of spread: the pinch locks and re-bases, so the scale is
        // still 1 here, not 1.1.
        touch('touchmove', spread(110));
        expect(scaleOf(image())).toBe(1);
        jest.advanceTimersByTime(16);
        // From the re-based spread the ratio runs continuously.
        touch('touchmove', spread(121));
        expect(scaleOf(image())).toBeCloseTo(1.1, 4);
        jest.advanceTimersByTime(16);
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        expect(outer().classList.contains('lg-zoomed')).toBe(true);
        expect(scaleOf(image())).toBeCloseTo(1.1, 4);
    });

    it('closes from the pinched pose, the slide taking the scale over', () => {
        build();
        open();
        const spread = (d: number) => [
            { x: 400 - d / 2, y: 300 },
            { x: 400 + d / 2, y: 300 },
        ];
        touch('touchstart', spread(200));
        jest.advanceTimersByTime(16);
        // Past the slop: the pinch locks and re-bases at 190 px.
        touch('touchmove', spread(190));
        jest.advanceTimersByTime(16);
        touch('touchmove', spread(152));
        expect(scaleOf(image())).toBeCloseTo(0.8, 4);
        jest.advanceTimersByTime(16);
        touch('touchend', []);
        // Pinch-to-close: the close flight starts at once from the pinched
        // pose, written on the slide, while the zoom's own styles are gone
        // in the same task. Nothing snaps back to fit first.
        expect(outer().classList.contains('lg-closing')).toBe(true);
        const slide = outer().querySelector('.lg-current') as HTMLElement;
        expect(slide.style.transform).toContain('scale3d(0.8, 0.8, 1)');
        expect(image().style.transform).toBe('');
        expect(wrap().style.transform).toBe('');
        expect(outer().classList.contains('lg-zoomed')).toBe(false);
        jest.advanceTimersByTime(100);
        // No thumbnail here: the throw, along the midpoint's travel,
        // shrinking on from the pinched scale.
        const flying = /scale3d\(([\d.]+)/.exec(slide.style.transform)?.[1];
        expect(Number(flying)).toBeLessThan(0.8);
        expect(Number(flying)).toBeGreaterThan(0.6);
        jest.advanceTimersByTime(1500);
        expect(outer().classList.contains('lg-closing')).toBe(false);
    });

    it('pinches once the first slide has landed, before its photo loads', () => {
        build({ zoomFromOrigin: true });
        (document.querySelector('#lightGallery a') as HTMLElement).click();
        const slide = () =>
            document.querySelector('.lg-item.lg-current') as HTMLElement;
        const spread = (d: number, cx = 600) => [
            { x: cx - d / 2, y: 300 },
            { x: cx + d / 2, y: 300 },
        ];
        const touchSlide = (
            type: 'touchstart' | 'touchend',
            points: Array<{ x: number; y: number }>,
        ) => {
            const event = new Event(type, {
                bubbles: true,
                cancelable: true,
            });
            Object.defineProperty(event, 'touches', {
                value: points.map((p) => ({
                    pageX: p.x,
                    pageY: p.y,
                    clientX: p.x,
                    clientY: p.y,
                })),
            });
            slide().dispatchEvent(event);
        };
        // In the air: the photo is not in the slide yet, two fingers do
        // nothing.
        jest.advanceTimersByTime(50);
        expect(image()).toBeNull();
        touchSlide('touchstart', spread(100));
        expect(lg!.touchAction).toBeUndefined();
        touchSlide('touchend', []);
        // The flight lands and the photo is appended, unloaded: the
        // dummy stands in and the pinch is live at once.
        for (let t = 0; t < 1500 && !image(); t++) {
            jest.advanceTimersByTime(1);
        }
        expect(image()).not.toBeNull();
        expect(image().offsetWidth).toBe(0);
        const dummy = document.querySelector('.lg-dummy-img') as HTMLElement;
        expect(dummy).not.toBeNull();
        touch('touchstart', spread(100));
        expect(lg!.touchAction).toBe('pinch');
        jest.advanceTimersByTime(16);
        touch('touchmove', spread(110));
        jest.advanceTimersByTime(16);
        touch('touchmove', spread(165));
        expect(scaleOf(image())).toBeCloseTo(1.5, 4);
        expect(scaleOf(dummy)).toBeCloseTo(1.5, 4);
        jest.advanceTimersByTime(16);
        touch('touchend', []);
        jest.advanceTimersByTime(1500);
        // Anchored 200 px right of the centre: the release clamps the pan
        // against the dummy's fitted box (±200 at 1.5), not the unloaded
        // image's empty one, so the focal point stays put.
        expect(scaleOf(image())).toBeCloseTo(1.5, 4);
        expect(panOf(wrap())!.x).toBeCloseTo(-100, 0);
        // The load changes nothing the user sees.
        loadPhoto();
        jest.advanceTimersByTime(1500);
        expect(scaleOf(image())).toBeCloseTo(1.5, 4);
        expect(panOf(wrap())!.x).toBeCloseTo(-100, 0);
    });

    it('carries a toggle through a relayout, to its scale from the centre', () => {
        build();
        open();
        doubleClick(500, 300);
        jest.advanceTimersByTime(1500);
        expect(scaleOf(image())).toBe(2);
        doubleClick(500, 300);
        jest.advanceTimersByTime(120);
        const running = scaleOf(image())!;
        expect(running).toBeLessThan(2);
        expect(running).toBeGreaterThan(1);
        // A resize mid-toggle: the plugin resets its pan for the new
        // layout and the toggle goes on to fit instead of stopping where
        // it was.
        window.dispatchEvent(new Event('resize'));
        jest.advanceTimersByTime(16);
        expect(panOf(wrap())).toEqual({ x: 0, y: 0 });
        expect(scaleOf(image())).toBeLessThan(running);
        jest.advanceTimersByTime(1500);
        expect(image().style.transform).toBe('');
        expect(outer().classList.contains('lg-zoomed')).toBe(false);
    });

    it('writes the target at once with motion reduced', () => {
        build({ motion: 'reduced' });
        open();
        doubleClick(500, 300);
        expect(scaleOf(image())).toBe(2);
        expect(panOf(wrap())).toEqual({ x: -100, y: 0 });
        jest.advanceTimersByTime(60);
        expect(outer().classList.contains('lg-actual-size')).toBe(true);
        doubleClick(500, 300);
        expect(image().style.transform).toBe('');
        expect(outer().classList.contains('lg-zoomed')).toBe(false);
    });
});
