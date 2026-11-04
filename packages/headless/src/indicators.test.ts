import { describe, expect, it } from 'vitest';

import {
    COUNTER_ROW_EM,
    FOLLOWER_MAX_STEP_MS,
    INDICATOR_RING,
    PAGER_DOT_PX,
    createFollower,
    getCounterRoll,
    getCounterRollTransform,
    getIndicatorPosition,
    getPagerWorm,
    getRingFrame,
    getRingParts,
    getThumbLeft,
    getWormParts,
    isIndicatorGlide,
    type IndicatorTravel,
} from './indicators';
import { MOTION_SPRINGS, getSpringSettleTime } from './motion';

const at = (
    from: number,
    to: number,
    travel: number,
    index = from,
    phase: IndicatorTravel['phase'] = 'drag',
): IndicatorTravel => ({ from, to, travel, index, phase });

describe('getIndicatorPosition', () => {
    it('sits between neighbours at the travel', () => {
        expect(getIndicatorPosition(at(2, 3, 0.25))).toBe(2.25);
        expect(getIndicatorPosition(at(2, 1, -0.4))).toBe(1.6);
    });

    it('clamps a rubber band past the pair', () => {
        expect(getIndicatorPosition(at(2, 3, 1.3))).toBe(3);
        expect(getIndicatorPosition(at(2, 1, -1.3))).toBe(1);
    });

    it('keeps reading the travel after the midpoint commit', () => {
        expect(getIndicatorPosition(at(2, 3, 0.7, 3))).toBe(2.7);
    });

    it('runs the whole way to a far slide that flies in as the neighbour', () => {
        expect(isIndicatorGlide(0, 5, 0.4)).toBe(true);
        expect(getIndicatorPosition(at(0, 5, 0.4))).toBe(2);
        expect(getIndicatorPosition(at(5, 1, -0.5, 1))).toBe(3);
    });

    it('jumps at the commit across a loop wrap', () => {
        expect(isIndicatorGlide(9, 0, 0.3)).toBe(false);
        expect(getIndicatorPosition(at(9, 0, 0.3, 9))).toBe(9);
        expect(getIndicatorPosition(at(9, 0, 0.6, 0))).toBe(0);
    });

    it('jumps at the commit under reduced motion', () => {
        expect(getIndicatorPosition(at(2, 3, 0.4), 'reduced')).toBe(2);
        expect(getIndicatorPosition(at(2, 3, 0.6, 3), 'reduced')).toBe(3);
    });

    it('rests on the index', () => {
        expect(getIndicatorPosition(at(4, 4, 0, 4, 'rest'))).toBe(4);
    });
});

describe('getCounterRoll', () => {
    it('shows the slide alone at rest', () => {
        expect(getCounterRoll(at(4, 4, 0, 4, 'rest'))).toEqual({
            numbers: [4],
            offset: 0,
        });
    });

    it('rolls up toward the next slide', () => {
        expect(getCounterRoll(at(2, 3, 0.25))).toEqual({
            numbers: [2, 3],
            offset: 0.25,
        });
    });

    it('rolls down toward the previous slide', () => {
        expect(getCounterRoll(at(2, 1, -0.25))).toEqual({
            numbers: [1, 2],
            offset: 0.75,
        });
    });

    it('rolls across a loop wrap too: the numbers are the real slides', () => {
        expect(getCounterRoll(at(9, 0, 0.5))).toEqual({
            numbers: [9, 0],
            offset: 0.5,
        });
    });

    it('never lifts past the pair', () => {
        expect(getCounterRoll(at(2, 3, 1.4)).offset).toBe(1);
        expect(getCounterRoll(at(2, 1, -1.4)).offset).toBe(0);
    });

    it('shows the committed index alone under reduced motion', () => {
        expect(getCounterRoll(at(2, 3, 0.4), 'reduced')).toEqual({
            numbers: [2],
            offset: 0,
        });
        expect(getCounterRoll(at(2, 3, 0.6, 3), 'reduced')).toEqual({
            numbers: [3],
            offset: 0,
        });
    });
});

describe('getPagerWorm', () => {
    const pitch = 22;

    it('is one dot at rest', () => {
        expect(getPagerWorm(2, pitch)).toEqual({ x: 44, stretch: 0 });
    });

    it('stretches toward the next dot over the first half', () => {
        expect(getPagerWorm(2.25, pitch)).toEqual({ x: 44, stretch: 11 });
        expect(getPagerWorm(2.5, pitch)).toEqual({ x: 44, stretch: 22 });
    });

    it('contracts onto the next dot over the second half', () => {
        expect(getPagerWorm(2.75, pitch)).toEqual({ x: 55, stretch: 11 });
        expect(getPagerWorm(3, pitch)).toEqual({ x: 66, stretch: 0 });
    });

    it('does the same backwards', () => {
        // From dot 3 toward dot 2: the capsule grows from dot 3 first.
        expect(getPagerWorm(2.75, pitch)).toEqual({ x: 55, stretch: 11 });
        expect(getPagerWorm(2.25, pitch)).toEqual({ x: 44, stretch: 11 });
    });
});

