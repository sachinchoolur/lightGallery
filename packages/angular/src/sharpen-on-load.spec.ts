/**
 * Sharpen on load: a loading slide shows its thumbnail, blurred, in the
 * photo's box; the spinner waits 300 ms; the photo fades in over the
 * placeholder when it took longer than a frame, lands at once when it
 * was cached, and the placeholder leaves once the fade is over.
 */
import { Component } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LgGalleryComponent, type LgGalleryItem } from '@lightgallery/angular';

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

@Component({
    imports: [LgGalleryComponent],
    template: `
        <lg-gallery
            [slides]="items"
            [open]="true"
            [zoomFromOrigin]="false"
            [backdropDuration]="0"
            [startAnimationDuration]="0"
        />
    `,
})
class SizedHost {
    readonly items = slidesWith('1600-1067');
}

@Component({
    imports: [LgGalleryComponent],
    template: `
        <lg-gallery
            [slides]="items"
            [open]="true"
            [zoomFromOrigin]="false"
            [backdropDuration]="0"
            [startAnimationDuration]="0"
        />
    `,
})
class UnsizedHost {
    readonly items = slidesWith(null);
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

async function open(
    sized = true,
): Promise<ComponentFixture<SizedHost | UnsizedHost>> {
    const fixture = TestBed.createComponent(sized ? SizedHost : UnsizedHost);
    await flush(fixture);
    return fixture;
}
async function load<T>(
    fixture: ComponentFixture<T>,
    index: number,
): Promise<void> {
    image(index).dispatchEvent(new Event('load'));
    await flush(fixture);
}

describe('sharpen on load', () => {
    let rectSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({ imports: [SizedHost, UnsizedHost] });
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
        const fixture = await open();
        expect(has(slide(0), 'lg-loading')).toBe(false);
        await advance(fixture, 299);
        expect(has(slide(0), 'lg-loading')).toBe(false);
        await advance(fixture, 1);
        expect(has(slide(0), 'lg-loading')).toBe(true);
        await load(fixture, 0);
        expect(has(slide(0), 'lg-loading')).toBe(false);
    });

    it('fades a slow photo in over the placeholder, then lets the placeholder go', async () => {
        const fixture = await open();
        await advance(fixture, 500);
        await load(fixture, 0);
        expect(has(slide(0), 'lg-complete')).toBe(true);
        expect(has(slide(0), 'lg-arrive')).toBe(true);
        expect(has(slide(0), 'lg-has-placeholder')).toBe(true);
        expect(placeholder(0)).not.toBeNull();
        // The snap spring's settle, plus a margin.
        await advance(fixture, 300);
        expect(placeholder(0)).toBeNull();
        expect(has(slide(0), 'lg-has-placeholder')).toBe(false);
        expect(has(slide(0), 'lg-arrive')).toBe(false);
        expect(has(slide(0), 'lg-complete')).toBe(true);
    });

    it('lands a cached photo at once, with no fade', async () => {
        const fixture = await open();
        await load(fixture, 0);
        expect(has(slide(0), 'lg-complete')).toBe(true);
        expect(has(slide(0), 'lg-arrive')).toBe(false);
        expect(has(slide(0), 'lg-has-placeholder')).toBe(false);
        expect(placeholder(0)).toBeNull();
        expect(has(slide(0), 'lg-loading')).toBe(false);
        await advance(fixture, 400);
        expect(has(slide(0), 'lg-loading')).toBe(false);
    });

    it('skips the placeholder without a size, keeping the spinner', async () => {
        const fixture = await open(false);
        expect(placeholder(0)).toBeNull();
        expect(has(slide(0), 'lg-has-placeholder')).toBe(false);
        await advance(fixture, 300);
        expect(has(slide(0), 'lg-loading')).toBe(true);
        await advance(fixture, 200);
        await load(fixture, 0);
        expect(has(slide(0), 'lg-complete')).toBe(true);
        expect(has(slide(0), 'lg-loading')).toBe(false);
        expect(has(slide(0), 'lg-arrive')).toBe(false);
    });

    it('drops the placeholder and the spinner when the photo fails', async () => {
        const fixture = await open();
        await advance(fixture, 400);
        expect(has(slide(0), 'lg-loading')).toBe(true);
        const item = slide(0);
        image(0).dispatchEvent(new Event('error'));
        await flush(fixture);
        expect(has(item, 'lg-loading')).toBe(false);
        expect(has(item, 'lg-has-placeholder')).toBe(false);
        expect(item.querySelector('.lg-placeholder-box')).toBeNull();
        expect(item.querySelector('.lg-error-msg')).not.toBeNull();
    });

    it('resizes the placeholder box with the stage', async () => {
        const fixture = await open();
        rectSpy.mockReturnValue(rect(400, 600));
        window.dispatchEvent(new Event('resize'));
        await flush(fixture);
        expect(placeholder(0)!.style.width).toBe('400px');
        expect(placeholder(0)!.style.height).toBe('266.75px');
    });
});
