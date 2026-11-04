/**
 * The motion vocabulary: named springs that every moving part of the
 * gallery picks from, so one curve family drives slides, flights, chrome
 * and indicators in every renderer. Each token is a `SpringConfig` for
 * `stepSpring`, so a renderer spreads it into a spring track and gets
 * the same feel as every other renderer.
 *
 * Tokens are data, not new physics: the numbers below were read off the
 * closed-form stepper, and the tests pin their overshoot and settle
 * times so a change here is a deliberate one.
 */

import type { OriginPose } from './origin';
import type { MotionPreference } from './settings';
import { project } from './spring';
import {
    SPRING_NATURAL_FREQUENCY,
    SPRING_SETTLE_DAMPING,
    springStateAt,
    stepSpring,
    type SpringConfig,
    type SpringState,
} from './spring';

/** A fully specified spring: damping ratio ζ and natural frequency ω (rad/s). */
export type MotionSpring = Readonly<Required<SpringConfig>>;

export type SpringToken =
    /** Presses, toggles, indicators, chrome. Settles in about 240 ms. */
    | 'snap'
    /** Slides: the release spring. Settles in about 550 ms. */
    | 'glide'
    /** Open and close translation on x; 2% overshoot, about 500 ms. */
    | 'flight'
    /** Open and close translation on y: 0.8 × the x frequency, so the path bends. */
    | 'flightY'
    /** Open and close scale: no overshoot, so the image lands without a wobble. */
    | 'flightScale'
    /** Exit translation on x: the flight family at 1.3 × the frequency, firmer damping. */
    | 'flightOut'
    /** Exit translation on y. */
    | 'flightOutY'
    /** Exit scale. */
    | 'flightScaleOut'
    /** End bump: used with a velocity impulse, one visible rebound. */
    | 'bounce'
    /** Slow drifts: ambient backdrop tints, Ken Burns, about 1.7 s. */
    | 'drift';

/**
 * The spring behind each token. `glide` is the default spring of
 * `stepSpring`, so a renderer that spreads it keeps the feel it had.
 */
export const MOTION_SPRINGS: Readonly<Record<SpringToken, MotionSpring>> = {
    snap: { dampingRatio: 1, naturalFrequency: 28 },
    glide: {
        dampingRatio: SPRING_SETTLE_DAMPING,
        naturalFrequency: SPRING_NATURAL_FREQUENCY,
    },
    flight: { dampingRatio: 0.78, naturalFrequency: 13 },
    flightY: { dampingRatio: 0.78, naturalFrequency: 10.4 },
    flightScale: { dampingRatio: 1, naturalFrequency: 15 },
    flightOut: { dampingRatio: 0.9, naturalFrequency: 16.9 },
    flightOutY: { dampingRatio: 0.9, naturalFrequency: 13.5 },
    flightScaleOut: { dampingRatio: 1, naturalFrequency: 19.5 },
    bounce: { dampingRatio: 0.55, naturalFrequency: 18 },
    drift: { dampingRatio: 1, naturalFrequency: 4 },
};

/**
 * ω·t at which a critically damped spring released from rest is within
 * 1% of its target. Lets `speed` keep its meaning: a navigation spring
 * derived from it settles to 1% at `speed` milliseconds.
 */
export const SETTLE_FACTOR_1PCT = 6.64;

/** Below this, `speed` means "as fast as a spring can go", not a duration. */
const MIN_NAV_SPEED_MS = 1;

/**
 * The spring for button, key and autoplay navigation, derived from the
 * `speed` setting so the slide settles to 1% at `speed` ms
 * (400 ms → ω 16.6, 600 ms → ω 11.1).
 */
export function getNavSpring(speedMs: number): MotionSpring {
    const seconds = Math.max(speedMs, MIN_NAV_SPEED_MS) / 1000;
    return {
        dampingRatio: SPRING_SETTLE_DAMPING,
        naturalFrequency: SETTLE_FACTOR_1PCT / seconds,
    };
}

/**
 * The end bump's impulse, px/ms: a navigation pressed at the last (or
 * first) slide with no loop kicks the slide with this velocity on the
 * `bounce` token, for a peak of about 26 px and one small rebound. A
 * feel constant, signed off on a device.
 */
export const END_BUMP_VELOCITY = 0.9;

/**
 * The signed impulse for an end bump: pressing "next" nudges the slide
 * toward where the next slide would come from (leftward in LTR), and
 * the reading direction mirrors it.
 */
