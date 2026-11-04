import { describe, expect, it } from 'vitest';

import {
    getEdgeFrictionedDelta,
    getRubberBand,
    getHorizontalDragTransforms,
    getSwipeAxis,
    getCaughtReleaseVerdict,
    getSwipeReleaseVerdict,
    getVerticalDragEffects,
    removePointer,
    resolveSwipeTarget,
    shouldCloseOnVerticalDrag,
    upsertPointer,
    getCloseDragEffects,
    completesDoubleTap,
    isDoubleTap,
    tapHasMoved,
} from './gestures';

describe('getSwipeAxis', () => {
    it('commits to an axis only past the 10px threshold', () => {
        expect(getSwipeAxis(10, 5, undefined)).toBeUndefined();
        expect(getSwipeAxis(11, 5, undefined)).toBe('horizontal');
        expect(getSwipeAxis(-20, 5, undefined)).toBe('horizontal');
        expect(getSwipeAxis(5, 11, undefined)).toBe('vertical');
    });

    it('is sticky once committed', () => {
        expect(getSwipeAxis(0, 100, 'horizontal')).toBe('horizontal');
        expect(getSwipeAxis(100, 0, 'vertical')).toBe('vertical');
    });
});

describe('getEdgeFrictionedDelta', () => {
    it('rubber-bands only when dragging into a missing neighbor', () => {
        // Dragging right (toward prev) with no prev slide: 0.35 friction.
        expect(getEdgeFrictionedDelta(100, false, true)).toBe(35);
        // Dragging left (toward next) with no next slide.
        expect(getEdgeFrictionedDelta(-100, true, false)).toBe(-35);
        // A neighbor in the drag direction keeps 1:1 travel.
        expect(getEdgeFrictionedDelta(100, true, false)).toBe(100);
        expect(getEdgeFrictionedDelta(-100, false, true)).toBe(-100);
    });
});

describe('getHorizontalDragTransforms', () => {
    it('moves the current slide by the delta and neighbors with a gutter', () => {
        const transforms = getHorizontalDragTransforms(-100, 1000);
        // gutter = 150 - 10 = 140
        expect(transforms.current).toBe('translate3d(-100px, 0px, 0px)');
        expect(transforms.prev).toBe('translate3d(-1240px, 0px, 0px)');
        expect(transforms.next).toBe('translate3d(1040px, 0px, 0px)');
    });

    it('shrinks the gutter as the drag grows', () => {
        const near = getHorizontalDragTransforms(-10, 1000);
        const far = getHorizontalDragTransforms(-500, 1000);
        // gutter: 149 vs 100
        expect(near.next).toBe('translate3d(1139px, 0px, 0px)');
        expect(far.next).toBe('translate3d(600px, 0px, 0px)');
    });
});

describe('getVerticalDragEffects', () => {
    it('fades the backdrop and shrinks the slide with the drag', () => {
        const effects = getVerticalDragEffects(200, 1000, 800);
        expect(effects.backdropOpacity).toBeCloseTo(0.75);
        expect(effects.transform).toBe(
            'translate3d(0px, 200px, 0px) scale3d(0.9, 0.9, 1)',
        );
        expect(effects.hideUi).toBe(true);
    });

    it('keeps the UI until the close threshold', () => {
        expect(getVerticalDragEffects(80, 1000, 800).hideUi).toBe(false);
        expect(getVerticalDragEffects(-150, 1000, 800).hideUi).toBe(true);
    });
});

