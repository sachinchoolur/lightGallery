/**
 * The FLIP refit: when the open photo gets a new fit (a resize, the
 * fullscreen toggle, the inline maximize) the gesture composable
 * measures where it was and where it is and springs the difference on
 * glide, on the image wrap, instead of letting the layout jump. A
 * relayout during a refit retargets from where the photo is. A slide
 * change and reduced motion keep the instant layout (the zoomed and
 * rotated rules read the DOM the same way vanilla's tests cover).
 */
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { defineComponent, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getRefitRect } from '@lightgallery/headless';

import LightGallery from './LightGallery.vue';
import LgItem from './LgItem.vue';
import type { LgGalleryItem } from './types';
import Zoom from './plugins/zoom';

interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
}

const parsePose = (
    transform: string,
): { x: number; y: number; scale: number } | null => {
    const match =
        /^translate3d\(([-\d.e]+)px, ([-\d.e]+)px, 0\) scale3d\(([-\d.e]+), ([-\d.e]+), 1\)$/.exec(
            transform,
        );
    return match
        ? { x: Number(match[1]), y: Number(match[2]), scale: Number(match[3]) }
        : null;
};

const ITEMS: LgGalleryItem[] = [0, 1, 2].map((i) => ({
    src: `img-${i}.jpg`,
    thumb: `thumb-${i}.jpg`,
    alt: `Photo ${i}`,
    lgSize: '1600-1067',
}));

const wide: Box = { left: 100, top: 100, width: 600, height: 400 };
const narrow: Box = { left: 50, top: 50, width: 300, height: 200 };
const tall: Box = { left: 0, top: 200, width: 450, height: 300 };
let imgBox: Box = wide;

async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
        await nextTick();
    }
}
async function advance(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms);
    await settle();
}
const wrap = (): HTMLElement =>
    document.querySelector('.lg-item.lg-current .lg-img-wrap')!;
async function resize(box: Box): Promise<void> {
    imgBox = box;
    window.dispatchEvent(new Event('resize'));
    await settle();
}

async function open(settings: Record<string, unknown> = {}): Promise<void> {
    const Host = defineComponent({
        components: { LightGallery, LgItem },
        setup: () => ({ items: ITEMS, settings }),
        template: `
            <LightGallery
                :zoom-from-origin="false"
                :speed="400"
                :backdrop-duration="300"
                v-bind="settings"
            >
                <LgItem
                    v-for="item of items"
                    :key="item.src"
                    :item="item"
                    class="trigger"
                >
                    <img :src="item.thumb" :alt="item.alt" />
                </LgItem>
            </LightGallery>
        `,
    });
    mount(Host, { attachTo: document.body });
    document.querySelectorAll<HTMLElement>('.trigger')[0]!.click();
    await settle();
    // The fade open: the gallery is open and visible, and the photo's
    // rest recorded, once the backdrop is in.
    await advance(600);
}

enableAutoUnmount(afterEach);