export function getEndBumpVelocity(
    side: 'next' | 'prev',
    direction: 'ltr' | 'rtl' = 'ltr',
    velocity: number = END_BUMP_VELOCITY,
): number {
    const physical = side === 'next' ? -velocity : velocity;
    return direction === 'rtl' ? -physical : physical;
}

/**
 * The spring a drag release lands on: `glide` in full motion; under
 * reduced motion the navigation spring at the profile's `speed`, so the
 * release finishes the crossfade in that time instead of travelling.
 */
export function getReleaseSpring(
    motion: MotionPreference,
    speedMs: number,
): MotionSpring {
    return motion === 'reduced' ? getNavSpring(speedMs) : MOTION_SPRINGS.glide;
}

/**
 * How long a spring takes to settle: the last millisecond at which its
 * unit step response (from 0 at rest toward 1) is still outside `band`.
 * Sampled from the closed form, so the answer is exact to the step.
 */
export function getSpringSettleTime(
    config: SpringConfig,
    band = 0.01,
    maxMs = 10000,
): number {
    let state: SpringState = { position: 0, velocity: 0 };
    let last = 0;
    for (let t = 1; t <= maxMs; t++) {
        state = stepSpring(state, 1, 1, config);
        if (Math.abs(state.position - 1) > band) {
            last = t;
        }
    }
    return last;
}

/**
 * The peak of a spring's unit step response beyond its target, as a
 * fraction of the step (0 for a critically damped spring).
 */
export function getSpringOvershoot(
    config: SpringConfig,
    maxMs = 10000,
): number {
    let state: SpringState = { position: 0, velocity: 0 };
    let max = 0;
    for (let t = 1; t <= maxMs; t++) {
        state = stepSpring(state, 1, 1, config);
        max = Math.max(max, state.position);
    }
    return Math.max(max - 1, 0);
}

/** A spring rendered as a CSS easing plus the duration it needs. */
export interface SpringEasing {
    /** A `linear()` or `cubic-bezier()` timing function. */
    easing: string;
    /** Milliseconds from the start to rest. */
    duration: number;
}

/** A `linear()` easing with the number of stops it carries. */
export interface SpringLinearEasing extends SpringEasing {
    stops: number;
}

/** Rest for the CSS bridge: closer than the frame loop's, so the curve ends still. */
const LINEAR_REST_DELTA = 0.001;
const LINEAR_REST_VELOCITY = 0.00005;
const LINEAR_MIN_MS = 16;
const LINEAR_MAX_MS = 6000;
/** Simplification tolerance in curve units: well under a pixel on any stage. */
const LINEAR_TOLERANCE = 0.0015;

type Point = readonly [x: number, y: number];

const linearCache = new Map<string, SpringLinearEasing>();
const bezierCache = new Map<string, SpringEasing>();

function springKey(config: SpringConfig): string {
    return `${config.dampingRatio ?? SPRING_SETTLE_DAMPING}/${
        config.naturalFrequency ?? SPRING_NATURAL_FREQUENCY
    }`;
}

/**
 * The spring's unit step response, sampled every millisecond until it
 * rests, as (time fraction, position) points with the duration.
 */
function sampleUnitStep(config: SpringConfig): {
    points: Point[];
    duration: number;
} {
    const samples: Point[] = [[0, 0]];
    let state: SpringState = { position: 0, velocity: 0 };
    let t = 0;
    while (t < LINEAR_MAX_MS) {
        state = stepSpring(state, 1, 1, config);
        t++;
        samples.push([t, state.position]);
        if (
            t > LINEAR_MIN_MS &&
            Math.abs(state.position - 1) < LINEAR_REST_DELTA &&
            Math.abs(state.velocity) < LINEAR_REST_VELOCITY
        ) {
            break;
        }
    }
    const duration = t;
    return {
        points: samples.map(([time, p]) => [time / duration, p]),
        duration,
    };
}

/**
 * Ramer–Douglas–Peucker: drop every point that lies within `tolerance`
 * of the chord between its neighbours, keeping the curve's shape with
 * the fewest stops.
 */
function simplify(points: Point[], tolerance: number): Point[] {
    if (points.length < 3) {
        return points;
    }
    const a = points[0]!;
    const b = points[points.length - 1]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    let farthest = 0;
    let index = 0;
    for (let i = 1; i < points.length - 1; i++) {
        const p = points[i]!;
        const d =
            Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) /
            length;
        if (d > farthest) {
            farthest = d;
            index = i;
        }
    }
    if (farthest > tolerance) {
        const left = simplify(points.slice(0, index + 1), tolerance);
        const right = simplify(points.slice(index), tolerance);
        return left.slice(0, -1).concat(right);
    }
    return [a, b];
}