describe('getSwipeReleaseVerdict', () => {
    const threshold = 50;

    it('navigates past the distance threshold (negative delta = next)', () => {
        expect(
            getSwipeReleaseVerdict({ deltaX: -60, velocityX: -0.1, threshold }),
        ).toBe('next');
        expect(
            getSwipeReleaseVerdict({ deltaX: 60, velocityX: 0.1, threshold }),
        ).toBe('prev');
    });

    it('snaps back below the threshold at slow speed', () => {
        expect(
            getSwipeReleaseVerdict({ deltaX: -40, velocityX: -0.1, threshold }),
        ).toBe('stay');
    });

    it('honors quick flicks below the distance threshold', () => {
        // Windowed release velocity past the gate (default 0.5 px/ms)
        expect(
            getSwipeReleaseVerdict({ deltaX: -40, velocityX: -0.8, threshold }),
        ).toBe('next');
        // ...but never for tiny travels (taps)
        expect(
            getSwipeReleaseVerdict({ deltaX: -10, velocityX: -2, threshold }),
        ).toBe('stay');
    });

    it('ignores a flick whose velocity opposes the drag (cancel)', () => {
        expect(
            getSwipeReleaseVerdict({ deltaX: -40, velocityX: 0.9, threshold }),
        ).toBe('stay');
    });

    it('navigates when momentum projects past the midpoint', () => {
        // High threshold, sub-flick velocity: only the projection rule
        // can pass. 260px at 0.3 px/ms projects ~320 > 400/2.
        const input = {
            deltaX: -260,
            velocityX: -0.3,
            threshold: 400,
            viewportWidth: 400,
        };
        expect(getSwipeReleaseVerdict(input)).toBe('next');
        expect(
            getSwipeReleaseVerdict({ ...input, viewportWidth: undefined }),
        ).toBe('stay');
    });

    it('honors the flickVelocity setting', () => {
        const input = { deltaX: -40, velocityX: -0.4, threshold };
        expect(getSwipeReleaseVerdict(input)).toBe('stay');
        expect(getSwipeReleaseVerdict({ ...input, flickVelocity: 0.3 })).toBe(
            'next',
        );
    });
});

describe('shouldCloseOnVerticalDrag', () => {
    const settings = { closable: true, swipeToClose: true };
    const vh = 800; // close ratio 0.4 -> 320px projected travel

    it('closes when the projected travel passes the ratio', () => {
        expect(shouldCloseOnVerticalDrag(350, 0, vh, settings)).toBe(true);
        expect(shouldCloseOnVerticalDrag(-350, 0, vh, settings)).toBe(true);
        // A slow 150px drag no longer closes (used to at the fixed 100px).
        expect(shouldCloseOnVerticalDrag(150, 0, vh, settings)).toBe(false);
    });

    it('closes on a small fast flick via momentum projection', () => {
        // 60px travelled, 1.5 px/ms: projects ~358px > 320.
        expect(shouldCloseOnVerticalDrag(60, 1.5, vh, settings)).toBe(true);
        expect(shouldCloseOnVerticalDrag(-60, -1.5, vh, settings)).toBe(true);
    });

    it('never closes on a grazed tap — velocity cannot replace travel', () => {
        // 32px graze at 2 px/ms projects ~430px, but the finger barely
        // moved; a close needs real travel before momentum counts.
        expect(shouldCloseOnVerticalDrag(32, 2, vh, settings)).toBe(false);
        expect(shouldCloseOnVerticalDrag(-32, -2, vh, settings)).toBe(false);
        // The same instant with the floor travelled closes.
        expect(shouldCloseOnVerticalDrag(40, 2, vh, settings)).toBe(true);
        expect(shouldCloseOnVerticalDrag(-40, -2, vh, settings)).toBe(true);
    });

    it('never closes when the release moves back toward rest', () => {
        // Far past the ratio, but momentum points home.
        expect(shouldCloseOnVerticalDrag(350, -2, vh, settings)).toBe(false);
    });

    it('never closes when disabled', () => {
        expect(
            shouldCloseOnVerticalDrag(400, 0, vh, {
                ...settings,
                closable: false,
            }),
        ).toBe(false);
        expect(
            shouldCloseOnVerticalDrag(400, 0, vh, {
                ...settings,
                swipeToClose: false,
            }),
        ).toBe(false);
    });
});

describe('resolveSwipeTarget', () => {
    it('steps within bounds', () => {
        expect(resolveSwipeTarget('next', 1, 5, false)).toBe(2);
        expect(resolveSwipeTarget('prev', 1, 5, false)).toBe(0);
        expect(resolveSwipeTarget('stay', 1, 5, true)).toBeNull();
    });

    it('wraps at the ends only with loop and 3+ slides (2.x touch rule)', () => {
        expect(resolveSwipeTarget('next', 4, 5, true)).toBe(0);
        expect(resolveSwipeTarget('prev', 0, 5, true)).toBe(4);
        expect(resolveSwipeTarget('next', 4, 5, false)).toBeNull();
        expect(resolveSwipeTarget('next', 1, 2, true)).toBeNull();
        expect(resolveSwipeTarget('prev', 0, 2, true)).toBeNull();
    });
});

describe('pointer bookkeeping', () => {
    it('upserts and removes pointer records immutably', () => {
        const a = { id: 1, startX: 0, startY: 0, x: 0, y: 0 };
        const one = upsertPointer([], a);
        const two = upsertPointer(one, {
            id: 2,
            startX: 5,
            startY: 5,
            x: 5,
            y: 5,
        });
        expect(two).toHaveLength(2);
        expect(one).toHaveLength(1);

        const moved = upsertPointer(two, { ...a, x: 10 });
        expect(moved).toHaveLength(2);
        expect(moved[0]!.x).toBe(10);
        expect(two[0]!.x).toBe(0);

        expect(removePointer(moved, 1).map((p) => p.id)).toEqual([2]);
    });
});

