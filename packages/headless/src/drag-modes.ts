/**
 * Mode-aware drag geometry: the transition modes a swipe or drag renders
 * live, under the finger. Every mode is three CSS resting states
 * (`.lg-prev-slide`, `.lg-current`, `.lg-next-slide`), each a transform
 * plus an opacity, and a drag is a position between two of them. The
 * table below mirrors `src/scss/transitions/`, so the finger scrubs the
 * same choreography a button press animates and the hand-back to CSS at
 * the end of the gesture lands on the resting state without a snap.
 *
 * A mode not in the table (a custom transition) drags as `lg-slide`
 * (`getDragMode`), the 2.x behavior for every mode.
 */

import { getHorizontalDragTransforms } from './gestures';
import type {
    GalleryMode,
    MotionPreference,
    ResolvedGalleryDirection,
} from './settings';

/**
 * Finger travel, as a fraction of the slide width, that completes a
 * crossfade mode's transition. A crossfade has no geometry for the
 * finger to hold on to: spread over a whole width, a typical swipe
 * releases with the effect barely begun and the spring does the rest,
 * which reads as lag. Half a width lands the whole transition under a
 * normal swipe.
 */
export const CROSSFADE_DRAG_RANGE = 0.5;

/**
 * Fraction of the finger travel a crossfading slide translates by: the
 * outgoing slide drifts with the finger and the incoming one arrives
 * from the opposite side, so the drag has a direction the eye can
 * follow. The translation is gone by the time the transition completes,
 * so the hand-back to the mode's resting state stays seamless.
 */
export const CROSSFADE_DRAG_PARALLAX = 0.35;

/**
 * lg-parallax: the fraction of the slide frame's travel its photo
 * counters inside the frame, so the photo moves at half the finger's
 * speed on screen and the frame's edge passes over it like a window.
 */
export const PARALLAX_INNER = 0.5;

/**
 * lg-stack: the covered card drifts this fraction of the top card's
 * travel in the same direction, so the pile reads as one the top card
 * pushes on rather than a sheet sliding over a fixed one.
 */
export const STACK_COVERED_DRIFT = 0.22;

/** lg-stack: the covered card's scale at rest, under the top card. */
export const STACK_COVERED_SCALE = 0.94;

/** lg-stack: the covered card's opacity at rest, over the backdrop. */
export const STACK_COVERED_OPACITY = 0.5;

/**
 * lg-stack: the edge shade the top card casts on the covered one ramps
 * over these bands of the card's travel (fractions of the slide width):
 * `STACK_SHADE_NEAR` beside the centre, where the card lands, and
 * `STACK_SHADE_FAR` beside the edge, where it enters and leaves. At
 * either rest the shade is gone.
 */
export const STACK_SHADE_NEAR = 0.2;
export const STACK_SHADE_FAR = 1 / 3;

/**
 * lg-wipe: the covered photo drifts this fraction of the cut's travel in
 * the same direction, so the reveal reads as the new photo pushing the
 * old one aside rather than a curtain over a still.
 */
export const WIPE_COVERED_DRIFT = 0.15;

/** lg-wipe: the covered photo's opacity at rest, under the window. */
export const WIPE_COVERED_OPACITY = 0.6;

/**
 * lg-wipe: the light edge at the cut fades in and out over this band of
 * the window's travel at either end (fraction of the slide width), so it
 * is lit through the whole wipe and gone at both rests.
 */
export const WIPE_EDGE_BAND = 0.05;

/** A resting transform by component; an unset component is identity. */
interface RestingTransform {
    /** translate3d x, as a fraction of the slide width (1 = 100%). */
    x?: number;
    /** translate3d y, as a fraction of the slide height. */
    y?: number;
    /** Uniform scale3d. */
    scale?: number;
    /** skew() x angle, degrees. */
    skewX?: number;
    /** Opacity at rest (1 when unset); a pinned mode scrubs it with the scale. */
    opacity?: number;
}

