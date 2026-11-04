/**
 * Scores one recorded gesture window: frame pacing, how closely the
 * content followed the finger, how fast it answered the lift, how long
 * it took to settle, and whether the free motion jolted or froze.
 * Shared by the feel lab page (browser) and its CLI (node).
 *
 * A window is `{ name, samples, selectors, downAt, upAt, loaf, layoutMs }`
 * where every sample is `{ t, els: [{ tx, ty, scale, rot, op } | null], f: { x, y, spread, angle, down } }`.
 */
export const median = (a) => {
    const s = [...a].sort((x, y) => x - y);
    return s.length ? s[Math.floor(s.length / 2)] : null;
};
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

/** A channel's range in comparable units: ratios ×300, degrees ×4. */
const WEIGHT = { tx: 1, ty: 1, scale: 300, op: 300, rot: 4 };

/** Unwrap a turn in degrees into (-180, 180]. */
const turn = (d) => {
    while (d > 180) d -= 360;
    while (d <= -180) d += 360;
    return d;
};

/** The tracked element and transform channel with the largest range. */
function pick(w) {
    const cands = [];
    for (let i = 0; i < w.selectors.length; i++) {
        for (const v of ['tx', 'ty', 'scale', 'op', 'rot']) {
            const vals = w.samples
                .map((s) => s.els[i]?.[v])
                .filter((x) => x != null && !Number.isNaN(x));
            if (vals.length < 3) continue;
            const range = Math.max(...vals) - Math.min(...vals);
            cands.push({ i, v, range: range * WEIGHT[v] });
        }
    }
    cands.sort((a, b) => b.range - a.range);
    if (w.value && w.value !== 'auto') {
        const forced = cands.find((c) => c.v === w.value);
        if (forced) return forced;
    }
    if (!cands.length) return null;
    // Of the slides that travelled about as far, the one that comes to
    // rest on screen is the incoming slide, which is what the eye follows;
    // the outgoing slide is parked off screen and re-placed afterwards.
    const top = cands[0];
    if (top.v === 'tx' || top.v === 'ty') {
        const finalOf = (c) => {
            const vals = w.samples
                .map((s) => s.els[c.i]?.[c.v])
                .filter((x) => x != null && !Number.isNaN(x));
            return Math.abs(vals[vals.length - 1]);
        };
        const peers = cands.filter(
            (c) => (c.v === 'tx' || c.v === 'ty') && c.range >= top.range * 0.5,
        );
        peers.sort((a, b) => finalOf(a) - finalOf(b));
        return peers[0];
    }
    return top;
}

