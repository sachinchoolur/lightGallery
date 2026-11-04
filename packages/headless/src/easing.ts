/**
 * CSS easings as functions of progress: where a transition that runs
 * on `ease` is 65% of the way, in time. The chrome choreography enters
 * once the open flight has come a given distance, and the flight's
 * easing decides when that is.
 */

/** The control points of a CSS `cubic-bezier()` (P0 is 0,0 and P3 is 1,1). */
export type CubicBezier = readonly [number, number, number, number];

const KEYWORDS: Record<string, CubicBezier> = {
    linear: [0, 0, 1, 1],
    ease: [0.25, 0.1, 0.25, 1],
    'ease-in': [0.42, 0, 1, 1],
    'ease-out': [0, 0, 0.58, 1],
    'ease-in-out': [0.42, 0, 0.58, 1],
};

/** A CSS easing keyword or `cubic-bezier(x1, y1, x2, y2)`; null for anything else. */
export function parseCssEasing(easing: string): CubicBezier | null {
    const key = easing.trim().toLowerCase();
    if (KEYWORDS[key]) {
        return KEYWORDS[key];
    }
    const match = /^cubic-bezier\(\s*([^)]+)\)$/.exec(key);
    if (!match) {
        return null;
    }
    const parts = match[1]!.split(',').map((p) => parseFloat(p));
    if (parts.length !== 4 || parts.some((p) => !Number.isFinite(p))) {
        return null;
    }
    return [parts[0]!, parts[1]!, parts[2]!, parts[3]!];
}

const bezierAt = (t: number, a: number, b: number): number => {
    const u = 1 - t;
    return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t;
};

/**
 * The fraction of a transition's time at which its eased progress first
 * reaches `progress` (0 to 1). Solves the curve for its parameter by
 * bisection (both coordinates rise with it for a CSS easing), then
 * reads the time coordinate there. A curve that never reaches
 * `progress` answers 1.
 */
export function bezierTimeAt(progress: number, bezier: CubicBezier): number {
    const [x1, y1, x2, y2] = bezier;
    const target = Math.max(0, Math.min(progress, 1));
    if (target <= 0) {
        return 0;
    }
    if (target >= 1 || bezierAt(1, y1, y2) < target) {
        return 1;
    }
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 32; i++) {
        const mid = (lo + hi) / 2;
        if (bezierAt(mid, y1, y2) < target) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    return bezierAt((lo + hi) / 2, x1, x2);
}

/**
 * `progress → time fraction` for a CSS easing string; linear when the
 * string is not a bezier (a `steps()` or a `linear()` list), so the
 * caller still gets a usable clock.
 */
export function cssEasingTimeAt(easing: string): (progress: number) => number {
    const bezier = parseCssEasing(easing);
    if (!bezier) {
        return (progress) => Math.max(0, Math.min(progress, 1));
    }
    return (progress) => bezierTimeAt(progress, bezier);
}
