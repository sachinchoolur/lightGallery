import { describe, expect, it } from 'vitest';

import {
    END_BUMP_VELOCITY,
    MOTION_SPRINGS,
    SETTLE_FACTOR_1PCT,
    getEndBumpVelocity,
    getNavSpring,
    getReleaseSpring,
    getMotionTimeScale,
    getSpringEasing,
    getSpringObserver,
    getSpringOvershoot,
    getSpringSettleTime,
    setMotionTimeScale,
    setSpringObserver,
    springToCubicBezier,
    springToLinear,
    type SpringToken,
    CLOSE_THROW_END_SCALE,
    CLOSE_THROW_MIN_TRAVEL,
    getCloseFlightDuration,
    FLIGHT_SHADOW,
    getFlightChromeEnterMs,
    getFlightShadowOpacity,
    getFlightStateAt,
    getOpenFlightDuration,
    getOpenFlightTracks,
    springTimeAt,
    getCloseFlightTracks,
    getFlightProgress,
    getRefitPose,
    isRefitNeeded,
    getRefitTracks,
    getRefitRect,
    retargetRefit,
    REFIT_MIN_TRAVEL_PX,
    REFIT_MIN_SCALE_CHANGE,
    getRotateTracks,
    getRotateStateAt,
    formatRotateTransform,
    getZoomToggleTracks,
    getZoomStateAt,
    SCALE_REST,
} from './motion';
import {
    SPRING_NATURAL_FREQUENCY,
    SPRING_SETTLE_DAMPING,
    stepSpring,
    type SpringState,
    project,
} from './spring';

describe('motion tokens', () => {
    it('keeps glide equal to the stepper default so the release feel is unchanged', () => {
        expect(MOTION_SPRINGS.glide).toEqual({
            dampingRatio: SPRING_SETTLE_DAMPING,
            naturalFrequency: SPRING_NATURAL_FREQUENCY,
        });
    });

    it.each<[SpringToken, number, number]>([
        // token, settle to 1% (ms), overshoot (%)
        ['snap', 237, 0],
        ['glide', 553, 0],
        ['flight', 500, 2],
        ['flightScale', 442, 0],
        ['drift', 1659, 0],
    ])(
        '%s settles to 1%% at %i ms with %i%% overshoot',
        (token, settle, over) => {
            const spring = MOTION_SPRINGS[token];
            expect(getSpringSettleTime(spring)).toBeCloseTo(settle, -1);
            expect(Math.round(getSpringOvershoot(spring) * 100)).toBe(over);
        },
    );

    it('makes exits quicker than entrances', () => {
        expect(getSpringSettleTime(MOTION_SPRINGS.flightOut)).toBeLessThan(
            getSpringSettleTime(MOTION_SPRINGS.flight),
        );
        expect(getSpringSettleTime(MOTION_SPRINGS.flightScaleOut)).toBeLessThan(
            getSpringSettleTime(MOTION_SPRINGS.flightScale),
        );
        expect(MOTION_SPRINGS.flightOut.naturalFrequency).toBeCloseTo(
            MOTION_SPRINGS.flight.naturalFrequency * 1.3,
            1,
        );
    });

    it('bends the flight path: y runs at 0.8 × the x frequency', () => {
        expect(MOTION_SPRINGS.flightY.naturalFrequency).toBeCloseTo(
            MOTION_SPRINGS.flight.naturalFrequency * 0.8,
            1,
        );
        expect(MOTION_SPRINGS.flightY.dampingRatio).toBe(
            MOTION_SPRINGS.flight.dampingRatio,
        );
    });

    it('bounce turns a 0.9 px/ms impulse into a 26 px peak and a 4 px rebound', () => {
        let state: SpringState = { position: 0, velocity: 0.9 };
        let peak = 0;
        let rebound = 0;
        let settledAt = 0;
        for (let t = 1; t <= 2000; t++) {
            state = stepSpring(state, 0, 1, MOTION_SPRINGS.bounce);
            peak = Math.max(peak, state.position);
            rebound = Math.min(rebound, state.position);
            if (Math.abs(state.position) > 0.3) {
                settledAt = t;
            }
        }
        expect(Math.round(peak)).toBe(26);
        // "About 4 px": one visible rebound, never a second bounce.
        expect(-rebound).toBeGreaterThan(3);
        expect(-rebound).toBeLessThan(4.5);
        expect(settledAt).toBeLessThan(600);
    });

    it('never overshoots on a critically damped token', () => {
        for (const token of [
            'snap',
            'glide',
            'flightScale',
            'drift',
        ] as const) {
            expect(getSpringOvershoot(MOTION_SPRINGS[token])).toBe(0);
        }
    });
});

