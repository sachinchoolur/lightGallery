/**
 * The two-finger twist: with the rotate feature loaded the zoom
 * feature's pinch turns the wrapper live past the lock, pans so the
 * image point stays between the fingers, and on release settles on the
 * nearest quarter turn with the rotate output at rest. Under the lock a
 * pinch is a pinch; without the rotate feature the twist is ignored; a
 * cancel springs back.
 */
import { Component, signal, viewChild } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    LgGalleryComponent,
    type LgFeature,
    type LgGalleryItem,
} from '@lightgallery/angular';
import { withRotate } from '@lightgallery/angular/plugins/rotate';
import { withZoom } from '@lightgallery/angular/plugins/zoom';

const ITEMS: LgGalleryItem[] = [
    { src: 'a.jpg', thumb: 'a-t.jpg', alt: 'a' },
    { src: 'b.jpg', thumb: 'b-t.jpg', alt: 'b' },
];

function query(selector: string): HTMLElement | null {
    return document.querySelector(selector);
}

async function flush<T>(fixture: ComponentFixture<T>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

async function advance<T>(
    fixture: ComponentFixture<T>,
    ms: number,
): Promise<void> {
    vi.advanceTimersByTime(ms);
    await flush(fixture);
}

function firePointer(
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    init: { x: number; y: number; pointerId: number },
): void {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: init.x,
        clientY: init.y,
    });
    Object.defineProperty(event, 'pointerId', { value: init.pointerId });
    Object.defineProperty(event, 'pointerType', { value: 'touch' });
    target.dispatchEvent(event);
}

@Component({
    imports: [LgGalleryComponent],
    template: `
        <lg-gallery
            [slides]="items"
            [zoomFromOrigin]="false"
            [features]="features()"
            [pinchToClose]="pinchToClose()"
            (rotateLeft)="
                log.push('left:' + $event.rotate + ':' + $event.gesture)
            "
            (rotateRight)="
                log.push('right:' + $event.rotate + ':' + $event.gesture)
            "
        />
    `,
})
class TwistHost {
    readonly gallery = viewChild.required(LgGalleryComponent);
    readonly items = ITEMS;
    readonly features = signal<readonly LgFeature[]>([]);
    readonly pinchToClose = signal(false);
    readonly log: string[] = [];
}

