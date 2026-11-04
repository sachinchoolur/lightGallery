import {
    getMotionHandOff,
    getMotionTimeScale,
    getSpringObserver,
    isSpringSettled,
    sampleStepAt,
    stepSpring,
    type Position,
    type PositionStep,
    type SpringConfig,
    type SpringState,
} from '@lightgallery/headless';

/**
 * Drivers for the shared spring math. The math (and therefore the
 * feel) lives in @lightgallery/headless; this file only owns scheduling.
 *
 * A release is decided the moment the finger lifts: the closed-form
 * spring knows the position at every instant. Given the elements a
 * frame writer touches, the runner samples the whole motion once,
 * records the writer's inline transform and opacity at every sample,
 * and hands each element a Web Animation. The compositor then plays it
 * at the display's own refresh rate, and a busy main thread (an
 * afterSlide handler, an image decode) cannot stall the slides. Where
 * `Element.animate` is missing, or the writer has side effects, the
 * spring steps frame by frame in requestAnimationFrame as before.
 */

export interface SpringTrack extends SpringConfig {
    from: number;
    /** Seed velocity, px/ms, the gesture's windowed release velocity. */
    velocity: number;
    target: number;
    /**
     * The track's own rest band (a scale track's `SCALE_REST`); without
     * one the pixel band applies.
     */
    restDelta?: number;
    restVelocity?: number;
}

/** The elements a pure frame writer touches: they go to the compositor. */
export interface HandOff {
    elements: ReadonlyArray<HTMLElement | null | undefined>;
    /**
     * Anything a frame changes besides styles (a caption swap): called
     * per frame with the values at the animation's time while the
     * compositor plays, never replayed for sampling.
     */
    onTick?: (values: number[]) => void;
}

/** A position flight's hand-off: a pure writer for one position. */
export interface FlightHandOff extends HandOff {
    render: (position: number) => void;
}

/** Frame gap clamp so a background-tab pause cannot teleport a spring. */
const MAX_FRAME_MS = 64;

/** Sampling interval of a handed-off release as it leaves, ms (see `sampleStepAt`). */
const SAMPLE_STEP_MS = 8;

function canHandOff(handOff: HandOff | undefined): handOff is HandOff {
    return (
        !!handOff &&
        getMotionHandOff() &&
        typeof Element !== 'undefined' &&
        typeof Element.prototype.animate === 'function' &&
        handOff.elements.some((el) => !!el)
    );
}

interface Recorded {
    el: HTMLElement;
    keyframes: Keyframe[];
}

/** The edge shade a stack frame writes per slide (see `hasShadeFrame`). */
const SHADE = '--lg-shade';

/**
 * A custom property animates (interpolates) only once registered, which
 * the stylesheet does with `@property` where the engine supports it.
 */
function canAnimateShade(): boolean {
    const css = (globalThis as { CSS?: { registerProperty?: unknown } }).CSS;
    return typeof css?.registerProperty === 'function';
}

/**
 * Replay the writer at every sample and read the inline transform and
 * opacity it leaves on each element (an inline-style read, no layout).
 * Leaves the elements at the first sample.
 */
function record<T>(
    handOff: HandOff,
    frames: T[],
    times: number[],
    render: (frame: T) => void,
): Recorded[] {
    const els = handOff.elements.filter((el): el is HTMLElement => !!el);
    const lists: Keyframe[][] = els.map(() => []);
    const duration = times[times.length - 1] || 1;
    frames.forEach((frame, k) => {
        render(frame);
        els.forEach((el, i) => {
            lists[i]!.push({
                offset: times[k]! / duration,
                transform: el.style.transform,
                opacity: el.style.opacity,
                [SHADE]: el.style.getPropertyValue(SHADE),
            });
        });
    });
    render(frames[0]!);
    return els.map((el, i) => {
        // A property the writer never set on this element stays out of
        // its keyframes; one it set in some frames reads as its default
        // in the others.
        const keyframes = lists[i]!;
        const hasTransform = keyframes.some((k) => k.transform);
        const hasOpacity = keyframes.some((k) => k.opacity);
        // The edge shade rides along only where the property is
        // registered (its animation interpolates): elsewhere the inline
        // value of the first sample holds until the settle clears it.
        const hasShade = canAnimateShade() && keyframes.some((k) => k[SHADE]);
        return {
            el,
            keyframes: keyframes.map((k) => {
                const frame: Keyframe = { offset: k.offset };
                if (hasTransform) {
                    frame.transform = k.transform || 'none';
                }
                if (hasOpacity) {
                    frame.opacity = k.opacity || '1';
                }
                if (hasShade) {
                    frame[SHADE] = k[SHADE] || '0';
                }
                return frame;
            }),
        };
    });
}

/**
 * Settle the elements' base style once the animations are gone, before
 * the caller lifts a transition kill. The last frame is written inline
 * and the animations are cancelled in one task; a style change event
 * in that same task still sees the inline pose the recorder left (the
 * first sample) as the before-change style, and an engine with a CSS
 * transition on the property then runs it from there: the whole flight
 * again. A forced style read in between makes the inline write its own
 * event, with nothing left to transition.
 */
