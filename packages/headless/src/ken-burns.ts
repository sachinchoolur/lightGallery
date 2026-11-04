/**
 * Ken Burns for autoplay: during a slide's dwell the photo scales from
 * 1 to `KEN_BURNS_SCALE` about a focal point on the item, so the show
 * drifts toward what matters instead of holding still. Pure numbers; the
 * autoplay plugin in each runtime drives one style write per frame from
 * them and runs the exit on the `drift` spring when a touch, a drag or
 * a stop interrupts the dwell.
 */

import { MOTION_SPRINGS, SCALE_REST } from './motion';
import type { SpringConfig } from './spring';

/** The scale the photo reaches at the end of the dwell. */
export const KEN_BURNS_SCALE = 1.06;

/** A point on the photo, as fractions of its width and height (0..1). */
export interface FocalPoint {
    x: number;
    y: number;
}

/** The photo's centre: where the drift goes without a focal point. */
export const FOCAL_CENTRE: FocalPoint = { x: 0.5, y: 0.5 };

function clamp01(value: number): number {
    return Math.min(1, Math.max(0, value));
}

/**
 * An item's focal point as numbers: `{ x, y }` as given, or the vanilla
 * data attribute's "x,y" (fractions; "x y" and "x;y" read too), each
 * clamped to the photo. Anything else is the centre.
 */
export function parseFocalPoint(value: unknown): FocalPoint {
    if (value && typeof value === 'object') {
        const point = value as Partial<FocalPoint>;
        if (typeof point.x === 'number' && typeof point.y === 'number') {
            return { x: clamp01(point.x), y: clamp01(point.y) };
        }
        return FOCAL_CENTRE;
    }
    if (typeof value === 'string') {
        const parts = value
            .split(/[\s,;]+/)
            .filter(Boolean)
            .map(Number);
        if (parts.length === 2 && parts.every((n) => !Number.isNaN(n))) {
            return { x: clamp01(parts[0]!), y: clamp01(parts[1]!) };
        }
    }
    return FOCAL_CENTRE;
}

/** The `transform-origin` that scales the photo about its focal point. */
export function getKenBurnsOrigin(value: unknown): string {
    const point = parseFocalPoint(value);
    return `${round(point.x * 100)}% ${round(point.y * 100)}%`;
}

/**
 * The photo's scale `elapsed` ms into a dwell of `dwell` ms: an
 * ease-in-out sine from 1 to `KEN_BURNS_SCALE`, so the drift starts and
 * ends at rest. Past the dwell it holds the end scale.
 */
export function getKenBurnsScale(elapsed: number, dwell: number): number {
    if (dwell <= 0 || elapsed >= dwell) {
        return KEN_BURNS_SCALE;
    }
    if (elapsed <= 0) {
        return 1;
    }
    const k = elapsed / dwell;
    const eased = -(Math.cos(Math.PI * k) - 1) / 2;
    return round4(1 + (KEN_BURNS_SCALE - 1) * eased);
}

/** A scale track the spring runners take (see each runtime's `SpringTrack`). */
export interface KenBurnsExit extends SpringConfig {
    from: number;
    velocity: number;
    target: number;
    restDelta: number;
    restVelocity: number;
}

/**
 * The exit: the photo's scale drifts back to 1 on the `drift` spring
 * from wherever the dwell left it, with no seed velocity (the dwell's
 * own motion is slow enough to let go of), in a scale track's rest band.
 */
export function getKenBurnsExit(scale: number): KenBurnsExit {
    return {
        ...MOTION_SPRINGS.drift,
        from: scale,
        velocity: 0,
        target: 1,
        ...SCALE_REST,
    };
}

/** The transform for a scale; identity reads as no inline transform. */
export function getKenBurnsTransform(scale: number): string {
    return scale === 1 ? '' : `scale(${round4(scale)})`;
}

function round(value: number): number {
    return Math.round(value * 100) / 100;
}

function round4(value: number): number {
    return Math.round(value * 1e4) / 1e4;
}
