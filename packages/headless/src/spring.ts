/**
 * Gesture-release physics: momentum projection and a damped-spring
 * stepper. Releases compute where momentum would land (`project`),
 * clamp that into bounds, and animate there with a spring seeded by the
 * live release velocity — velocity stays continuous across the
 * finger-lift boundary, which is most of what native feel is.
 *
 * The stepper advances the standard damped harmonic oscillator by its
 * closed-form solution over each frame, so step size never affects the
 * trajectory and the state (position + velocity) can re-seed a new
 * spring at any interruption point.
 */

export interface SpringState {
    position: number;
    /** px per ms (same unit as the windowed gesture velocity). */
    velocity: number;
}

export interface SpringConfig {
    /** 1 = never overshoot; < 1 overshoots and returns. */
    dampingRatio?: number;
    /** Rad/s — higher settles faster. */
    naturalFrequency?: number;
}

/** Settling toward an in-bounds target: no overshoot. */
export const SPRING_SETTLE_DAMPING = 1;

/** Settling against a clamped bound: one soft bounce. */
export const SPRING_BOUNCE_DAMPING = 0.82;

export const SPRING_NATURAL_FREQUENCY = 12;

/**
 * Momentum projection: how far a release keeps traveling when it loses
 * `1 - decelerationRate` of its velocity every millisecond (the classic
 * scroll-view constant; 0.995 ≈ half a percent per ms).
 */
export const DECELERATION_RATE = 0.995;

export function project(
    velocity: number,
    decelerationRate: number = DECELERATION_RATE,
): number {
    return (velocity * decelerationRate) / (1 - decelerationRate);
}

/**
 * Advance a spring toward `target` by `dtMs`, exactly (closed form with
 * the current state as initial conditions).
 */
export function stepSpring(
    state: SpringState,
    target: number,
    dtMs: number,
    {
        dampingRatio = SPRING_SETTLE_DAMPING,
        naturalFrequency = SPRING_NATURAL_FREQUENCY,
    }: SpringConfig = {},
): SpringState {
    const t = dtMs / 1000;
    const w0 = naturalFrequency;
    const zeta = Math.min(dampingRatio, 1);
    const x0 = state.position - target;
    const v0 = state.velocity * 1000; // px/s for the oscillator
    const decay = Math.exp(-zeta * w0 * t);

    let x: number;
    let v: number;
    if (zeta < 1) {
        const wd = w0 * Math.sqrt(1 - zeta * zeta);
        const a = x0;
        const b = (v0 + zeta * w0 * x0) / wd;
        const cos = Math.cos(wd * t);
        const sin = Math.sin(wd * t);
        x = decay * (a * cos + b * sin);
        v =
            decay *
            ((b * wd - zeta * w0 * a) * cos - (a * wd + zeta * w0 * b) * sin);
    } else {
        const b = v0 + w0 * x0;
        x = decay * (x0 + b * t);
        v = decay * (b - w0 * (x0 + b * t));
    }
    return { position: target + x, velocity: v / 1000 };
}

/** Whether a spring is close enough to stop animating. */
export function isSpringSettled(
    state: SpringState,
    target: number,
    restDelta = 0.3,
    restVelocity = 0.012,
): boolean {
    return (
        Math.abs(state.position - target) < restDelta &&
        Math.abs(state.velocity) < restVelocity
    );
}

/** A release sampled ahead of time: the position at each sample time. */
export interface SpringSamples {
    /** Total duration, ms: the last sample time. */
    duration: number;
    /** Sample times, ms, from 0; dense at first, coarser along the tail. */
    times: number[];
    /** The position at each time; the last one is the target. */
    positions: number[];
}

export interface SampleReleaseOptions {
    /** The sampling interval at the start, ms. */
    stepMs?: number;
    /** Rest bands, in the spring's own units (see `isSpringSettled`). */
    restDelta?: number;
    restVelocity?: number;
    /** A safety cap on the sampled duration, ms. */
    maxMs?: number;
}

/**
 * The interval between samples `elapsedMs` into a release: the spring
 * bends most as it leaves, where a straight segment between samples
 * would cut its curve, and runs nearly straight along its tail. The
 * base step holds for the first twenty steps, doubles for the next
 * twenty and doubles again after that.
 */
export function sampleStepAt(elapsedMs: number, stepMs: number): number {
    if (elapsedMs < stepMs * 20) {
        return stepMs;
    }
    if (elapsedMs < stepMs * 40) {
        return stepMs * 2;
    }
    return stepMs * 4;
}

/**
 * Sample a release in advance: once the finger lifts the rest of the
 * motion is decided, and the closed form gives the position at every
 * sample. A renderer turns the samples into a compositor animation so a
 * busy main thread cannot stall the motion; `springStateAt` tells where
 * it is at any instant for a grab or a retarget.
 */
export function sampleRelease(
    from: number,
    velocity: number,
    target: number,
    config: SpringConfig = {},
    {
        stepMs = 8,
        restDelta,
        restVelocity,
        maxMs = 5000,
    }: SampleReleaseOptions = {},
): SpringSamples {
    const times = [0];
    const positions = [from];
    let state: SpringState = { position: from, velocity };
    let elapsed = 0;
    for (;;) {
        if (isSpringSettled(state, target, restDelta, restVelocity)) {
            break;
        }
        const step = sampleStepAt(elapsed, stepMs);
        if (elapsed + step > maxMs) {
            break;
        }
        state = stepSpring(state, target, step, config);
        elapsed += step;
        times.push(elapsed);
        positions.push(state.position);
    }
    // Rest exactly on the target: the compositor holds the last frame.
    positions[positions.length - 1] = target;
    return { duration: elapsed, times, positions };
}

/** The spring's state `tMs` after a release from `from` at `velocity`. */
export function springStateAt(
    from: number,
    velocity: number,
    target: number,
    config: SpringConfig = {},
    tMs: number,
): SpringState {
    return stepSpring(
        { position: from, velocity },
        target,
        Math.max(tMs, 0),
        config,
    );
}