function round(n: number, decimals: number): number {
    const f = 10 ** decimals;
    return Math.round(n * f) / f;
}

/**
 * A spring as a CSS `linear()` easing: the closed form sampled every
 * millisecond, simplified to the fewest stops that keep the curve within
 * 0.2%, with the duration the spring takes to rest. Stops above 1 carry
 * the overshoot of an underdamped token. Cached per spring.
 */
export function springToLinear(config: SpringConfig): SpringLinearEasing {
    const key = springKey(config);
    const cached = linearCache.get(key);
    if (cached) {
        return cached;
    }
    const { points, duration } = sampleUnitStep(config);
    const stops = simplify(points, LINEAR_TOLERANCE);
    const parts = stops.map(([x, y], i) => {
        if (i === 0) {
            return '0';
        }
        if (i === stops.length - 1) {
            return '1';
        }
        return `${round(y, 4)} ${round(x * 100, 2)}%`;
    });
    const result: SpringLinearEasing = {
        easing: `linear(${parts.join(', ')})`,
        duration,
        stops: stops.length,
    };
    linearCache.set(key, result);
    return result;
}

/** y of the CSS cubic-bezier easing at progress `x` (P0 = 0,0 and P3 = 1,1). */
function bezierY(
    x: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
): number {
    // Solve x(t) = x for t by bisection: x(t) is monotonic when x1 and
    // x2 lie in [0, 1], which CSS requires.
    let lo = 0;
    let hi = 1;
    let t = x;
    for (let i = 0; i < 24; i++) {
        const u = 1 - t;
        const xt = 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t;
        if (xt < x) {
            lo = t;
        } else {
            hi = t;
        }
        t = (lo + hi) / 2;
    }
    const u = 1 - t;
    return 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t;
}

/** Evenly spaced probes of the unit step response for the bezier fit. */
const BEZIER_FIT_PROBES = 32;

/**
 * The nearest `cubic-bezier()` to a spring, for browsers without
 * `linear()`: a grid search over the control points that minimises the
 * largest gap to the sampled curve, then a finer pass around the best.
 * The y control points may exceed 1, so an underdamped token keeps a
 * hint of its overshoot. Same duration as the `linear()` form. Cached.
 */
export function springToCubicBezier(config: SpringConfig): SpringEasing {
    const key = springKey(config);
    const cached = bezierCache.get(key);
    if (cached) {
        return cached;
    }
    const { points, duration } = sampleUnitStep(config);
    const probes: Point[] = [];
    for (let i = 1; i < BEZIER_FIT_PROBES; i++) {
        const x = i / BEZIER_FIT_PROBES;
        const p = points[Math.round(x * (points.length - 1))]!;
        probes.push([x, p[1]]);
    }
    const error = (x1: number, y1: number, x2: number, y2: number) => {
        let worst = 0;
        for (const [x, y] of probes) {
            worst = Math.max(worst, Math.abs(bezierY(x, x1, y1, x2, y2) - y));
            if (worst > best) {
                break;
            }
        }
        return worst;
    };
    let best = Infinity;
    let bx1 = 0;
    let by1 = 0;
    let bx2 = 1;
    let by2 = 1;
    const search = (
        x1s: number[],
        y1s: number[],
        x2s: number[],
        y2s: number[],
    ) => {
        for (const x1 of x1s) {
            for (const y1 of y1s) {
                for (const x2 of x2s) {
                    for (const y2 of y2s) {
                        const e = error(x1, y1, x2, y2);
                        if (e < best) {
                            best = e;
                            bx1 = x1;
                            by1 = y1;
                            bx2 = x2;
                            by2 = y2;
                        }
                    }
                }
            }
        }
    };
    const range = (
        from: number,
        to: number,
        step: number,
        lo = -Infinity,
        hi = Infinity,
    ) => {
        const out: number[] = [];
        for (let v = from; v <= to + 1e-9; v += step) {
            out.push(round(Math.min(Math.max(v, lo), hi), 3));
        }
        return out;
    };
    search(
        range(0, 1, 0.1),
        range(0, 1.6, 0.1),
        range(0, 1, 0.1),
        range(0, 1.6, 0.1),
    );
    search(
        range(bx1 - 0.1, bx1 + 0.1, 0.02, 0, 1),
        range(by1 - 0.1, by1 + 0.1, 0.02),
        range(bx2 - 0.1, bx2 + 0.1, 0.02, 0, 1),
        range(by2 - 0.1, by2 + 0.1, 0.02),
    );
    const result: SpringEasing = {
        easing: `cubic-bezier(${bx1}, ${by1}, ${bx2}, ${by2})`,
        duration,
    };
    bezierCache.set(key, result);
    return result;
}

