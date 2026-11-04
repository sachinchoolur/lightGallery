/**
 * Sharpen on load: a loading slide shows its thumbnail, blurred, in the
 * photo's box; the spinner waits 300 ms; the photo fades in over the
 * placeholder when it took longer than a frame, lands at once when it
 * was cached, and the placeholder leaves once the fade is over.
 */
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LightGallery, type GalleryItem } from './index';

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

const slidesWith = (size: string | null): GalleryItem[] =>
    [0, 1, 2].map((i) => ({
        src: `img-${i}.jpg`,
        thumb: `thumb-${i}.jpg`,
        alt: `Photo ${i}`,
        ...(size ? { lgSize: size } : {}),
    }));

function tick(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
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

function open(size: string | null = '1600-1067') {
    render(
        <LightGallery
            slides={slidesWith(size)}
            open
            zoomFromOrigin={false}
            backdropDuration={0}
            startAnimationDuration={0}
        />,
    );
}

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
        act(() => {
            vi.runOnlyPendingTimers();
        });
        vi.useRealTimers();
        rectSpy.mockRestore();
    });

    it('shows the thumbnail, blurred, in the photo box while the photo loads', () => {
        open();
        const box = placeholder(0)!;
        expect(box).not.toBeNull();
        expect(box).toHaveAttribute('aria-hidden', 'true');
        expect(box).toHaveAttribute('data-index', '0');
        expect(box.parentElement).toHaveClass('lg-img-wrap');
        expect(slide(0)).toHaveClass('lg-has-placeholder');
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

    it('waits 300 ms before the spinner shows', () => {
        open();
        expect(slide(0)).not.toHaveClass('lg-loading');
        tick(299);
        expect(slide(0)).not.toHaveClass('lg-loading');
        tick(1);
        expect(slide(0)).toHaveClass('lg-loading');
        fireEvent.load(image(0));
        expect(slide(0)).not.toHaveClass('lg-loading');
    });

    it('fades a slow photo in over the placeholder, then lets the placeholder go', () => {
        open();
        tick(500);
        fireEvent.load(image(0));
        expect(slide(0)).toHaveClass(
            'lg-complete',
            'lg-arrive',
            'lg-has-placeholder',
        );
        expect(placeholder(0)).not.toBeNull();
        // The snap spring's settle, plus a margin.
        tick(300);
        expect(placeholder(0)).toBeNull();
        expect(slide(0)).not.toHaveClass('lg-has-placeholder');
        expect(slide(0)).not.toHaveClass('lg-arrive');
        expect(slide(0)).toHaveClass('lg-complete');
    });

    it('lands a cached photo at once, with no fade', () => {
        open();
        fireEvent.load(image(0));
        expect(slide(0)).toHaveClass('lg-complete');
        expect(slide(0)).not.toHaveClass('lg-arrive');
        expect(slide(0)).not.toHaveClass('lg-has-placeholder');
        expect(placeholder(0)).toBeNull();
        expect(slide(0)).not.toHaveClass('lg-loading');
        tick(400);
        expect(slide(0)).not.toHaveClass('lg-loading');
    });

    it('skips the placeholder without a size, keeping the spinner', () => {
        open(null);
        expect(placeholder(0)).toBeNull();
        expect(slide(0)).not.toHaveClass('lg-has-placeholder');
        tick(300);
        expect(slide(0)).toHaveClass('lg-loading');
        tick(200);
        fireEvent.load(image(0));
        expect(slide(0)).toHaveClass('lg-complete');
        expect(slide(0)).not.toHaveClass('lg-loading');
        expect(slide(0)).not.toHaveClass('lg-arrive');
    });

    it('drops the placeholder and the spinner when the photo fails', () => {
        open();
        tick(400);
        expect(slide(0)).toHaveClass('lg-loading');
        const item = slide(0);
        fireEvent.error(image(0));
        expect(item).not.toHaveClass('lg-loading');
        expect(item).not.toHaveClass('lg-has-placeholder');
        expect(item.querySelector('.lg-placeholder-box')).toBeNull();
        expect(item.querySelector('.lg-error-msg')).not.toBeNull();
    });

    it('resizes the placeholder box with the stage', () => {
        open();
        rectSpy.mockReturnValue(rect(400, 600));
        act(() => {
            window.dispatchEvent(new Event('resize'));
        });
        expect(placeholder(0)!.style.width).toBe('400px');
        expect(placeholder(0)!.style.height).toBe('266.75px');
    });
});
