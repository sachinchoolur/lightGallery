import type { MotionPreference } from './settings';
import { stepSpring, type SpringConfig, type SpringState } from './spring';

/**
 * Scrubbed indicators: everything that says "where am I" (the counter,
 * the pager, the thumbnail ring) reads the navigation's travel, so it
 * moves with the finger and with a flight instead of jumping when the
 * gesture ends. The caption reads the same travel (see
 * `getCaptionFrame`).
 */

/** One point of a navigation, as the indicators read it. */
export interface IndicatorTravel {
    /** The slide the navigation leaves. */
    from: number;
    /** The slide it moves toward; `from` at rest. */
    to: number;
    /**
     * Signed slide units from `from`: positive toward the next slide.
     * Past the pair (a rubber band) it is clamped.
     */
    travel: number;
    /** The committed index: `from` until the midpoint, then `to`. */
    index: number;
    /** What moves it: the finger, a spring, or nothing. */
    phase: 'rest' | 'drag' | 'flight';
}

/** The thumbnail ring: it stretches with its own velocity. */
export const INDICATOR_RING = {
    /** Extra width, px, per px/ms of the ring's velocity. */
    stretchPerVelocity: 22,
    /** The stretch never exceeds this, px. */
    maxStretch: 28,
    /** The rounded caps' width, px (the stylesheet draws them). */
    capPx: 6,
} as const;

/** The pager's dot, px: the capsule's caps are two of them (the stylesheet sizes them). */
export const PAGER_DOT_PX = 12;

/** The counter's row height, em (the stylesheet's line height). */
export const COUNTER_ROW_EM = 1.25;

/**
 * The most spring time one frame of a follower covers. After a stall
 * (an image decode, a tab in the background) the ring lands close to
 * where the slides already are instead of replaying the pause at
 * normal speed; the snap spring settles inside it.
 */
export const FOLLOWER_MAX_STEP_MS = 250;

/** The inline transforms of an indicator's three parts, left to right. */
export interface IndicatorParts {
    /** The left cap. */
    lead: string;
    /** The body between the caps, scaled to its length. */
    body: string;
    /** The right cap. */
    trail: string;
}

function translate(x: number): string {
    return `translate3d(${format(x)}px, 0, 0)`;
}

function clamp(value: number, lo: number, hi: number): number {
    return Math.min(hi, Math.max(lo, value));
}

/** Trim float noise out of the style strings (4 decimals is sub-pixel). */
function format(value: number): number {
    return Math.round(value * 1e4) / 1e4 || 0;
}

/**
 * Whether an indicator can glide from `from` to `to` along the strip:
 * `to` lies in the direction the travel moves. A loop wrap (the last
 * slide to the first, moving forward) has no path to glide along, so
 * the indicator jumps at the commit.
 */
export function isIndicatorGlide(
    from: number,
    to: number,
    travel: number,
): boolean {
    return travel !== 0 && Math.sign(to - from) === Math.sign(travel);
}

/**
 * The fractional slide position an indicator sits at: the travel's
 * fraction of the way from `from` to `to` (a far slide flies in as the
 * neighbour, the indicator runs the whole distance); the committed index
 * across a loop wrap and under reduced motion, where indicators jump at
 * the commit.
 */
export function getIndicatorPosition(
    travel: IndicatorTravel,
    motion: MotionPreference = 'full',
): number {
    if (
        motion === 'reduced' ||
        !isIndicatorGlide(travel.from, travel.to, travel.travel)
    ) {
        return travel.index;
    }
    const t = clamp(Math.abs(travel.travel), 0, 1);
    return format(travel.from + t * (travel.to - travel.from));
}

/** The counter's rolling column at one point of a navigation. */
export interface CounterRoll {
    /** The item indices in the column, top to bottom. */
    numbers: number[];
    /** How many rows the column is lifted (0 shows the first number). */
    offset: number;
}

/**
 * The counter's digits roll in the navigation direction: next rolls up
 * (the arriving number comes from below), prev rolls down. The column
 * holds the pair the travel moves between; the stable text for
 * assistive tech is not part of it. Under reduced motion the column
 * shows the committed index alone.
 */
export function getCounterRoll(
    travel: IndicatorTravel,
    motion: MotionPreference = 'full',
): CounterRoll {
    const { from, to } = travel;
    if (motion === 'reduced' || travel.travel === 0 || to === from) {
        return {
            numbers: [motion === 'reduced' ? travel.index : from],
            offset: 0,
        };
    }
    const t = clamp(Math.abs(travel.travel), 0, 1);
    if (travel.travel > 0) {
        return { numbers: [from, to], offset: format(t) };
    }
    return { numbers: [to, from], offset: format(1 - t) };
}

/**
 * The counter column's lift for a roll offset (in rows): written inline
 * by the runtime. A transform the runtime writes is applied every
 * frame; one the stylesheet derives from a custom property was held on
 * a stale frame by Safari on iOS.
 */