/**
 * The CSS form of a spring: `linear()` where the browser supports it,
 * the fitted `cubic-bezier()` otherwise. Renderers pass the result of
 * their one-time `CSS.supports` check.
 */
export function getSpringEasing(
    config: SpringConfig,
    supportsLinear: boolean,
): SpringEasing {
    if (supportsLinear) {
        const { easing, duration } = springToLinear(config);
        return { easing, duration };
    }
    return springToCubicBezier(config);
}

/**
 * Development hooks: a time scale every spring runner applies to its
 * frame delta (0.25 is slow motion at a quarter speed) and an observer
 * that sees each spring frame. Both are for a motion lab in a dev app,
 * not for applications: they are undocumented and may change.
 */
let motionTimeScale = 1;

/** Scale time for every spring runner; 1 is real time, below 1 is slow motion. */
export function setMotionTimeScale(scale: number): void {
    motionTimeScale = scale > 0 && Number.isFinite(scale) ? scale : 1;
}

export function getMotionTimeScale(): number {
    return motionTimeScale;
}

let motionHandOff = true;

/**
 * Whether spring runners hand a release to the compositor (a Web
 * Animation sampled from the closed form) or step it frame by frame.
 * On by default where `Element.animate` exists; a dev app switches it
 * off to read a release frame by frame.
 */
export function setMotionHandOff(enabled: boolean): void {
    motionHandOff = enabled;
}

export function getMotionHandOff(): boolean {
    return motionHandOff;
}

/** One frame of a spring runner, as the observer sees it. */
export interface SpringFrameReport {
    /** Each track's current position, in the runner's own units. */
    positions: readonly number[];
    /** Each track's current velocity, units per ms. */
    velocities: readonly number[];
    /** Each track's target. */
    targets: readonly number[];
    /** Whether this is the frame the runner settles on. */
    settled: boolean;
}

export type SpringObserver = (report: SpringFrameReport) => void;

let springObserver: SpringObserver | undefined;

/** Receive every spring frame from every runner; `undefined` clears it. */
export function setSpringObserver(observer: SpringObserver | undefined): void {
    springObserver = observer;
}

export function getSpringObserver(): SpringObserver | undefined {
    return springObserver;
}

/**
 * When a spring's unit step (from rest) first reaches `progress` of the
 * way, ms. Walked in 1 ms steps like `getSpringSettleTime`; a critically
 * damped spring never overshoots, so the first crossing is the only one.
 */
export function springTimeAt(
    config: SpringConfig,
    progress: number,
    maxMs = 10000,
): number {
    if (progress <= 0) {
        return 0;
    }
    let state: SpringState = { position: 0, velocity: 0 };
    for (let t = 1; t <= maxMs; t++) {
        state = stepSpring(state, 1, 1, config);
        if (state.position >= progress) {
            return t;
        }
    }
    return maxMs;
}

/** One spring track of a flight: where it starts, how fast, where it lands, on which spring. */
export interface FlightTrack extends MotionSpring {
    from: number;
    /** Seed velocity, units per ms. */
    velocity: number;
    target: number;
    /**
     * The track's rest band, in its own units: a runner stops once
     * every track is within `restDelta` of its target and slower than
     * `restVelocity` (units per ms). Left out, the runner's pixel band
     * applies; a scale track sets `SCALE_REST`.
     */
    restDelta?: number;
    restVelocity?: number;
}

/**
 * The rest band of a scale track. The runner's default band is sized
 * for pixels (a third of a pixel, a hundredth of a pixel per ms); a
 * scale within 0.3 of its target is nowhere near rest, so a track that
 * ran alone (a centred zoom, a flip, a centred refit) would be cut
 * there and jump to its target. This band is a pixel on a 2000 px photo.
 */
export const SCALE_REST = { restDelta: 0.0005, restVelocity: 0.00001 } as const;

export interface CloseFlightInput {
    /** The slide's pose at release: translate (px) and uniform scale. */
    from: { x: number; y: number; scale: number };
    /** The release velocity, px/ms, signed. */
    velocity: { x: number; y: number };
    /** The thumbnail to land on, or `null` when there is nothing to fly to. */
    target: OriginPose | null;
    /** The viewport height, the unit of the no-target throw. */
    viewportHeight: number;
}