interface DragModeSpec {
    /** Where `.lg-prev-slide` rests. */
    prev: RestingTransform;
    /** Where `.lg-next-slide` rests. */
    next: RestingTransform;
    /**
     * The crossfade IS the effect: the slides overlap, so the drag scrubs
     * opacity between them and every component saturates at `range`.
     * Off, both stay opaque and the translation keeps following the
     * finger past the range (they sit side by side, as in lg-slide).
     */
    crossfade: boolean;
    /**
     * Finger travel (fraction of the slide width) that completes the
     * transition; the navigation spring lands there.
     */
    range: number;
    /** Fraction of the finger travel the slides translate by. */
    parallax: number;
    /**
     * The photo counters this fraction of its frame's translation
     * (`.lg-img-wrap`, inside the slide), so it moves slower than the
     * frame on screen. Unset, the photo moves with its frame.
     */
    inner?: number;
    /**
     * `inner` applies to the top card alone (lg-wipe: the window's photo
     * stays put on screen while the window moves); the other cards'
     * photos move with their frames, written as the identity so a wrap
     * never keeps a stale offset.
     */
    innerOnTop?: boolean;
    /**
     * The card between the centre and the `next` resting place is on top
     * of the pile and lights an edge (lg-stack's shade on the card
     * beneath, lg-wipe's line at the cut): every frame then carries a
     * `shade` strength for each slide, ramping in and out over these
     * bands of the top card's travel (fractions of the slide width),
     * `near` beside the centre and `far` beside the edge.
     */
    shade?: { near: number; far: number };
}

const crossfade = (
    prev: RestingTransform,
    next: RestingTransform,
): DragModeSpec => ({
    prev,
    next,
    crossfade: true,
    range: CROSSFADE_DRAG_RANGE,
    parallax: CROSSFADE_DRAG_PARALLAX,
});

/** Side-by-side modes: the resting translation IS the finger's travel. */
const pinned = (
    prev: RestingTransform,
    next: RestingTransform,
): DragModeSpec => ({ prev, next, crossfade: false, range: 1, parallax: 0 });

/** The reduced-motion drag: a crossfade that completes within half a swipe and never moves. */
const REDUCED_MOTION_DRAG: DragModeSpec = {
    ...crossfade({}, {}),
    parallax: 0,
};

const DRAG_MODES: Partial<Record<GalleryMode, DragModeSpec>> = {
    'lg-fade': crossfade({}, {}),
    'lg-zoom-in': crossfade({ scale: 1.3 }, { scale: 1.3 }),
    'lg-zoom-in-big': crossfade({ scale: 2 }, { scale: 2 }),
    'lg-zoom-out': crossfade({ scale: 0.7 }, { scale: 0.7 }),
    'lg-zoom-out-big': crossfade({ scale: 0 }, { scale: 0 }),
    'lg-soft-zoom': crossfade({ scale: 1.1 }, { scale: 0.9 }),
    'lg-scale-up': crossfade({ scale: 0.8, y: 0.1 }, { scale: 0.8, y: 0.1 }),
    'lg-slide-skew': pinned({ skewX: 20, x: -1 }, { skewX: 20, x: 1 }),
    'lg-parallax': { ...pinned({ x: -1 }, { x: 1 }), inner: PARALLAX_INNER },
    'lg-stack': {
        ...pinned(
            {
                x: -STACK_COVERED_DRIFT,
                scale: STACK_COVERED_SCALE,
                opacity: STACK_COVERED_OPACITY,
            },
            { x: 1 },
        ),
        shade: { near: STACK_SHADE_NEAR, far: STACK_SHADE_FAR },
    },
    'lg-wipe': {
        ...pinned(
            { x: -WIPE_COVERED_DRIFT, opacity: WIPE_COVERED_OPACITY },
            { x: 1 },
        ),
        inner: 1,
        innerOnTop: true,
        shade: { near: WIPE_EDGE_BAND, far: WIPE_EDGE_BAND },
    },
};

