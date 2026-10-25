import { describe, expect, it } from 'vitest';

import {
    CROSSFADE_DRAG_PARALLAX,
    CROSSFADE_DRAG_RANGE,
    DRAG_AWARE_MODES,
    getDragCommitDistance,
    getDragFrame,
    getDragMode,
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