export interface CloseFlightTracks {
    /** Tracks in order: x, y, scaleX, scaleY. */
    tracks: [FlightTrack, FlightTrack, FlightTrack, FlightTrack];
    /** Whether the slide fades with distance (no thumbnail to land on). */
    fade: boolean;
}

/** With no thumbnail, a release still travels at least this much of the viewport. */
export const CLOSE_THROW_MIN_TRAVEL = 0.35;
/** Where a no-target throw scales to by the time it is gone. */
export const CLOSE_THROW_END_SCALE = 0.6;

/**
 * The swipe-to-close fling: the release velocity seeds springs on x, y
 * and scale aimed at the thumbnail's pose, on the exit family, so a
 * flick lands fast and a slow drag drifts home. With nothing to land on
 * the slide continues along the throw, at least `CLOSE_THROW_MIN_TRAVEL`
 * of the viewport, and the caller fades it with its progress.
 */
export function getCloseFlightTracks(
    input: CloseFlightInput,
): CloseFlightTracks {
    const { from, velocity, viewportHeight } = input;
    let target = input.target;
    let fade = false;
    if (!target) {
        fade = true;
        const minTravel = CLOSE_THROW_MIN_TRAVEL * viewportHeight;
        const throwY = project(velocity.y);
        const directionY = Math.sign(throwY || from.y || 1);
        const travelY = Math.max(Math.abs(throwY), minTravel) * directionY;
        target = {
            x: from.x + project(velocity.x),
            y: from.y + travelY,
            scaleX: CLOSE_THROW_END_SCALE,
            scaleY: CLOSE_THROW_END_SCALE,
        };
    }
    const scaleVelocity = 0;
    return {
        tracks: [
            {
                ...MOTION_SPRINGS.flightOut,
                from: from.x,
                velocity: velocity.x,
                target: target.x,
            },
            {
                ...MOTION_SPRINGS.flightOutY,
                from: from.y,
                velocity: velocity.y,
                target: target.y,
            },
            {
                ...MOTION_SPRINGS.flightScaleOut,
                ...SCALE_REST,
                from: from.scale,
                velocity: scaleVelocity,
                target: target.scaleX,
            },
            {
                ...MOTION_SPRINGS.flightScaleOut,
                ...SCALE_REST,
                from: from.scale,
                velocity: scaleVelocity,
                target: target.scaleY,
            },
        ],
        fade,
    };
}

/**
 * How far a flight has come, 0 to 1, read from its scale track so the
 * backdrop and a fade run on the flight's own clock, not a second one.
 */
export function getFlightProgress(
    value: number,
    from: number,
    target: number,
): number {
    if (from === target) {
        return 1;
    }
    const progress = (value - from) / (target - from);
    return Math.min(Math.max(progress, 0), 1);
}

/** The open flight's tracks, in order: x, y, scaleX, scaleY. */
export type OpenFlightTracks = [
    FlightTrack,
    FlightTrack,
    FlightTrack,
    FlightTrack,
];

/**
 * The opening flight: from the thumbnail's pose to the slide's rest, x
 * on `flight` and y on `flightY` (the slower y bends the straight line
 * into a shallow arc, as things thrown travel), the scale on
 * `flightScale` (critically damped: the photo lands at its size with no
 * wobble). Nothing is thrown, so every track starts at rest.
 */
export function getOpenFlightTracks(from: OriginPose): OpenFlightTracks {
    return [
        { ...MOTION_SPRINGS.flight, from: from.x, velocity: 0, target: 0 },
        { ...MOTION_SPRINGS.flightY, from: from.y, velocity: 0, target: 0 },
        {
            ...MOTION_SPRINGS.flightScale,
            ...SCALE_REST,
            from: from.scaleX,
            velocity: 0,
            target: 1,
        },
        {
            ...MOTION_SPRINGS.flightScale,
            ...SCALE_REST,
            from: from.scaleY,
            velocity: 0,
            target: 1,
        },
    ];
}

/**
 * A stage box on a flight (a plugin's crop around the slides): where it
 * starts, how fast, where it lands, in px of translation. Its tracks
 * follow the slide's four in a flight's track list, x then y per box.
 */
export interface FlightBoxState {
    from: { x: number; y: number };
    velocity: { x: number; y: number };
    target: { x: number; y: number };
}

