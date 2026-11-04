/**
 * Zoom math for the zoom plugin, ported from the 2.x zoom
 * plugin's scale/position logic as pure functions: scale stepping and
 * clamping, actual-size scale, point-anchored zooming, pinch scale and
 * pan bounds. The React plugin writes the resulting transforms to the DOM.
 */

import { getRubberBand } from './gestures';

export interface ZoomPan {
    x: number;
    y: number;
}

export interface PanBounds {
    maxX: number;
    maxY: number;
}

/**
 * How far a zoomed image may pan before its edge would detach from the
 * container edge. At scale <= 1 the image cannot pan at all.
 */
export function getPanBounds(
    imageWidth: number,
    imageHeight: number,
    containerWidth: number,
    containerHeight: number,
    scale: number,
): PanBounds {
    return {
        maxX: Math.max(0, (imageWidth * scale - containerWidth) / 2),
        maxY: Math.max(0, (imageHeight * scale - containerHeight) / 2),
    };
}

export function clampPan(pan: ZoomPan, bounds: PanBounds): ZoomPan {
    return {
        x: Math.min(Math.max(pan.x, -bounds.maxX), bounds.maxX),
        y: Math.min(Math.max(pan.y, -bounds.maxY), bounds.maxY),
    };
}

/**
 * Scale at which the image renders at its natural pixel size (2.x
 * `getCurrentImageActualSizeScale`, with its `|| 2` fallback).
 */
export function getActualSizeScale(
    naturalWidth: number,
    renderedWidth: number,
): number {
    if (!renderedWidth) {
        return 2;
    }
    return naturalWidth / renderedWidth || 2;
}

/** Clamp a target scale: never below 1; capped unless `infiniteZoom`. */
export function clampScale(
    scale: number,
    maxScale: number,
    infiniteZoom: boolean,
): number {
    if (scale < 1) {
        return 1;
    }
    if (!infiniteZoom && scale > maxScale) {
        return maxScale;
    }
    return scale;
}

/**
 * Pan that keeps the given point (relative to the container center)
 * anchored while the scale changes — used for double-click/tap zoom and
 * pinch focal points.
 */
export function getPointZoomPan(
    point: ZoomPan,
    prevPan: ZoomPan,
    prevScale: number,
    newScale: number,
): ZoomPan {
    const ratio = newScale / prevScale;
    return {
        x: point.x - (point.x - prevPan.x) * ratio,
        y: point.y - (point.y - prevPan.y) * ratio,
    };
}

/**
 * Stage-aware pan clamp. X is symmetric. The pan-up floor on Y extends
 * past the content box by `stageBottomExtra` — the components strip
 * (thumbnails + caption) vacates when zoomed, so the visible stage
 * reaches the SCREEN bottom and the image may ride up until its bottom
 * edge meets it; a plain symmetric clamp would strand a strip-height
 * gap of black. Inversion-guarded (min against +maxY) for images
 * taller than the content box but shorter than the full stage.
 */
export function clampPanToStage(
    pan: ZoomPan,
    bounds: PanBounds,
    stageBottomExtra: number,
): ZoomPan {
    const floorY = Math.min(-bounds.maxY + stageBottomExtra, bounds.maxY);
    return {
        x: Math.min(Math.max(pan.x, -bounds.maxX), bounds.maxX),
        y: Math.min(Math.max(pan.y, floorY), bounds.maxY),
    };
}

/**
 * A pan while the finger holds the image, with the edge wall past the
 * pan bounds: inside the bounds it passes through; beyond them the
 * overshoot meets `getRubberBand` with the stage size as the limit, so
 * the image stretches instead of stopping dead and never leaves the
 * stage. Same floor rule as `clampPanToStage`. The release still clamps.
 */
export function rubberBandPanToStage(
    pan: ZoomPan,
    bounds: PanBounds,
    stageBottomExtra: number,
    stageWidth: number,
    stageHeight: number,
): ZoomPan {
    const floorY = Math.min(-bounds.maxY + stageBottomExtra, bounds.maxY);
    const band = (value: number, min: number, max: number, limit: number) => {
        if (value > max) {
            return max + getRubberBand(value - max, limit);
        }
        if (value < min) {
            return min + getRubberBand(value - min, limit);
        }
        return value;
    };
    return {
        x: band(pan.x, -bounds.maxX, bounds.maxX, stageWidth),
        y: band(pan.y, floorY, bounds.maxY, stageHeight),
    };
}

