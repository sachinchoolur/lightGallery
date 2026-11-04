/**
 * The two-finger twist: with the rotate plugin loaded the zoom plugin's
 * pinch turns the wrapper live past the lock, pans so the image point
 * stays between the fingers, and on release settles on the nearest
 * quarter turn with the rotate event at rest. Under the lock a pinch is
 * a pinch; without the rotate plugin the twist is ignored; a cancel
 * springs back.
 */
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { defineComponent, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LightGallery from './LightGallery.vue';
import type { LgGalleryItem } from './types';
import type { LgVuePlugin } from './plugins/types';
import Rotate from './plugins/rotate';
import Zoom from './plugins/zoom';

const ITEMS: LgGalleryItem[] = [
    { src: 'a.jpg', thumb: 'a-t.jpg', alt: 'a' },
    { src: 'b.jpg', thumb: 'b-t.jpg', alt: 'b' },
];

function query(selector: string): HTMLElement | null {
    return document.querySelector(selector);
}

async function advance(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms);
    await nextTick();
}

async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
        await nextTick();
    }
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
    mid: { x: number; y: number },
    angle: number,
    spread = 100,
): Promise<void> {
    const [a, b] = fingers(mid, angle, spread);
    firePointer(window, 'pointermove', { ...a, pointerId: 71 });
    firePointer(window, 'pointermove', { ...b, pointerId: 72 });
    // The pinch applies once per animation frame.
    await advance(16);
}
function up(type: 'pointerup' | 'pointercancel' = 'pointerup'): void {
    firePointer(window, type, { x: 0, y: 0, pointerId: 71 });
    firePointer(window, type, { x: 0, y: 0, pointerId: 72 });
}

const Host = defineComponent({
    components: { LightGallery },
    props: {
        plugins: { type: Array, required: true },
        log: { type: Array, required: true },
        rotateSettings: { type: Object, default: () => ({}) },
        pinchToClose: { type: Boolean, default: false },
    },
    setup: () => ({ items: ITEMS }),
    template: `
        <LightGallery
            :slides="items"
            :zoom-from-origin="false"
            :plugins="plugins"
            :pinch-to-close="pinchToClose"
            :rotate="rotateSettings"
            @rotate-left="log.push('left:' + $event.rotate + ':' + $event.gesture)"
            @rotate-right="log.push('right:' + $event.rotate + ':' + $event.gesture)"
        />
    `,
});

async function mountOpen(
    plugins: readonly LgVuePlugin[],
    rotateSettings: Record<string, unknown> = {},
    pinchToClose = false,
): Promise<string[]> {
    const log: string[] = [];
    const host = mount(Host, {
        props: {
            plugins: plugins as never[],
            log,
            rotateSettings,
            pinchToClose,
        },
        attachTo: document.body,
    });
    (
        host.findComponent(LightGallery).vm as unknown as {
            openGallery(i?: number): void;
        }
    ).openGallery(0);
    await settle();
    await advance(450);
    const img = query('img.lg-image[data-index="0"]')!;
    img.dispatchEvent(new Event('load'));
    await settle();
    await advance(350);
    // jsdom has no layout: a 400 × 300 photo in a 400 × 300 slide.
    Object.defineProperty(img, 'offsetWidth', { value: 400 });
    Object.defineProperty(img, 'offsetHeight', { value: 300 });
    Object.defineProperty(img, 'naturalWidth', { value: 1600 });
    const slide = img.closest<HTMLElement>('.lg-item')!;
    Object.defineProperty(slide, 'offsetWidth', { value: 400 });
    Object.defineProperty(slide, 'offsetHeight', { value: 300 });
    return log;
}

enableAutoUnmount(afterEach);