const pan = (): HTMLElement => query('.lg-item.lg-current .lg-zoom-pan')!;
const scaleEl = (): HTMLElement => query('.lg-item.lg-current .lg-zoom-scale')!;
const wrapper = (): HTMLElement => query('.lg-item.lg-current .lg-img-rotate')!;
const scaleOf = (): number =>
    parseFloat(/scale3d\(([\d.e-]+)/.exec(scaleEl().style.transform)![1]!);
const panOf = (): { x: number; y: number } => {
    const m = /translate3d\(([-\d.e]+)px, ([-\d.e]+)px/.exec(
        pan().style.transform,
    )!;
    return { x: parseFloat(m[1]!), y: parseFloat(m[2]!) };
};
const angleOf = (): number =>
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
async function move(
    fixture: ComponentFixture<TwistHost>,
    mid: { x: number; y: number },
    angle: number,
    spread = 100,
): Promise<void> {
    const [a, b] = fingers(mid, angle, spread);
    firePointer(window, 'pointermove', { ...a, pointerId: 71 });
    firePointer(window, 'pointermove', { ...b, pointerId: 72 });
    // The pinch applies once per animation frame.
    await advance(fixture, 16);
}
function up(type: 'pointerup' | 'pointercancel' = 'pointerup'): void {
    firePointer(window, type, { x: 0, y: 0, pointerId: 71 });
    firePointer(window, type, { x: 0, y: 0, pointerId: 72 });
}

async function mountOpen(
    features: readonly LgFeature[],
    pinchToClose = false,
): Promise<ComponentFixture<TwistHost>> {
    const fixture = TestBed.createComponent(TwistHost);
    fixture.componentInstance.features.set(features);
    fixture.componentInstance.pinchToClose.set(pinchToClose);
    await flush(fixture);
    fixture.componentInstance.gallery().openGallery(0);
    await flush(fixture);
    await advance(fixture, 450);
    const img = query('img.lg-image[data-index="0"]')!;
    img.dispatchEvent(new Event('load'));
    await flush(fixture);
    await advance(fixture, 350);
    // jsdom has no layout: a 400 × 300 photo in a 400 × 300 slide.
    Object.defineProperty(img, 'offsetWidth', { value: 400 });
    Object.defineProperty(img, 'offsetHeight', { value: 300 });
    Object.defineProperty(img, 'naturalWidth', { value: 1600 });
    const slide = img.closest<HTMLElement>('.lg-item')!;
    Object.defineProperty(slide, 'offsetWidth', { value: 400 });
    Object.defineProperty(slide, 'offsetHeight', { value: 300 });
    return fixture;
}

describe('pinch to rotate', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        // The stage's box: eventPoint measures the fingers from its centre.
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
            function (this: Element) {
                const stage =
                    this.classList.contains('lg-inner') ||
                    this.classList.contains('lg-content');
                const box = stage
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
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('turns the wrapper with the fingers past the lock and lands on the quarter turn', async () => {
        const fixture = await mountOpen([withZoom(), withRotate()]);
        const log = fixture.componentInstance.log;
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        // Under the lock: no turn, and no pinch either (the spread holds).
        await move(fixture, mid, 8);
        expect(wrapper().style.transform).toBe('');
        expect(scaleOf()).toBeCloseTo(1, 9);
        // The lock re-bases: the photo leaves rest from here and catches
        // up the turn it left out, so it ends under the fingers' line.
        await move(fixture, mid, 25);
        expect(angleOf()).toBe(0);
        await move(fixture, mid, 85);
        expect(angleOf()).toBeCloseTo(85, 6);
        expect(wrapper().style.transitionProperty).toBe('none');
        // The spread held and the fingers sit on the centre: fit, no pan.
        expect(scaleOf()).toBeCloseTo(1, 9);
        expect(panOf()).toEqual({ x: 0, y: 0 });
        await advance(fixture, 200);
        up();
        // The release springs the rest of the way to 90.
        await advance(fixture, 100);
        expect(angleOf()).toBeGreaterThan(60);
        expect(angleOf()).toBeLessThan(90);
        expect(log).toEqual([]);
        await advance(fixture, 1500);
        expect(wrapper().style.transform).toBe(
            'rotate(90deg) scale3d(1, 1, 1)',
        );
        expect(wrapper().style.transitionProperty).toBe('');
        expect(log).toEqual(['right:90:true']);
    });

    it('returns to rest when the twist lets go before a quarter, no event', async () => {
        const fixture = await mountOpen([withZoom(), withRotate()]);
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        await move(fixture, mid, -22);
        await move(fixture, mid, -42);
        expect(angleOf()).toBeCloseTo(-42, 6);
        await advance(fixture, 200);
        up();
        await advance(fixture, 1500);
        expect(wrapper().style.transform).toBe('');
        expect(fixture.componentInstance.log).toEqual([]);
    });

    it('keeps the image point between the fingers while turning off-centre', async () => {
        const fixture = await mountOpen([withZoom(), withRotate()]);
        // Fingers 100 px right of the stage centre; a quarter turn
        // clockwise about them swings the centre to 100 px above them.
        const mid = { x: 300, y: 150 };
        down(mid, 0);
        await move(fixture, mid, 22);
        await move(fixture, mid, 90);
        expect(angleOf()).toBeCloseTo(90, 6);
        expect(panOf().x).toBeCloseTo(100, 4);
        expect(panOf().y).toBeCloseTo(-100, 4);
    });

    it('keeps the pan free while twisting zoomed: no wall pulls the photo off the fingers', async () => {
        const fixture = await mountOpen([withZoom(), withRotate()]);
        // Fingers 150 px right of the stage centre: lock the pinch, double
        // the spread (scale 2), then a quarter turn.
        const mid = { x: 350, y: 150 };
        down(mid, 0);
        await move(fixture, mid, 0, 110);
        await move(fixture, mid, 0, 220);
        expect(scaleOf()).toBeCloseTo(2, 6);
        await move(fixture, mid, 22, 220);
        await move(fixture, mid, 90, 220);
        // The centre, 300 px from the fingers at scale 2, swings to 300 px
        // above them: past the stage's bounds, and not walled.
        expect(panOf().x).toBeCloseTo(150, 4);
        expect(panOf().y).toBeCloseTo(-300, 4);
    });

    it('keeps a shrink under fit free when a twist locks on it', async () => {
        const fixture = await mountOpen([withZoom(), withRotate()], true);
        const mid = { x: 200, y: 150 };
        down(mid, 0, 100);
        await move(fixture, mid, 0, 90);
        await move(fixture, mid, 0, 54);
        expect(scaleOf()).toBeCloseTo(0.6, 3);
        // The twist locks: the close is disarmed, the band stays free,
        // the photo stays where the fingers hold it.
        await move(fixture, mid, 22, 54);
        expect(scaleOf()).toBeCloseTo(0.6, 3);
        await move(fixture, mid, 60, 54);
        expect(scaleOf()).toBeCloseTo(0.6, 3);
        expect(angleOf()).toBeCloseTo(60, 6);
        await advance(fixture, 200);
        up();
        await advance(fixture, 1500);
        // Back at fit with the quarter turn landed, the gallery open.
        expect(scaleOf()).toBe(1);
        expect(wrapper().style.transform).toBe(
            'rotate(90deg) scale3d(1, 1, 1)',
        );
        expect(query('.lg-container.lg-show')).not.toBeNull();
    });

    it('is a plain pinch without the rotate feature', async () => {
        const fixture = await mountOpen([withZoom()]);
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        await move(fixture, mid, 60);
        // No wrapper, no turn, and the twist alone starts no pinch.
        expect(query('.lg-img-rotate')).toBeNull();
        expect(scaleOf()).toBeCloseTo(1, 9);
        // The spread locks the pinch (and re-bases), then doubles.
        await move(fixture, mid, 60, 110);
        await move(fixture, mid, 60, 220);
        expect(scaleOf()).toBeCloseTo(2, 6);
    });

    it('springs back to the resting pose on a cancel', async () => {
        const fixture = await mountOpen([withZoom(), withRotate()]);
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        await move(fixture, mid, 22);
        await move(fixture, mid, 60);
        expect(angleOf()).toBeCloseTo(60, 6);
        up('pointercancel');
        await advance(fixture, 1500);
        expect(wrapper().style.transform).toBe('');
        expect(fixture.componentInstance.log).toEqual([]);
    });

    it('offers no twist with pinchToRotate off', async () => {
        const fixture = await mountOpen([
            withZoom(),
            withRotate({ pinchToRotate: false }),
        ]);
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        await move(fixture, mid, 60);
        // The wrapper never turned (no transform written), no pinch.
        expect(wrapper().style.transform).toBe('');
        expect(scaleOf()).toBeCloseTo(1, 9);
    });
});
