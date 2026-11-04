import { describe, expect, it } from 'vitest';

import {
    CROSSFADE_DRAG_PARALLAX,
    CROSSFADE_DRAG_RANGE,
    DRAG_AWARE_MODES,
    getDragCommitDistance,
    getDragFrame,
    getDragMode,
    hasInnerFrame,
    hasShadeFrame,
    getStackShade,
    getEdgeShade,
    getWipeEdge,
    PARALLAX_INNER,
    STACK_COVERED_DRIFT,
    STACK_COVERED_SCALE,
    STACK_COVERED_OPACITY,
    STACK_SHADE_NEAR,
    STACK_SHADE_FAR,
    WIPE_COVERED_DRIFT,
    WIPE_COVERED_OPACITY,
    WIPE_EDGE_BAND,
    getSlideFrame,
    getCaptionFrame,
    CAPTION_RISE_PX,
} from './drag-modes';
import { getHorizontalDragTransforms } from './gestures';
import type { GalleryMode } from './settings';

/** A custom transition: a mode name the drag table does not know. */
const CUSTOM = 'lg-custom' as GalleryMode;

describe('getDragMode', () => {
    it('keeps a drag-aware mode and falls back to lg-slide otherwise', () => {
        expect(getDragMode('lg-slide')).toBe('lg-slide');
        expect(getDragMode('lg-fade')).toBe('lg-fade');
        expect(getDragMode('lg-zoom-in')).toBe('lg-zoom-in');
        expect(getDragMode(CUSTOM)).toBe('lg-slide');
    });

    it('lists every drag-aware mode', () => {
        expect(DRAG_AWARE_MODES).toEqual([
            'lg-fade',
            'lg-zoom-in',
            'lg-zoom-in-big',
            'lg-zoom-out',
            'lg-zoom-out-big',
            'lg-soft-zoom',
            'lg-scale-up',
            'lg-slide-skew',
            'lg-parallax',
            'lg-stack',
            'lg-wipe',
        ]);
        DRAG_AWARE_MODES.forEach((mode) => {
            expect(getDragMode(mode)).toBe(mode);
        });
    });
});

describe('getDragCommitDistance', () => {
    it('lands lg-slide past one width for its gutter', () => {
        expect(getDragCommitDistance('lg-slide', 1100)).toBe(1150);
        expect(getDragCommitDistance(CUSTOM, 1100)).toBe(1150);
    });

    it('lands a crossfade at its range and a pinned mode at one width', () => {
        expect(CROSSFADE_DRAG_RANGE).toBe(0.5);
        expect(getDragCommitDistance('lg-fade', 1100)).toBe(550);
        expect(getDragCommitDistance('lg-zoom-in', 1100)).toBe(550);
        expect(getDragCommitDistance('lg-slide-skew', 1100)).toBe(1100);
        expect(getDragCommitDistance('lg-parallax', 1100)).toBe(1100);
        expect(getDragCommitDistance('lg-stack', 1100)).toBe(1100);
        expect(getDragCommitDistance('lg-wipe', 1100)).toBe(1100);
    });
});

describe('hasInnerFrame', () => {
    it('is true for lg-parallax and lg-wipe', () => {
        expect(hasInnerFrame('lg-parallax')).toBe(true);
        expect(hasInnerFrame('lg-wipe')).toBe(true);
        expect(hasInnerFrame('lg-slide')).toBe(false);
        expect(hasInnerFrame('lg-fade')).toBe(false);
        expect(hasInnerFrame('lg-slide-skew')).toBe(false);
        expect(hasInnerFrame('lg-stack')).toBe(false);
        expect(hasInnerFrame(CUSTOM)).toBe(false);
    });
});