/** The tracks a flight's stage boxes add: x on `springX`, y on `springY`, per box. */
export function getBoxFlightTracks(
    boxes: ReadonlyArray<FlightBoxState>,
    springX: MotionSpring,
    springY: MotionSpring,
): FlightTrack[] {
    const tracks: FlightTrack[] = [];
    boxes.forEach((box) => {
        tracks.push(
            {
                ...springX,
                from: box.from.x,
                velocity: box.velocity.x,
                target: box.target.x,
            },
            {
                ...springY,
                from: box.from.y,
                velocity: box.velocity.y,
                target: box.target.y,
            },
        );
    });
    return tracks;
}

/** The boxes of an opening flight: from their shifts at the crop to rest. */
export function getOpenBoxStates(
    shifts: ReadonlyArray<{ x: number; y: number }>,
): FlightBoxState[] {
    return shifts.map((shift) => ({
        from: { x: shift.x, y: shift.y },
        velocity: { x: 0, y: 0 },
        target: { x: 0, y: 0 },
    }));
}

let openFlightDuration: number | undefined;

/** An upper bound, ms, for the open flight to rest (1% band, from rest). */
export function getOpenFlightDuration(): number {
    if (openFlightDuration === undefined) {
        openFlightDuration = Math.max(
            getSpringSettleTime(MOTION_SPRINGS.flight),
            getSpringSettleTime(MOTION_SPRINGS.flightY),
            getSpringSettleTime(MOTION_SPRINGS.flightScale),
        );
    }
    return openFlightDuration;
}

/**
 * Where a running flight is at `tMs` after its start: each track's
 * position and velocity from the closed form, so a flight interrupted
 * (a close during the open) hands its motion to the next one.
 */
export function getFlightStateAt(
    tracks: ReadonlyArray<FlightTrack>,
    tMs: number,
): { values: number[]; velocities: number[] } {
    const states = tracks.map((track) =>
        springStateAt(track.from, track.velocity, track.target, track, tMs),
    );
    return {
        values: states.map((s) => s.position),
        velocities: states.map((s) => s.velocity),
    };
}

/**
 * The shadow under a flying photo: elevation follows altitude, so its
 * opacity rises from nothing to a peak at mid-flight and back. Drawn by
 * the stylesheet as a blurred dark box under the photo, for the flight
 * alone. Feel constants.
 */
export const FLIGHT_SHADOW = {
    blurPx: 22,
    /** The peak opacity of the open flight's shadow. */
    openPeak: 0.85,
    /** The peak of the close flight's shadow: it leaves a little lighter. */
    closePeak: 0.7,
} as const;

/** The shadow's opacity at `progress` (0 to 1) of an open or a close flight. */
export function getFlightShadowOpacity(
    progress: number,
    closing = false,
): number {
    const p = Math.min(Math.max(progress, 0), 1);
    const peak = closing ? FLIGHT_SHADOW.closePeak : FLIGHT_SHADOW.openPeak;
    return Math.sin(Math.PI * p) * peak;
}

/** A box in viewport px, as `getBoundingClientRect` reports it. */
export interface RefitRect {
    left: number;
    top: number;
    width: number;
    height: number;
}

/**
 * A refit's pose: where the photo's last fit sits relative to its new
 * one, as a translate (px) and a uniform scale about the centre. The
 * fit keeps the aspect, so one scale is enough.
 */
export interface RefitPose {
    x: number;
    y: number;
    scale: number;
}

/** A refit's velocity: px/ms on x and y, scale per ms. */
export type RefitVelocity = RefitPose;

/** Below this travel (px) and scale change a relayout is not worth a spring. */
export const REFIT_MIN_TRAVEL_PX = 1;
export const REFIT_MIN_SCALE_CHANGE = 0.005;

const REFIT_REST_VELOCITY: RefitVelocity = { x: 0, y: 0, scale: 0 };

function isRect(rect: RefitRect): boolean {
    return (
        Number.isFinite(rect.left) &&
        Number.isFinite(rect.top) &&
        Number.isFinite(rect.width) &&
        Number.isFinite(rect.height) &&
        rect.width > 0 &&
        rect.height > 0
    );
}

/**
 * The inverse of a relayout: the transform that, applied to the photo in
 * its new fit (`to`), shows it where its old fit (`from`) was. The FLIP
 * step a refit springs back from. `null` when either box is empty or
 * not a number (nothing laid out yet, a hidden slide).
 */
export function getRefitPose(from: RefitRect, to: RefitRect): RefitPose | null {
    if (!isRect(from) || !isRect(to)) {
        return null;
    }
    return {
        x: from.left + from.width / 2 - (to.left + to.width / 2),
        y: from.top + from.height / 2 - (to.top + to.height / 2),
        scale: from.width / to.width,
    };
}

