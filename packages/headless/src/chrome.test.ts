import { describe, expect, it } from 'vitest';

import {
    CHROME_CHOREOGRAPHY,
    OPEN_FLIGHT_EASING,
    getChromeTiming,
} from './chrome';
import { bezierTimeAt, cssEasingTimeAt, parseCssEasing } from './easing';
import { MOTION_SPRINGS, getSpringSettleTime } from './motion';

describe('getChromeTiming', () => {
    it('enters once the open has come 65% of the way, on the snap spring', () => {
        const timing = getChromeTiming(400);
        expect(timing.enterDelayMs).toBe(260);
        expect(timing.durationMs).toBe(
            getSpringSettleTime(MOTION_SPRINGS.snap),
        );
        expect(timing.staggerMs).toBe(12);
        expect(timing.travels).toBe(true);
    });

    it('leaves faster than it arrives', () => {
        const timing = getChromeTiming(400);
        expect(timing.exitMs).toBe(Math.round(timing.durationMs * 0.6));
        expect(timing.exitMs).toBeLessThan(timing.durationMs);
    });

    it('only fades, briefly, under reduced motion', () => {
        const timing = getChromeTiming(200, 'reduced');
        expect(timing).toEqual({
            enterDelayMs: 130,
            durationMs: 120,
            exitMs: 120,
            staggerMs: 0,
            travels: false,
        });
    });

    it('enters at 65% of the distance, which an eased flight reaches early', () => {
        const linear = getChromeTiming(400);
        const eased = getChromeTiming(400, 'full', cssEasingTimeAt('ease'));
        expect(eased.enterDelayMs).toBeLessThan(linear.enterDelayMs);
        expect(eased.enterDelayMs).toBe(
            Math.round(400 * cssEasingTimeAt('ease')(0.65)),
        );
    });

    it('reads 65% of the way off the CSS flight curve, which is front-loaded', () => {
        const bezier = parseCssEasing(OPEN_FLIGHT_EASING)!;
        // The ease-out curve covers 65% of its distance in about a third
        // of its time.
        const fraction = bezierTimeAt(0.65, bezier);
        expect(fraction).toBeGreaterThan(0.28);
        expect(fraction).toBeLessThan(0.38);
    });

    it('keeps the order toolbar, arrows, strip, caption', () => {
        const c = CHROME_CHOREOGRAPHY;
        expect(c.toolbar.delayMs).toBeLessThan(c.arrows.delayMs);
        expect(c.arrows.delayMs).toBeLessThan(c.strip.delayMs);
        expect(c.strip.delayMs).toBeLessThan(c.caption.delayMs);
        expect(getChromeTiming(0).enterDelayMs).toBe(0);
    });
});