describe('hasShadeFrame', () => {
    it('is true for lg-stack and lg-wipe', () => {
        expect(hasShadeFrame('lg-stack')).toBe(true);
        expect(hasShadeFrame('lg-wipe')).toBe(true);
        expect(hasShadeFrame('lg-parallax')).toBe(false);
        expect(hasShadeFrame('lg-slide')).toBe(false);
        expect(hasShadeFrame('lg-fade')).toBe(false);
        expect(hasShadeFrame(CUSTOM)).toBe(false);
    });
});

describe('getStackShade', () => {
    it('ramps in beside the edge, out beside the centre, gone at both rests', () => {
        expect(STACK_SHADE_NEAR).toBe(0.2);
        expect(STACK_SHADE_FAR).toBeCloseTo(1 / 3, 10);
        expect(getStackShade(0)).toBe(0);
        expect(getStackShade(1)).toBe(0);
        expect(getStackShade(-0.1)).toBe(0);
        expect(getStackShade(1.5)).toBe(0);
        expect(getStackShade(0.1)).toBe(0.5);
        expect(getStackShade(0.2)).toBe(1);
        expect(getStackShade(0.5)).toBe(1);
        expect(getStackShade(2 / 3)).toBe(1);
        expect(getStackShade(0.9)).toBe(0.3);
    });

    it('is the general edge ramp with the stack bands; the wipe uses short ones', () => {
        expect(getEdgeShade(0.1, STACK_SHADE_NEAR, STACK_SHADE_FAR)).toBe(0.5);
        expect(WIPE_EDGE_BAND).toBe(0.05);
        expect(getWipeEdge(0)).toBe(0);
        expect(getWipeEdge(1)).toBe(0);
        expect(getWipeEdge(0.025)).toBe(0.5);
        expect(getWipeEdge(0.05)).toBe(1);
        expect(getWipeEdge(0.5)).toBe(1);
        expect(getWipeEdge(0.95)).toBe(1);
        expect(getWipeEdge(0.98)).toBe(0.4);
    });
});

