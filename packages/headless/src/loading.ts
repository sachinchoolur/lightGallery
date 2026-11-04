import { CHROME_CHOREOGRAPHY } from './chrome';
import { MOTION_SPRINGS, getSpringSettleTime } from './motion';
import { fitImageSize, type ImageSize } from './origin';
import type { MotionPreference } from './settings';

/**
 * Sharpen on load: a loading slide shows its thumbnail, blurred, in the
 * photo's box; the photo fades in over it when it arrives, and the
 * spinner waits before it shows. Every number is a feel constant shared
 * by the stylesheet and every runtime.
 */

/** The spinner shows only once a load has taken this long, ms. */
export const SPINNER_DELAY_MS = 300;

/**
 * The placeholder's blur and the enlargement that keeps the blur's edge
 * outside the box (the stylesheet draws it).
 */
export const PLACEHOLDER_BLUR = { blurPx: 9, scale: 1.08 } as const;

/** A photo that lands this soon after its slide was appended is cached: no fade. */
export const CACHED_LOAD_MS = 16;

/** How a loaded photo arrives over its placeholder. */
export interface Arrival {
    /** Fade in over the placeholder, or land at once. */
    fade: boolean;
    /** The fade's length, ms; 0 without one. */
    durationMs: number;
}

/**
 * A photo that took more than a frame to arrive fades in on the snap
 * spring (the reduced profile's short fade under reduced motion); one
 * that was already there lands at once, so a cached gallery never fades.
 */
export function getArrival(
    appendedAt: number,
    loadedAt: number,
    motion: MotionPreference = 'full',
): Arrival {
    if (loadedAt - appendedAt <= CACHED_LOAD_MS) {
        return { fade: false, durationMs: 0 };
    }
    return {
        fade: true,
        durationMs:
            motion === 'reduced'
                ? CHROME_CHOREOGRAPHY.reducedFadeMs
                : getSpringSettleTime(MOTION_SPRINGS.snap),
    };
}

/**
 * The box a placeholder fills: the photo's fitted size in the stage, so
 * the thumbnail is cover-cropped into the photo's own aspect and nothing
 * pops when the photo arrives. Nothing (null) without a usable size.
 */
export function getPlaceholderBox(
    size: ImageSize | undefined,
    containerWidth: number,
    containerHeight: number,
): ImageSize | null {
    if (
        !size ||
        !(size.width > 0) ||
        !(size.height > 0) ||
        !(containerWidth > 0) ||
        !(containerHeight > 0)
    ) {
        return null;
    }
    const box = fitImageSize(size, containerWidth, containerHeight);
    return box.width > 0 && box.height > 0 ? box : null;
}
