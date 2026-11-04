/**
 * Gesture math, ported from the 2.x touch/drag implementation
 * (`touchMove`/`touchEnd` in `src/lightgallery.ts`) as pure functions. The
 * framework layer owns pointer events and writes the returned transforms
 * straight to the DOM (never through framework state — one render per
 * gesture, not per move); every *decision* lives here so swipe feel is
 * identical across frameworks.
 */

import { project } from './spring';
import type { ResolvedGalleryDirection } from './settings';

export type SwipeAxis = 'horizontal' | 'vertical';

/**
 * Minimum travel (px) before a drag commits to an axis. Tuned from the
 * 2.x 15px to ~10 (UIPanGestureRecognizer territory): drags answer a
 * touch sooner without axis flip-flop — the commit is still sticky.
 */
export const SWIPE_AXIS_THRESHOLD = 10;

/**
 * Flick support: a release faster than this (px/ms, windowed — see
 * `velocity.ts`) navigates even below `swipeThreshold`. Default per the
 * gesture-physics teardown: windowed readings run higher than the old
 * whole-gesture averages, so this gate and windowed measurement ship as
 * one change. Public setting: `flickVelocity`.
 */
export const FLICK_VELOCITY = 0.5;

/** Minimum travel (px) for a flick, so taps never navigate. */
export const FLICK_MIN_DISTANCE = 20;

/** Vertical travel (px) beyond which the drag hides the UI chrome — 2.x. */
export const VERTICAL_CLOSE_THRESHOLD = 100;

/**
 * Drag-to-close verdict: the momentum-projected travel must pass this
 * fraction of the viewport height — a small fast downward flick closes,
 * a large slow drag released while returning does not.
 */
export const VERTICAL_CLOSE_RATIO = 0.4;

/**
 * Minimum actual travel (px) before the projected close arms. Momentum
 * may extend a real drag, never replace one: a grazed tap releases with
 * a fast final instant, and projection alone would read it as a close
 * flick.
 */
export const VERTICAL_CLOSE_MIN_DRAG = 40;

/**
 * The 3.0 edge friction: a linear fraction of the finger past an edge.
 * Kept for one release for code that passed it as a `friction` argument;
 * the edges now use `getRubberBand`.
 * @deprecated
 */
export const SLIDE_EDGE_FRICTION = 0.35;

/**
 * How hard the edge wall pushes back: the slope at the first pixel of
 * overshoot. From there the slope only falls, and `limit` is never
 * reached. A feel constant, signed off on a device.
 */
export const RUBBER_BAND_STIFFNESS = 0.55;

/**
 * A wall, not a weight: the rendered overshoot for a pull of `overshoot`
 * past an edge, `(1 − 1 / (|x|·c/limit + 1)) · limit` with the sign of
 * the pull. On a 390 px slide, 20 px of pull moves 11 px and 600 px
 * moves 179 px; nothing moves `limit`. Shared by the slide edges, the
 * thumbnail strip and the zoom pan bounds.
 */
export function getRubberBand(
    overshoot: number,
    limit: number,
    stiffness: number = RUBBER_BAND_STIFFNESS,
): number {
    if (overshoot === 0 || limit <= 0) {
        return 0;
    }
    const x = Math.abs(overshoot);
    return (
        Math.sign(overshoot) * (1 - 1 / ((x * stiffness) / limit + 1)) * limit
    );
}

/**
 * Horizontal drag delta with the edge wall past the gallery ends.
 * `hasPrev`/`hasNext` reflect whether a slide exists in that direction
 * (loop counts); `slideWidth` is the wall's limit. The release spring
 * returns the rendered distance. Without a width (older callers) the
 * legacy linear friction applies.
 */
export function getEdgeFrictionedDelta(
    deltaX: number,
    hasPrev: boolean,
    hasNext: boolean,
    direction: ResolvedGalleryDirection = 'ltr',
    slideWidth = 0,
): number {
    // In RTL the finger drags toward the mirrored neighbor.
    const [towardPrev, towardNext] =
        direction === 'rtl' ? [hasNext, hasPrev] : [hasPrev, hasNext];
    if ((deltaX > 0 && !towardPrev) || (deltaX < 0 && !towardNext)) {
        return slideWidth > 0
            ? getRubberBand(deltaX, slideWidth)
            : deltaX * SLIDE_EDGE_FRICTION;
    }
    return deltaX;
}