/** Modes whose drag and swipe follow the finger in their own geometry. */
export const DRAG_AWARE_MODES = Object.keys(DRAG_MODES) as GalleryMode[];

/**
 * The mode a gesture renders in: the configured one when it follows the
 * finger, otherwise `lg-slide`. Runtimes force the `lg-slide` class for
 * the gesture exactly when this differs from the configured mode.
 */
export function getDragMode(mode: GalleryMode): GalleryMode {
    return mode in DRAG_MODES ? mode : 'lg-slide';
}

/**
 * Whether a mode's frames carry an `inner` transform for the photo
 * inside each slide (lg-parallax, lg-wipe): the runtimes then hand the
 * photo wraps to the compositor with the slides and clear them at rest.
 */
export function hasInnerFrame(mode: GalleryMode): boolean {
    return DRAG_MODES[mode]?.inner !== undefined;
}

/**
 * Whether a mode's frames carry a `shade` strength per slide (lg-stack,
 * lg-wipe): the runtimes then write it to the slide as the `--lg-shade`
 * custom property, the stylesheet draws the edge from it, the spring
 * runners record it for the compositor and it is cleared at rest.
 */
export function hasShadeFrame(mode: GalleryMode): boolean {
    return !!DRAG_MODES[mode]?.shade;
}

/**
 * An edge's strength (0..1) for the top card `travel` widths from the
 * centre toward the edge it rests beyond: nothing at either rest, full
 * between the two ramps (`near` widths beside the centre, `far` beside
 * the edge).
 */
export function getEdgeShade(
    travel: number,
    near: number,
    far: number,
): number {
    if (travel <= 0 || travel >= 1) {
        return 0;
    }
    return format(Math.min(1, travel / near) * Math.min(1, (1 - travel) / far));
}

/** lg-stack's shade on the card beneath (see `getEdgeShade`). */
export function getStackShade(travel: number): number {
    return getEdgeShade(travel, STACK_SHADE_NEAR, STACK_SHADE_FAR);
}

/** lg-wipe's light edge at the cut (see `getEdgeShade`). */
export function getWipeEdge(travel: number): number {
    return getEdgeShade(travel, WIPE_EDGE_BAND, WIPE_EDGE_BAND);
}

export interface DragSlideStyle {
    transform: string;
    opacity: number;
    /**
     * The transform of the photo wrap inside the slide, for a mode whose
     * photo moves apart from its frame (lg-parallax); absent otherwise,
     * and the wrap is left alone.
     */
    inner?: string;
    /**
     * The strength of the edge shade this slide casts on the one beneath
     * (lg-stack, 0..1); absent in every other mode.
     */
    shade?: number;
}

/** Inline styles for the current slide and its neighbors mid-gesture. */
export interface DragFrame {
    current: DragSlideStyle;
    prev: DragSlideStyle;
    next: DragSlideStyle;
}

/**
 * The drag distance (px) at which the arriving slide rests centred: the
 * navigation spring's target. A table mode lands at its `range`;
 * lg-slide lands past one width because of its gutter
 * (slideWidth + x + gutter(x) = 0 → x = width·115/110).
 */
export function getDragCommitDistance(
    mode: GalleryMode,
    slideWidth: number,
): number {
    const spec = DRAG_MODES[mode];
    return spec ? spec.range * slideWidth : (slideWidth * 115) / 110;
}

/**
 * The styles for `mode` at `offset` slide units from rest, where
 * `offset = slideIndex − position`: 0 is the current slide centred, 1
 * is one slide toward next fully arrived, 0.4 is four tenths of the
 * way. A button, a key, autoplay and the finger all move the same
 * number, so this is the one source of geometry; `getDragFrame` is the
 * same frame addressed in finger pixels.
 */
