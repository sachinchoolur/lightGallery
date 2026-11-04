/**
 * Typed per-plugin state slices. Framework layers hold these
 * in their own reactivity; the shapes and transitions live here so plugin
 * behavior matches across frameworks.
 */

import { clampScale, type ZoomPan } from './zoom-math';

export interface ZoomSlice {
    scale: number;
    pan: ZoomPan;
    zoomed: boolean;
}

export const initialZoomSlice: ZoomSlice = {
    scale: 1,
    pan: { x: 0, y: 0 },
    zoomed: false,
};

/** Per-slide rotate/flip state (rotate plugin). */
export interface RotateSlice {
    /** Rotation in degrees (multiples of 90, may run negative). */
    rotate: number;
    /** 1 or -1. */
    flipHorizontal: number;
    /** 1 or -1. */
    flipVertical: number;
}

export const initialRotateSlice: RotateSlice = {
    rotate: 0,
    flipHorizontal: 1,
    flipVertical: 1,
};

export function rotateLeft(slice: RotateSlice): RotateSlice {
    return { ...slice, rotate: slice.rotate - 90 };
}

export function rotateRight(slice: RotateSlice): RotateSlice {
    return { ...slice, rotate: slice.rotate + 90 };
}

/**
 * Which flip axis a horizontal/vertical flip actually toggles: at 90°/270°
 * the visual axes swap (2.x `getCurrentRotation` check).
 */
function resolveFlipAxis(
    slice: RotateSlice,
    axis: 'flipHorizontal' | 'flipVertical',
): 'flipHorizontal' | 'flipVertical' {
    const normalized = ((slice.rotate % 360) + 360) % 360;
    if (normalized === 90 || normalized === 270) {
        return axis === 'flipHorizontal' ? 'flipVertical' : 'flipHorizontal';
    }
    return axis;
}

export function flipHorizontal(slice: RotateSlice): RotateSlice {
    const axis = resolveFlipAxis(slice, 'flipHorizontal');
    return { ...slice, [axis]: slice[axis] * -1 };
}

export function flipVertical(slice: RotateSlice): RotateSlice {
    const axis = resolveFlipAxis(slice, 'flipVertical');
    return { ...slice, [axis]: slice[axis] * -1 };
}

/** Whether the slice's rotation swaps the image's visual axes (90°/270°). */
export function isOrientationSwapped(slice: RotateSlice): boolean {
    const normalized = ((slice.rotate % 360) + 360) % 360;
    return normalized === 90 || normalized === 270;
}

/**
 * Scale that refits a rotated image into its stage. At 90°/270° the
 * image's rendered width runs vertically (and vice versa), so the fit is
 * computed against the swapped axes; capped at 1 — rotation never
 * upscales. At 0°/180° (and with degenerate dimensions) the image already
 * fits the way it was laid out: scale 1.
 */
export function getRotateFitScale(
    imageWidth: number,
    imageHeight: number,
    stageWidth: number,
    stageHeight: number,
    slice: RotateSlice,
): number {
    if (
        !isOrientationSwapped(slice) ||
        imageWidth <= 0 ||
        imageHeight <= 0 ||
        stageWidth <= 0 ||
        stageHeight <= 0
    ) {
        return 1;
    }
    return Math.min(stageWidth / imageHeight, stageHeight / imageWidth, 1);
}

/**
 * CSS transform for a rotate slice (2.x `applyStyles`), with the fit
 * scale folded into the same transform so rotate + refit animate as one
 * motion. `fitScale` defaults to 1 (the 2.x output, byte-identical).
 */
export function getRotateTransform(
    slice: RotateSlice,
    fitScale: number = 1,
): string {
    return `rotate(${slice.rotate}deg) scale3d(${
        slice.flipHorizontal * fitScale
    }, ${slice.flipVertical * fitScale}, 1)`;
}

/**
 * Visual footprint of an image sitting inside the rotate wrapper.
 * Layout offsets ignore CSS transforms, so pan-bounds math fed by
 * them sees the unrotated box: at 90°/270° the rendered width runs
 * along the layout height (and vice versa), and the folded-in fit
 * scale shrinks both axes. `transform` is the wrapper's inline style
 * (`getRotateTransform` output); absent or unparseable input reads
 * as unrotated.
 */
export function getRotatedVisualSize(
    width: number,
    height: number,
    transform: string | null | undefined,
): { width: number; height: number } {
    if (!transform) {
        return { width, height };
    }
    const rotate = /rotate\((-?\d+(?:\.\d+)?)deg\)/.exec(transform);
    const scale = /scale3d\((-?\d+(?:\.\d+)?)/.exec(transform);
    const fit = scale?.[1] ? Math.abs(parseFloat(scale[1])) : 1;
    const degrees = rotate?.[1] ? parseFloat(rotate[1]) : 0;
    return getRotatedVisualSizeFor(width, height, degrees, fit);
}

/**
 * The same footprint from the numbers: the pose a turn settles on,
 * before the wrapper shows it (a release's bounds come from the target,
 * never from a transform mid-flight). Quarter turns swap the axes; any
 * other angle reads as the layout box, as the parser does.
 */
export function getRotatedVisualSizeFor(
    width: number,
    height: number,
    degrees: number,
    fit: number = 1,
): { width: number; height: number } {
    const normalized = ((degrees % 360) + 360) % 360;
    return normalized === 90 || normalized === 270
        ? { width: height * fit, height: width * fit }
        : { width: width * fit, height: height * fit };
}

/** Autoplay run-state (autoplay plugin). */
export interface AutoplaySlice {
    running: boolean;
    pausedOnDrag: boolean;
    pausedOnSlideChange: boolean;
}

export const initialAutoplaySlice: AutoplaySlice = {
    running: false,
    pausedOnDrag: false,
    pausedOnSlideChange: false,
};

/**
 * Class the zoom plugin's actual-size button carries for a zoom state.
 * The button swaps its glyph by swapping its class (2.x behaviour): the
 * `zoomIn` class while the slide sits at scale 1, the `zoomOut` class
 * once it is zoomed. The button renders both zoom icons and the CSS
 * shows the one matching the live class.
 */
export function getActualSizeButtonClass(
    icons: { zoomIn: string; zoomOut: string },
    zoomed: boolean,
): string {
    return zoomed ? icons.zoomOut : icons.zoomIn;
}

/** Commit a zoom change; scale 1 always recenters (2.x behavior). */
export function applyZoom(
    _slice: ZoomSlice,
    scale: number,
    pan: ZoomPan,
    maxScale: number,
    infiniteZoom: boolean,
): ZoomSlice {
    const clamped = clampScale(scale, maxScale, infiniteZoom);
    if (clamped === 1) {
        return initialZoomSlice;
    }
    return { scale: clamped, pan, zoomed: true };
}