describe('getDragFrame', () => {
    it('renders lg-slide and unlisted modes with the slide geometry', () => {
        const slide = getHorizontalDragTransforms(-100, 1000);
        for (const mode of ['lg-slide', CUSTOM] as const) {
            const frame = getDragFrame(mode, -100, 1000);
            expect(frame.current).toEqual({
                transform: slide.current,
                opacity: 1,
            });
            expect(frame.prev).toEqual({ transform: slide.prev, opacity: 1 });
            expect(frame.next).toEqual({ transform: slide.next, opacity: 1 });
        }
    });

    it('scrubs a fade over half a width, with the slides drifting along', () => {
        // 250px of 1000: half the 500px range → opacity half way; the
        // parallax moves the outgoing slide 0.35 × 25% and brings the
        // incoming one in from the other side.
        expect(CROSSFADE_DRAG_PARALLAX).toBe(0.35);
        const frame = getDragFrame('lg-fade', -250, 1000);
        expect(frame.current).toEqual({
            transform: 'translate3d(-8.75%, 0%, 0)',
            opacity: 0.5,
        });
        expect(frame.next).toEqual({
            transform: 'translate3d(8.75%, 0%, 0)',
            opacity: 0.5,
        });
        // The neighbor on the other side stays hidden, at rest.
        expect(frame.prev).toEqual({
            transform: 'translate3d(0%, 0%, 0)',
            opacity: 0,
        });
    });

    it('reveals the previous slide on a drag the other way', () => {
        const frame = getDragFrame('lg-fade', 250, 1000);
        expect(frame.current).toEqual({
            transform: 'translate3d(8.75%, 0%, 0)',
            opacity: 0.5,
        });
        expect(frame.prev).toEqual({
            transform: 'translate3d(-8.75%, 0%, 0)',
            opacity: 0.5,
        });
        expect(frame.next.opacity).toBe(0);
    });

    it('scales the outgoing slide toward its resting place and the incoming one home', () => {
        const frame = getDragFrame('lg-zoom-in', -250, 1000);
        expect(frame.current).toEqual({
            transform: 'scale3d(1.15, 1.15, 1) translate3d(-8.75%, 0%, 0)',
            opacity: 0.5,
        });
        expect(frame.next).toEqual({
            transform: 'scale3d(1.15, 1.15, 1) translate3d(8.75%, 0%, 0)',
            opacity: 0.5,
        });
        expect(frame.prev).toEqual({
            transform: 'scale3d(1.3, 1.3, 1) translate3d(0%, 0%, 0)',
            opacity: 0,
        });
    });

    it('runs the big zooms to their 2x and 0 resting scales', () => {
        const zoomIn = getDragFrame('lg-zoom-in-big', -250, 1000);
        expect(zoomIn.current.transform).toContain('scale3d(1.5, 1.5, 1)');
        const zoomOut = getDragFrame('lg-zoom-out-big', -250, 1000);
        expect(zoomOut.current).toEqual({
            transform: 'scale3d(0.5, 0.5, 1) translate3d(-8.75%, 0%, 0)',
            opacity: 0.5,
        });
        expect(zoomOut.next.transform).toContain('scale3d(0.5, 0.5, 1)');
    });

    it('follows an asymmetric mode per direction', () => {
        // Going next the current slide heads for the prev resting place
        // (1.1) while the next slide arrives from its own (0.9).
        const next = getDragFrame('lg-soft-zoom', -250, 1000);
        expect(next.current.transform).toContain('scale3d(1.05, 1.05, 1)');
        expect(next.next.transform).toContain('scale3d(0.95, 0.95, 1)');
        const prev = getDragFrame('lg-soft-zoom', 250, 1000);
        expect(prev.current.transform).toContain('scale3d(0.95, 0.95, 1)');
        expect(prev.prev.transform).toContain('scale3d(1.05, 1.05, 1)');
    });

    it('composes scale and translate in the stylesheet order', () => {
        const frame = getDragFrame('lg-scale-up', -250, 1000);
        expect(frame.current.transform).toBe(
            'scale3d(0.9, 0.9, 1) translate3d(-8.75%, 5%, 0)',
        );
        expect(frame.next.transform).toBe(
            'scale3d(0.9, 0.9, 1) translate3d(8.75%, 5%, 0)',
        );
        expect(frame.prev.transform).toBe(
            'scale3d(0.8, 0.8, 1) translate3d(0%, 10%, 0)',
        );
    });

    it('pins a translating mode to the finger and keeps both slides opaque', () => {
        const frame = getDragFrame('lg-slide-skew', -250, 1000);
        expect(frame.current).toEqual({
            transform: 'skew(5deg, 0deg) translate3d(-25%, 0%, 0)',
            opacity: 1,
        });
        expect(frame.next).toEqual({
            transform: 'skew(15deg, 0deg) translate3d(75%, 0%, 0)',
            opacity: 1,
        });
        expect(frame.prev).toEqual({
            transform: 'skew(20deg, 0deg) translate3d(-100%, 0%, 0)',
            opacity: 1,
        });
    });

    it('lands exactly on the resting states at the commit distance', () => {
        // The incoming slide's parallax is spent at the range, so the
        // hand-back to the CSS resting state is a no-op.
        const zoom = getDragFrame('lg-zoom-in', -500, 1000);
        expect(zoom.current).toEqual({
            transform: 'scale3d(1.3, 1.3, 1) translate3d(-17.5%, 0%, 0)',
            opacity: 0,
        });
        expect(zoom.next).toEqual({
            transform: 'scale3d(1, 1, 1) translate3d(0%, 0%, 0)',
            opacity: 1,
        });
        const skew = getDragFrame('lg-slide-skew', 1000, 1000);
        expect(skew.current.transform).toBe(
            'skew(20deg, 0deg) translate3d(100%, 0%, 0)',
        );
        expect(skew.prev.transform).toBe(
            'skew(0deg, 0deg) translate3d(0%, 0%, 0)',
        );
    });

    it('saturates a crossfade past its range while the parallax keeps following', () => {
        const zoom = getDragFrame('lg-zoom-in', -1500, 1000);
        expect(zoom.current).toEqual({
            transform: 'scale3d(1.3, 1.3, 1) translate3d(-52.5%, 0%, 0)',
            opacity: 0,
        });
        expect(zoom.next).toEqual({
            transform: 'scale3d(1, 1, 1) translate3d(-35%, 0%, 0)',
            opacity: 1,
        });
        // A pinned mode keeps translating with the finger too.
        const skew = getDragFrame('lg-slide-skew', -1500, 1000);
        expect(skew.current.transform).toBe(
            'skew(20deg, 0deg) translate3d(-150%, 0%, 0)',
        );
    });

    it('mirrors the resting geometry in RTL, parallax with the finger', () => {
        // A finger moving right reveals the next slide, which arrives
        // from the left.
        const frame = getDragFrame('lg-slide-skew', 250, 1000, 'rtl');
        expect(frame.current.transform).toBe(
            'skew(5deg, 0deg) translate3d(25%, 0%, 0)',
        );
        expect(frame.next.transform).toBe(
            'skew(15deg, 0deg) translate3d(-75%, 0%, 0)',
        );
        const fade = getDragFrame('lg-fade', 250, 1000, 'rtl');
        expect(fade.next).toEqual({
            transform: 'translate3d(-8.75%, 0%, 0)',
            opacity: 0.5,
        });
        expect(fade.prev.opacity).toBe(0);
    });

    it('moves the parallax frame with the finger and its photo at half speed', () => {
        // The frame is pinned 1:1 (no gutter); the photo counters half of
        // the frame's travel inside it, so on screen it moves 5% for the
        // frame's 10%. A neighbour's photo rests half a width toward the
        // centre, already in view when its frame's edge arrives.
        expect(PARALLAX_INNER).toBe(0.5);
        const frame = getDragFrame('lg-parallax', -100, 1000);
        expect(frame.current).toEqual({
            transform: 'translate3d(-10%, 0%, 0)',
            inner: 'translate3d(5%, 0%, 0)',
            opacity: 1,
        });
        expect(frame.next).toEqual({
            transform: 'translate3d(90%, 0%, 0)',
            inner: 'translate3d(-45%, 0%, 0)',
            opacity: 1,
        });
        expect(frame.prev).toEqual({
            transform: 'translate3d(-100%, 0%, 0)',
            inner: 'translate3d(50%, 0%, 0)',
            opacity: 1,
        });
        // Every other mode leaves the photo alone.
        expect(getDragFrame('lg-slide-skew', -100, 1000).current.inner).toBe(
            undefined,
        );
        expect(getDragFrame('lg-fade', -100, 1000).next.inner).toBe(undefined);
    });

    it('lands the parallax photo centred at the commit distance, and mirrors in RTL', () => {
        const landed = getDragFrame('lg-parallax', -1000, 1000);
        expect(landed.next).toEqual({
            transform: 'translate3d(0%, 0%, 0)',
            inner: 'translate3d(0%, 0%, 0)',
            opacity: 1,
        });
        expect(landed.current.inner).toBe('translate3d(50%, 0%, 0)');
        // In RTL a finger moving right reveals the next slide from the
        // left; the photo counters its frame the same way.
        const rtl = getDragFrame('lg-parallax', 100, 1000, 'rtl');
        expect(rtl.current.transform).toBe('translate3d(10%, 0%, 0)');
        expect(rtl.current.inner).toBe('translate3d(-5%, 0%, 0)');
        expect(rtl.next.transform).toBe('translate3d(-90%, 0%, 0)');
        expect(rtl.next.inner).toBe('translate3d(45%, 0%, 0)');
    });

    it('slides the next card over the current one, which recedes and dims', () => {
        // lg-stack toward next: the next card is pinned to the finger and
        // casts the edge shade; the current card drifts a fifth of the
        // way with it, shrinking and dimming toward its covered rest.
        expect(STACK_COVERED_DRIFT).toBe(0.22);
        expect(STACK_COVERED_SCALE).toBe(0.94);
        expect(STACK_COVERED_OPACITY).toBe(0.5);
        const frame = getDragFrame('lg-stack', -100, 1000);
        expect(frame.current).toEqual({
            transform: 'scale3d(0.994, 0.994, 1) translate3d(-2.2%, 0%, 0)',
            opacity: 0.95,
            shade: 0,
        });
        expect(frame.next).toEqual({
            transform: 'scale3d(1, 1, 1) translate3d(90%, 0%, 0)',
            opacity: 1,
            shade: 0.3,
        });
        // The covered card beneath rests where the current one is going.
        expect(frame.prev).toEqual({
            transform: 'scale3d(0.94, 0.94, 1) translate3d(-22%, 0%, 0)',
            opacity: 0.5,
            shade: 0,
        });
        // At the commit the next card is centred with no shade and the
        // outgoing one rests covered: the hand-back is a no-op.
        const landed = getDragFrame('lg-stack', -1000, 1000);
        expect(landed.next).toEqual({
            transform: 'scale3d(1, 1, 1) translate3d(0%, 0%, 0)',
            opacity: 1,
            shade: 0,
        });
        expect(landed.current).toEqual({
            transform: 'scale3d(0.94, 0.94, 1) translate3d(-22%, 0%, 0)',
            opacity: 0.5,
            shade: 0,
        });
        // Every other mode leaves the shade out.
        expect(getDragFrame('lg-parallax', -100, 1000).next.shade).toBe(
            undefined,
        );
        expect(getDragFrame('lg-slide-skew', -100, 1000).next.shade).toBe(
            undefined,
        );
    });

    it('peels the top card away going back, and mirrors in RTL', () => {
        // Toward prev the current card is the top of the pile: it slides
        // out 1:1 and casts the shade on the card beneath, which grows
        // back from its covered rest to the centre.
        const frame = getDragFrame('lg-stack', 100, 1000);
        expect(frame.current).toEqual({
            transform: 'scale3d(1, 1, 1) translate3d(10%, 0%, 0)',
            opacity: 1,
            shade: 0.5,
        });
        expect(frame.prev).toEqual({
            transform: 'scale3d(0.946, 0.946, 1) translate3d(-19.8%, 0%, 0)',
            opacity: 0.55,
            shade: 0,
        });
        expect(frame.next).toEqual({
            transform: 'scale3d(1, 1, 1) translate3d(100%, 0%, 0)',
            opacity: 1,
            shade: 0,
        });
        // In RTL the pile mirrors: the next card arrives from the left.
        const rtl = getDragFrame('lg-stack', 100, 1000, 'rtl');
        expect(rtl.current.transform).toBe(
            'scale3d(0.994, 0.994, 1) translate3d(2.2%, 0%, 0)',
        );
        expect(rtl.next.transform).toBe(
            'scale3d(1, 1, 1) translate3d(-90%, 0%, 0)',
        );
        expect(rtl.next.shade).toBe(0.3);
    });

    it('wipes the next photo in behind a cut under the finger, the photo still', () => {
        // lg-wipe toward next: the next card is a window pinned to the
        // finger whose photo counters all of its travel, so the photo
        // stays put on screen while the cut crosses it; the edge is lit
        // through the travel. The current photo drifts 15% and dims in
        // place beneath, its wrap written as the identity.
        expect(WIPE_COVERED_DRIFT).toBe(0.15);
        expect(WIPE_COVERED_OPACITY).toBe(0.6);
        const frame = getDragFrame('lg-wipe', -100, 1000);
        expect(frame.current).toEqual({
            transform: 'translate3d(-1.5%, 0%, 0)',
            inner: 'translate3d(0%, 0%, 0)',
            opacity: 0.96,
            shade: 0,
        });
        expect(frame.next).toEqual({
            transform: 'translate3d(90%, 0%, 0)',
            inner: 'translate3d(-90%, 0%, 0)',
            opacity: 1,
            shade: 1,
        });
        expect(frame.prev).toEqual({
            transform: 'translate3d(-15%, 0%, 0)',
            inner: 'translate3d(0%, 0%, 0)',
            opacity: 0.6,
            shade: 0,
        });
        // The edge fades over the last twentieth of the travel; at the
        // commit the window is centred, its photo home, the edge out.
        expect(getDragFrame('lg-wipe', -980, 1000).next.shade).toBe(0.4);
        const landed = getDragFrame('lg-wipe', -1000, 1000);
        expect(landed.next).toEqual({
            transform: 'translate3d(0%, 0%, 0)',
            inner: 'translate3d(0%, 0%, 0)',
            opacity: 1,
            shade: 0,
        });
        expect(landed.current.opacity).toBe(0.6);
    });

    it('peels the wipe window away going back, and mirrors in RTL', () => {
        const frame = getDragFrame('lg-wipe', 100, 1000);
        expect(frame.current).toEqual({
            transform: 'translate3d(10%, 0%, 0)',
            inner: 'translate3d(-10%, 0%, 0)',
            opacity: 1,
            shade: 1,
        });
        expect(frame.prev).toEqual({
            transform: 'translate3d(-13.5%, 0%, 0)',
            inner: 'translate3d(0%, 0%, 0)',
            opacity: 0.64,
            shade: 0,
        });
        const rtl = getDragFrame('lg-wipe', 100, 1000, 'rtl');
        expect(rtl.next.transform).toBe('translate3d(-90%, 0%, 0)');
        expect(rtl.next.inner).toBe('translate3d(90%, 0%, 0)');
        expect(rtl.next.shade).toBe(1);
        expect(rtl.current.transform).toBe('translate3d(1.5%, 0%, 0)');
    });

    it('rests everything when the slide has no width', () => {
        const frame = getDragFrame('lg-zoom-in', -200, 0);
        expect(frame.current).toEqual({
            transform: 'scale3d(1, 1, 1) translate3d(0%, 0%, 0)',
            opacity: 1,
        });
        expect(frame.next.opacity).toBe(0);
        expect(frame.prev.opacity).toBe(0);
    });
});