/**
 * Pan during a pinch: the focal zoom projection translated by the
 * midpoint's travel — the image point between the fingers stays
 * between the fingers wherever they go (iOS fused
 * zoom-and-pan; two fingers moving together pan without zooming).
 */
export function getPinchPan(
    currentMid: ZoomPan,
    startMid: ZoomPan,
    startPan: ZoomPan,
    startScale: number,
    scale: number,
): ZoomPan {
    const projected = getPointZoomPan(startMid, startPan, startScale, scale);
    return {
        x: projected.x + (currentMid.x - startMid.x),
        y: projected.y + (currentMid.y - startMid.y),
    };
}

/** Distance between two pointers (pinch measurement). */
export function getPointerDistance(
    a: { x: number; y: number },
    b: { x: number; y: number },
): number {
    return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
}

/**
 * How far a pinch may squeeze the image below fit, as a fraction of
 * the fit scale: the limit of the edge wall the scale meets there,
 * approached and never reached. A feel constant.
 */
export const PINCH_UNDER_LIMIT = 0.5;

/**
 * How far a pinch may stretch the image past actual size, as a
 * fraction of the actual-size scale: the limit of the edge wall above.
 * A feel constant; `infiniteZoom` removes the boundary.
 */
export const PINCH_OVER_LIMIT = 0.5;

/**
 * @deprecated The pinch meets the edge wall below fit
 * (`PINCH_UNDER_LIMIT`); nothing reads this slope any more.
 */
export const PINCH_UNDER_FRICTION = 0.15;

/**
 * @deprecated The pinch meets the edge wall past actual size
 * (`PINCH_OVER_LIMIT`); nothing reads this slope any more.
 */
export const PINCH_OVER_FRICTION = 0.05;

/**
 * Scale during a pinch: proportional to the distance ratio, with the
 * edge wall (not a clamp) at both boundaries. Past fit or past actual
 * size the overshoot, in scale units, meets `getRubberBand` with the
 * limit of that side, the same wall the slide edges and the thumbnail
 * strip use: a small squeeze answers at once, a long one is refused,
 * and the scale never reaches the limit. When pinch-to-close is armed,
 * the under-fit squeeze is free: the shrink IS the close affordance;
 * the release verdict is {@link shouldCloseOnPinch}.
 */
export function getPinchScale(
    startDistance: number,
    currentDistance: number,
    startScale: number,
    maxScale: number,
    infiniteZoom: boolean,
    pinchToCloseArmed = false,
): number {
    if (startDistance <= 0) {
        return startScale;
    }
    let scale = (currentDistance / startDistance) * startScale;
    if (scale < 1 && !pinchToCloseArmed) {
        scale = 1 + getRubberBand(scale - 1, PINCH_UNDER_LIMIT);
    }
    const cap = Math.max(maxScale, 1);
    if (!infiniteZoom && scale > cap) {
        scale = cap + getRubberBand(scale - cap, PINCH_OVER_LIMIT * cap);
    }
    return scale;
}

/**
 * Pinch-to-close verdict (iOS Photos signature): a pinch released
 * below fit closes ONLY when the whole gesture stayed at or under fit
 * — an over-then-under pinch is a zoom correction, not a dismissal.
 * `maxGestureScale` is the largest scale seen since the pinch started
 * (seeded with the start scale).
 */
export function shouldCloseOnPinch(input: {
    scale: number;
    maxGestureScale: number;
    pinchToClose: boolean;
    closable: boolean;
    /** The gesture twisted past the rotate lock: a turn, never a dismissal. */
    twisted?: boolean;
}): boolean {
    return (
        input.pinchToClose &&
        input.closable &&
        !input.twisted &&
        input.scale < 1 &&
        input.maxGestureScale <= 1
    );
}
