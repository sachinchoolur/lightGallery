import { MOTION_SPRINGS, getSpringSettleTime } from './motion';
import type { MotionPreference } from './settings';

/**
 * The chrome choreography: the photo arrives first, the controls second.
 * Every number is a feel constant shared by the stylesheet and every
 * runtime; the stylesheet reads them through CSS variables the runtime
 * publishes (see `getChromeTiming`).
 */
export const CHROME_CHOREOGRAPHY = {
    /** The chrome enters once the open flight has come this far. */
    enterAt: 0.65,
    /** The toolbar drops in from above, first. */
    toolbar: { y: -10, delayMs: 0 },
    /** The arrows slide in from their edges. */
    arrows: { x: 14, delayMs: 40 },
    /** The strip rises a little and fades in, its first thumbs one after another, each rising too. */
    strip: { y: 26, delayMs: 60, staggerMs: 12, staggered: 8, thumbY: 10 },
    /** The caption rises into place, last. */
    caption: { y: 8, delayMs: 80 },
    /** On close everything leaves together, this much faster, before the flight. */
    exitScale: 0.6,
    /** Reduced motion: the controls only fade, this long. */
    reducedFadeMs: 120,
} as const;

/**
 * The curve of the open and close flights while they run as CSS
 * transitions (the stylesheet's `lg-start-end-progress` rule, which
 * outranks the `lg-start-progress` one on the same slide): where the
 * flight is 65% of the way is read off this, not the `easing` setting.
 * A spring flight replaces it.
 */
export const OPEN_FLIGHT_EASING = 'cubic-bezier(0, 0, 0.25, 1)';

/** The timing a runtime publishes for the chrome of one open or close. */
export interface ChromeTiming {
    /** How long after the open starts the chrome begins to enter, ms. */
    enterDelayMs: number;
    /** One piece's entrance, ms (the snap spring's settle, or the reduced fade). */
    durationMs: number;
    /** The shared exit on close, ms. */
    exitMs: number;
    /** Between the first thumbs, ms (0 under reduced motion). */
    staggerMs: number;
    /** Whether the pieces travel; under reduced motion they only fade. */
    travels: boolean;
}

/**
 * The chrome timing for an open that takes `openMs` (the origin flight,
 * or the backdrop fade without one). `timeAt` maps the open's progress
 * to its time fraction (see `cssEasingTimeAt`; linear by default): the
 * chrome enters once the photo has come 65% of the way, not 65% of the
 * time. Under reduced motion the pieces fade without travel or stagger.
 */
export function getChromeTiming(
    openMs: number,
    motion: MotionPreference = 'full',
    timeAt: (progress: number) => number = (progress) => progress,
): ChromeTiming {
    const c = CHROME_CHOREOGRAPHY;
    const enterDelayMs = Math.max(0, Math.round(openMs * timeAt(c.enterAt)));
    if (motion === 'reduced') {
        return {
            enterDelayMs,
            durationMs: c.reducedFadeMs,
            exitMs: c.reducedFadeMs,
            staggerMs: 0,
            travels: false,
        };
    }
    const durationMs = getSpringSettleTime(MOTION_SPRINGS.snap);
    return {
        enterDelayMs,
        durationMs,
        exitMs: Math.round(durationMs * c.exitScale),
        staggerMs: c.strip.staggerMs,
        travels: true,
    };
}