export function getSlideFrame(
    mode: GalleryMode,
    offset: number,
    slideWidth: number,
    direction: ResolvedGalleryDirection = 'ltr',
    motion: MotionPreference = 'full',
): DragFrame {
    const mirror = direction === 'rtl' ? -1 : 1;
    // Toward next the finger moves left (in LTR) by the commit distance;
    // under reduced motion that is the in-place crossfade's range.
    const commit =
        motion === 'reduced'
            ? REDUCED_MOTION_DRAG.range * slideWidth
            : getDragCommitDistance(mode, slideWidth);
    const deltaX = -offset * commit * mirror;
    return getDragFrame(mode, deltaX, slideWidth, direction, motion);
}

/**
 * Follow-the-finger styles for `mode` at `deltaX`. The outgoing (current)
 * slide moves from its centred state toward where it will rest after the
 * navigation; the slide the drag reveals moves from its resting state
 * toward the centre; the other neighbor stays at rest. A crossfade
 * completes at its `range` and its slides drift with the finger by
 * `parallax`; a pinned mode's translation follows the finger without
 * limit while skew and scale saturate at one width. In RTL the resting
 * geometry mirrors, as it does for lg-slide; the parallax follows the
 * physical finger either way. Under reduced motion every mode scrubs a
 * crossfade with no travel: the finger fades the slides in place. An
 * unresolved `'auto'` counts as full motion.
 */
export function getDragFrame(
    mode: GalleryMode,
    deltaX: number,
    slideWidth: number,
    direction: ResolvedGalleryDirection = 'ltr',
    motion: MotionPreference = 'full',
): DragFrame {
    const spec = motion === 'reduced' ? REDUCED_MOTION_DRAG : DRAG_MODES[mode];
    if (!spec) {
        const transforms = getHorizontalDragTransforms(
            deltaX,
            slideWidth,
            direction,
        );
        return {
            current: { transform: transforms.current, opacity: 1 },
            prev: { transform: transforms.prev, opacity: 1 },
            next: { transform: transforms.next, opacity: 1 },
        };
    }

    const mirror = direction === 'rtl' ? -1 : 1;
    const towardNext = direction === 'rtl' ? deltaX > 0 : deltaX < 0;
    const rangePx = spec.range * slideWidth;
    const travel = rangePx > 0 ? Math.abs(deltaX) / rangePx : 0;
    const progress = Math.min(travel, 1);
    // Resting translation: a crossfade saturates with the rest of the
    // effect, a pinned mode keeps following the finger.
    const translateProgress = spec.crossfade ? progress : travel;
    // Parallax in width fractions, signed with the physical finger.
    const finger = slideWidth > 0 ? deltaX / slideWidth : 0;
    const outgoingShift = spec.parallax * finger;
    const incomingShift =
        spec.parallax * (finger - Math.sign(deltaX) * spec.range);
    const used = {
        skew: spec.prev.skewX !== undefined || spec.next.skewX !== undefined,
        scale: spec.prev.scale !== undefined || spec.next.scale !== undefined,
        translate:
            spec.parallax > 0 ||
            spec.prev.x !== undefined ||
            spec.next.x !== undefined ||
            spec.prev.y !== undefined ||
            spec.next.y !== undefined,
    };
    const rest = (state: RestingTransform) => ({
        x: (state.x ?? 0) * mirror,
        y: state.y ?? 0,
        scale: state.scale ?? 1,
        skewX: state.skewX ?? 0,
        opacity: state.opacity ?? 1,
    });
    const centre = rest({});
    const prevRest = rest(spec.prev);
    const nextRest = rest(spec.next);
    const incomingRest = towardNext ? nextRest : prevRest;
    // After the navigation the current slide carries the class of the
    // side it left toward, and rests there.
    const outgoingRest = towardNext ? prevRest : nextRest;
    const otherRest = towardNext ? prevRest : nextRest;

    const between = (
        from: ReturnType<typeof rest>,
        to: ReturnType<typeof rest>,
        shift: number,
    ): DragSlideStyle => {
        const parts: string[] = [];
        const x = lerp(from.x, to.x, translateProgress) + shift;
        if (used.skew) {
            parts.push(
                `skew(${format(
                    lerp(from.skewX, to.skewX, progress),
                )}deg, 0deg)`,
            );
        }
        if (used.scale) {
            const scale = format(lerp(from.scale, to.scale, progress));
            parts.push(`scale3d(${scale}, ${scale}, 1)`);
        }
        if (used.translate) {
            const y = lerp(from.y, to.y, translateProgress);
            parts.push(
                `translate3d(${format(x * 100)}%, ${format(y * 100)}%, 0)`,
            );
        }
        const transform = parts.length ? parts.join(' ') : 'none';
        const style: DragSlideStyle = {
            transform,
            // A pinned mode scrubs a resting opacity with the scale (the
            // covered card of lg-stack); a crossfade overrides it below.
            opacity: format(lerp(from.opacity, to.opacity, progress)),
        };
        // The card moving between the centre and the next-side rest is
        // the top of the pile (the window of a wipe).
        const top = from !== to && (from === nextRest || to === nextRest);
        // The photo counters part of its frame's travel: at rest a
        // neighbour's photo sits half a width toward the centre, so it
        // is already in view when its frame's edge arrives (parallax);
        // all of it, and the photo stays put while the window moves
        // (wipe, the top card alone).
        if (spec.inner !== undefined) {
            const inner = spec.innerOnTop && !top ? 0 : spec.inner;
            style.inner = `translate3d(${format(-inner * x * 100)}%, 0%, 0)`;
        }
        if (spec.shade) {
            // The top card's travel toward the edge, in widths, lights
            // its edge. Past the centre (a spring's overshoot) the edge
            // is off the stage: none.
            style.shade = top
                ? getEdgeShade(x * mirror, spec.shade.near, spec.shade.far)
                : 0;
        }
        return style;
    };

    const current = between(centre, outgoingRest, outgoingShift);
    const incoming = between(incomingRest, centre, incomingShift);
    const other = between(otherRest, otherRest, 0);
    if (spec.crossfade) {
        current.opacity = 1 - progress;
        incoming.opacity = progress;
        other.opacity = 0;
    }
    return {
        current,
        prev: towardNext ? other : incoming,
        next: towardNext ? incoming : other,
    };
}