function settleStyles(recorded: Recorded[]): void {
    recorded.forEach(({ el }) => {
        void getComputedStyle(el).transform;
    });
}

function animate(recorded: Recorded[], duration: number): Animation[] {
    return recorded.map(({ el, keyframes }) => {
        const animation = el.animate(keyframes, {
            duration,
            easing: 'linear',
            fill: 'forwards',
        });
        // The motion lab's slow motion applies to the compositor too.
        animation.playbackRate = getMotionTimeScale();
        return animation;
    });
}

/** The animation's own clock, ms (null before it starts). */
function currentTimeOf(animations: Animation[]): number {
    const time = animations[0]?.currentTime;
    return typeof time === 'number' ? time : 0;
}

/** Sample every track together until all of them rest (see `sampleStepAt`). */
function sampleTracks(tracks: SpringTrack[]): {
    duration: number;
    times: number[];
    frames: number[][];
} {
    let states: SpringState[] = tracks.map((t) => ({
        position: t.from,
        velocity: t.velocity,
    }));
    const times = [0];
    const frames: number[][] = [states.map((s) => s.position)];
    let elapsed = 0;
    const settled = () =>
        states.every((s, i) =>
            isSpringSettled(
                s,
                tracks[i]!.target,
                tracks[i]!.restDelta,
                tracks[i]!.restVelocity,
            ),
        );
    while (!settled() && elapsed < 5000) {
        const step = sampleStepAt(elapsed, SAMPLE_STEP_MS);
        states = states.map((s, i) =>
            stepSpring(s, tracks[i]!.target, step, tracks[i]!),
        );
        elapsed += step;
        times.push(elapsed);
        frames.push(states.map((s) => s.position));
    }
    frames[frames.length - 1] = tracks.map((t) => t.target);
    return { duration: elapsed, times, frames };
}

/** The values at `tMs` along sampled frames, interpolated between samples. */
function valuesAt(frames: number[][], times: number[], tMs: number): number[] {
    let hi = 1;
    while (hi < times.length - 1 && times[hi]! < tMs) {
        hi++;
    }
    const lo = Math.max(hi - 1, 0);
    const span = times[hi]! - times[lo]!;
    const f =
        span > 0 ? Math.max(0, Math.min((tMs - times[lo]!) / span, 1)) : 0;
    return frames[lo]!.map((v, i) => v + (frames[hi]![i]! - v) * f);
}

/**
 * Run one spring per track and hand the values to the caller's frame
 * writer. With a `handOff` (and a pure writer) the motion runs on the
 * compositor; the writer is replayed for sampling, called with the
 * final values at the end, and with the values at the moment of a
 * cancel. Returns a cancel function: the inline styles hold the
 * current frame.
 */
export function runSprings(
    tracks: SpringTrack[],
    onFrame: (values: number[]) => void,
    onDone?: () => void,
    handOff?: HandOff,
): () => number {
    if (canHandOff(handOff)) {
        const { duration, times, frames } = sampleTracks(tracks);
        if (frames.length > 1) {
            const recorded = record(handOff, frames, times, onFrame);
            const animations = animate(recorded, duration);
            let done = false;
            let raf = 0;
            const onTick = handOff.onTick;
            const finish = () => {
                if (done) {
                    return;
                }
                done = true;
                cancelAnimationFrame(raf);
                const last = frames[frames.length - 1]!;
                onTick?.(last);
                onFrame(last);
                animations.forEach((a) => a.cancel());
                settleStyles(recorded);
                onDone?.();
            };
            // Side effects and the observer follow the animation's clock
            // on a loop that writes no styles.
            const tick = () => {
                if (done) {
                    return;
                }
                const values = valuesAt(
                    frames,
                    times,
                    currentTimeOf(animations),
                );
                onTick?.(values);
                getSpringObserver()?.({
                    positions: values,
                    velocities: values.map(() => 0),
                    targets: tracks.map((t) => t.target),
                    settled: false,
                });
                raf = requestAnimationFrame(tick);
            };
            if (onTick || getSpringObserver()) {
                raf = requestAnimationFrame(tick);
            }
            animations[0]!.onfinish = finish;
            // The cancel reports how far the motion had run, ms on the
            // spring's own clock, so the caller can read the closed form
            // there (a flight interrupted hands its pose and velocity on).
            return () => {
                if (done) {
                    return duration;
                }
                done = true;
                cancelAnimationFrame(raf);
                const elapsed = currentTimeOf(animations);
                const values = valuesAt(frames, times, elapsed);
                animations.forEach((a) => a.cancel());
                onFrame(values);
                settleStyles(recorded);
                return elapsed;
            };
        }
    }

    let raf = 0;
    let last = Date.now();
    let elapsed = 0;
    const states: SpringState[] = tracks.map((t) => ({
        position: t.from,
        velocity: t.velocity,
    }));
    const frame = () => {
        // Date.now over the rAF timestamp: one clock for seeding and
        // stepping (and the one fake timers drive in tests). Clamp into
        // [0, MAX]: a paused tab cannot teleport the spring and a
        // non-monotonic reading cannot blow it up (negative dt turns
        // the decay exponential).
        const now = Date.now();
        // The motion lab's time scale (1 outside a dev app) stretches
        // the step, so slow motion runs the same trajectory slower.
        const dt =
            Math.min(Math.max(now - last, 0), MAX_FRAME_MS) *
            getMotionTimeScale();
        last = now;
        elapsed += dt;
        let settled = true;
        tracks.forEach((t, i) => {
            states[i] = stepSpring(states[i]!, t.target, dt, t);
            if (
                !isSpringSettled(
                    states[i]!,
                    t.target,
                    t.restDelta,
                    t.restVelocity,
                )
            ) {
                settled = false;
            }
        });
        const observer = getSpringObserver();
        if (observer) {
            observer({
                positions: states.map((s) => s.position),
                velocities: states.map((s) => s.velocity),
                targets: tracks.map((t) => t.target),
                settled,
            });
        }
        // The frame loop carries the side effects the compositor path
        // runs on its own clock (the caption's swap, the indicators).
        if (settled) {
            const targets = tracks.map((t) => t.target);
            handOff?.onTick?.(targets);
            onFrame(targets);
            onDone?.();
            return;
        }
        const positions = states.map((s) => s.position);
        handOff?.onTick?.(positions);
        onFrame(positions);
        raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
        cancelAnimationFrame(raf);
        return elapsed;
    };
}

