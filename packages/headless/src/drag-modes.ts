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
import type { GalleryMode, ResolvedGalleryDirection } from './settings';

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

const DRAG_MODES: Partial<Record<GalleryMode, DragModeSpec>> = {
    'lg-fade': crossfade({}, {}),
    'lg-zoom-in': crossfade({ scale: 1.3 }, { scale: 1.3 }),
    'lg-zoom-in-big': crossfade({ scale: 2 }, { scale: 2 }),
    'lg-zoom-out': crossfade({ scale: 0.7 }, { scale: 0.7 }),
    'lg-zoom-out-big': crossfade({ scale: 0 }, { scale: 0 }),
    'lg-soft-zoom': crossfade({ scale: 1.1 }, { scale: 0.9 }),
    'lg-scale-up': crossfade({ scale: 0.8, y: 0.1 }, { scale: 0.8, y: 0.1 }),
    'lg-slide-skew': pinned({ skewX: 20, x: -1 }, { skewX: 20, x: 1 }),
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

export interface DragSlideStyle {
    transform: string;
    opacity: number;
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
 * Follow-the-finger styles for `mode` at `deltaX`. The outgoing (current)
 * slide moves from its centred state toward where it will rest after the
 * navigation; the slide the drag reveals moves from its resting state
 * toward the centre; the other neighbor stays at rest. A crossfade
 * completes at its `range` and its slides drift with the finger by
 * `parallax`; a pinned mode's translation follows the finger without
 * limit while skew and scale saturate at one width. In RTL the resting
 * geometry mirrors, as it does for lg-slide; the parallax follows the
 * physical finger either way.
 */
export function getDragFrame(
    mode: GalleryMode,
    deltaX: number,
    slideWidth: number,
    direction: ResolvedGalleryDirection = 'ltr',
): DragFrame {
    const spec = DRAG_MODES[mode];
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
    });
    const centre = rest({});
    const incomingRest = rest(towardNext ? spec.next : spec.prev);
    // After the navigation the current slide carries the class of the
    // side it left toward, and rests there.
    const outgoingRest = rest(towardNext ? spec.prev : spec.next);
    const otherRest = towardNext ? rest(spec.prev) : rest(spec.next);

    const between = (
        from: ReturnType<typeof rest>,
        to: ReturnType<typeof rest>,
        shift: number,
    ): string => {
        const parts: string[] = [];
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
            const x = lerp(from.x, to.x, translateProgress) + shift;
            const y = lerp(from.y, to.y, translateProgress);
            parts.push(
                `translate3d(${format(x * 100)}%, ${format(y * 100)}%, 0)`,
            );
        }
        return parts.length ? parts.join(' ') : 'none';
    };

    const current: DragSlideStyle = {
        transform: between(centre, outgoingRest, outgoingShift),
        opacity: spec.crossfade ? 1 - progress : 1,
    };
    const incoming: DragSlideStyle = {
        transform: between(incomingRest, centre, incomingShift),
        opacity: spec.crossfade ? progress : 1,
    };
    const other: DragSlideStyle = {
        transform: between(otherRest, otherRest, 0),
        opacity: spec.crossfade ? 0 : 1,
    };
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