function lerp(from: number, to: number, t: number): number {
    return from + (to - from) * t;
}

/** Trim float noise out of the style strings (4 decimals is sub-pixel). */
function format(value: number): number {
    return Math.round(value * 1e4) / 1e4 || 0;
}

/** How far (px) the arriving caption climbs into place. */
export const CAPTION_RISE_PX = 6;

/** Inline styles for the caption bar at one point of a navigation. */
export interface CaptionFrame {
    opacity: number;
    /** Vertical offset, px, positive is below its resting place. */
    y: number;
}

/**
 * The caption bar at `travel` slide units into a navigation (0 is the
 * slide it leaves centred, 1 the slide it reaches). The outgoing
 * caption fades out over the first half; its text gives way at the
 * midpoint, where the index commits; the arriving caption fades in over
 * the second half while it rises `CAPTION_RISE_PX` into place. A press,
 * a drag and a flight caught by the finger all read the same number.
 * Under reduced motion the caption only crossfades.
 */
export function getCaptionFrame(
    travel: number,
    motion: MotionPreference = 'full',
): CaptionFrame {
    const t = Math.min(Math.abs(travel), 1);
    if (t <= 0.5) {
        return { opacity: 1 - t / 0.5, y: 0 };
    }
    const arrived = (t - 0.5) / 0.5;
    return {
        opacity: arrived,
        y: motion === 'reduced' ? 0 : CAPTION_RISE_PX * (1 - arrived),
    };
}