/** Decide (once) which axis a drag follows; sticky after the first commit. */
export function getSwipeAxis(
    deltaX: number,
    deltaY: number,
    current: SwipeAxis | undefined,
): SwipeAxis | undefined {
    if (current) {
        return current;
    }
    if (Math.abs(deltaX) > SWIPE_AXIS_THRESHOLD) {
        return 'horizontal';
    }
    if (Math.abs(deltaY) > SWIPE_AXIS_THRESHOLD) {
        return 'vertical';
    }
    return undefined;
}

export interface HorizontalDragTransforms {
    current: string;
    prev: string;
    next: string;
}

/**
 * Follow-the-finger transforms for the current slide and its neighbors
 * (2.x `touchMove` horizontal branch, including the shrinking gutter).
 */
export function getHorizontalDragTransforms(
    deltaX: number,
    slideWidth: number,
    direction: ResolvedGalleryDirection = 'ltr',
): HorizontalDragTransforms {
    const slideWidthAmount = (slideWidth * 15) / 100;
    const gutter = slideWidthAmount - Math.abs((deltaX * 10) / 100);
    const before = `translate3d(${-slideWidth + deltaX - gutter}px, 0px, 0px)`;
    const after = `translate3d(${slideWidth + deltaX + gutter}px, 0px, 0px)`;
    return {
        current: `translate3d(${deltaX}px, 0px, 0px)`,
        // In RTL the prev slide rests to the physical right (lg-rtl.css
        // flips the resting positions the same way).
        prev: direction === 'rtl' ? after : before,
        next: direction === 'rtl' ? before : after,
    };
}

export interface VerticalDragEffects {
    /** Backdrop opacity fading out with the drag. */
    backdropOpacity: number;
    /** Transform for the current slide (translate + shrink). */
    transform: string;
    /** True once the UI chrome should hide (past the close threshold). */
    hideUi: boolean;
}

/** Drag-to-close visuals (2.x `touchMove` vertical branch). */
export function getVerticalDragEffects(
    deltaY: number,
    viewportWidth: number,
    viewportHeight: number,
): VerticalDragEffects {
    const distance = Math.abs(deltaY);
    const scale = 1 - distance / (viewportWidth * 2);
    return {
        backdropOpacity: 1 - distance / viewportHeight,
        transform: `translate3d(0px, ${deltaY}px, 0px) scale3d(${scale}, ${scale}, 1)`,
        hideUi: distance > VERTICAL_CLOSE_THRESHOLD,
    };
}

/** The close drag's live pose: the slide follows the finger on both axes. */
export interface CloseDragEffects extends VerticalDragEffects {
    x: number;
    y: number;
    scale: number;
}

/**
 * Drag-to-close visuals in two dimensions: the photo is held, not on a
 * rail, so it follows the finger on x as well as y. It shrinks and the
 * backdrop clears with the distance from the start; the chrome hides
 * once the vertical travel passes the close threshold, which is still
 * what decides the release.
 */
export function getCloseDragEffects(
    deltaX: number,
    deltaY: number,
    viewportWidth: number,
    viewportHeight: number,
): CloseDragEffects {
    const distance = Math.hypot(deltaX, deltaY);
    const scale = Math.max(1 - distance / (viewportWidth * 2), 0.1);
    return {
        x: deltaX,
        y: deltaY,
        scale,
        backdropOpacity: Math.max(1 - distance / viewportHeight, 0),
        transform: `translate3d(${deltaX}px, ${deltaY}px, 0px) scale3d(${scale}, ${scale}, 1)`,
        hideUi: Math.abs(deltaY) > VERTICAL_CLOSE_THRESHOLD,
    };
}

export type SwipeReleaseVerdict = 'next' | 'prev' | 'stay';

export interface SwipeReleaseInput {
    deltaX: number;
    /** Release velocity, px/ms signed (windowed — see `velocity.ts`). */
    velocityX: number;
    /** `swipeThreshold` setting (px). */
    threshold: number;
    /** `flickVelocity` setting (px/ms). */
    flickVelocity?: number;
    /**
     * Slide width (px). When given, a release whose momentum-projected
     * travel crosses the midpoint also navigates — a firm half-hearted
     * swipe keeps going where a hesitant one snaps back.
     */
    viewportWidth?: number;
    /** Resolved gallery direction; in `'rtl'` the verdict mirrors. */
    direction?: ResolvedGalleryDirection;
}