describe('getDragFrame under reduced motion', () => {
    it('leaves the parallax photo alone: the crossfade has no inner', () => {
        const frame = getDragFrame('lg-parallax', -100, 1000, 'ltr', 'reduced');
        expect(frame.current.inner).toBe(undefined);
        expect(frame.next.inner).toBe(undefined);
    });

    it('casts no edge and moves no photo: the wipe crossfades in place', () => {
        const frame = getDragFrame('lg-wipe', -100, 1000, 'ltr', 'reduced');
        expect(frame.current.shade).toBe(undefined);
        expect(frame.next.inner).toBe(undefined);
        expect(frame.next.transform).toBe('none');
    });

    it('casts no shade: the stack crossfades in place', () => {
        const frame = getDragFrame('lg-stack', -100, 1000, 'ltr', 'reduced');
        expect(frame.current.shade).toBe(undefined);
        expect(frame.next.shade).toBe(undefined);
        expect(frame.next.transform).toBe('none');
    });

    it('scrubs a crossfade with no travel whatever the mode', () => {
        for (const mode of [
            'lg-slide',
            'lg-zoom-in',
            'lg-slide-skew',
        ] as const) {
            const frame = getDragFrame(mode, -100, 400, 'ltr', 'reduced');
            // Half a swipe completes the crossfade (range 0.5).
            expect(frame.current.opacity).toBeCloseTo(0.5, 5);
            expect(frame.next.opacity).toBeCloseTo(0.5, 5);
            expect(frame.prev.opacity).toBe(0);
            for (const style of [frame.current, frame.prev, frame.next]) {
                expect(style.transform).not.toMatch(/translate|scale|skew/);
            }
        }
    });

    it('completes at half a width and mirrors in RTL', () => {
        const done = getDragFrame('lg-slide', -200, 400, 'ltr', 'reduced');
        expect(done.current.opacity).toBe(0);
        expect(done.next.opacity).toBe(1);
        const rtl = getDragFrame('lg-slide', 200, 400, 'rtl', 'reduced');
        expect(rtl.current.opacity).toBe(0);
        expect(rtl.next.opacity).toBe(1);
        expect(rtl.prev.opacity).toBe(0);
    });

    it('leaves full motion untouched', () => {
        expect(getDragFrame('lg-slide', -100, 400, 'ltr', 'full')).toEqual(
            getDragFrame('lg-slide', -100, 400),
        );
    });
});

