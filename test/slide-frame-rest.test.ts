/**
 * The mode table and the stylesheet can never drift. The hand-back
 * contract at a whole offset (the spring has landed, the classes take
 * over): the slide that arrived must sit exactly where the stylesheet
 * rests `lg-current` (that is the visible slide), and every other slide
 * must be invisible (opacity 0, as the stylesheet keeps it), fully
 * off-screen (|x| ≥ one width) or covered (beneath an opaque card, at
 * exactly the stylesheet's rest for its class, as lg-stack's pile keeps
 * it), so the class swap cannot show a jump. Where it is invisible or
 * off-screen its exact transform is free: a crossfade's parallax drift
 * and lg-slide's gutter are by design. Transforms are compared as
 * numbers from the compiled stylesheets.
 */
import '@testing-library/jest-dom';

import {
    DRAG_AWARE_MODES,
    getSlideFrame,
    type GalleryMode,
} from '@lightgallery/headless';

declare const require: (id: string) => {
    join(...parts: string[]): string;
    compile(p: string, options: { loadPaths: string[] }): { css: string };
};
declare const __dirname: string;
// eslint-disable-next-line @typescript-eslint/no-var-requires
const path = require('path');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const sass = require('sass');

const SCSS_DIR = path.join(__dirname, '..', 'src', 'scss');
const WIDTH = 1000;

interface Pose {
    x: number;
    y: number;
    scale: number;
    skewX: number;
}

/** A transform string as numbers; percentages and px are in widths (heights for y). */
function parsePose(transform: string, width = WIDTH): Pose {
    const pose: Pose = { x: 0, y: 0, scale: 1, skewX: 0 };
    if (!transform || transform === 'none') {
        return pose;
    }
    const fnRe = /([a-z0-9]+)\(([^)]*)\)/gi;
    let fn: RegExpExecArray | null;
    const num = (v: string) => parseFloat(v) || 0;
    const length = (v: string | undefined) =>
        v === undefined ? 0 : num(v) / (v.includes('%') ? 100 : width);
    while ((fn = fnRe.exec(transform))) {
        const args = fn[2]!.split(',').map((a: string) => a.trim());
        switch (fn[1]!.toLowerCase()) {
            case 'translate3d':
            case 'translate':
                pose.x += length(args[0]);
                pose.y += length(args[1]);
                break;
            case 'scale3d':
            case 'scale':
                pose.scale *= num(args[0]!);
                break;
            case 'skew':
            case 'skewx':
                pose.skewX += num(args[0]!);
                break;
        }
    }
    return pose;
}

interface RestingState {
    transform?: string;
    opacity?: string;
    zIndex?: number;
    /** An opaque card: the mode's `.lg-item` has a background colour. */
    opaque?: boolean;
}

/** Resting declarations per mode and class, from the compiled stylesheets. */
function restingStates(css: string) {
    const states = new Map<string, RestingState>();
    const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
    let rule: RegExpExecArray | null;
    while ((rule = ruleRe.exec(text))) {
        const selectors = rule[1]!.split(',').map((s: string) => s.trim());
        const body = rule[2]!;
        const transform = /(?:^|;)\s*transform:\s*([^;]+)/
            .exec(body)?.[1]
            ?.trim();
        const opacity = /(?:^|;)\s*opacity:\s*([^;]+)/.exec(body)?.[1]?.trim();
        const zIndex = /(?:^|;)\s*z-index:\s*(-?\d+)/.exec(body)?.[1];
        const background = /(?:^|;)\s*background(?:-color)?:\s*([^;]+)/.exec(
            body,
        )?.[1];
        if (!transform && !opacity && !zIndex && !background) continue;
        for (const selector of selectors) {
            if (
                !selector.includes('.lg-css3') &&
                !selector.includes('.lg-use-css3')
            )
                continue;
            const mode = /\.(lg-[a-z-]+?)(?:\.lg-use-css3)?\s/.exec(
                selector,
            )?.[1];
            const slideClass =
                /\.lg-item\.(lg-(?:prev-slide|next-slide|current))$/.exec(
                    selector,
                )?.[1] ?? (/\.lg-item$/.test(selector) ? 'lg-item' : undefined);
            if (!mode || !slideClass) continue;
            const key = `${mode} ${slideClass}`;
            const current = states.get(key) ?? {};
            states.set(key, {
                transform: transform ?? current.transform,
                opacity: opacity ?? current.opacity,
                zIndex: zIndex !== undefined ? Number(zIndex) : current.zIndex,
                opaque:
                    current.opaque ||
                    (!!background && !background.includes('transparent')),
            });
        }
    }
    return states;
}

const css =
    sass.compile(path.join(SCSS_DIR, 'lightgallery-core.scss'), {
        loadPaths: [SCSS_DIR],
    }).css +
    sass.compile(path.join(SCSS_DIR, 'lg-transitions.scss'), {
        loadPaths: [SCSS_DIR],
    }).css;
const states = restingStates(css);
const modes: GalleryMode[] = ['lg-slide', ...DRAG_AWARE_MODES];

const same = (a: Pose, b: Pose) => {
    expect(a.x).toBeCloseTo(b.x, 3);
    expect(a.y).toBeCloseTo(b.y, 3);
    expect(a.scale).toBeCloseTo(b.scale, 3);
    expect(a.skewX).toBeCloseTo(b.skewX, 3);
};

/**
 * The stylesheet's rest for a class; `.lg-item { opacity: 0 }` is the
 * base. `covered`: the mode's cards are opaque and this class stacks
 * below lg-current, so the card beneath is hidden by the one above.
 */
