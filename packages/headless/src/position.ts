/**
 * Navigation as one number. `position` is where the gallery is in slide
 * units: 2 means slide 2 rests centred, 2.4 means the view is four
 * tenths of the way from slide 2 to slide 3. A button, a key, autoplay
 * and the finger all move this one number; a spring carries it to rest,
 * and anything that says "where am I" can read it on the way.
 *
 * Pure: a renderer steps it from its frame clock and writes
 * `getSlideFrame(mode, index − position)` for each slide it shows.
 */

import { getNavSpring, getReleaseSpring, MOTION_SPRINGS } from './motion';
import type { MotionPreference } from './settings';
import {
    isSpringSettled,
    stepSpring,
    type SpringConfig,
    sampleRelease,
    type SpringSamples,
} from './spring';

export type PositionPhase = 'rest' | 'flight' | 'held';

export interface PositionOptions {
    /** The slide the gallery starts on. */
    index: number;
    /** `speed` setting, ms: a navigation settles within 1% of its target by then. */
    speed: number;
    /** The resolved motion preference; reduced motion lands releases in `speed`. */
    motion?: MotionPreference;
}

export interface PositionState {
    /** Slide units, fractional while moving. */
    position: number;
    /** Slide units per ms. */
    velocity: number;
    /** The slide the flight (or the hold) is heading for. */
    target: number;
    /**
     * The committed index: the slide the gallery "is on". It changes when
     * the position crosses the midpoint between two slides.
     */
    index: number;
    phase: PositionPhase;
}

export interface PositionStep {
    state: PositionState;
    /** The index changed during this step: the midpoint was crossed. */
    committed: number | null;
    /** The flight came to rest during this step. */
    settled: boolean;
}

export interface Position {
    readonly state: PositionState;
    /**
     * Fly to `target` on the navigation spring (or `spring`). A flight
     * already in progress is retargeted from where it is, velocity
     * included: nothing stacks and nothing jumps.
     */
    navigate(target: number, spring?: SpringConfig): PositionState;
    /** The finger takes over wherever the position is; the spring stops. */
    grab(): PositionState;
    /** The finger moves the held position to `position` (slide units). */
    move(position: number): PositionState;
    /**
     * The finger lets go at `velocity` (slide units per ms) toward
     * `target`: the release spring carries it there.
     */
    release(target: number, velocity: number): PositionState;
    /** Land instantly on `target`, no motion (reduced motion, a programmatic jump). */
    jump(target: number): PositionState;
    /** Advance the flight by `dtMs`. A hold or a rest does not move. */
    step(dtMs: number): PositionStep;
    /**
     * The rest of the current flight sampled ahead of time (see
     * `sampleRelease`), from the state as it is; nothing moves. A
     * renderer hands the samples to the compositor and keeps stepping
     * the engine on the animation's clock for the midpoint commit.
     */
    sample(stepMs?: number): SpringSamples;
}

/** Rest bands in slide units: a thousandth of a slide, and nearly still. */
const REST_DELTA = 0.001;
const REST_VELOCITY = 0.00005;

/** The midpoint rule: the index is the nearest slide to the position. */
export function indexAtPosition(position: number): number {
    return Math.round(position);
}

export function createPosition(options: PositionOptions): Position {
    const motion = options.motion ?? 'full';
    let state: PositionState = {
        position: options.index,
        velocity: 0,
        target: options.index,
        index: options.index,
        phase: 'rest',
    };
    let spring: SpringConfig = getNavSpring(options.speed);

    const set = (next: Partial<PositionState>): PositionState => {
        state = { ...state, ...next };
        return state;
    };

    return {
        get state() {
            return state;
        },
        navigate(target, config) {
            spring = config ?? getNavSpring(options.speed);
            if (state.phase === 'held') {
                // A navigation while held: the finger owns the position;
                // the flight starts when it lets go.
                return set({ target });
            }
            return set({ target, phase: 'flight' });
        },
        grab() {
            return set({ phase: 'held', velocity: 0 });
        },
        move(position) {
            if (state.phase !== 'held') {
                return state;
            }
            const index = indexAtPosition(position);
            return set({ position, index });
        },
        release(target, velocity) {
            spring = getReleaseSpring(motion, options.speed);
            return set({ target, velocity, phase: 'flight' });
        },
        jump(target) {
            return set({
                position: target,
                velocity: 0,
                target,
                index: target,
                phase: 'rest',
            });
        },
        sample(stepMs = 8) {
            if (state.phase !== 'flight') {
                return {
                    duration: 0,
                    times: [0],
                    positions: [state.position],
                };
            }
            return sampleRelease(
                state.position,
                state.velocity,
                state.target,
                spring,
                {
                    stepMs,
                    restDelta: REST_DELTA,
                    restVelocity: REST_VELOCITY,
                },
            );
        },
        step(dtMs) {
            if (state.phase !== 'flight') {
                return { state, committed: null, settled: false };
            }
            const before = state.index;
            const next = stepSpring(
                { position: state.position, velocity: state.velocity },
                state.target,
                dtMs,
                spring,
            );
            const settled = isSpringSettled(
                next,
                state.target,
                REST_DELTA,
                REST_VELOCITY,
            );
            const position = settled ? state.target : next.position;
            const index = indexAtPosition(position);
            set({
                position,
                velocity: settled ? 0 : next.velocity,
                index,
                phase: settled ? 'rest' : 'flight',
            });
            return {
                state,
                committed: index !== before ? index : null,
                settled,
            };
        },
    };
}

/** The glide token, for renderers that spring a position by hand. */
export const POSITION_GLIDE = MOTION_SPRINGS.glide;