describe('getSlideFrame', () => {
    it('is the drag frame addressed in slide units: one slide = the commit distance', () => {
        for (const mode of [
            'lg-slide',
            'lg-fade',
            'lg-zoom-in',
            'lg-slide-skew',
        ] as const) {
            const commit = getDragCommitDistance(mode, 400);
            expect(getSlideFrame(mode, 1, 400)).toEqual(
                getDragFrame(mode, -commit, 400),
            );
            expect(getSlideFrame(mode, -0.4, 400)).toEqual(
                getDragFrame(mode, 0.4 * commit, 400),
            );
            expect(getSlideFrame(mode, 0, 400)).toEqual(
                getDragFrame(mode, 0, 400),
            );
        }
    });

    it('mirrors in RTL: toward next the finger moves right', () => {
        const commit = getDragCommitDistance('lg-slide', 400);
        expect(getSlideFrame('lg-slide', 1, 400, 'rtl')).toEqual(
            getDragFrame('lg-slide', commit, 400, 'rtl'),
        );
    });

    it('lands the arriving slide centred and opaque at offset 1 in every mode', () => {
        for (const mode of ['lg-slide', ...DRAG_AWARE_MODES] as const) {
            const frame = getSlideFrame(mode, 1, 400);
            const x = /translate3d\((-?[\d.e-]+)(px|%)/.exec(
                frame.next.transform,
            );
            expect(x ? Math.abs(Number(x[1])) : 0).toBeLessThan(0.01);
            expect(frame.next.opacity).toBe(1);
        }
    });

    it('scrubs a crossfade in place under reduced motion', () => {
        const frame = getSlideFrame('lg-slide', 0.5, 400, 'ltr', 'reduced');
        expect(frame.current.opacity).toBeCloseTo(0.5, 5);
        expect(frame.next.opacity).toBeCloseTo(0.5, 5);
        expect(frame.current.transform).not.toMatch(/translate|scale|skew/);
    });
});

describe('getCaptionFrame', () => {
    it('fades the outgoing caption out to the midpoint, the arriving one in from it', () => {
        expect(getCaptionFrame(0)).toEqual({ opacity: 1, y: 0 });
        expect(getCaptionFrame(0.25)).toEqual({ opacity: 0.5, y: 0 });
        expect(getCaptionFrame(0.5)).toEqual({ opacity: 0, y: 0 });
        expect(getCaptionFrame(0.75)).toEqual({
            opacity: 0.5,
            y: CAPTION_RISE_PX / 2,
        });
        expect(getCaptionFrame(1)).toEqual({ opacity: 1, y: 0 });
    });

    it('reads the distance either way and never past one slide', () => {
        expect(getCaptionFrame(-0.25)).toEqual(getCaptionFrame(0.25));
        expect(getCaptionFrame(1.6)).toEqual({ opacity: 1, y: 0 });
    });

    it('only crossfades under reduced motion', () => {
        expect(getCaptionFrame(0.75, 'reduced')).toEqual({
            opacity: 0.5,
            y: 0,
        });
    });
});