/** Whether a refit pose moves the photo enough to spring (see the thresholds). */
export function isRefitNeeded(pose: RefitPose): boolean {
    return (
        Math.abs(pose.x) >= REFIT_MIN_TRAVEL_PX ||
        Math.abs(pose.y) >= REFIT_MIN_TRAVEL_PX ||
        Math.abs(pose.scale - 1) >= REFIT_MIN_SCALE_CHANGE
    );
}

/** The box a photo at rest in `rest` occupies under `pose`. */
export function getRefitRect(rest: RefitRect, pose: RefitPose): RefitRect {
    const width = rest.width * pose.scale;
    const height = rest.height * pose.scale;
    return {
        left: rest.left + rest.width / 2 + pose.x - width / 2,
        top: rest.top + rest.height / 2 + pose.y - height / 2,
        width,
        height,
    };
}

/** A refit's tracks, in order: x, y, scale, all on `glide`. */
export type RefitTracks = [FlightTrack, FlightTrack, FlightTrack];

/**
 * The refit spring: from the inverse pose to rest on `glide`, the
 * slides' own spring, so a photo refit on a resize, an orientation
 * change, the fullscreen toggle or an inline maximize moves the way a
 * slide settles. A refit that interrupts one carries its velocity.
 */
export function getRefitTracks(
    pose: RefitPose,
    velocity: RefitVelocity = REFIT_REST_VELOCITY,
): RefitTracks {
    return [
        {
            ...MOTION_SPRINGS.glide,
            from: pose.x,
            velocity: velocity.x,
            target: 0,
        },
        {
            ...MOTION_SPRINGS.glide,
            from: pose.y,
            velocity: velocity.y,
            target: 0,
        },
        {
            ...MOTION_SPRINGS.glide,
            ...SCALE_REST,
            from: pose.scale,
            velocity: velocity.scale,
            target: 1,
        },
    ];
}

/**
 * A refit interrupted by another relayout: `tMs` into tracks aimed at
 * `prevRest`, the photo is somewhere between its old fit and that rest;
 * the layout now puts its rest at `nextRest`. The pose and velocity of
 * the next refit, relative to the new rest, so the photo keeps moving
 * from where it is (a window dragged by its edge resizes continuously).
 */
export function retargetRefit(
    tracks: RefitTracks,
    tMs: number,
    prevRest: RefitRect,
    nextRest: RefitRect,
): { pose: RefitPose; velocity: RefitVelocity } | null {
    const [sx, sy, ss] = tracks.map((track) =>
        springStateAt(track.from, track.velocity, track.target, track, tMs),
    ) as [SpringState, SpringState, SpringState];
    const visual = getRefitRect(prevRest, {
        x: sx.position,
        y: sy.position,
        scale: ss.position,
    });
    const pose = getRefitPose(visual, nextRest);
    if (!pose) {
        return null;
    }
    // The scale track measures the photo against its rest width: the
    // same growth per ms is a different rate against the new one.
    return {
        pose,
        velocity: {
            x: sx.velocity,
            y: sy.velocity,
            scale: (ss.velocity * prevRest.width) / nextRest.width,
        },
    };
}

/**
 * A rotate plugin's pose: the wrapper's angle (degrees, cumulative so
 * a turn past 360 keeps going the same way) and its two scales (the
 * flips' signs times the fit scale a 90°/270° turn needs).
 */
export interface RotatePose {
    angle: number;
    scaleX: number;
    scaleY: number;
}

/** A rotate pose's velocity: degrees per ms, scale per ms. */
export type RotateVelocity = RotatePose;

const ROTATE_REST_VELOCITY: RotateVelocity = { angle: 0, scaleX: 0, scaleY: 0 };

/** A turn's tracks, in order: angle, scale x, scale y. */
export type RotateTracks = [FlightTrack, FlightTrack, FlightTrack];

/**
 * A rotate or flip as springs: from the pose shown to the one asked
 * for, on `spring` (the plugin derives it from its speed setting, so a
 * turn settles in that time). A press during a turn passes the running
 * pose and velocity, so the turn continues from where it is.
 */
export function getRotateTracks(
    from: RotatePose,
    to: RotatePose,
    spring: MotionSpring,
    velocity: RotateVelocity = ROTATE_REST_VELOCITY,
): RotateTracks {
    return [
        {
            ...spring,
            from: from.angle,
            velocity: velocity.angle,
            target: to.angle,
        },
        {
            ...spring,
            ...SCALE_REST,
            from: from.scaleX,
            velocity: velocity.scaleX,
            target: to.scaleX,
        },
        {
            ...spring,
            ...SCALE_REST,
            from: from.scaleY,
            velocity: velocity.scaleY,
            target: to.scaleY,
        },
    ];
}