/**
 * Drive a position engine's flight: the engine steps, `onStep` gets
 * every step (the midpoint commit and anything else with side effects)
 * and, with a `handOff`, its pure `render` draws the position. Handed
 * off, the compositor plays the sampled flight while the engine steps
 * on the animation's own clock, so a stalled main thread delays the
 * commit's event and never the picture; on a cancel the engine is
 * brought to the animation's time and that frame is written inline.
 * Without a hand-off `render` runs per frame before `onStep`.
 */
export function runPositionFlight(
    position: Position,
    onStep: (step: PositionStep) => void,
    onDone?: () => void,
    handOff?: FlightHandOff,
): () => void {
    const report = (step: PositionStep) => {
        const observer = getSpringObserver();
        if (observer) {
            observer({
                positions: [step.state.position],
                velocities: [step.state.velocity],
                targets: [step.state.target],
                settled: step.settled,
            });
        }
    };

    if (canHandOff(handOff)) {
        const { duration, times, positions } = position.sample(SAMPLE_STEP_MS);
        if (positions.length > 1) {
            const recorded = record(handOff, positions, times, handOff.render);
            const animations = animate(recorded, duration);
            let raf = 0;
            let done = false;
            let lastTime = 0;
            // The engine follows the animation's clock, unclamped: after
            // a stall it lands exactly where the compositor is.
            const sync = (): PositionStep | null => {
                const time = currentTimeOf(animations);
                const dt = time - lastTime;
                lastTime = time;
                if (dt <= 0) {
                    return null;
                }
                const step = position.step(dt);
                report(step);
                onStep(step);
                return step;
            };
            const finish = () => {
                if (done) {
                    return;
                }
                done = true;
                cancelAnimationFrame(raf);
                const remaining = duration - lastTime;
                if (remaining > 0 && position.state.phase === 'flight') {
                    const step = position.step(remaining);
                    report(step);
                    onStep(step);
                }
                if (position.state.phase === 'flight') {
                    // Floating-point short of the rest band: one more step.
                    onStep(position.step(SAMPLE_STEP_MS));
                }
                handOff.render(positions[positions.length - 1]!);
                animations.forEach((a) => a.cancel());
                settleStyles(recorded);
                onDone?.();
            };
            const loop = () => {
                if (done) {
                    return;
                }
                const step = sync();
                if (step && (step.settled || step.state.phase !== 'flight')) {
                    finish();
                    return;
                }
                raf = requestAnimationFrame(loop);
            };
            animations[0]!.onfinish = finish;
            raf = requestAnimationFrame(loop);
            return () => {
                if (done) {
                    return;
                }
                done = true;
                cancelAnimationFrame(raf);
                sync();
                animations.forEach((a) => a.cancel());
                handOff.render(position.state.position);
                settleStyles(recorded);
            };
        }
    }

    let raf = 0;
    let last = Date.now();
    const frame = () => {
        const now = Date.now();
        const dt =
            Math.min(Math.max(now - last, 0), MAX_FRAME_MS) *
            getMotionTimeScale();
        last = now;
        const step = position.step(dt);
        report(step);
        handOff?.render(step.state.position);
        onStep(step);
        if (step.settled || step.state.phase !== 'flight') {
            onDone?.();
            return;
        }
        raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
}