/**
 * Horizontal release decision: past `swipeThreshold`, or a quick flick →
 * navigate (negative delta = next, 2.x parity); otherwise snap back.
 * The flick counts only when the release velocity points the same way
 * as the drag — reversing direction just before lifting is a cancel,
 * not a flick.
 */
export function getSwipeReleaseVerdict({
    deltaX,
    velocityX,
    threshold,
    flickVelocity = FLICK_VELOCITY,
    viewportWidth,
    direction = 'ltr',
}: SwipeReleaseInput): SwipeReleaseVerdict {
    const distance = Math.abs(deltaX);
    const directionMatches =
        deltaX !== 0 && Math.sign(velocityX) === Math.sign(deltaX);
    const projected = deltaX + project(velocityX);
    const passes =
        distance > threshold ||
        (distance > FLICK_MIN_DISTANCE &&
            directionMatches &&
            Math.abs(velocityX) > flickVelocity) ||
        (viewportWidth !== undefined &&
            distance > FLICK_MIN_DISTANCE &&
            directionMatches &&
            Math.abs(projected) > viewportWidth / 2);
    if (!passes) {
        return 'stay';
    }
    const towardNext = direction === 'rtl' ? deltaX > 0 : deltaX < 0;
    return towardNext ? 'next' : 'prev';
}

/**
 * Vertical release decision: close when the momentum-projected travel
 * passes {@link VERTICAL_CLOSE_RATIO} of the viewport in the drag's own
 * direction (a release moving back toward rest never closes), and the
 * finger actually travelled {@link VERTICAL_CLOSE_MIN_DRAG}.
 */
export function shouldCloseOnVerticalDrag(
    deltaY: number,
    velocityY: number,
    viewportHeight: number,
    options: { closable: boolean; swipeToClose: boolean },
): boolean {
    if (!options.closable || !options.swipeToClose || deltaY === 0) {
        return false;
    }
    if (Math.abs(deltaY) < VERTICAL_CLOSE_MIN_DRAG) {
        return false;
    }
    const projected = deltaY + project(velocityY);
    return (
        Math.sign(projected) === Math.sign(deltaY) &&
        Math.abs(projected) > VERTICAL_CLOSE_RATIO * viewportHeight
    );
}

/**
 * Which slide navigation a release verdict maps to, honoring the 2.x touch
 * loop rule: galleries with fewer than 3 slides never wrap from touch.
 */
export function resolveSwipeTarget(
    verdict: SwipeReleaseVerdict,
    currentIndex: number,
    slidesCount: number,
    loop: boolean,
): number | null {
    if (verdict === 'stay') {
        return null;
    }
    const touchLoop = loop && slidesCount >= 3;
    if (verdict === 'next') {
        if (currentIndex + 1 < slidesCount) {
            return currentIndex + 1;
        }
        return touchLoop ? 0 : null;
    }
    if (currentIndex > 0) {
        return currentIndex - 1;
    }
    return touchLoop ? slidesCount - 1 : null;
}

/**
 * Where a held flight goes when the finger lets go: onto one slide of
 * its pair (`land` on the far slide, `back` to the one it left) or past
 * the pair (`beyond` the far slide, `behind` the one it left).
 */
export type CaughtReleaseVerdict = 'back' | 'land' | 'beyond' | 'behind';

export interface CaughtReleaseInput {
    /** Where the flight was heading when caught: the far slide, or back to the one it left. */
    heading: 'to' | 'from';
    /** The travel at the release plus the momentum's projection, slide units from the slide the flight left, in its direction. */
    projectedTravel: number;
    /** The finger's own release verdict, from its delta and velocity since the catch. */
    swipe: SwipeReleaseVerdict;
    /** The flight's direction (the slide it left to the far slide). */
    direction: 'next' | 'prev';
}

/**
 * The release of a held flight (a flight or a release spring the finger
 * caught). Without a swipe of the finger's own, momentum decides between
 * the pair as a swipe does: a projected travel past the midpoint lands
 * on the far slide, short of it goes back. A swipe counts one slide from
 * the slide the flight was heading for, whatever the position at the
 * catch, so quick swipes in a row each move one slide: a swipe the way
 * the flight was going goes past that slide (`beyond` the far slide, or
 * `behind` the one it left when the flight was sent back or snapping
 * back), a swipe against it goes to the other slide of the pair.
 */
