import { describe, expect, it } from 'vitest';

import { applyZoom, initialZoomSlice } from './plugin-slices';
import {
    clampPan,
    clampScale,
    getActualSizeScale,
    getPanBounds,
    clampPanToStage,
    getPinchPan,
    getPinchScale,
    getPointZoomPan,
    getPointerDistance,
    shouldCloseOnPinch,
    rubberBandPanToStage,
} from './zoom-math';
import { getRubberBand } from './gestures';
import {
    clampThumbTranslate,
    getActiveThumbTranslate,
    getThumbTotalWidth,
} from './thumb-math';

describe('pan bounds', () => {
    it('allows no pan at scale 1 when the image fits', () => {
        expect(getPanBounds(800, 600, 1000, 800, 1)).toEqual({
            maxX: 0,
            maxY: 0,
        });
    });

    it('grows with scale and clamps the pan', () => {
        const bounds = getPanBounds(800, 600, 1000, 800, 2);
        expect(bounds).toEqual({ maxX: 300, maxY: 200 });
        expect(clampPan({ x: 500, y: -500 }, bounds)).toEqual({
            x: 300,
            y: -200,
        });
        expect(clampPan({ x: 100, y: 50 }, bounds)).toEqual({ x: 100, y: 50 });
    });
});

describe('scale math', () => {
    it('computes the actual-size scale with the 2.x fallback', () => {
        expect(getActualSizeScale(1600, 800)).toBe(2);
        expect(getActualSizeScale(1200, 800)).toBe(1.5);
        expect(getActualSizeScale(1600, 0)).toBe(2);
    });

    it('clamps scale to [1, max] unless infinite', () => {
        expect(clampScale(0.5, 3, false)).toBe(1);
        expect(clampScale(5, 3, false)).toBe(3);
        expect(clampScale(5, 3, true)).toBe(5);
    });

    it('keeps the anchor point stationary while zooming', () => {
        // Zoom 1 → 2 anchored at (100, 50): the pan moves so the anchored
        // image point stays under the cursor.
        expect(
            getPointZoomPan({ x: 100, y: 50 }, { x: 0, y: 0 }, 1, 2),
        ).toEqual({ x: -100, y: -50 });
        // Zooming back to 1 returns to center.
        expect(
            getPointZoomPan({ x: 100, y: 50 }, { x: -100, y: -50 }, 2, 1),
        ).toEqual({ x: 0, y: 0 });
    });

    it('extends the pan-up floor by the vacated components strip', () => {
        const bounds = { maxX: 300, maxY: 200 };
        // No strip: plain symmetric clamp.
        expect(clampPanToStage({ x: 500, y: -500 }, bounds, 0)).toEqual({
            x: 300,
            y: -200,
        });
        // 120px strip: pan-up stops 120px earlier (image bottom flush
        // with the SCREEN bottom); downward bound unchanged.
        expect(clampPanToStage({ x: 0, y: -500 }, bounds, 120)).toEqual({
            x: 0,
            y: -80,
        });
        expect(clampPanToStage({ x: 0, y: 500 }, bounds, 120)).toEqual({
            x: 0,
            y: 200,
        });
        // Inversion guard: strip taller than the pannable range pins at
        // the downward bound instead of producing an inverted range.
        expect(
            clampPanToStage({ x: 0, y: -500 }, { maxX: 0, maxY: 40 }, 120),
        ).toEqual({ x: 0, y: 40 });
    });

    it('keeps the image point between the fingers as the midpoint travels', () => {
        const startMid = { x: 100, y: 50 };
        const startPan = { x: 0, y: 0 };
        // Midpoint-only travel (no scale change): pan follows 1:1.
        expect(
            getPinchPan({ x: 140, y: 30 }, startMid, startPan, 1, 1),
        ).toEqual({ x: 40, y: -20 });
        // Scale-only change (midpoint still): equals the focal projection.
        expect(getPinchPan(startMid, startMid, startPan, 1, 2)).toEqual(
            getPointZoomPan(startMid, startPan, 1, 2),
        );
        // Combined: projection plus the travel.
        const projected = getPointZoomPan(startMid, startPan, 1, 2);
        expect(
            getPinchPan({ x: 130, y: 50 }, startMid, startPan, 1, 2),
        ).toEqual({ x: projected.x + 30, y: projected.y });
        // Invariant pinned with a non-trivial start state (zoomed,
        // panned, negative result): the image point that sat between
        // the fingers at start, p = (startMid − startPan)/s₀ = (10,30),
        // must satisfy pan + s·p = currentMid → pan = (−10, 0).
        expect(
            getPinchPan(
                { x: 20, y: 90 },
                { x: 50, y: 40 },
                { x: 30, y: -20 },
                2,
                3,
            ),
        ).toEqual({ x: -10, y: 0 });
    });

    it('scales pinch by distance ratio', () => {
        expect(getPointerDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
        expect(getPinchScale(100, 200, 1, 3, false)).toBe(2);
        expect(getPinchScale(0, 200, 1.5, 3, false)).toBe(1.5);
    });

    it('meets the edge wall past both boundaries, not a clamp', () => {
        // Beyond actual size: raw 5 at cap 3 is 2 past it; the wall's
        // limit above is half the cap.
        expect(getPinchScale(100, 500, 1, 3, false)).toBeCloseTo(
            3 + getRubberBand(2, 1.5),
            10,
        );
        expect(getPinchScale(100, 500, 1, 3, false)).toBeGreaterThan(3);
        // Never the limit, however far the fingers spread.
        expect(getPinchScale(100, 100000, 1, 3, false)).toBeLessThan(4.5);
        // infiniteZoom disables the upper boundary entirely.
        expect(getPinchScale(100, 500, 1, 3, true)).toBe(5);
        // Below fit (close disarmed): raw 0.1 is 0.9 under fit; the
        // wall's limit below is half the fit scale.
        expect(getPinchScale(100, 10, 1, 3, false)).toBeCloseTo(
            1 + getRubberBand(-0.9, 0.5),
            10,
        );
        expect(getPinchScale(100, 1, 1, 3, false)).toBeGreaterThan(0.5);
        // A small squeeze answers at once: the wall's slope at fit is
        // its stiffness, not a fraction of it.
        expect(getPinchScale(100, 99, 1, 3, false)).toBeCloseTo(
            1 - 0.01 * 0.55,
            3,
        );
        // Armed pinch-to-close squeezes freely below fit.
        expect(getPinchScale(100, 10, 1, 3, false, true)).toBeCloseTo(0.1, 10);
        // The wall stands only past the boundaries: in range untouched.
        expect(getPinchScale(100, 150, 1, 3, false)).toBe(1.5);
    });

    it('closes on a pinch released below fit unless the gesture went over', () => {
        const base = {
            scale: 0.8,
            maxGestureScale: 1,
            pinchToClose: true,
            closable: true,
        };
        expect(shouldCloseOnPinch(base)).toBe(true);
        // Over-then-under is a zoom correction, not a dismissal.
        expect(shouldCloseOnPinch({ ...base, maxGestureScale: 1.4 })).toBe(
            false,
        );
        // Released at/above fit never closes.
        expect(shouldCloseOnPinch({ ...base, scale: 1 })).toBe(false);
        // Setting off, or an un-closable gallery, disarms it.
        expect(shouldCloseOnPinch({ ...base, pinchToClose: false })).toBe(
            false,
        );
        expect(shouldCloseOnPinch({ ...base, closable: false })).toBe(false);
        // A twist past the rotate lock is a turn, never a dismissal.
        expect(shouldCloseOnPinch({ ...base, twisted: true })).toBe(false);
    });
});

describe('zoom slice', () => {
    it('commits zoom and recenters at scale 1', () => {
        const zoomed = applyZoom(
            initialZoomSlice,
            2,
            { x: 10, y: 5 },
            3,
            false,
        );
        expect(zoomed).toEqual({
            scale: 2,
            pan: { x: 10, y: 5 },
            zoomed: true,
        });
        expect(applyZoom(zoomed, 0.8, { x: 10, y: 5 }, 3, false)).toEqual(
            initialZoomSlice,
        );
    });
});

describe('thumb math', () => {
    it('computes total width', () => {
        expect(getThumbTotalWidth(10, 100, 5)).toBe(1050);
    });

    it('clamps the strip translate', () => {
        expect(clampThumbTranslate(-50, 1050, 500)).toBe(0);
        expect(clampThumbTranslate(2000, 1050, 500)).toBe(550);
        // Strip wider than content: stays at 0.
        expect(clampThumbTranslate(100, 300, 500)).toBe(0);
    });

    it('centers the active thumb at the pager position (2.x math)', () => {
        // index 5, thumb 100+5, strip 500, total 1050, middle position 200
        // translate = 105*5 - 1 - 200 = 324
        expect(getActiveThumbTranslate(5, 100, 5, 500, 1050, 'middle')).toBe(
            324,
        );
        expect(getActiveThumbTranslate(0, 100, 5, 500, 1050, 'middle')).toBe(0);
        expect(getActiveThumbTranslate(9, 100, 5, 500, 1050, 'left')).toBe(550);
    });
});

describe('rubberBandPanToStage', () => {
    const bounds = { maxX: 100, maxY: 50 };

    it('passes inside the bounds and meets the wall outside', () => {
        expect(
            rubberBandPanToStage({ x: 40, y: -20 }, bounds, 0, 800, 600),
        ).toEqual({
            x: 40,
            y: -20,
        });
        const out = rubberBandPanToStage(
            { x: 160, y: -90 },
            bounds,
            0,
            800,
            600,
        );
        expect(out.x).toBeCloseTo(100 + getRubberBand(60, 800), 9);
        expect(out.y).toBeCloseTo(-50 + getRubberBand(-40, 600), 9);
        // A huge pull never leaves the stage.
        const far = rubberBandPanToStage(
            { x: 1e6, y: -1e6 },
            bounds,
            0,
            800,
            600,
        );
        expect(far.x).toBeLessThan(100 + 800);
        expect(far.y).toBeGreaterThan(-50 - 600);
    });

    it('keeps the stage-bottom floor of clampPanToStage', () => {
        const clamped = clampPanToStage({ x: 0, y: -500 }, bounds, 30);
        const banded = rubberBandPanToStage(
            { x: 0, y: -500 },
            bounds,
            30,
            800,
            600,
        );
        // Same floor (-50 + 30 = -20): the band starts where the clamp stops.
        expect(clamped.y).toBe(-20);
        expect(banded.y).toBeCloseTo(-20 + getRubberBand(-480, 600), 9);
    });
});