export function score(w) {
    const samples = w.samples;
    const gaps = samples.slice(1).map((s, i) => s.t - samples[i].t);
    const interval = median(gaps) || 16.7;
    const pacing = {
        frames: gaps.length,
        interval: r1(interval),
        longest: gaps.length ? r1(Math.max(...gaps)) : 0,
        // a gap of more than 1.6 display intervals is a dropped frame
        dropped: gaps.filter((g) => g > interval * 1.6).length,
        over33: gaps.filter((g) => g > 33).length,
        over50: gaps.filter((g) => g > 50).length,
        loaf: w.loaf || 0,
        layoutMs: r1(w.layoutMs || 0),
    };
    const p = pick(w);
    if (!p) return { name: w.name, tracked: null, ...pacing };
    const isRatio = p.v === 'scale' || p.v === 'op';
    const isAngle = p.v === 'rot';
    const EPS = isRatio ? 0.002 : isAngle ? 0.1 : 0.4;
    const val = (s) => s.els[p.i]?.[p.v] ?? NaN;
    // the series ends where the element leaves the DOM (a closed lightbox)
    let vals0 = samples.map(val);
    let lastValid = vals0.length - 1;
    while (lastValid > 0 && Number.isNaN(vals0[lastValid])) lastValid--;
    vals0 = vals0.slice(0, lastValid + 1);
    const t0 = samples[0]?.t ?? 0;
    const fingerDown = (i) =>
        w.downAt != null &&
        samples[i].t >= w.downAt &&
        (w.upAt == null || samples[i].t <= w.upAt);
    // A layout snap (the outgoing slide re-placed off screen once a
    // transition ends) is not motion: cut the series there. A snap lands
    // and stays; a spring's first frame is as big but keeps moving.
    let snap = null;
    let cut = vals0.length;
    const SNAP = isRatio ? 0.25 : isAngle ? 4 : 12;
    for (let i = 2; i < vals0.length; i++) {
        const prev = Math.abs(vals0[i - 1] - vals0[i - 2]);
        const step = Math.abs(vals0[i] - vals0[i - 1]);
        const restsAfter =
            i + 1 < vals0.length &&
            samples
                .slice(i + 1, i + 6)
                .every((_, k) => Math.abs(vals0[i + 1 + k] - vals0[i]) < EPS);
        if (
            !fingerDown(i) &&
            step > SNAP &&
            step > 6 * prev &&
            prev < SNAP &&
            restsAfter
        ) {
            snap = {
                px: r1(vals0[i] - vals0[i - 1]),
                at: Math.round(samples[i].t - t0),
            };
            cut = i;
            break;
        }
    }
    const vals = vals0.slice(0, cut);
    const moved = vals.map((v, i) =>
        i > 0 ? Math.abs(v - vals[i - 1]) > EPS : false,
    );
    const firstMove = moved.indexOf(true);
    // the motion ends when the value is within a few pixels of where it
    // finally rests (a spring tail creeping sub-pixel does not count)
    const finalVal = vals[vals.length - 1];
    let lastMove = -1;
    for (let i = vals.length - 1; i >= 0; i--) {
        if (Math.abs(vals[i] - finalVal) > EPS * 4) {
            lastMove = Math.min(i + 1, vals.length - 1);
            break;
        }
    }
    if (firstMove >= 0 && lastMove < firstMove) lastMove = firstMove;
    // stalls: frozen frames inside the free-running motion (finger up)
    let stalls = 0;
    let longestStall = 0;
    if (firstMove >= 0) {
        let run = 0;
        for (let i = firstMove; i <= lastMove; i++) {
            if (fingerDown(i)) {
                run = 0;
                continue;
            }
            if (!moved[i]) run++;
            else {
                if (run > 0) {
                    stalls++;
                    longestStall = Math.max(longestStall, run);
                }
                run = 0;
            }
        }
    }
    // jolt: the largest frame-to-frame speed-up inside the free motion,
    // skipping the first two moving frames (a spring starts fast)
    let jolt = 1;
    let seen = 0;
    for (let i = firstMove + 1; i >= 1 && i <= lastMove; i++) {
        if (fingerDown(i) || !moved[i] || !moved[i - 1]) {
            seen = 0;
            continue;
        }
        const a = Math.abs(vals[i - 1] - vals[i - 2]) / gaps[i - 2];
        const b = Math.abs(vals[i] - vals[i - 1]) / gaps[i - 1];
        seen++;
        if (seen > 2 && a > EPS / 4) jolt = Math.max(jolt, b / a);
    }
    // finger tracking, release and settle
    let track = null;
    let release = null;
    let settleAfterUp = null;
    let resist = null;
    let releaseDelay = null;
    const { upAt: up, downAt: down } = w;
    if (down != null) {
        const during = samples.filter(
            (s) => s.t >= down && (up == null || s.t <= up) && s.f.x != null,
        );
        if (during.length > 3) {
            const f0 = during[0].f;
            const e0 = val(during[0]);
            if (isAngle) {
                // the wrapper's turn against the finger line's turn
                const pairs = during.filter((s) => s.f.angle != null);
                if (pairs.length > 3 && f0.angle != null) {
                    const errs = pairs.map((s) =>
                        Math.abs(
                            turn(s.f.angle - f0.angle) - turn(val(s) - e0),
                        ),
                    );
                    const last = pairs[pairs.length - 1];
                    const fd = Math.abs(turn(last.f.angle - f0.angle));
                    const ed = Math.abs(turn(val(last) - e0));
                    resist = fd ? r1(ed / fd) : null;
                    track = {
                        meanErr: r1(
                            errs.reduce((a, b) => a + b, 0) / errs.length,
                        ),
                        maxErr: r1(Math.max(...errs)),
                        unit: 'deg behind the fingers',
                    };
                }
            } else if (p.v === 'scale') {
                const errs = during
                    .filter((s) => s.f.spread && f0.spread)
                    .map((s) =>
                        Math.abs(val(s) / e0 / (s.f.spread / f0.spread) - 1),
                    );
                if (errs.length)
                    track = {
                        meanErr: r1(
                            (100 * errs.reduce((a, b) => a + b, 0)) /
                                errs.length,
                        ),
                        maxErr: r1(100 * Math.max(...errs)),
                        unit: '% off the finger ratio',
                    };
            } else {
                const axis = p.v === 'ty' ? 'y' : 'x';
                const errs = during.map((s) =>
                    Math.abs(s.f[axis] - f0[axis] - (val(s) - e0)),
                );
                const fd = Math.abs(
                    during[during.length - 1].f[axis] - f0[axis],
                );
                const ed = Math.abs(val(during[during.length - 1]) - e0);
                resist = fd ? r1(ed / fd) : null;
                track = {
                    meanErr: r1(errs.reduce((a, b) => a + b, 0) / errs.length),
                    maxErr: r1(Math.max(...errs)),
                    unit: 'px behind the finger',
                };
            }
        }
        if (up != null) {
            const idxUp = samples.findIndex((s) => s.t >= up);
            if (idxUp > 3 && idxUp + 3 < vals.length) {
                const vel = (a, b) =>
                    Math.abs(vals[b] - vals[a]) / (samples[b].t - samples[a].t);
                release = {
                    before: r1(vel(idxUp - 3, idxUp - 1) * 1000),
                    after: r1(vel(idxUp + 1, idxUp + 3) * 1000),
                    unit:
                        p.v === 'scale'
                            ? 'scale/s'
                            : isAngle
                            ? 'deg/s'
                            : 'px/s',
                };
            }
            settleAfterUp =
                lastMove >= 0
                    ? Math.max(0, Math.round(samples[lastMove].t - up))
                    : 0;
            const firstAfterUp = moved.findIndex(
                (m, i) => m && samples[i].t > up,
            );
            releaseDelay =
                firstAfterUp > 0
                    ? Math.max(0, Math.round(samples[firstAfterUp - 1].t - up))
                    : null;
        }
    }
    return {
        name: w.name,
        tracked: `${w.selectors[p.i]} ${p.v}`,
        range: r1(p.range / WEIGHT[p.v]),
        ...pacing,
        motionMs:
            firstMove >= 0
                ? Math.round(samples[lastMove].t - samples[firstMove].t)
                : 0,
        startDelay:
            firstMove >= 0 ? Math.round(samples[firstMove].t - t0) : null,
        stalls,
        longestStall,
        jolt: r1(jolt),
        track,
        resist,
        release,
        settleAfterUp,
        releaseDelay,
        snap,
    };
}
