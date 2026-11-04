import { describe, expect, it } from 'vitest';

import { CHROME_CHOREOGRAPHY } from './chrome';
import {
    CACHED_LOAD_MS,
    PLACEHOLDER_BLUR,
    SPINNER_DELAY_MS,
    getArrival,
    getPlaceholderBox,
} from './loading';
import { MOTION_SPRINGS, getSpringSettleTime } from './motion';

describe('getArrival', () => {
    it('lands a cached photo at once', () => {
        expect(getArrival(1000, 1000)).toEqual({ fade: false, durationMs: 0 });
        expect(getArrival(1000, 1000 + CACHED_LOAD_MS)).toEqual({
            fade: false,
            durationMs: 0,
        });
    });

    it('fades a photo that took longer than a frame, on the snap spring', () => {
        expect(getArrival(1000, 1017)).toEqual({
            fade: true,
            durationMs: getSpringSettleTime(MOTION_SPRINGS.snap),
        });
        expect(getArrival(1000, 1800).durationMs).toBe(237);
    });

    it('keeps the reduced profile to its short fade', () => {
        expect(getArrival(1000, 1800, 'reduced')).toEqual({
            fade: true,
            durationMs: CHROME_CHOREOGRAPHY.reducedFadeMs,
        });
    });

    it('carries the feel constants', () => {
        expect(SPINNER_DELAY_MS).toBe(300);
        expect(PLACEHOLDER_BLUR).toEqual({ blurPx: 9, scale: 1.08 });
    });
});

describe('getPlaceholderBox', () => {
    it('fits the photo into the stage, keeping its aspect', () => {
        expect(
            getPlaceholderBox({ width: 1600, height: 1067 }, 800, 600),
        ).toEqual({ width: 800, height: 533.5 });
    });

    it('never grows past the photo', () => {
        expect(
            getPlaceholderBox({ width: 400, height: 300 }, 800, 600),
        ).toEqual({ width: 400, height: 300 });
    });

    it('gives nothing without a usable size or stage', () => {
        expect(getPlaceholderBox(undefined, 800, 600)).toBeNull();
        expect(getPlaceholderBox({ width: 0, height: 0 }, 800, 600)).toBeNull();
        expect(
            getPlaceholderBox({ width: 400, height: 300 }, 0, 600),
        ).toBeNull();
    });
});