const rest = (mode: GalleryMode, cls: string) => {
    const state = states.get(`${mode} ${cls}`) ?? {};
    const current = states.get(`${mode} lg-current`) ?? {};
    const card = states.get(`${mode} lg-item`) ?? {};
    return {
        pose: parsePose(state.transform ?? 'none'),
        opacity: Number(state.opacity ?? (cls === 'lg-current' ? 1 : 0)),
        covered:
            !!card.opaque &&
            state.zIndex !== undefined &&
            current.zIndex !== undefined &&
            state.zIndex < current.zIndex,
    };
};

/**
 * Invisible, or fully off-screen in the stylesheet's own skew and scale
 * (a side-by-side mode keeps its neighbours opaque while they wait past
 * the edge; the stylesheet hides them at rest as an optimisation), or
 * covered: exactly at the stylesheet's rest beneath an opaque card.
 */
const hidden = (
    style: { transform: string; opacity: number },
    restState: { pose: Pose; opacity: number; covered: boolean },
) => {
    if (style.opacity === 0) {
        return;
    }
    const pose = parsePose(style.transform);
    if (restState.covered) {
        same(pose, restState.pose);
        expect(style.opacity).toBeCloseTo(restState.opacity, 3);
        return;
    }
    expect(Math.abs(pose.x)).toBeGreaterThanOrEqual(1);
    expect(pose.scale).toBeCloseTo(restState.pose.scale, 3);
    expect(pose.skewX).toBeCloseTo(restState.pose.skewX, 3);
};

describe('slide frames rest where the stylesheet rests', () => {
    it('reads the covered rest from the stylesheet: lg-stack and lg-wipe', () => {
        // The pile's opaque cards and z-order come from the stylesheet;
        // a mode without them has no covered rest to hide behind.
        expect(rest('lg-stack', 'lg-prev-slide').covered).toBe(true);
        expect(rest('lg-wipe', 'lg-prev-slide').covered).toBe(true);
        expect(rest('lg-stack', 'lg-next-slide').covered).toBe(false);
        expect(rest('lg-slide', 'lg-prev-slide').covered).toBe(false);
        expect(rest('lg-parallax', 'lg-prev-slide').covered).toBe(false);
    });

    it('finds the current rest for every mode', () => {
        for (const mode of modes) {
            expect(states.get(`${mode} lg-current`)).toBeDefined();
        }
    });

    it.each(modes)(
        '%s: offset 0 shows lg-current exactly and hides the neighbours',
        (mode) => {
            const at0 = getSlideFrame(mode, 0, WIDTH);
            same(
                parsePose(at0.current.transform),
                rest(mode, 'lg-current').pose,
            );
            expect(at0.current.opacity).toBe(1);
            hidden(at0.prev, rest(mode, 'lg-prev-slide'));
            hidden(at0.next, rest(mode, 'lg-next-slide'));
        },
    );

    it.each(modes)(
        '%s: at offset ±1 the arriving slide is lg-current and the rest are hidden',
        (mode) => {
            const current = rest(mode, 'lg-current');
            const toNext = getSlideFrame(mode, 1, WIDTH);
            same(parsePose(toNext.next.transform), current.pose);
            expect(toNext.next.opacity).toBe(1);
            hidden(toNext.current, rest(mode, 'lg-prev-slide'));
            hidden(toNext.prev, rest(mode, 'lg-prev-slide'));

            const toPrev = getSlideFrame(mode, -1, WIDTH);
            same(parsePose(toPrev.prev.transform), current.pose);
            expect(toPrev.prev.opacity).toBe(1);
            hidden(toPrev.current, rest(mode, 'lg-next-slide'));
            hidden(toPrev.next, rest(mode, 'lg-next-slide'));
        },
    );

    it.each(modes)(
        '%s: the table rests its neighbours where the stylesheet does',
        (mode) => {
            // At offset 0 the neighbours sit at the table's own resting poses
            // (no parallax yet), which is where the finger starts scrubbing
            // from and where a button transition starts from in CSS: they must
            // agree, or the finger would scrub a different motion than the
            // button plays. lg-slide alone parks its neighbours a gutter
            // further out (115% of the width) so they never touch mid-drag.
            const at0 = getSlideFrame(mode, 0, WIDTH);
            for (const [style, cls] of [
                [at0.prev, 'lg-prev-slide'],
                [at0.next, 'lg-next-slide'],
            ] as const) {
                const pose = parsePose(style.transform);
                const css = rest(mode, cls).pose;
                expect(pose.y).toBeCloseTo(css.y, 3);
                expect(pose.scale).toBeCloseTo(css.scale, 3);
                expect(pose.skewX).toBeCloseTo(css.skewX, 3);
                if (mode === 'lg-slide') {
                    expect(Math.sign(pose.x)).toBe(Math.sign(css.x));
                    expect(Math.abs(pose.x)).toBeGreaterThanOrEqual(
                        Math.abs(css.x),
                    );
                    expect(Math.abs(pose.x)).toBeLessThanOrEqual(
                        Math.abs(css.x) + 0.2,
                    );
                } else {
                    expect(pose.x).toBeCloseTo(css.x, 3);
                }
            }
        },
    );

    it.each(modes)('%s: in RTL the mirrored neighbour arrives', (mode) => {
        const current = rest(mode, 'lg-current');
        const toNext = getSlideFrame(mode, 1, WIDTH, 'rtl');
        same(parsePose(toNext.next.transform), current.pose);
        expect(toNext.next.opacity).toBe(1);
    });
});
