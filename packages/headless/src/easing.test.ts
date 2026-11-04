import { describe, expect, it } from 'vitest';

import { bezierTimeAt, cssEasingTimeAt, parseCssEasing } from './easing';

describe('cssEasingTimeAt', () => {
    it('parses the keywords and cubic-bezier()', () => {
        expect(parseCssEasing('ease')).toEqual([0.25, 0.1, 0.25, 1]);
        expect(
            parseCssEasing(' cubic-bezier(0.12, 0.415, 0.01, 1.19) '),
        ).toEqual([0.12, 0.415, 0.01, 1.19]);
        expect(parseCssEasing('steps(4)')).toBeNull();
    });

    it('is the identity for linear and reaches a progress earlier on ease', () => {
        expect(bezierTimeAt(0.65, [0, 0, 1, 1])).toBeCloseTo(0.65, 6);
        // `ease` is front-loaded: 65% of the distance comes before 65%
        // of the time.
        const onEase = bezierTimeAt(0.65, [0.25, 0.1, 0.25, 1]);
        expect(onEase).toBeGreaterThan(0.3);
        expect(onEase).toBeLessThan(0.5);
        // ease-in is back-loaded.
        expect(bezierTimeAt(0.65, [0.42, 0, 1, 1])).toBeGreaterThan(0.65);
    });

    it('clamps and answers 1 past the curve', () => {
        expect(bezierTimeAt(0, [0.25, 0.1, 0.25, 1])).toBe(0);
        expect(bezierTimeAt(1.4, [0.25, 0.1, 0.25, 1])).toBe(1);
        expect(cssEasingTimeAt('steps(3)')(0.65)).toBe(0.65);
        expect(cssEasingTimeAt('ease')(0.65)).toBeCloseTo(
            bezierTimeAt(0.65, [0.25, 0.1, 0.25, 1]),
            10,
        );
    });
});