describe('getNavSpring', () => {
    it('derives the frequency from speed so the slide settles at speed ms', () => {
        expect(getNavSpring(400).naturalFrequency).toBeCloseTo(16.6, 1);
        expect(getNavSpring(600).naturalFrequency).toBeCloseTo(11.1, 1);
        expect(getNavSpring(400).dampingRatio).toBe(1);
        for (const speed of [250, 400, 600]) {
            expect(getSpringSettleTime(getNavSpring(speed))).toBeCloseTo(
                speed,
                -1,
            );
        }
    });

    it('survives a zero or negative speed', () => {
        const spring = getNavSpring(0);
        expect(Number.isFinite(spring.naturalFrequency)).toBe(true);
        expect(spring.naturalFrequency).toBeCloseTo(
            SETTLE_FACTOR_1PCT * 1000,
            6,
        );
        expect(getNavSpring(-5)).toEqual(spring);
    });
});

describe('getSpringSettleTime', () => {
    it('is the last millisecond outside the band, so a wider band settles sooner', () => {
        const spring = MOTION_SPRINGS.glide;
        expect(getSpringSettleTime(spring, 0.05)).toBeLessThan(
            getSpringSettleTime(spring, 0.01),
        );
        expect(getSpringSettleTime(spring, 0.001)).toBeGreaterThan(
            getSpringSettleTime(spring, 0.01),
        );
    });
});

describe('springToLinear', () => {
    const tokens = Object.keys(MOTION_SPRINGS) as SpringToken[];

    it.each(tokens)(
        '%s: a short linear() that tracks the closed form within 0.5%%',
        (token) => {
            const spring = MOTION_SPRINGS[token];
            const { easing, duration, stops } = springToLinear(spring);
            expect(easing).toMatch(/^linear\(0, .*, 1\)$/);
            expect(easing.length).toBeLessThan(500);
            expect(stops).toBeLessThanOrEqual(60);
            expect(duration).toBeGreaterThan(getSpringSettleTime(spring));
            // Walk the stops as the browser would (linear interpolation) and
            // compare with the spring at the same instants.
            const points = parseLinear(easing);
            let state: SpringState = { position: 0, velocity: 0 };
            for (let t = 1; t <= duration; t++) {
                state = stepSpring(state, 1, 1, spring);
                const y = sampleLinear(points, t / duration);
                expect(Math.abs(y - state.position)).toBeLessThan(0.005);
            }
        },
    );

    it('keeps the overshoot of an underdamped token', () => {
        const points = parseLinear(
            springToLinear(MOTION_SPRINGS.flight).easing,
        );
        expect(Math.max(...points.map(([, y]) => y))).toBeGreaterThan(1.01);
        const calm = parseLinear(springToLinear(MOTION_SPRINGS.glide).easing);
        expect(Math.max(...calm.map(([, y]) => y))).toBeLessThanOrEqual(1);
    });

    it('returns the cached object for the same spring', () => {
        expect(springToLinear(MOTION_SPRINGS.snap)).toBe(
            springToLinear({ dampingRatio: 1, naturalFrequency: 28 }),
        );
    });
});