/** Where a running turn is at `tMs`: its pose and velocity. */
export function getRotateStateAt(
    tracks: RotateTracks,
    tMs: number,
): { pose: RotatePose; velocity: RotateVelocity } {
    const { values, velocities } = getFlightStateAt(tracks, tMs);
    return {
        pose: { angle: values[0]!, scaleX: values[1]!, scaleY: values[2]! },
        velocity: {
            angle: velocities[0]!,
            scaleX: velocities[1]!,
            scaleY: velocities[2]!,
        },
    };
}

/** The wrapper's transform for a pose: `rotate(…deg) scale3d(x, y, 1)`. */
export function formatRotateTransform(pose: RotatePose): string {
    return `rotate(${pose.angle}deg) scale3d(${pose.scaleX}, ${pose.scaleY}, 1)`;
}

/**
 * The zoom plugin's pose: the image's scale and the wrap's pan, px. A
 * toggle (a double tap, a double click, the zoom buttons, actual size)
 * moves all three at once.
 */
export interface ZoomPose {
    scale: number;
    x: number;
    y: number;
}

/** A zoom pose's velocity: scale per ms, px per ms. */
export type ZoomVelocity = ZoomPose;

const ZOOM_REST_VELOCITY: ZoomVelocity = { scale: 0, x: 0, y: 0 };

/** A zoom toggle's tracks, in order: scale, x, y. */
export type ZoomTracks = [FlightTrack, FlightTrack, FlightTrack];

/**
 * A zoom toggle as springs: from the pose shown to the one asked for,
 * on `glide`, the slides' own spring, so a double tap settles the way a
 * slide does instead of overshooting on a bezier. A toggle during a
 * running spring (a release, a settle, another toggle) passes the
 * running pose and velocity, so the image continues from where it is.
 */
export function getZoomToggleTracks(
    from: ZoomPose,
    to: ZoomPose,
    velocity: ZoomVelocity = ZOOM_REST_VELOCITY,
): ZoomTracks {
    return [
        {
            ...MOTION_SPRINGS.glide,
            ...SCALE_REST,
            from: from.scale,
            velocity: velocity.scale,
            target: to.scale,
        },
        {
            ...MOTION_SPRINGS.glide,
            from: from.x,
            velocity: velocity.x,
            target: to.x,
        },
        {
            ...MOTION_SPRINGS.glide,
            from: from.y,
            velocity: velocity.y,
            target: to.y,
        },
    ];
}

/**
 * Where a running zoom spring is at `tMs`: its pose and velocity, from
 * tracks in the toggle's order (scale, x, y), whichever spring runs
 * them.
 */
export function getZoomStateAt(
    tracks: ReadonlyArray<FlightTrack>,
    tMs: number,
): { pose: ZoomPose; velocity: ZoomVelocity } {
    const { values, velocities } = getFlightStateAt(tracks, tMs);
    return {
        pose: { scale: values[0]!, x: values[1]!, y: values[2]! },
        velocity: {
            scale: velocities[0]!,
            x: velocities[1]!,
            y: velocities[2]!,
        },
    };
}

let flightChromeEnterMs: number | undefined;

/**
 * When the chrome may enter during a spring open: the moment the scale
 * track has come 65% of the way (see `CHROME_CHOREOGRAPHY.enterAt`),
 * from the closed form, so it does not depend on where the flight
 * started.
 */
export function getFlightChromeEnterMs(enterAt = 0.65): number {
    if (enterAt === 0.65) {
        if (flightChromeEnterMs === undefined) {
            flightChromeEnterMs = springTimeAt(
                MOTION_SPRINGS.flightScale,
                enterAt,
            );
        }
        return flightChromeEnterMs;
    }
    return springTimeAt(MOTION_SPRINGS.flightScale, enterAt);
}

let closeFlightDuration: number | undefined;

/** An upper bound, ms, for a close fling to rest (1% band, from rest). */
export function getCloseFlightDuration(): number {
    if (closeFlightDuration === undefined) {
        closeFlightDuration = Math.max(
            getSpringSettleTime(MOTION_SPRINGS.flightOut),
            getSpringSettleTime(MOTION_SPRINGS.flightOutY),
            getSpringSettleTime(MOTION_SPRINGS.flightScaleOut),
        );
    }
    return closeFlightDuration;
}