describe('FLIP refit', () => {
    let rectSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        vi.useFakeTimers();
        imgBox = wide;
        rectSpy = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockImplementation(function (this: Element) {
                const box = this.classList.contains('lg-object')
                    ? imgBox
                    : this.classList.contains('lg-outer')
                    ? { left: 0, top: 0, width: 1200, height: 800 }
                    : { left: 10, top: 10, width: 100, height: 80 };
                return {
                    ...box,
                    right: box.left + box.width,
                    bottom: box.top + box.height,
                    x: box.left,
                    y: box.top,
                    toJSON: () => ({}),
                } as DOMRect;
            });
    });
    afterEach(() => {
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
        rectSpy.mockRestore();
        document.body.innerHTML = '';
    });

    it('springs the photo from its old fit to the new one on a resize', async () => {
        await open();
        expect(wrap().style.transform).toBe('');
        await resize(narrow);
        // The first frame goes out with the relayout: the new fit, drawn
        // where the old one was (centre delta, width ratio).
        expect(parsePose(wrap().style.transform)).toEqual({
            x: 200,
            y: 150,
            scale: 2,
        });
        expect(wrap().style.transitionProperty).toBe('none');
        await advance(120);
        const mid = parsePose(wrap().style.transform)!;
        expect(mid.scale).toBeLessThan(2);
        expect(mid.scale).toBeGreaterThan(1);
        expect(mid.x).toBeLessThan(200);
        expect(mid.x).toBeGreaterThan(0);
        // At rest the wrap is the stylesheet's again.
        await advance(1500);
        expect(wrap().style.transform).toBe('');
        expect(wrap().style.transitionProperty).toBe('');
        // The new fit is the rest the next refit measures from.
        await resize(wide);
        expect(parsePose(wrap().style.transform)).toEqual({
            x: -200,
            y: -150,
            scale: 0.5,
        });
    });

    it('retargets a refit a second relayout interrupts, from where the photo is', async () => {
        await open();
        await resize(narrow);
        await advance(100);
        const before = parsePose(wrap().style.transform)!;
        const visual = getRefitRect(narrow, before);
        await resize(tall);
        const after = parsePose(wrap().style.transform)!;
        const drawn = getRefitRect(tall, after);
        // No jump: the new pose draws the photo where it was a frame ago.
        expect(drawn.left).toBeCloseTo(visual.left, 3);
        expect(drawn.top).toBeCloseTo(visual.top, 3);
        expect(drawn.width).toBeCloseTo(visual.width, 3);
        await advance(2000);
        expect(wrap().style.transform).toBe('');
    });

    it('leaves a relayout under a pixel alone', async () => {
        await open();
        await resize({ ...wide, left: 100.4 });
        expect(wrap().style.transform).toBe('');
    });

    it('keeps the instant layout with motion reduced, the rest still recorded', async () => {
        await open({ motion: 'reduced' });
        await resize(narrow);
        expect(wrap().style.transform).toBe('');
        await resize(wide);
        expect(wrap().style.transform).toBe('');
    });

    it('keeps the instant layout while the zoom plugin holds the photo off its fit', async () => {
        await open({ plugins: [Zoom] });
        const img = document.querySelector<HTMLElement>(
            '.lg-item.lg-current img.lg-image',
        )!;
        img.dispatchEvent(new Event('load'));
        await settle();
        const dblclick = (): void => {
            img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        };
        // Zoomed in (the outer's class), a relayout keeps the layout.
        dblclick();
        await advance(2000);
        expect(
            document
                .querySelector('.lg-outer')!
                .classList.contains('lg-zoomed'),
        ).toBe(true);
        await resize(narrow);
        expect(wrap().style.transform).toBe('');
        await advance(2000);
        // On the way back to fit the class is gone at once, but the
        // wrappers still carry the zoom: a relayout mid-flight keeps the
        // layout too, instead of springing the wrap from a zoomed box.
        dblclick();
        await advance(50);
        expect(
            document
                .querySelector('.lg-outer')!
                .classList.contains('lg-zoomed'),
        ).toBe(false);
        await resize(wide);
        expect(wrap().style.transform).toBe('');
        await advance(2000);
        expect(wrap().style.transform).toBe('');
        // At fit again the refit is back.
        await resize(narrow);
        expect(parsePose(wrap().style.transform)).not.toBeNull();
        await advance(2000);
    });

    it('ends a running refit when a slide change or the close starts', async () => {
        await open();
        await resize(narrow);
        const moving = wrap();
        expect(moving.style.transform).not.toBe('');
        document.querySelector<HTMLElement>('.lg-next')!.click();
        await advance(1);
        expect(moving.style.transform).toBe('');
        expect(moving.style.transitionProperty).toBe('');
        await advance(1000);
        await resize(wide);
        expect(wrap().style.transform).not.toBe('');
        const closing = wrap();
        document.querySelector<HTMLElement>('.lg-close')!.click();
        await settle();
        expect(closing.style.transform).toBe('');
    });
});