describe('springToCubicBezier', () => {
    it.each<[SpringToken, number]>([
        ['snap', 0.03],
        ['glide', 0.03],
        ['drift', 0.03],
        ['flightScale', 0.03],
        ['flight', 0.06],
        ['bounce', 0.12],
    ])('%s: fits within %f of the curve', (token, tolerance) => {
        const spring = MOTION_SPRINGS[token];
        const { easing, duration } = springToCubicBezier(spring);
        const match =
            /^cubic-bezier\(([\d.]+), (-?[\d.]+), ([\d.]+), (-?[\d.]+)\)$/.exec(
                easing,
            );
        expect(match).not.toBeNull();
        const [x1, y1, x2, y2] = match!.slice(1).map(Number) as [
            number,
            number,
            number,
            number,
        ];
        expect(x1).toBeGreaterThanOrEqual(0);
        expect(x1).toBeLessThanOrEqual(1);
        expect(x2).toBeGreaterThanOrEqual(0);
        expect(x2).toBeLessThanOrEqual(1);
        expect(duration).toBe(springToLinear(spring).duration);
        let state: SpringState = { position: 0, velocity: 0 };
        let worst = 0;
        for (let t = 1; t <= duration; t++) {
            state = stepSpring(state, 1, 1, spring);
            worst = Math.max(
                worst,
                Math.abs(
                    bezierAt(t / duration, x1, y1, x2, y2) - state.position,
                ),
            );
        }
        expect(worst).toBeLessThan(tolerance);
    });

    it('lets an underdamped token overshoot through a y control point above 1', () => {
        const { easing } = springToCubicBezier(MOTION_SPRINGS.flight);
        const y2 = Number(easing.split(', ')[3]!.replace(')', ''));
        expect(y2).toBeGreaterThan(1);
    });
});