export function getCounterRollTransform(offset: number): string {
    return `translate3d(0, ${format(-offset * COUNTER_ROW_EM)}em, 0)`;
}

/** The pager's capsule: where its trailing edge sits and how far it stretches. */
export interface PagerWorm {
    /** The trailing cap's left edge, px from the first dot. */
    x: number;
    /** The body between the caps, px: 0 is a single dot. */
    stretch: number;
}

/**
 * The active dot stretches toward its neighbour over the first half of
 * the travel (the leading edge runs ahead) and contracts onto it over
 * the second (the trailing edge catches up), whichever way it moves.
 */
export function getPagerWorm(position: number, pitch: number): PagerWorm {
    const base = Math.floor(position);
    const f = position - base;
    const lead = base * pitch + pitch * Math.min(1, f * 2);
    const trail = base * pitch + pitch * Math.max(0, f * 2 - 1);
    return { x: format(trail), stretch: format(lead - trail) };
}

/**
 * The capsule's parts at one frame: a round cap at `x`, the body from
 * that cap's centre scaled to the stretch, the other cap at the far end
 * (the caps coincide at a stretch of 0: one dot).
 */
export function getWormParts(
    x: number,
    stretch: number,
    dotPx: number = PAGER_DOT_PX,
): IndicatorParts {
    return {
        lead: translate(x),
        body: `${translate(x + dotPx / 2)} scaleX(${format(stretch)})`,
        trail: translate(x + stretch),
    };
}

/**
 * The left edge, px within the strip, of the thumb at a fractional
 * position: the strip reads right to left under `rtl`, so the first
 * thumb sits at the far right of the strip's full width.
 */
export function getThumbLeft(
    position: number,
    thumbWidth: number,
    thumbMargin: number,
    totalWidth: number,
    direction: 'ltr' | 'rtl' = 'ltr',
): number {
    const pitch = thumbWidth + thumbMargin;
    return format(
        direction === 'rtl'
            ? totalWidth - position * pitch - thumbWidth
            : position * pitch,
    );
}

/** The thumbnail ring's box at one frame. */
export interface RingFrame {
    /** The ring's left edge, px within the strip. */
    left: number;
    /** The ring's outer width, px. */
    width: number;
    /** How far it is stretched, px. */
    stretch: number;
}

/**
 * The ring around the thumb at `x` (the thumb's left edge, px), widened
 * by its velocity (px/ms) so a fast glide reads as a stretch; at rest it
 * fits the thumb exactly.
 */
export function getRingFrame(
    x: number,
    velocity: number,
    thumbWidth: number,
    ring: { stretchPerVelocity: number; maxStretch: number } = INDICATOR_RING,
): RingFrame {
    const stretch = Math.min(
        ring.maxStretch,
        Math.abs(velocity) * ring.stretchPerVelocity,
    );
    return {
        left: format(x - stretch / 2),
        width: format(thumbWidth + stretch),
        stretch: format(stretch),
    };
}

/**
 * The ring's parts at one frame: the left cap at the frame's left edge,
 * the rail from that cap's inner edge scaled to the length between the
 * caps, the right cap after it.
 */
export function getRingParts(
    frame: RingFrame,
    capPx: number = INDICATOR_RING.capPx,
): IndicatorParts {
    const inner = Math.max(0, frame.width - 2 * capPx);
    return {
        lead: translate(frame.left),
        body: `${translate(frame.left + capPx)} scaleX(${format(inner)})`,
        trail: translate(frame.left + capPx + inner),
    };
}

/** A spring that follows a moving target, retargeted while it runs. */
export interface Follower {
    /** Where it is and how fast it moves (px and px/ms). */
    readonly state: SpringState;
    /** Where it is heading. */
    readonly target: number;
    /** Aim at `to`; the spring keeps its velocity. */
    retarget(to: number): void;
    /** Sit at `to` at once, at rest. */
    jump(to: number): void;
    /** Advance by `dtMs`; true once it rests on the target. */
    step(dtMs: number): boolean;
}

/** Rest bands for a follower, in px and px/ms. */
export const FOLLOWER_REST = { delta: 0.05, velocity: 0.002 } as const;

/**
 * A follower on `spring`: the thumbnail ring runs on the snap spring and
 * reads its own velocity for the stretch. The runtime steps it once per
 * frame while it runs.
 */
export function createFollower(spring: SpringConfig, start = 0): Follower {
    let state: SpringState = { position: start, velocity: 0 };
    let target = start;
    return {
        get state() {
            return state;
        },
        get target() {
            return target;
        },
        retarget(to: number) {
            target = to;
        },
        jump(to: number) {
            target = to;
            state = { position: to, velocity: 0 };
        },
        step(dtMs: number) {
            state = stepSpring(state, target, dtMs, spring);
            const settled =
                Math.abs(state.position - target) < FOLLOWER_REST.delta &&
                Math.abs(state.velocity) < FOLLOWER_REST.velocity;
            if (settled) {
                state = { position: target, velocity: 0 };
            }
            return settled;
        },
    };
}