describe('getThumbLeft', () => {
    it('counts pitches from the left', () => {
        expect(getThumbLeft(2.5, 64, 6, 554)).toBe(175);
    });

    it('counts them from the right under rtl', () => {
        // Eight thumbs: 8 × 70 − 6 = 554 px; the first sits at the far right.
        expect(getThumbLeft(0, 64, 6, 554, 'rtl')).toBe(490);
        expect(getThumbLeft(7, 64, 6, 554, 'rtl')).toBe(0);
    });
});

describe('getRingFrame', () => {
    it('fits the thumb at rest', () => {
        expect(getRingFrame(140, 0, 64)).toEqual({
            left: 140,
            width: 64,
            stretch: 0,
        });
    });

    it('stretches with velocity, about its centre', () => {
        const frame = getRingFrame(140, 0.5, 64);
        expect(frame.stretch).toBe(11);
        expect(frame.left).toBe(134.5);
        expect(frame.width).toBe(75);
    });

    it('caps the stretch', () => {
        expect(getRingFrame(140, 4, 64).stretch).toBe(
            INDICATOR_RING.maxStretch,
        );
        expect(getRingFrame(140, -4, 64).stretch).toBe(
            INDICATOR_RING.maxStretch,
        );
    });
});

describe('createFollower', () => {
    it('settles on its target and reports rest', () => {
        const follower = createFollower(MOTION_SPRINGS.snap);
        follower.retarget(70);
        let settled = false;
        let frames = 0;
        while (!settled && frames < 200) {
            settled = follower.step(16);
            frames++;
        }
        expect(settled).toBe(true);
        expect(follower.state).toEqual({ position: 70, velocity: 0 });
        // The snap spring is within 1% at 237 ms; the follower's tighter
        // rest band (a twentieth of a pixel) reports rest a little later.
        expect(frames * 16).toBeLessThan(400);
    });

    it('keeps its velocity when retargeted mid-flight', () => {
        const follower = createFollower(MOTION_SPRINGS.snap);
        follower.retarget(70);
        follower.step(16);
        follower.step(16);
        const velocity = follower.state.velocity;
        expect(velocity).toBeGreaterThan(0);
        follower.retarget(140);
        expect(follower.state.velocity).toBe(velocity);
        expect(follower.target).toBe(140);
    });

    it('jumps to rest', () => {
        const follower = createFollower(MOTION_SPRINGS.snap, 10);
        follower.retarget(70);
        follower.step(16);
        follower.jump(140);
        expect(follower.state).toEqual({ position: 140, velocity: 0 });
        expect(follower.step(16)).toBe(true);
    });
});

describe('getRingParts', () => {
    it('places the caps at the frame edges and the rail between them', () => {
        expect(getRingParts(getRingFrame(140, 0, 64))).toEqual({
            lead: 'translate3d(140px, 0, 0)',
            body: 'translate3d(146px, 0, 0) scaleX(52)',
            trail: 'translate3d(198px, 0, 0)',
        });
    });

    it('widens about the thumb with the stretch', () => {
        const frame = getRingFrame(140, 0.5, 64);
        expect(getRingParts(frame)).toEqual({
            lead: 'translate3d(134.5px, 0, 0)',
            body: 'translate3d(140.5px, 0, 0) scaleX(63)',
            trail: 'translate3d(203.5px, 0, 0)',
        });
    });

    it('never scales the rail below zero on a thumb narrower than its caps', () => {
        expect(getRingParts(getRingFrame(0, 0, 8)).body).toBe(
            'translate3d(6px, 0, 0) scaleX(0)',
        );
        expect(INDICATOR_RING.capPx).toBe(6);
    });
});

describe('getWormParts', () => {
    it('is one dot at rest: the caps coincide, the body has no length', () => {
        expect(getWormParts(5, 0)).toEqual({
            lead: 'translate3d(5px, 0, 0)',
            body: 'translate3d(11px, 0, 0) scaleX(0)',
            trail: 'translate3d(5px, 0, 0)',
        });
        expect(PAGER_DOT_PX).toBe(12);
    });

    it('runs the body from the cap centre to the far cap', () => {
        expect(getWormParts(5, 22)).toEqual({
            lead: 'translate3d(5px, 0, 0)',
            body: 'translate3d(11px, 0, 0) scaleX(22)',
            trail: 'translate3d(27px, 0, 0)',
        });
    });
});

describe('getCounterRollTransform', () => {
    it('lifts the column by the offset in rows, next rolling up', () => {
        expect(getCounterRollTransform(0)).toBe('translate3d(0, 0em, 0)');
        expect(getCounterRollTransform(1)).toBe(
            `translate3d(0, -${COUNTER_ROW_EM}em, 0)`,
        );
        expect(getCounterRollTransform(0.4)).toBe('translate3d(0, -0.5em, 0)');
    });
});

describe('FOLLOWER_MAX_STEP_MS', () => {
    it('covers the snap spring, so one frame after a stall lands the ring', () => {
        expect(getSpringSettleTime(MOTION_SPRINGS.snap)).toBeLessThanOrEqual(
            FOLLOWER_MAX_STEP_MS,
        );
    });
});
