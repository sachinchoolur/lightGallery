/**
 * The two-finger twist: the finger line's angle, the lock that keeps a
 * plain pinch from wobbling, and the quarter turn a release settles on.
 * The zoom plugin measures the twist inside its pinch (the pan that
 * keeps the image point under the fingers depends on it, see
 * `getTwoFingerPan`); the rotate plugin turns the wrapper and keeps the
 * angle. Pure functions; nothing here reads the DOM.
 */

import { project } from './spring';

/**
 * How far the finger line turns before the twist locks, degrees. Every
 * pinch carries angular drift (a phone's plain pinches measured 5° to
 * 16°); under this the photo does not turn. A feel constant.
 */
export const ROTATE_LOCK_DEGREES = 20;

/** Angle of the line from `a` to `b`, degrees, clockwise on screen. */
export function getPointerAngle(
    a: { x: number; y: number },
    b: { x: number; y: number },
): number {
    return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
}

/**
 * `next` shifted by whole turns to sit within 180° of `previous`, so a
 * finger line crossing the ±180° seam reads as a continuous turn.
 */
export function unwrapAngle(previous: number, next: number): number {
    let angle = next;
    while (angle - previous > 180) {
        angle -= 360;
    }
    while (angle - previous < -180) {
        angle += 360;
    }
    return angle;
}

/** A twist in progress: where the finger line is measured from. */
export interface TwistState {
    /** The finger line's angle the twist measures from, degrees. */
    base: number;
    /** The finger line's last unwrapped angle. */
    last: number;
    /** Past the lock: the photo turns with the fingers. */
    locked: boolean;
    /**
     * The turn the base left out at the lock, signed: the photo catches
     * it up over the next lock's worth of turn, so it ends under the
     * fingers' line instead of trailing it.
     */
    offset: number;
}

/** A twist starts when the second finger lands: no turn yet. */
export function startTwist(angle: number): TwistState {
    return { base: angle, last: angle, locked: false, offset: 0 };
}

/**
 * The finger line moved. Under the lock the twist stays 0; at the lock
 * the base re-bases to the current line, as the pinch re-bases its
 * spread, so the photo leaves rest from here instead of jumping the
 * lock's worth in one frame (`getTwistDelta` catches it up). A locked
 * twist stays locked.
 */
export function moveTwist(
    state: TwistState,
    angle: number,
    lock: number = ROTATE_LOCK_DEGREES,
): TwistState {
    const next = unwrapAngle(state.last, angle);
    if (state.locked) {
        return { ...state, last: next };
    }
    const turned = next - state.base;
    if (Math.abs(turned) < lock) {
        return { ...state, last: next };
    }
    return { base: next, last: next, locked: true, offset: turned };
}

/**
 * The photo's turn, degrees; 0 while unlocked. Past the lock it is the
 * fingers' turn since the lock plus the turn the lock left out, caught
 * up in proportion over the next lock's worth: the photo leaves rest at
 * about twice the fingers' pace until it is under their line, then
 * turns with them 1:1 from where they started.
 */
export function getTwistDelta(
    state: TwistState,
    lock: number = ROTATE_LOCK_DEGREES,
): number {
    if (!state.locked) {
        return 0;
    }
    const turned = state.last - state.base;
    const caughtUp = lock > 0 ? Math.min(1, Math.abs(turned) / lock) : 1;
    return turned + state.offset * caughtUp;
}

/**
 * What the rotate plugin offers the zoom plugin's pinch: the zoom
 * plugin calls it when a slide carries one (never at init: plugin
 * order is the user's). Without it a pinch is a pinch.
 */
export interface RotateGesture {
    /**
     * The second finger landed on slide `index`: a turn in flight lands
     * at once; the slide's resting pose. Undefined when the slide has no
     * wrapper to turn (not an image, the plugin off).
     */
    begin(index: number): { angle: number; fit: number } | undefined;
    /** Live: the twist since the lock, degrees. Writes the wrapper. */
    move(twistDegrees: number): void;
    /**
     * The fingers lifted: the twist and its angular velocity (degrees
     * per ms). Picks the quarter turn, keeps it, springs the wrapper and
     * fires the rotate event at rest; returns the pose it settles on, so
     * the zoom's release math uses the target and never a transform
     * mid-flight.
     */
    end(
        twistDegrees: number,
        velocityDegPerMs: number,
    ): { angle: number; fit: number };
    /** The system took the touches: back to the resting pose on springs. */
    cancel(): void;
}

/**
 * Pan during a two-finger gesture that scales AND turns about the
 * fingers: the vector from the start midpoint to the image centre is
 * scaled by the ratio and turned by the twist, then carried by the
 * midpoint's travel. With no twist this is the pinch pan.
 */
export function getTwoFingerPan(
    currentMid: { x: number; y: number },
    startMid: { x: number; y: number },
    startPan: { x: number; y: number },
    startScale: number,
    scale: number,
    twistDegrees: number,
): { x: number; y: number } {
    const ratio = startScale ? scale / startScale : 1;
    const radians = (twistDegrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const dx = (startPan.x - startMid.x) * ratio;
    const dy = (startPan.y - startMid.y) * ratio;
    return {
        x: currentMid.x + dx * cos - dy * sin,
        y: currentMid.y + dx * sin + dy * cos,
    };
}

/**
 * How a release's angular momentum projects: the fraction of its
 * velocity a turn keeps per ms. Gentler than the pan's constant, a
 * turn has no distance to cover. A feel constant.
 */
export const ROTATE_FLICK_DECELERATION = 0.98;

/**
 * The most turn a flick adds past where the fingers left the photo,
 * degrees: half a quarter, so a flick tips the photo over the next
 * quarter's midpoint but never skips one. A feel constant.
 */
export const ROTATE_FLICK_MAX_DEGREES = 45;

/**
 * Where a released twist settles: the nearest quarter turn to the
 * angle the fingers left plus the turn their momentum projects, capped
 * to half a quarter (a flick carries the photo over the next quarter;
 * a slow twist let go before 45° returns). `startAngle` is where the
 * twist began, the slice's cumulative angle or the live angle of a
 * turn it took over; the result keeps counting past 360 the same way.
 */
export function getRotateSnap(
    startAngle: number,
    twistDegrees: number,
    velocityDegPerMs: number,
): { angle: number; quarterTurns: number } {
    const thrown = project(velocityDegPerMs, ROTATE_FLICK_DECELERATION);
    const carried =
        Math.sign(thrown) *
        Math.min(Math.abs(thrown), ROTATE_FLICK_MAX_DEGREES);
    const landed = startAngle + twistDegrees + carried;
    // `|| 0`: a rounding toward rest from below yields -0.
    const angle = Math.round(landed / 90) * 90 || 0;
    return {
        angle,
        quarterTurns: Math.round((angle - startAngle) / 90) || 0,
    };
}