describe('direction-aware gestures (rtl)', () => {
    it('mirrors the release verdict in rtl', () => {
        const input = { deltaX: -120, velocityX: -1, threshold: 50 };
        expect(getSwipeReleaseVerdict(input)).toBe('next');
        expect(getSwipeReleaseVerdict({ ...input, direction: 'rtl' })).toBe(
            'prev',
        );
        expect(
            getSwipeReleaseVerdict({
                ...input,
                deltaX: 120,
                velocityX: 1,
                direction: 'rtl',
            }),
        ).toBe('next');
        // The stay verdict is direction-neutral.
        expect(
            getSwipeReleaseVerdict({
                deltaX: 10,
                velocityX: 0,
                threshold: 50,
                direction: 'rtl',
            }),
        ).toBe('stay');
    });

    it('rubber-bands against the mirrored neighbor in rtl', () => {
        // LTR: positive delta resists when there is no prev.
        expect(getEdgeFrictionedDelta(100, false, true)).toBe(35);
        // RTL: positive delta heads toward next instead.
        expect(getEdgeFrictionedDelta(100, false, true, 'rtl')).toBe(100);
        expect(getEdgeFrictionedDelta(100, true, false, 'rtl')).toBe(35);
        expect(getEdgeFrictionedDelta(-100, false, true, 'rtl')).toBe(-35);
    });

    it('swaps the neighbor transforms in rtl', () => {
        const ltr = getHorizontalDragTransforms(40, 1000);
        const rtl = getHorizontalDragTransforms(40, 1000, 'rtl');
        expect(rtl.current).toBe(ltr.current);
        expect(rtl.prev).toBe(ltr.next);
        expect(rtl.next).toBe(ltr.prev);
    });
});

describe('getRubberBand', () => {
    it('answers a small pull sooner and refuses a long one', () => {
        // The plan's numbers on a 390 px phone.
        expect(Math.round(getRubberBand(20, 390))).toBe(11);
        expect(Math.round(getRubberBand(600, 390))).toBe(179);
        // Against the linear 0.35 band: 7 and 210.
        expect(getRubberBand(20, 390)).toBeGreaterThan(20 * 0.35);
        expect(getRubberBand(600, 390)).toBeLessThan(600 * 0.35);
    });

    it('never reaches the limit and keeps the sign', () => {
        expect(getRubberBand(1e9, 390)).toBeLessThan(390);
        expect(getRubberBand(-1e9, 390)).toBeGreaterThan(-390);
        expect(getRubberBand(-20, 390)).toBeCloseTo(-getRubberBand(20, 390), 9);
        expect(getRubberBand(0, 390)).toBe(0);
        expect(getRubberBand(50, 0)).toBe(0);
    });

    it('is monotonic and starts at the stiffness slope', () => {
        let last = 0;
        for (let x = 1; x <= 2000; x += 7) {
            const y = getRubberBand(x, 390);
            expect(y).toBeGreaterThan(last);
            expect(y).toBeLessThan(x);
            last = y;
        }
        // The first pixel moves by the stiffness (0.55): sooner than the
        // old 0.35, and the slope only falls from there.
        expect(getRubberBand(0.001, 390) / 0.001).toBeCloseTo(0.55, 2);
    });

    it('drives the slide edges once a width is given', () => {
        expect(
            getEdgeFrictionedDelta(100, false, true, 'ltr', 390),
        ).toBeCloseTo(getRubberBand(100, 390), 9);
        expect(
            getEdgeFrictionedDelta(-100, true, false, 'ltr', 390),
        ).toBeCloseTo(getRubberBand(-100, 390), 9);
        expect(getEdgeFrictionedDelta(100, true, false, 'ltr', 390)).toBe(100);
        // RTL mirrors which edge is the wall.
        expect(
            getEdgeFrictionedDelta(100, true, false, 'rtl', 390),
        ).toBeCloseTo(getRubberBand(100, 390), 9);
        // Without a width the legacy linear band remains.
        expect(getEdgeFrictionedDelta(100, false, true)).toBe(35);
    });
});

