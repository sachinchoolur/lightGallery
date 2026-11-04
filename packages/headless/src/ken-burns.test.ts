import { describe, expect, it } from 'vitest';

import {
    FOCAL_CENTRE,
    getKenBurnsExit,
    getKenBurnsOrigin,
    getKenBurnsScale,
    getKenBurnsTransform,
    KEN_BURNS_SCALE,
    parseFocalPoint,
} from './ken-burns';
import { MOTION_SPRINGS, SCALE_REST } from './motion';

describe('parseFocalPoint', () => {
    it('reads an object, the data attribute string, and falls back to the centre', () => {
        expect(parseFocalPoint({ x: 0.2, y: 0.8 })).toEqual({ x: 0.2, y: 0.8 });
        expect(parseFocalPoint('0.25,0.75')).toEqual({ x: 0.25, y: 0.75 });
        expect(parseFocalPoint('0.25 0.75')).toEqual({ x: 0.25, y: 0.75 });
        expect(parseFocalPoint('0.25; 0.75')).toEqual({ x: 0.25, y: 0.75 });
        expect(parseFocalPoint(undefined)).toEqual(FOCAL_CENTRE);
        expect(parseFocalPoint('sun')).toEqual(FOCAL_CENTRE);
        expect(parseFocalPoint({ x: 0.5 })).toEqual(FOCAL_CENTRE);
    });

    it('clamps to the photo', () => {
        expect(parseFocalPoint({ x: -1, y: 2 })).toEqual({ x: 0, y: 1 });
        expect(parseFocalPoint('1.5,-0.2')).toEqual({ x: 1, y: 0 });
    });
});

describe('getKenBurnsOrigin', () => {
    it('is the focal point as a transform-origin', () => {
        expect(getKenBurnsOrigin({ x: 0.5, y: 0.32 })).toBe('50% 32%');
        expect(getKenBurnsOrigin('0.333,0.6667')).toBe('33.3% 66.67%');
        expect(getKenBurnsOrigin(undefined)).toBe('50% 50%');
    });
});

describe('getKenBurnsScale', () => {
    it('eases from 1 to the end scale over the dwell and holds there', () => {
        expect(KEN_BURNS_SCALE).toBe(1.06);
        expect(getKenBurnsScale(0, 4000)).toBe(1);
        expect(getKenBurnsScale(-10, 4000)).toBe(1);
        // Ease-in-out sine: a quarter of the way is 0.1464 of the travel,
        // the midpoint half, three quarters 0.8536.
        expect(getKenBurnsScale(1000, 4000)).toBeCloseTo(1.0088, 4);
        expect(getKenBurnsScale(2000, 4000)).toBe(1.03);
        expect(getKenBurnsScale(3000, 4000)).toBeCloseTo(1.0512, 4);
        expect(getKenBurnsScale(4000, 4000)).toBe(1.06);
        expect(getKenBurnsScale(9000, 4000)).toBe(1.06);
        expect(getKenBurnsScale(100, 0)).toBe(1.06);
    });
});

describe('getKenBurnsExit', () => {
    it('is a drift spring from the current scale to 1 in a scale rest band', () => {
        expect(getKenBurnsExit(1.0375)).toEqual({
            ...MOTION_SPRINGS.drift,
            from: 1.0375,
            velocity: 0,
            target: 1,
            ...SCALE_REST,
        });
    });
});

describe('getKenBurnsTransform', () => {
    it('writes scale(), identity as nothing', () => {
        expect(getKenBurnsTransform(1)).toBe('');
        expect(getKenBurnsTransform(1.03)).toBe('scale(1.03)');
        expect(getKenBurnsTransform(1.012345)).toBe('scale(1.0123)');
    });
});
