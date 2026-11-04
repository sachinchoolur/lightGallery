import {
    FOLLOWER_MAX_STEP_MS,
    MOTION_SPRINGS,
    createFollower,
    getCounterRollTransform,
    getIndicatorPosition,
    getMotionTimeScale,
    getPagerWorm,
    getRingFrame,
    getRingParts,
    getWormParts,
    type CounterRoll,
    type IndicatorParts,
    type IndicatorTravel,
    type MotionPreference,
} from '@lightgallery/headless';

/**
 * The scrubbed indicators' DOM drivers: the counter's rolling column,
 * the thumbnail ring on its follower, the pager's capsule. Each writes
 * styles only, once per frame, from the navigation's travel the
 * gesture layer publishes; the framework renders the elements and
 * hands them over. Identical in every framework package.
 */

/**
 * The three parts of a ring or a capsule (a cap, the body, a cap), the
 * element's children in order. Their transforms are written inline: a
 * browser applies these every frame, where a stylesheet transform
 * derived from a custom property was held on a stale frame by Safari
 * on iOS.
 */
function writeParts(el: HTMLElement, parts: IndicatorParts): void {
    const [lead, body, trail] = el.children as unknown as HTMLElement[];
    if (lead) lead.style.transform = parts.lead;
    if (body) body.style.transform = parts.body;
    if (trail) trail.style.transform = parts.trail;
}

/** The counter's column: rebuilt only when the pair changes, lifted by one transform. */
export interface CounterRollDriver {
    /** The `.lg-counter-roll` element, or null once it is gone. */
    attach(el: HTMLElement | null): void;
    render(roll: CounterRoll): void;
}

export function createCounterRoll(): CounterRollDriver {
    let el: HTMLElement | null = null;
    let numbers = '';
    return {
        attach(next) {
            if (next !== el) {
                el = next;
                numbers = '';
            }
        },
        render(roll) {
            if (!el) {
                return;
            }
            const key = roll.numbers.join(',');
            if (key !== numbers) {
                numbers = key;
                el.innerHTML = roll.numbers
                    .map((n) => `<i data-lg-n="${n + 1}"></i>`)
                    .join('');
            }
            el.style.transform = getCounterRollTransform(roll.offset);
        },
    };
}

/** How an indicator reaches a slide: at once, or on its spring. */
export type IndicatorMove = 'jump' | 'glide';

export interface RingDriverOptions {
    /** The `.lg-thumb-ring` element. */
    el: () => HTMLElement | null;
    thumbWidth: () => number;
    /** The left edge, px within the strip, of the thumb at a fractional index. */
    xAt: (position: number) => number;
    motion: () => MotionPreference;
}

export interface RingDriver {
    /** Send the ring to a slide: at once (a drag, a scrub, reduced motion) or on the snap spring. */
    move(position: number, how: IndicatorMove): void;
    /** The navigation's travel: a drag places the ring, a flight is followed. */
    onTravel(travel: IndicatorTravel): void;
    /** Stop the frame loop (unmount). */
    stop(): void;
}

/**
 * The ring that marks the current thumb: it glides between thumbs on
 * the snap spring, keeps its velocity when retargeted mid-glide and
 * stretches with its speed; a drag places it directly.
 */
export function createRingDriver(options: RingDriverOptions): RingDriver {
    const follower = createFollower(MOTION_SPRINGS.snap);
    let frame = 0;
    let lastTime = 0;
    const paint = (x: number, velocity: number) => {
        const el = options.el();
        if (!el) {
            return;
        }
        writeParts(
            el,
            getRingParts(getRingFrame(x, velocity, options.thumbWidth())),
        );
    };
    const stop = () => {
        if (frame) {
            cancelAnimationFrame(frame);
            frame = 0;
        }
    };
    const step = () => {
        // Date.now over the rAF timestamp: the clock the spring runner
        // steps on (and the one fake timers drive in tests). The first
        // frame covers one typical frame; a frame after a stall covers
        // the time that passed, up to the snap spring's own settle, so
        // the ring lands where the slides already are instead of
        // replaying the pause. The motion lab's time scale stretches
        // the step.
        const now = Date.now();
        const dt =
            (lastTime
                ? Math.min(FOLLOWER_MAX_STEP_MS, Math.max(0, now - lastTime))
                : 16) * getMotionTimeScale();
        lastTime = now;
        const settled = follower.step(dt);
        paint(follower.state.position, follower.state.velocity);
        frame = settled ? 0 : requestAnimationFrame(step);
    };
    const move = (position: number, how: IndicatorMove) => {
        const x = options.xAt(position);
        if (how === 'jump' || options.motion() === 'reduced') {
            stop();
            follower.jump(x);
            paint(x, 0);
            return;
        }
        follower.retarget(x);
        if (!frame) {
            lastTime = 0;
            frame = requestAnimationFrame(step);
        }
    };
    return {
        move,
        stop,
        onTravel(travel) {
            move(
                getIndicatorPosition(travel, options.motion()),
                travel.phase === 'drag' ? 'jump' : 'glide',
            );
        },
    };
}

export interface WormDriverOptions {
    /** The `.lg-pager-worm` element. */
    el: () => HTMLElement | null;
    /** The dot row (`.lg-pager-outer`), measured once it is on screen. */
    row: () => HTMLElement | null;
    motion: () => MotionPreference;
}

export interface WormDriver {
    /** The capsule at a fractional position along the row. */
    paint(position: number): void;
    onTravel(travel: IndicatorTravel): void;
    /** The dots moved (a resize, a rebuild): measure again. */
    invalidate(): void;
}

/**
 * The pager's active mark: a capsule that stretches toward the
 * neighbour with the navigation and contracts on arrival. The dots'
 * geometry (the first dot's left edge, the pitch, negative when the row
 * reads right to left) is measured once the row is on screen; a theme
 * may size the dots as it likes.
 */
export function createWormDriver(options: WormDriverOptions): WormDriver {
    let dots: { first: number; pitch: number } | undefined;
    const measure = () => {
        if (dots) {
            return dots;
        }
        const row = options.row();
        const conts = row
            ? Array.from(row.querySelectorAll<HTMLElement>('.lg-pager-cont'))
            : [];
        const first = conts[0];
        if (!first || !first.offsetWidth) {
            return undefined;
        }
        const dot = first.querySelector<HTMLElement>('.lg-pager');
        const second = conts[1];
        dots = {
            first: first.offsetLeft + (dot ? dot.offsetLeft : 0),
            pitch: second ? second.offsetLeft - first.offsetLeft : 0,
        };
        return dots;
    };
    const paint = (position: number) => {
        const el = options.el();
        const geometry = measure();
        if (!el || !geometry) {
            return;
        }
        const worm = getPagerWorm(position, Math.abs(geometry.pitch));
        const x =
            geometry.pitch < 0
                ? geometry.first - worm.x - worm.stretch
                : geometry.first + worm.x;
        writeParts(el, getWormParts(x, worm.stretch));
    };
    return {
        paint,
        invalidate() {
            dots = undefined;
        },
        onTravel(travel) {
            paint(getIndicatorPosition(travel, options.motion()));
        },
    };
}