describe('getSpringEasing', () => {
    it('picks linear() when supported and the bezier otherwise', () => {
        const spring = MOTION_SPRINGS.glide;
        expect(getSpringEasing(spring, true).easing).toMatch(/^linear\(/);
        expect(getSpringEasing(spring, false).easing).toMatch(
            /^cubic-bezier\(/,
        );
        expect(getSpringEasing(spring, true).duration).toBe(
            getSpringEasing(spring, false).duration,
        );
    });
});

function parseLinear(easing: string): Array<[number, number]> {
    const inner = easing.slice('linear('.length, -1).split(', ');
    return inner.map((stop, i) => {
        if (i === 0) {
            return [0, 0];
        }
        if (i === inner.length - 1) {
            return [1, 1];
        }
        const [y, x] = stop.split(' ');
        return [Number(x!.replace('%', '')) / 100, Number(y)];
    });
}

function sampleLinear(points: Array<[number, number]>, x: number): number {
    for (let i = 1; i < points.length; i++) {
        const [x0, y0] = points[i - 1]!;
        const [x1, y1] = points[i]!;
        if (x <= x1) {
            return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1);
        }
    }
    return 1;
}

function bezierAt(
    x: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
): number {
    let lo = 0;
    let hi = 1;
    let t = x;
    for (let i = 0; i < 30; i++) {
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

describe('getReleaseSpring', () => {
    it('is glide in full motion and the nav spring at speed under reduced', () => {
        expect(getReleaseSpring('full', 150)).toBe(MOTION_SPRINGS.glide);
        expect(getReleaseSpring('reduced', 150)).toEqual(getNavSpring(150));
        expect(
            getSpringSettleTime(getReleaseSpring('reduced', 150)),
        ).toBeCloseTo(150, -1);
    });
});

describe('motion lab hooks', () => {
    it('defaults to real time and rejects a scale that cannot run', () => {
        expect(getMotionTimeScale()).toBe(1);
        setMotionTimeScale(0.25);
        expect(getMotionTimeScale()).toBe(0.25);
        setMotionTimeScale(0);
        expect(getMotionTimeScale()).toBe(1);
        setMotionTimeScale(-2);
        expect(getMotionTimeScale()).toBe(1);
        setMotionTimeScale(Number.NaN);
        expect(getMotionTimeScale()).toBe(1);
    });

    it('holds one observer and clears it', () => {
        const seen: number[] = [];
        setSpringObserver((report) => seen.push(report.positions.length));
        getSpringObserver()?.({
            positions: [1, 2],
            velocities: [0, 0],
            targets: [0, 0],
            settled: false,
        });
        expect(seen).toEqual([2]);
        setSpringObserver(undefined);
        expect(getSpringObserver()).toBeUndefined();
    });
});

describe('getEndBumpVelocity', () => {
    it('nudges toward the side that was asked for, mirrored in RTL', () => {
        expect(getEndBumpVelocity('next')).toBe(-END_BUMP_VELOCITY);
        expect(getEndBumpVelocity('prev')).toBe(END_BUMP_VELOCITY);
        expect(getEndBumpVelocity('next', 'rtl')).toBe(END_BUMP_VELOCITY);
        expect(getEndBumpVelocity('prev', 'rtl')).toBe(-END_BUMP_VELOCITY);
        expect(getEndBumpVelocity('next', 'ltr', 0.5)).toBe(-0.5);
    });

    it('on the bounce token peaks near 26 px, rebounds once, rests under 600 ms', () => {
        let state: SpringState = {
            position: 0,
            velocity: getEndBumpVelocity('prev'),
        };
        let peak = 0;
        let crossings = 0;
        let last = 0;
        let settledAt = 0;
        for (let t = 1; t <= 2000; t++) {
            state = stepSpring(state, 0, 1, MOTION_SPRINGS.bounce);
            peak = Math.max(peak, state.position);
            if (
                last !== 0 &&
                Math.sign(state.position) !== Math.sign(last) &&
                Math.abs(state.position) > 0.3
            ) {
                crossings++;
            }
            if (Math.abs(state.position) > 0.3) {
                settledAt = t;
                last = state.position;
            }
        }
        expect(Math.round(peak)).toBe(26);
        expect(crossings).toBeLessThanOrEqual(2);
        expect(settledAt).toBeLessThan(600);
    });
});

describe('getCloseFlightTracks', () => {
    const from = { x: 20, y: 300, scale: 0.8 };
    const velocity = { x: 0.3, y: 1.6 };
    const target = { x: -140, y: -420, scaleX: 0.2, scaleY: 0.25 };

    it('aims x, y and both scales at the thumbnail on the exit family, carrying the velocity', () => {
        const { tracks, fade } = getCloseFlightTracks({
            from,
            velocity,
            target,
            viewportHeight: 800,
        });
        expect(fade).toBe(false);
        const [x, y, sx, sy] = tracks;
        expect(x).toMatchObject({ from: 20, velocity: 0.3, target: -140 });
        expect(y).toMatchObject({ from: 300, velocity: 1.6, target: -420 });
        expect(sx).toMatchObject({ from: 0.8, velocity: 0, target: 0.2 });
        expect(sy).toMatchObject({ from: 0.8, velocity: 0, target: 0.25 });
        expect(x.naturalFrequency).toBe(
            MOTION_SPRINGS.flightOut.naturalFrequency,
        );
        expect(y.naturalFrequency).toBe(
            MOTION_SPRINGS.flightOutY.naturalFrequency,
        );
        expect(sx.naturalFrequency).toBe(
            MOTION_SPRINGS.flightScaleOut.naturalFrequency,
        );
        // The first spring frame moves with the finger's velocity.
        const next = stepSpring(
            { position: y.from, velocity: y.velocity },
            y.target,
            16,
            y,
        );
        expect(next.position).toBeGreaterThan(y.from);
    });

    it('continues along the throw and fades when there is nothing to land on', () => {
        const { tracks, fade } = getCloseFlightTracks({
            from,
            velocity: { x: 0, y: 2 },
            target: null,
            viewportHeight: 800,
        });
        expect(fade).toBe(true);
        const [x, y, sx] = tracks;
        // Downward throw keeps going down, never back up to the centre.
        expect(y.target).toBeGreaterThan(from.y);
        expect(y.target - from.y).toBeCloseTo(project(2), 5);
        expect(x.target).toBe(from.x);
        expect(sx.target).toBe(CLOSE_THROW_END_SCALE);
    });

    it('a slow release with no target still leaves: at least a third of the viewport', () => {
        const { tracks } = getCloseFlightTracks({
            from: { x: 0, y: 120, scale: 0.9 },
            velocity: { x: 0, y: 0 },
            target: null,
            viewportHeight: 800,
        });
        expect(tracks[1].target).toBeCloseTo(
            120 + CLOSE_THROW_MIN_TRAVEL * 800,
            5,
        );
        const up = getCloseFlightTracks({
            from: { x: 0, y: -120, scale: 0.9 },
            velocity: { x: 0, y: 0 },
            target: null,
            viewportHeight: 800,
        });
        expect(up.tracks[1].target).toBeCloseTo(
            -120 - CLOSE_THROW_MIN_TRAVEL * 800,
            5,
        );
    });

    it('reads progress from the scale track and bounds the duration', () => {
        expect(getFlightProgress(0.8, 0.8, 0.2)).toBe(0);
        expect(getFlightProgress(0.5, 0.8, 0.2)).toBeCloseTo(0.5, 9);
        expect(getFlightProgress(0.1, 0.8, 0.2)).toBe(1);
        expect(getFlightProgress(1, 1, 1)).toBe(1);
        expect(getCloseFlightDuration()).toBeGreaterThan(300);
        expect(getCloseFlightDuration()).toBeLessThan(600);
    });
});

describe('getOpenFlightTracks', () => {
    const pose = { x: -400, y: -250, scaleX: 0.2, scaleY: 0.25 };

    it('flies x, y and scale on their own springs from the pose to rest', () => {
        const [x, y, scaleX, scaleY] = getOpenFlightTracks(pose);
        expect(x).toMatchObject({
            ...MOTION_SPRINGS.flight,
            from: -400,
            target: 0,
        });
        expect(y).toMatchObject({
            ...MOTION_SPRINGS.flightY,
            from: -250,
            target: 0,
        });
        expect(scaleX).toMatchObject({
            ...MOTION_SPRINGS.flightScale,
            from: 0.2,
            target: 1,
        });
        expect(scaleY).toMatchObject({
            ...MOTION_SPRINGS.flightScale,
            from: 0.25,
            target: 1,
        });
        [x, y, scaleX, scaleY].forEach((track) =>
            expect(track.velocity).toBe(0),
        );
    });

    it('bends the path: y lags x, so the photo travels on an arc', () => {
        const tracks = getOpenFlightTracks({ ...pose, y: -400 });
        // Mid-way through x's travel, y is behind: the path sags away
        // from the straight line between the thumbnail and the rest.
        let maxSag = 0;
        for (let t = 0; t <= 600; t += 8) {
            const { values } = getFlightStateAt(tracks, t);
            const xProgress = 1 - values[0]! / -400;
            const yProgress = 1 - values[1]! / -400;
            maxSag = Math.max(maxSag, xProgress - yProgress);
        }
        expect(maxSag).toBeGreaterThan(0.05);
        expect(maxSag).toBeLessThan(0.15);
    });

    it('lands the size without overshoot and rests within the flight family', () => {
        const tracks = getOpenFlightTracks(pose);
        let maxScale = 0;
        for (let t = 0; t <= 1000; t += 4) {
            const { values } = getFlightStateAt(tracks, t);
            maxScale = Math.max(maxScale, values[2]!);
        }
        expect(maxScale).toBeLessThanOrEqual(1.0001);
        // The slower y spring bounds the flight (x rests at 500 ms).
        const duration = getOpenFlightDuration();
        expect(duration).toBe(getSpringSettleTime(MOTION_SPRINGS.flightY));
        expect(getSpringSettleTime(MOTION_SPRINGS.flight)).toBe(500);
        expect(duration).toBeGreaterThan(500);
        expect(duration).toBeLessThan(700);
        const { values, velocities } = getFlightStateAt(tracks, duration);
        expect(Math.abs(values[0]!)).toBeLessThan(400 * 0.01);
        expect(Math.abs(velocities[0]!)).toBeLessThan(0.1);
    });

    it('reports where an interrupted flight is, with its velocity', () => {
        const tracks = getOpenFlightTracks(pose);
        const at0 = getFlightStateAt(tracks, 0);
        [-400, -250, 0.2, 0.25].forEach((value, i) =>
            expect(at0.values[i]!).toBeCloseTo(value, 6),
        );
        const at120 = getFlightStateAt(tracks, 120);
        expect(at120.values[0]!).toBeGreaterThan(-400);
        expect(at120.values[0]!).toBeLessThan(0);
        expect(at120.velocities[0]!).toBeGreaterThan(0);
        expect(at120.values[2]!).toBeGreaterThan(0.2);
    });
});

describe('flight shadow and chrome entrance', () => {
    it('peaks mid-flight and is gone at both ends', () => {
        expect(getFlightShadowOpacity(0)).toBeCloseTo(0, 9);
        expect(getFlightShadowOpacity(0.5)).toBeCloseTo(
            FLIGHT_SHADOW.openPeak,
            9,
        );
        expect(getFlightShadowOpacity(1)).toBeCloseTo(0, 9);
        expect(getFlightShadowOpacity(0.5, true)).toBeCloseTo(
            FLIGHT_SHADOW.closePeak,
            9,
        );
        expect(getFlightShadowOpacity(1.4)).toBeCloseTo(0, 9);
        expect(FLIGHT_SHADOW.closePeak).toBeLessThan(FLIGHT_SHADOW.openPeak);
    });

    it('times the chrome from the scale spring, 65% of the way', () => {
        const enter = getFlightChromeEnterMs();
        expect(enter).toBe(springTimeAt(MOTION_SPRINGS.flightScale, 0.65));
        expect(enter).toBeGreaterThan(50);
        expect(enter).toBeLessThan(getOpenFlightDuration() / 2);
        expect(springTimeAt(MOTION_SPRINGS.flightScale, 0)).toBe(0);
        expect(springTimeAt(MOTION_SPRINGS.flightScale, 0.3)).toBeLessThan(
            enter,
        );
        // Independent of the flight's distance: the unit step's own time.
        expect(getFlightChromeEnterMs(0.65)).toBe(enter);
    });
});

describe('refit', () => {
    const rest = { left: 100, top: 50, width: 600, height: 400 };

    it('inverts a relayout into a translate and one scale about the centre', () => {
        const next = { left: 0, top: 0, width: 300, height: 200 };
        const pose = getRefitPose(rest, next)!;
        expect(pose.x).toBe(400 - 150);
        expect(pose.y).toBe(250 - 100);
        expect(pose.scale).toBe(2);
        // Round trip: the old fit, drawn under the pose in the new rest.
        const back = getRefitRect(next, pose);
        expect(back.left).toBeCloseTo(rest.left, 9);
        expect(back.top).toBeCloseTo(rest.top, 9);
        expect(back.width).toBeCloseTo(rest.width, 9);
        expect(back.height).toBeCloseTo(rest.height, 9);
        expect(getRefitPose(rest, rest)).toEqual({ x: 0, y: 0, scale: 1 });
    });

    it('has nothing for an empty or unmeasured box', () => {
        expect(getRefitPose(rest, { ...rest, width: 0 })).toBeNull();
        expect(getRefitPose({ ...rest, height: 0 }, rest)).toBeNull();
        expect(getRefitPose(rest, { ...rest, left: NaN })).toBeNull();
    });

    it('springs only past a pixel of travel or half a percent of scale', () => {
        expect(isRefitNeeded({ x: 0, y: 0, scale: 1 })).toBe(false);
        expect(
            isRefitNeeded({ x: REFIT_MIN_TRAVEL_PX / 2, y: 0.4, scale: 1.002 }),
        ).toBe(false);
        expect(isRefitNeeded({ x: REFIT_MIN_TRAVEL_PX, y: 0, scale: 1 })).toBe(
            true,
        );
        expect(isRefitNeeded({ x: 0, y: -2, scale: 1 })).toBe(true);
        expect(
            isRefitNeeded({ x: 0, y: 0, scale: 1 - REFIT_MIN_SCALE_CHANGE }),
        ).toBe(true);
    });

    it('runs x, y and scale to rest on glide, from rest or with a velocity', () => {
        const tracks = getRefitTracks({ x: 40, y: -20, scale: 1.5 });
        expect(tracks).toHaveLength(3);
        tracks.forEach((track) => {
            expect(track.dampingRatio).toBe(MOTION_SPRINGS.glide.dampingRatio);
            expect(track.naturalFrequency).toBe(
                MOTION_SPRINGS.glide.naturalFrequency,
            );
            expect(track.velocity).toBe(0);
        });
        expect(tracks.map((t) => t.from)).toEqual([40, -20, 1.5]);
        expect(tracks.map((t) => t.target)).toEqual([0, 0, 1]);
        const thrown = getRefitTracks(
            { x: 40, y: -20, scale: 1.5 },
            { x: -0.5, y: 0.2, scale: -0.01 },
        );
        expect(thrown.map((t) => t.velocity)).toEqual([-0.5, 0.2, -0.01]);
    });

    it('retargets a running refit from where the photo is, velocity carried', () => {
        // The photo was at 300 wide, laid out at 600: a refit runs from
        // scale 0.5 and 200 px left of centre.
        const prevRest = { left: 200, top: 100, width: 600, height: 400 };
        const tracks = getRefitTracks({ x: -200, y: 0, scale: 0.5 });
        // Mid-way the layout shrinks the rest to 450 wide, shifted.
        const nextRest = { left: 100, top: 100, width: 450, height: 300 };
        const retarget = retargetRefit(tracks, 120, prevRest, nextRest)!;
        const at120 = getFlightStateAt(tracks, 120);
        const visual = getRefitRect(prevRest, {
            x: at120.values[0]!,
            y: at120.values[1]!,
            scale: at120.values[2]!,
        });
        // The new pose draws the photo exactly where it is now.
        const drawn = getRefitRect(nextRest, retarget.pose);
        expect(drawn.left).toBeCloseTo(visual.left, 6);
        expect(drawn.top).toBeCloseTo(visual.top, 6);
        expect(drawn.width).toBeCloseTo(visual.width, 6);
        // Still moving right and growing, as it was.
        expect(retarget.velocity.x).toBeCloseTo(at120.velocities[0]!, 9);
        expect(retarget.velocity.x).toBeGreaterThan(0);
        expect(retarget.velocity.scale).toBeCloseTo(
            (at120.velocities[2]! * prevRest.width) / nextRest.width,
            9,
        );
        expect(retarget.velocity.scale).toBeGreaterThan(0);
        // Nothing to aim at: the slide vanished.
        expect(
            retargetRefit(tracks, 120, prevRest, { ...nextRest, width: 0 }),
        ).toBeNull();
    });
});

describe('rotate springs', () => {
    const spring = getNavSpring(400);
    const rest = { angle: 0, scaleX: 1, scaleY: 1 };

    it('runs angle and the two scales to the asked pose on the given spring', () => {
        const tracks = getRotateTracks(
            rest,
            { angle: 90, scaleX: 0.75, scaleY: 0.75 },
            spring,
        );
        expect(tracks).toHaveLength(3);
        tracks.forEach((track) => {
            expect(track.naturalFrequency).toBe(spring.naturalFrequency);
            expect(track.dampingRatio).toBe(spring.dampingRatio);
            expect(track.velocity).toBe(0);
        });
        expect(tracks.map((t) => t.from)).toEqual([0, 1, 1]);
        expect(tracks.map((t) => t.target)).toEqual([90, 0.75, 0.75]);
        // Settles in the speed setting's time, like a navigation.
        const at400 = getRotateStateAt(tracks, 400);
        expect(at400.pose.angle).toBeGreaterThan(89);
        expect(at400.pose.angle).toBeLessThan(90.01);
        const at100 = getRotateStateAt(tracks, 100);
        expect(at100.pose.angle).toBeGreaterThan(20);
        expect(at100.pose.angle).toBeLessThan(80);
        expect(at100.velocity.angle).toBeGreaterThan(0);
        expect(at100.pose.scaleX).toBeLessThan(1);
        expect(at100.pose.scaleX).toBeGreaterThan(0.75);
    });

    it('continues a turn from its running pose and velocity', () => {
        const first = getRotateTracks(rest, { ...rest, angle: 90 }, spring);
        const running = getRotateStateAt(first, 120);
        const second = getRotateTracks(
            running.pose,
            { ...rest, angle: 180 },
            spring,
            running.velocity,
        );
        expect(second[0].from).toBeCloseTo(running.pose.angle, 9);
        expect(second[0].velocity).toBeCloseTo(running.velocity.angle, 9);
        expect(second[0].target).toBe(180);
        // The angle never turns back: monotonic through the hand-over.
        const later = getRotateStateAt(second, 50);
        expect(later.pose.angle).toBeGreaterThan(running.pose.angle);
        expect(later.pose.angle).toBeLessThan(180);
    });

    it('formats a pose as the wrapper transform', () => {
        expect(
            formatRotateTransform({ angle: -90, scaleX: -0.5, scaleY: 0.5 }),
        ).toBe('rotate(-90deg) scale3d(-0.5, 0.5, 1)');
        expect(formatRotateTransform(rest)).toBe(
            'rotate(0deg) scale3d(1, 1, 1)',
        );
    });
});

describe('zoom toggle springs', () => {
    const fit = { scale: 1, x: 0, y: 0 };

    it('runs scale and pan on glide from the pose shown to the target', () => {
        const tracks = getZoomToggleTracks(fit, { scale: 2, x: -120, y: 40 });
        expect(tracks.map((t) => [t.from, t.target, t.velocity])).toEqual([
            [1, 2, 0],
            [0, -120, 0],
            [0, 40, 0],
        ]);
        tracks.forEach((track) => {
            expect(track.dampingRatio).toBe(MOTION_SPRINGS.glide.dampingRatio);
            expect(track.naturalFrequency).toBe(
                MOTION_SPRINGS.glide.naturalFrequency,
            );
        });
        // The scale track rests on its own band, the pan tracks on the
        // runner's pixel band.
        expect(tracks[0].restDelta).toBe(SCALE_REST.restDelta);
        expect(tracks[0].restVelocity).toBe(SCALE_REST.restVelocity);
        expect(tracks[1].restDelta).toBeUndefined();
        expect(tracks[2].restDelta).toBeUndefined();
        expect(getZoomStateAt(tracks, 0).pose).toEqual(fit);
        // Half-way-ish at 150 ms on glide (ω 12: 54% of the step).
        const mid = getZoomStateAt(tracks, 150).pose;
        expect(mid.scale).toBeGreaterThan(1.4);
        expect(mid.scale).toBeLessThan(1.7);
        expect(mid.x).toBeLessThan(-48);
        expect(mid.x).toBeGreaterThan(-84);
        expect(mid.y).toBeGreaterThan(16);
        expect(mid.y).toBeLessThan(28);
        const rest = getZoomStateAt(tracks, 2000);
        expect(rest.pose.scale).toBeCloseTo(2, 4);
        expect(rest.pose.x).toBeCloseTo(-120, 3);
        expect(rest.pose.y).toBeCloseTo(40, 3);
        expect(rest.velocity.scale).toBeCloseTo(0, 6);
    });

    it('continues a toggle from the running pose and velocity', () => {
        const first = getZoomToggleTracks(fit, { scale: 2, x: -100, y: 0 });
        const caught = getZoomStateAt(first, 120);
        expect(caught.velocity.scale).toBeGreaterThan(0);
        expect(caught.velocity.x).toBeLessThan(0);
        const second = getZoomToggleTracks(caught.pose, fit, caught.velocity);
        expect(second[0].from).toBe(caught.pose.scale);
        expect(second[0].velocity).toBe(caught.velocity.scale);
        expect(second[1].from).toBe(caught.pose.x);
        expect(second[1].velocity).toBe(caught.velocity.x);
        // The carried velocity keeps the scale rising for a moment: no
        // jump, no instant reversal, before the spring turns it back.
        const next = getZoomStateAt(second, 16).pose;
        expect(next.scale).toBeGreaterThan(caught.pose.scale);
        expect(next.x).toBeLessThan(caught.pose.x);
        const rest = getZoomStateAt(second, 2000).pose;
        expect(rest.scale).toBeCloseTo(1, 4);
        expect(rest.x).toBeCloseTo(0, 3);
    });
});

describe('scale rest band', () => {
    it('is far inside the pixel band and set on every scale track', () => {
        expect(SCALE_REST.restDelta).toBeLessThan(0.3 / 100);
        expect(SCALE_REST.restVelocity).toBeLessThan(0.012 / 100);
        const rotate = getRotateTracks(
            { angle: 0, scaleX: 1, scaleY: 1 },
            { angle: 90, scaleX: 0.7, scaleY: 0.7 },
            MOTION_SPRINGS.glide,
        );
        expect(rotate[0].restDelta).toBeUndefined();
        expect(rotate[1].restDelta).toBe(SCALE_REST.restDelta);
        expect(rotate[2].restVelocity).toBe(SCALE_REST.restVelocity);
        const refit = getRefitTracks({ x: 0, y: 0, scale: 1.5 });
        expect(refit[2].restDelta).toBe(SCALE_REST.restDelta);
        const open = getOpenFlightTracks({
            x: 100,
            y: 100,
            scaleX: 0.2,
            scaleY: 0.2,
        });
        expect(open[2].restDelta).toBe(SCALE_REST.restDelta);
        expect(open[3].restDelta).toBe(SCALE_REST.restDelta);
    });
});