export function getCaughtReleaseVerdict({
    heading,
    projectedTravel,
    swipe,
    direction,
}: CaughtReleaseInput): CaughtReleaseVerdict {
    if (swipe !== 'stay') {
        if (swipe === direction) {
            return heading === 'to' ? 'beyond' : 'land';
        }
        return heading === 'from' ? 'behind' : 'back';
    }
    return projectedTravel > 0.5 ? 'land' : 'back';
}

/** One live pointer, for multi-pointer consumers (zoom plugin). */
export interface PointerRecord {
    id: number;
    startX: number;
    startY: number;
    x: number;
    y: number;
}

/** Add or update a pointer record, returning a new array. */
export function upsertPointer(
    pointers: readonly PointerRecord[],
    record: PointerRecord,
): PointerRecord[] {
    const existing = pointers.findIndex((p) => p.id === record.id);
    if (existing === -1) {
        return [...pointers, record];
    }
    const copy = [...pointers];
    copy[existing] = record;
    return copy;
}

/** Remove a pointer record by id, returning a new array. */
export function removePointer(
    pointers: readonly PointerRecord[],
    id: number,
): PointerRecord[] {
    return pointers.filter((p) => p.id !== id);
}

/**
 * A touch of a double tap: where and when it landed, whether it has
 * travelled past `TAP_SLOP` (a pan, not a tap), and whether it has
 * lifted. The runtime keeps one record for the touch before and one
 * for the touch that may complete the double tap.
 */
export interface TapRecord {
    x: number;
    y: number;
    /** When it landed, ms (the clock the next touch is read on). */
    t: number;
    /** It travelled past `TAP_SLOP`: a pan or a swipe, not a tap. */
    moved: boolean;
    /** It has lifted: a press still down is not a tap. */
    lifted: boolean;
}

/**
 * How long after a tap lands the next touch still makes a double tap,
 * and how long that touch may stay down and still be a tap, ms.
 */
export const DOUBLE_TAP_MS = 300;

/** How far from a tap the next touch may land and still double it, px. */
export const DOUBLE_TAP_RADIUS = 30;

/**
 * How far a touch may travel and still be a tap, px: the zoom plugin's
 * pan slop, so a touch that has not started a pan is still a tap.
 */
export const TAP_SLOP = 15;

/** Whether a touch that landed at `tap` has travelled to `toX`, `toY` past the tap slop. */
export function tapHasMoved(
    tap: { x: number; y: number },
    toX: number,
    toY: number,
): boolean {
    const dx = toX - tap.x;
    const dy = toY - tap.y;
    return dx * dx + dy * dy > TAP_SLOP * TAP_SLOP;
}

/**
 * Whether a touch landing at `next` may be the second tap of a double
 * tap: the touch before was a tap (it lifted without travelling), it
 * landed within `DOUBLE_TAP_MS`, and the new touch lands within
 * `DOUBLE_TAP_RADIUS` of it. The double tap completes when this touch
 * lifts ({@link completesDoubleTap}): a touch that pans instead is a
 * pan. So a quick second pan, a tap that stops a glide and the pan
 * after it, or two flicks in a row never toggle the zoom.
 */
export function isDoubleTap(
    first: TapRecord | null | undefined,
    next: { x: number; y: number; t: number },
): boolean {
    if (!first || first.moved || !first.lifted) {
        return false;
    }
    if (next.t - first.t > DOUBLE_TAP_MS) {
        return false;
    }
    const dx = next.x - first.x;
    const dy = next.y - first.y;
    return dx * dx + dy * dy <= DOUBLE_TAP_RADIUS * DOUBLE_TAP_RADIUS;
}

/**
 * Whether the second touch of a double tap, lifting at `t`, completes
 * it: it never travelled past the slop and it did not stay down past
 * `DOUBLE_TAP_MS` (a press). The toggle fires at the lift, as the
 * platform's own double tap does, so a second touch that pans is a pan
 * from its first move.
 */
export function completesDoubleTap(second: TapRecord, t: number): boolean {
    return !second.moved && t - second.t <= DOUBLE_TAP_MS;
}
