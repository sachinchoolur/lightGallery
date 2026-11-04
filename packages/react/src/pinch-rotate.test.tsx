/**
 * The two-finger twist: with the rotate plugin loaded the zoom plugin's
 * pinch turns the wrapper live past the lock, pans so the image point
 * stays between the fingers, and on release settles on the nearest
 * quarter turn with the rotate event at rest. Under the lock a pinch is
 * a pinch; without the rotate plugin the twist is ignored; a cancel
 * springs back.
 */
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LightGallery, type GalleryItem } from './index';
import Rotate from './plugins/rotate';
import Zoom from './plugins/zoom';

const slides: GalleryItem[] = [
    { src: 'a.jpg', alt: 'a', thumb: 'a-t.jpg' },
    { src: 'b.jpg', alt: 'b', thumb: 'b-t.jpg' },
];

function tick(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
}

function renderGallery(props: Record<string, unknown> = {}) {
    const utils = render(
        <LightGallery
            slides={slides}
            open={true}
            onClose={() => undefined}
            {...props}
        />,
    );
    tick(450);
    fireEvent.load(document.querySelector('img.lg-image[alt="a"]')!);
    tick(350);
    const img = document.querySelector<HTMLElement>(
        '.lg-zoom-pan img.lg-image',
    )!;
    Object.defineProperty(img, 'offsetWidth', { value: 400 });
    Object.defineProperty(img, 'offsetHeight', { value: 300 });
    Object.defineProperty(img, 'naturalWidth', { value: 1600 });
    const slide = img.closest<HTMLElement>('.lg-item')!;
    Object.defineProperty(slide, 'offsetWidth', { value: 400 });
    Object.defineProperty(slide, 'offsetHeight', { value: 300 });
    return utils;
}

function firePointer(
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    init: { x: number; y: number; pointerId: number },
) {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: init.x,
        clientY: init.y,
    });
    Object.defineProperty(event, 'pointerId', { value: init.pointerId });
    Object.defineProperty(event, 'pointerType', { value: 'touch' });
    act(() => {
        target.dispatchEvent(event);
    });
}

const pan = () => document.querySelector<HTMLElement>('.lg-zoom-pan')!;
const scaleEl = () => document.querySelector<HTMLElement>('.lg-zoom-scale')!;
const wrapper = () =>
    document.querySelector<HTMLElement>('.lg-item.lg-current .lg-img-rotate')!;
