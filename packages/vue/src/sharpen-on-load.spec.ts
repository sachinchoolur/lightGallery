/**
 * Sharpen on load: a loading slide shows its thumbnail, blurred, in the
 * photo's box; the spinner waits 300 ms; the photo fades in over the
 * placeholder when it took longer than a frame, lands at once when it
 * was cached, and the placeholder leaves once the fade is over.
 */
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { defineComponent, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LightGallery from './LightGallery.vue';
import type { LgGalleryItem } from './types';

const rect = (width: number, height: number) =>
    ({
        left: 0,
        top: 0,
        width,
        height,
        right: width,
        bottom: height,
        x: 0,
        y: 0,
        toJSON: () => ({}),
    } as DOMRect);

const slidesWith = (size: string | null): LgGalleryItem[] =>
    [0, 1, 2].map((i) => ({
        src: `img-${i}.jpg`,
        thumb: `thumb-${i}.jpg`,
        alt: `Photo ${i}`,
        ...(size ? { lgSize: size } : {}),
    }));

async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
        await nextTick();
    }
}
async function advance(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms);
    await settle();
}

const slide = (index: number): HTMLElement =>
    document
        .querySelector(`img.lg-image[data-index="${index}"]`)!
        .closest<HTMLElement>('.lg-item')!;
const image = (index: number): HTMLImageElement =>
    document.querySelector<HTMLImageElement>(
        `img.lg-image[data-index="${index}"]`,
    )!;
const placeholder = (index: number): HTMLElement | null =>
    slide(index).querySelector<HTMLElement>('.lg-placeholder-box');
const has = (el: Element, cls: string) => el.classList.contains(cls);

async function open(size: string | null = '1600-1067'): Promise<void> {
    const Host = defineComponent({
        components: { LightGallery },
        setup: () => ({ items: slidesWith(size) }),
        template: `
            <LightGallery
                :slides="items"
                :open="true"
                :zoom-from-origin="false"
                :backdrop-duration="0"
                :start-animation-duration="0"
            />
        `,
    });
    mount(Host, { attachTo: document.body });
    await settle();
}
async function load(index: number): Promise<void> {
    image(index).dispatchEvent(new Event('load'));
    await settle();
}

enableAutoUnmount(afterEach);

describe('sharpen on load', () => {
    let rectSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        vi.useFakeTimers();
        // jsdom has no layout: the stage (the outer's rect) is 800 × 600;
        // the toolbar and caption measure 0.
        rectSpy = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockReturnValue(rect(800, 600));
    });
    afterEach(() => {
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
        rectSpy.mockRestore();
        document.body.innerHTML = '';
    });

    it('shows the thumbnail, blurred, in the photo box while the photo loads', async () => {
        await open();
        const box = placeholder(0)!;
        expect(box).not.toBeNull();
        expect(box.getAttribute('aria-hidden')).toBe('true');
        expect(box.getAttribute('data-index')).toBe('0');
        expect(has(box.parentElement!, 'lg-img-wrap')).toBe(true);
        expect(has(slide(0), 'lg-has-placeholder')).toBe(true);
        // The photo's 1600×1067 fitted into an 800×600 stage.
        expect(box.style.width).toBe('800px');
        expect(box.style.height).toBe('533.5px');
        expect(box.style.marginLeft).toBe('-400px');
        expect(box.style.marginTop).toBe('-266.75px');
        const thumb =
            box.querySelector<HTMLImageElement>('img.lg-placeholder')!;
        expect(thumb.getAttribute('src')).toBe('thumb-0.jpg');
        expect(thumb.alt).toBe('');
        // The placeholder sits before the photo in the wrap.
        expect(box.nextElementSibling).toBe(image(0));
    });

    it('waits 300 ms before the spinner shows', async () => {
        await open();
        expect(has(slide(0), 'lg-loading')).toBe(false);
        await advance(299);
        expect(has(slide(0), 'lg-loading')).toBe(false);
        await advance(1);
        expect(has(slide(0), 'lg-loading')).toBe(true);
        await load(0);
        expect(has(slide(0), 'lg-loading')).toBe(false);
    });

    it('fades a slow photo in over the placeholder, then lets the placeholder go', async () => {
        await open();
        await advance(500);
        await load(0);
        expect(has(slide(0), 'lg-complete')).toBe(true);
        expect(has(slide(0), 'lg-arrive')).toBe(true);
        expect(has(slide(0), 'lg-has-placeholder')).toBe(true);
        expect(placeholder(0)).not.toBeNull();
        // The snap spring's settle, plus a margin.
        await advance(300);
        expect(placeholder(0)).toBeNull();
        expect(has(slide(0), 'lg-has-placeholder')).toBe(false);
        expect(has(slide(0), 'lg-arrive')).toBe(false);
        expect(has(slide(0), 'lg-complete')).toBe(true);
    });

    it('lands a cached photo at once, with no fade', async () => {
        await open();
        await load(0);
        expect(has(slide(0), 'lg-complete')).toBe(true);
        expect(has(slide(0), 'lg-arrive')).toBe(false);
        expect(has(slide(0), 'lg-has-placeholder')).toBe(false);
        expect(placeholder(0)).toBeNull();
        expect(has(slide(0), 'lg-loading')).toBe(false);
        await advance(400);
        expect(has(slide(0), 'lg-loading')).toBe(false);
    });

    it('skips the placeholder without a size, keeping the spinner', async () => {
        await open(null);
        expect(placeholder(0)).toBeNull();
        expect(has(slide(0), 'lg-has-placeholder')).toBe(false);
        await advance(300);
        expect(has(slide(0), 'lg-loading')).toBe(true);
        await advance(200);
        await load(0);
        expect(has(slide(0), 'lg-complete')).toBe(true);
        expect(has(slide(0), 'lg-loading')).toBe(false);
        expect(has(slide(0), 'lg-arrive')).toBe(false);
    });

    it('drops the placeholder and the spinner when the photo fails', async () => {
        await open();
        await advance(400);
        expect(has(slide(0), 'lg-loading')).toBe(true);
        const item = slide(0);
        image(0).dispatchEvent(new Event('error'));
        await settle();
        expect(has(item, 'lg-loading')).toBe(false);
        expect(has(item, 'lg-has-placeholder')).toBe(false);
        expect(item.querySelector('.lg-placeholder-box')).toBeNull();
        expect(item.querySelector('.lg-error-msg')).not.toBeNull();
    });

    it('resizes the placeholder box with the stage', async () => {
        await open();
        rectSpy.mockReturnValue(rect(400, 600));
        window.dispatchEvent(new Event('resize'));
        await settle();
        expect(placeholder(0)!.style.width).toBe('400px');
        expect(placeholder(0)!.style.height).toBe('266.75px');
    });
});
