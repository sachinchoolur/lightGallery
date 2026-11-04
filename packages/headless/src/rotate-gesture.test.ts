import { describe, expect, it } from 'vitest';

import {
    ROTATE_FLICK_DECELERATION,
    ROTATE_FLICK_MAX_DEGREES,
    ROTATE_LOCK_DEGREES,
    getPointerAngle,
    getRotateSnap,
    getTwistDelta,
    getTwoFingerPan,
    moveTwist,
    startTwist,
    unwrapAngle,
} from './rotate-gesture';
import { getPinchPan } from './zoom-math';
import { project } from './spring';

describe('pointer angle', () => {
    it('reads clockwise on screen, degrees', () => {
        expect(getPointerAngle({ x: 0, y: 0 }, { x: 10, y: 0 })).toBe(0);
        expect(getPointerAngle({ x: 0, y: 0 }, { x: 0, y: 10 })).toBe(90);
        expect(getPointerAngle({ x: 0, y: 0 }, { x: -10, y: 0 })).toBe(180);
        expect(getPointerAngle({ x: 0, y: 0 }, { x: 0, y: -10 })).toBe(-90);
    });

    it('unwraps across the seam', () => {
        expect(unwrapAngle(170, -170)).toBe(190);
        expect(unwrapAngle(-170, 170)).toBe(-190);
        expect(unwrapAngle(10, 20)).toBe(20);
        expect(unwrapAngle(400, 30)).toBe(390);
    });
});

describe('the twist', () => {
    it('stays 0 under the lock, then re-bases and catches up', () => {
        const lock = ROTATE_LOCK_DEGREES;
        let twist = startTwist(0);
        twist = moveTwist(twist, 5);
        expect(twist.locked).toBe(false);
        expect(getTwistDelta(twist)).toBe(0);
        twist = moveTwist(twist, lock - 0.5);
        expect(twist.locked).toBe(false);
        expect(getTwistDelta(twist)).toBe(0);
        // The lock: the photo leaves rest from this line.
        twist = moveTwist(twist, lock);
        expect(twist.locked).toBe(true);
        expect(getTwistDelta(twist)).toBe(0);
        // Catching up at twice the pace: half the lock's worth on turns
        // half of it; a lock's worth on, it is under the fingers' line.
        twist = moveTwist(twist, lock + lock / 2);
        expect(getTwistDelta(twist)).toBe(lock);
        twist = moveTwist(twist, lock + lock);
        expect(getTwistDelta(twist)).toBe(2 * lock);
        // Then 1:1 with the fingers, from where they started.
        twist = moveTwist(twist, lock + 50);
        expect(getTwistDelta(twist)).toBe(lock + 50);
        // Back toward rest: still locked, follows 1:1 once caught up.
        twist = moveTwist(twist, lock + 30);
        expect(twist.locked).toBe(true);
        expect(getTwistDelta(twist)).toBe(lock + 30);
    });

    it('locks either way and keeps turning through the seam', () => {
        const lock = ROTATE_LOCK_DEGREES;
        // Clockwise across the seam: 170 → -165 is a turn of 25.
        let twist = startTwist(170);
        twist = moveTwist(twist, -165);
        expect(twist.locked).toBe(true);
        expect(twist.offset).toBe(25);
        expect(getTwistDelta(twist)).toBe(0);
        // -120 (unwrapped 240) is 45° past the lock: all caught up, the
        // photo shows the whole turn since the start.
        twist = moveTwist(twist, -120);
        expect(getTwistDelta(twist)).toBeCloseTo(240 - 170, 9);
        let left = startTwist(0);
        left = moveTwist(left, -lock);
        expect(left.locked).toBe(true);
        expect(left.offset).toBe(-lock);
        left = moveTwist(left, -lock - 50);
        expect(getTwistDelta(left)).toBe(-lock - 50);
    });
});

describe('two-finger pan', () => {
    it('is the pinch pan with no twist', () => {
        const mid = { x: 120, y: -40 };
        const startMid = { x: 100, y: -60 };
        const startPan = { x: 30, y: 10 };
        expect(getTwoFingerPan(mid, startMid, startPan, 1, 2.5, 0)).toEqual(
            getPinchPan(mid, startMid, startPan, 1, 2.5),
        );
    });

    it('keeps the image point between the fingers while turning', () => {
        // Fingers 100 px right of the image centre; a quarter turn
        // clockwise about them swings the centre to 100 px above them.
        const pan = getTwoFingerPan(
            { x: 100, y: 0 },
            { x: 100, y: 0 },
            { x: 0, y: 0 },
            1,
            1,
            90,
        );
        expect(pan.x).toBeCloseTo(100, 6);
        expect(pan.y).toBeCloseTo(-100, 6);
        // Scale and twist together: the vector doubles, then turns.
        const both = getTwoFingerPan(
            { x: 100, y: 0 },
            { x: 100, y: 0 },
            { x: 0, y: 0 },
            1,
            2,
            -90,
        );
        expect(both.x).toBeCloseTo(100, 6);
        expect(both.y).toBeCloseTo(200, 6);
    });
});

describe('the snap', () => {
    it('settles on the nearest quarter turn', () => {
        expect(getRotateSnap(0, 30, 0)).toEqual({ angle: 0, quarterTurns: 0 });
        expect(getRotateSnap(0, 50, 0)).toEqual({
            angle: 90,
            quarterTurns: 1,
        });
        expect(getRotateSnap(0, -140, 0)).toEqual({
            angle: -180,
            quarterTurns: -2,
        });
        expect(getRotateSnap(270, 50, 0)).toEqual({
            angle: 360,
            quarterTurns: 1,
        });
    });

    it('projects the release momentum: a flick tips the next quarter, never skips one', () => {
        // 20° with no speed returns; with 0.6°/ms behind it (≈29° more
        // of travel) it commits.
        const flick = 0.6;
        const thrown = project(flick, ROTATE_FLICK_DECELERATION);
        expect(thrown).toBeGreaterThan(25);
        expect(thrown).toBeLessThan(ROTATE_FLICK_MAX_DEGREES);
        expect(getRotateSnap(0, 20, 0)).toEqual({ angle: 0, quarterTurns: 0 });
        expect(getRotateSnap(0, 20, flick)).toEqual({
            angle: 90,
            quarterTurns: 1,
        });
        expect(getRotateSnap(90, -20, -flick)).toEqual({
            angle: 0,
            quarterTurns: -1,
        });
        // A hard flick carries at most half a quarter: one quarter on,
        // never two, and a flick against a small turn cannot throw the
        // photo a whole quarter the other way.
        expect(getRotateSnap(0, 10, 5)).toEqual({ angle: 90, quarterTurns: 1 });
        expect(getRotateSnap(0, 6, -5)).toEqual({ angle: 0, quarterTurns: 0 });
        expect(getRotateSnap(0, -50, -5)).toEqual({
            angle: -90,
            quarterTurns: -1,
        });
    });

    it('snaps from a live angle a twist took over mid-turn', () => {
        // A turn was heading for 90 and sat at 40 when the fingers
        // landed; 60° more lands on 90 (one quarter from 40, not from 90).
        expect(getRotateSnap(40, 60, 0)).toEqual({
            angle: 90,
            quarterTurns: 1,
        });
        expect(getRotateSnap(40, -30, 0)).toEqual({
            angle: 0,
            quarterTurns: 0,
        });
    });
});