const scaleOf = () =>
    parseFloat(/scale3d\(([\d.e-]+)/.exec(scaleEl().style.transform)![1]!);
const panOf = () => {
    const m = /translate3d\(([-\d.e]+)px, ([-\d.e]+)px/.exec(
        pan().style.transform,
    )!;
    return { x: parseFloat(m[1]!), y: parseFloat(m[2]!) };
};
const angleOf = () =>
    parseFloat(/rotate\(([-\d.e]+)deg\)/.exec(wrapper().style.transform)![1]!);

/** Two fingers `spread` apart about `mid`, their line at `angle`. */
function fingers(
    mid: { x: number; y: number },
    angle: number,
    spread = 100,
): [{ x: number; y: number }, { x: number; y: number }] {
    const r = (angle * Math.PI) / 180;
    const dx = (Math.cos(r) * spread) / 2;
    const dy = (Math.sin(r) * spread) / 2;
    return [
        { x: mid.x - dx, y: mid.y - dy },
        { x: mid.x + dx, y: mid.y + dy },
    ];
}
function down(mid: { x: number; y: number }, angle: number, spread = 100) {
    const [a, b] = fingers(mid, angle, spread);
    firePointer(pan(), 'pointerdown', { ...a, pointerId: 71 });
    firePointer(pan(), 'pointerdown', { ...b, pointerId: 72 });
}
function move(mid: { x: number; y: number }, angle: number, spread = 100) {
    const [a, b] = fingers(mid, angle, spread);
    firePointer(window, 'pointermove', { ...a, pointerId: 71 });
    firePointer(window, 'pointermove', { ...b, pointerId: 72 });
    // The pinch applies once per animation frame.
    tick(16);
}
function up(type: 'pointerup' | 'pointercancel' = 'pointerup') {
    firePointer(window, type, { x: 0, y: 0, pointerId: 71 });
    firePointer(window, type, { x: 0, y: 0, pointerId: 72 });
}

beforeEach(() => {
    vi.useFakeTimers();
    // The stage's box: eventPoint measures the fingers from its centre.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
        function (this: Element) {
            const box = this.classList.contains('lg-content')
                ? { left: 0, top: 0, width: 400, height: 300 }
                : { left: 0, top: 0, width: 0, height: 0 };
            return {
                ...box,
                right: box.left + box.width,
                bottom: box.top + box.height,
                x: box.left,
                y: box.top,
                toJSON: () => ({}),
            } as DOMRect;
        },
    );
});

afterEach(() => {
    act(() => {
        vi.runOnlyPendingTimers();
    });
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('pinch to rotate', () => {
    it('turns the wrapper with the fingers past the lock and lands on the quarter turn', () => {
        const onRotateRight = vi.fn();
        renderGallery({ plugins: [Zoom, Rotate], onRotateRight });
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        // Under the lock: no turn, and no pinch either (the spread holds).
        move(mid, 8);
        expect(wrapper().style.transform).toBe('');
        expect(scaleOf()).toBeCloseTo(1, 9);
        // The lock re-bases: the photo leaves rest from here and catches
        // up the turn it left out, so it ends under the fingers' line.
        move(mid, 25);
        expect(angleOf()).toBe(0);
        move(mid, 85);
        expect(angleOf()).toBeCloseTo(85, 6);
        expect(wrapper().style.transitionProperty).toBe('none');
        // The spread held and the fingers sit on the centre: fit, no pan.
        expect(scaleOf()).toBeCloseTo(1, 9);
        expect(panOf()).toEqual({ x: 0, y: 0 });
        tick(200);
        up();
        // The release springs the rest of the way to 90.
        tick(100);
        expect(angleOf()).toBeGreaterThan(60);
        expect(angleOf()).toBeLessThan(90);
        expect(onRotateRight).not.toHaveBeenCalled();
        tick(1500);
        expect(wrapper().style.transform).toBe(
            'rotate(90deg) scale3d(1, 1, 1)',
        );
        expect(wrapper().style.transitionProperty).toBe('');
        expect(onRotateRight).toHaveBeenCalledWith({
            rotate: 90,
            gesture: true,
        });
    });

    it('returns to rest when the twist lets go before a quarter, no event', () => {
        const onRotateLeft = vi.fn();
        const onRotateRight = vi.fn();
        renderGallery({
            plugins: [Zoom, Rotate],
            onRotateLeft,
            onRotateRight,
        });
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        move(mid, -22);
        move(mid, -42);
        expect(angleOf()).toBeCloseTo(-42, 6);
        tick(200);
        up();
        tick(1500);
        expect(wrapper().style.transform).toBe('');
        expect(onRotateLeft).not.toHaveBeenCalled();
        expect(onRotateRight).not.toHaveBeenCalled();
    });

    it('keeps the image point between the fingers while turning off-centre', () => {
        renderGallery({ plugins: [Zoom, Rotate] });
        // Fingers 100 px right of the stage centre; a quarter turn
        // clockwise about them swings the centre to 100 px above them.
        const mid = { x: 300, y: 150 };
        down(mid, 0);
        move(mid, 22);
        move(mid, 90);
        expect(angleOf()).toBeCloseTo(90, 6);
        expect(panOf().x).toBeCloseTo(100, 4);
        expect(panOf().y).toBeCloseTo(-100, 4);
    });

    it('keeps the pan free while twisting zoomed: no wall pulls the photo off the fingers', () => {
        renderGallery({ plugins: [Zoom, Rotate] });
        // Fingers 150 px right of the stage centre: lock the pinch, double
        // the spread (scale 2), then a quarter turn.
        const mid = { x: 350, y: 150 };
        down(mid, 0);
        move(mid, 0, 110);
        move(mid, 0, 220);
        expect(scaleOf()).toBeCloseTo(2, 6);
        move(mid, 22, 220);
        move(mid, 90, 220);
        // The centre, 300 px from the fingers at scale 2, swings to 300 px
        // above them: past the stage's bounds, and not walled.
        expect(panOf().x).toBeCloseTo(150, 4);
        expect(panOf().y).toBeCloseTo(-300, 4);
    });

    it('keeps a shrink under fit free when a twist locks on it', () => {
        const onClose = vi.fn();
        renderGallery({ plugins: [Zoom, Rotate], pinchToClose: true, onClose });
        const mid = { x: 200, y: 150 };
        down(mid, 0, 100);
        move(mid, 0, 90);
        move(mid, 0, 54);
        expect(scaleOf()).toBeCloseTo(0.6, 3);
        // The twist locks: the close is disarmed, the band stays free,
        // the photo stays where the fingers hold it.
        move(mid, 22, 54);
        expect(scaleOf()).toBeCloseTo(0.6, 3);
        move(mid, 60, 54);
        expect(scaleOf()).toBeCloseTo(0.6, 3);
        expect(angleOf()).toBeCloseTo(60, 6);
        tick(200);
        up();
        tick(1500);
        // Back at fit with the quarter turn landed, the gallery open.
        expect(scaleOf()).toBe(1);
        expect(wrapper().style.transform).toBe(
            'rotate(90deg) scale3d(1, 1, 1)',
        );
        expect(onClose).not.toHaveBeenCalled();
    });

    it('is a plain pinch without the rotate plugin', () => {
        renderGallery({ plugins: [Zoom], pinchToClose: false });
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        move(mid, 60);
        // No wrapper, no turn, and the twist alone starts no pinch.
        expect(document.querySelector('.lg-img-rotate')).toBeNull();
        expect(scaleOf()).toBeCloseTo(1, 9);
        // The spread locks the pinch (and re-bases), then doubles.
        move(mid, 60, 110);
        move(mid, 60, 220);
        expect(scaleOf()).toBeCloseTo(2, 6);
    });

    it('springs back to the resting pose on a cancel', () => {
        const onRotateRight = vi.fn();
        renderGallery({ plugins: [Zoom, Rotate], onRotateRight });
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        move(mid, 22);
        move(mid, 60);
        expect(angleOf()).toBeCloseTo(60, 6);
        up('pointercancel');
        tick(1500);
        expect(wrapper().style.transform).toBe('');
        expect(onRotateRight).not.toHaveBeenCalled();
    });

    it('offers no twist with pinchToRotate off', () => {
        renderGallery({
            plugins: [Zoom, Rotate],
            rotate: { pinchToRotate: false },
        });
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        move(mid, 60);
        // The wrapper never turned (no transform written), no pinch.
        expect(wrapper().style.transform).toBe('');
        expect(scaleOf()).toBeCloseTo(1, 9);
    });

    it('carries the twist across a re-pair when a pair finger lifts under a third', () => {
        renderGallery({ plugins: [Zoom, Rotate] });
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        move(mid, 22);
        move(mid, 60);
        expect(angleOf()).toBeCloseTo(60, 6);
        // A third finger lands below the pair, then finger 72 lifts: the
        // twist re-bases onto the 71–73 line with its 60° kept.
        const [a] = fingers(mid, 60);
        const third = { x: mid.x, y: mid.y + 50 };
        firePointer(pan(), 'pointerdown', { ...third, pointerId: 73 });
        firePointer(window, 'pointerup', { x: 0, y: 0, pointerId: 72 });
        tick(16);
        expect(angleOf()).toBeCloseTo(60, 6);
        // Turn the new line by 30° about finger 71: the photo follows 1:1.
        const base = (Math.atan2(third.y - a.y, third.x - a.x) * 180) / Math.PI;
        const r = Math.hypot(third.x - a.x, third.y - a.y);
        const next = ((base + 30) * Math.PI) / 180;
        firePointer(window, 'pointermove', {
            x: a.x + Math.cos(next) * r,
            y: a.y + Math.sin(next) * r,
            pointerId: 73,
        });
        tick(16);
        expect(angleOf()).toBeCloseTo(90, 4);
        // Rest before the lift: no flick to project.
        tick(200);
        firePointer(window, 'pointerup', { x: 0, y: 0, pointerId: 71 });
        firePointer(window, 'pointerup', { x: 0, y: 0, pointerId: 73 });
        tick(1500);
        expect(wrapper().style.transform).toBe(
            'rotate(90deg) scale3d(1, 1, 1)',
        );
    });

    it('lands at once with motion reduced', () => {
        const onRotateRight = vi.fn();
        renderGallery({
            plugins: [Zoom, Rotate],
            motion: 'reduced',
            onRotateRight,
        });
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        move(mid, 22);
        move(mid, 60);
        expect(angleOf()).toBeCloseTo(60, 6);
        tick(200);
        up();
        expect(wrapper().style.transform).toBe(
            'rotate(90deg) scale3d(1, 1, 1)',
        );
        expect(onRotateRight).toHaveBeenCalledWith({
            rotate: 90,
            gesture: true,
        });
    });
});