beforeEach(() => {
    vi.useFakeTimers();
    // The stage's box: eventPoint measures the fingers from its centre.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
        function (this: Element) {
            const box = this.classList.contains('lg-inner')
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
    document.body.innerHTML = '';
});

describe('pinch to rotate', () => {
    it('turns the wrapper with the fingers past the lock and lands on the quarter turn', async () => {
        const log = await mountOpen([Zoom, Rotate]);
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        // Under the lock: no turn, and no pinch either (the spread holds).
        await move(mid, 8);
        expect(wrapper().style.transform).toBe('');
        expect(scaleOf()).toBeCloseTo(1, 9);
        // The lock re-bases: the photo leaves rest from here and catches
        // up the turn it left out, so it ends under the fingers' line.
        await move(mid, 25);
        expect(angleOf()).toBe(0);
        await move(mid, 85);
        expect(angleOf()).toBeCloseTo(85, 6);
        expect(wrapper().style.transitionProperty).toBe('none');
        // The spread held and the fingers sit on the centre: fit, no pan.
        expect(scaleOf()).toBeCloseTo(1, 9);
        expect(panOf()).toEqual({ x: 0, y: 0 });
        await advance(200);
        up();
        // The release springs the rest of the way to 90.
        await advance(100);
        expect(angleOf()).toBeGreaterThan(60);
        expect(angleOf()).toBeLessThan(90);
        expect(log).toEqual([]);
        await advance(1500);
        expect(wrapper().style.transform).toBe(
            'rotate(90deg) scale3d(1, 1, 1)',
        );
        expect(wrapper().style.transitionProperty).toBe('');
        expect(log).toEqual(['right:90:true']);
    });

    it('returns to rest when the twist lets go before a quarter, no event', async () => {
        const log = await mountOpen([Zoom, Rotate]);
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        await move(mid, -22);
        await move(mid, -42);
        expect(angleOf()).toBeCloseTo(-42, 6);
        await advance(200);
        up();
        await advance(1500);
        expect(wrapper().style.transform).toBe('');
        expect(log).toEqual([]);
    });

    it('keeps the image point between the fingers while turning off-centre', async () => {
        await mountOpen([Zoom, Rotate]);
        // Fingers 100 px right of the stage centre; a quarter turn
        // clockwise about them swings the centre to 100 px above them.
        const mid = { x: 300, y: 150 };
        down(mid, 0);
        await move(mid, 22);
        await move(mid, 90);
        expect(angleOf()).toBeCloseTo(90, 6);
        expect(panOf().x).toBeCloseTo(100, 4);
        expect(panOf().y).toBeCloseTo(-100, 4);
    });

    it('keeps the pan free while twisting zoomed: no wall pulls the photo off the fingers', async () => {
        await mountOpen([Zoom, Rotate]);
        // Fingers 150 px right of the stage centre: lock the pinch, double
        // the spread (scale 2), then a quarter turn.
        const mid = { x: 350, y: 150 };
        down(mid, 0);
        await move(mid, 0, 110);
        await move(mid, 0, 220);
        expect(scaleOf()).toBeCloseTo(2, 6);
        await move(mid, 22, 220);
        await move(mid, 90, 220);
        // The centre, 300 px from the fingers at scale 2, swings to 300 px
        // above them: past the stage's bounds, and not walled.
        expect(panOf().x).toBeCloseTo(150, 4);
        expect(panOf().y).toBeCloseTo(-300, 4);
    });

    it('keeps a shrink under fit free when a twist locks on it', async () => {
        await mountOpen([Zoom, Rotate], {}, true);
        const mid = { x: 200, y: 150 };
        down(mid, 0, 100);
        await move(mid, 0, 90);
        await move(mid, 0, 54);
        expect(scaleOf()).toBeCloseTo(0.6, 3);
        // The twist locks: the close is disarmed, the band stays free,
        // the photo stays where the fingers hold it.
        await move(mid, 22, 54);
        expect(scaleOf()).toBeCloseTo(0.6, 3);
        await move(mid, 60, 54);
        expect(scaleOf()).toBeCloseTo(0.6, 3);
        expect(angleOf()).toBeCloseTo(60, 6);
        await advance(200);
        up();
        await advance(1500);
        // Back at fit with the quarter turn landed, the gallery open.
        expect(scaleOf()).toBe(1);
        expect(wrapper().style.transform).toBe(
            'rotate(90deg) scale3d(1, 1, 1)',
        );
        expect(query('.lg-container.lg-show')).not.toBeNull();
    });

    it('is a plain pinch without the rotate plugin', async () => {
        await mountOpen([Zoom]);
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        await move(mid, 60);
        // No wrapper, no turn, and the twist alone starts no pinch.
        expect(query('.lg-img-rotate')).toBeNull();
        expect(scaleOf()).toBeCloseTo(1, 9);
        // The spread locks the pinch (and re-bases), then doubles.
        await move(mid, 60, 110);
        await move(mid, 60, 220);
        expect(scaleOf()).toBeCloseTo(2, 6);
    });

    it('springs back to the resting pose on a cancel', async () => {
        const log = await mountOpen([Zoom, Rotate]);
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        await move(mid, 22);
        await move(mid, 60);
        expect(angleOf()).toBeCloseTo(60, 6);
        up('pointercancel');
        await advance(1500);
        expect(wrapper().style.transform).toBe('');
        expect(log).toEqual([]);
    });

    it('offers no twist with pinchToRotate off', async () => {
        await mountOpen([Zoom, Rotate], { pinchToRotate: false });
        const mid = { x: 200, y: 150 };
        down(mid, 0);
        await move(mid, 60);
        // The wrapper never turned (no transform written), no pinch.
        expect(wrapper().style.transform).toBe('');
        expect(scaleOf()).toBeCloseTo(1, 9);
    });
});