describe('getCloseDragEffects', () => {
    it('follows the finger on both axes and shrinks with the distance', () => {
        const e = getCloseDragEffects(60, 80, 400, 800);
        expect(e.x).toBe(60);
        expect(e.y).toBe(80);
        // distance 100: scale 1 − 100/800, backdrop 1 − 100/800
        expect(e.scale).toBeCloseTo(0.875, 9);
        expect(e.backdropOpacity).toBeCloseTo(0.875, 9);
        expect(e.transform).toBe(
            'translate3d(60px, 80px, 0px) scale3d(0.875, 0.875, 1)',
        );
        expect(e.hideUi).toBe(false);
        expect(getCloseDragEffects(0, 200, 400, 800).hideUi).toBe(true);
    });

    it('matches the vertical-only effects when x is zero', () => {
        const a = getCloseDragEffects(0, 150, 400, 800);
        const b = getVerticalDragEffects(150, 400, 800);
        expect(a.transform).toBe(b.transform);
        expect(a.backdropOpacity).toBe(b.backdropOpacity);
        expect(a.hideUi).toBe(b.hideUi);
    });
});

describe('getCaughtReleaseVerdict', () => {
    const release = (
        heading: 'to' | 'from',
        projectedTravel: number,
        swipe: 'next' | 'prev' | 'stay',
        direction: 'next' | 'prev' = 'next',
    ) =>
        getCaughtReleaseVerdict({ heading, projectedTravel, swipe, direction });

    it('lands past the midpoint and goes back short of it, by momentum', () => {
        expect(release('to', 0.6, 'stay')).toBe('land');
        expect(release('to', 0.4, 'stay')).toBe('back');
        expect(release('from', 0.1, 'stay')).toBe('back');
        expect(release('from', 0.7, 'stay')).toBe('land');
    });

    it('counts a swipe one slide on from where the flight was heading', () => {
        // Heading for the far slide: on goes beyond it, back goes back.
        expect(release('to', 1.2, 'next')).toBe('beyond');
        expect(release('to', 0.2, 'next')).toBe('beyond');
        expect(release('to', 0.9, 'prev')).toBe('back');
        // Sent back (or snapping back): back goes behind the slide it
        // left, on lands on the far slide.
        expect(release('from', -0.3, 'prev')).toBe('behind');
        expect(release('from', 0.6, 'prev')).toBe('behind');
        expect(release('from', 0.3, 'next')).toBe('land');
    });

    it('reads the direction of a flight going backwards', () => {
        expect(release('to', 1.3, 'prev', 'prev')).toBe('beyond');
        expect(release('to', 0.9, 'next', 'prev')).toBe('back');
        expect(release('from', 0.2, 'next', 'prev')).toBe('behind');
    });
});

describe('double tap', () => {
    const tap = (
        over: Partial<Parameters<typeof completesDoubleTap>[0]> = {},
    ) => ({
        x: 100,
        y: 100,
        t: 1000,
        moved: false,
        lifted: true,
        ...over,
    });

    it('may double a lifted, unmoved tap landed on within the window and the radius', () => {
        expect(isDoubleTap(tap(), { x: 110, y: 95, t: 1250 })).toBe(true);
        expect(isDoubleTap(tap(), { x: 100, y: 100, t: 1300 })).toBe(true);
    });

    it('refuses a touch that moved, is still down, or is too old or too far', () => {
        expect(
            isDoubleTap(tap({ moved: true }), { x: 100, y: 100, t: 1100 }),
        ).toBe(false);
        expect(
            isDoubleTap(tap({ lifted: false }), { x: 100, y: 100, t: 1100 }),
        ).toBe(false);
        expect(isDoubleTap(tap(), { x: 100, y: 100, t: 1301 })).toBe(false);
        expect(isDoubleTap(tap(), { x: 140, y: 100, t: 1100 })).toBe(false);
        expect(isDoubleTap(undefined, { x: 100, y: 100, t: 1100 })).toBe(false);
    });

    it('completes at the second touch lifting still and soon, never after a pan or a press', () => {
        expect(completesDoubleTap(tap({ lifted: false }), 1080)).toBe(true);
        expect(
            completesDoubleTap(tap({ lifted: false, moved: true }), 1080),
        ).toBe(false);
        expect(completesDoubleTap(tap({ lifted: false }), 1301)).toBe(false);
    });

    it('reads a travel past the tap slop as a move', () => {
        expect(tapHasMoved({ x: 100, y: 100 }, 110, 110)).toBe(false);
        expect(tapHasMoved({ x: 100, y: 100 }, 116, 100)).toBe(true);
    });
});
