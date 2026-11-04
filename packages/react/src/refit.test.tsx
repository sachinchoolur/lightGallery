/**
 * The FLIP refit: when the open photo gets a new fit (a resize, the
 * fullscreen toggle, the inline maximize) the gesture hook measures
 * where it was and where it is and springs the difference on glide, on
 * the image wrap, instead of letting the layout jump. A relayout during
 * a refit retargets from where the photo is. A slide transition and
 * reduced motion keep the instant layout (the zoomed and rotated rules
 * read the DOM the same way vanilla's tests cover).
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getRefitRect } from '@lightgallery/headless';

import { LightGallery, LightGalleryItem, type GalleryItem } from './index';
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

const items: GalleryItem[] = [0, 1, 2].map((i) => ({
    src: `img-${i}.jpg`,
    thumb: `thumb-${i}.jpg`,
    alt: `Photo ${i}`,
    lgSize: '1600-1067',
}));

const wide: Box = { left: 100, top: 100, width: 600, height: 400 };
const narrow: Box = { left: 50, top: 50, width: 300, height: 200 };
const tall: Box = { left: 0, top: 200, width: 450, height: 300 };
let imgBox: Box = wide;

function tick(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
}
const wrap = (): HTMLElement =>
    document.querySelector('.lg-item.lg-current .lg-img-wrap')!;
const resize = (box: Box) => {
    imgBox = box;
    act(() => {
        window.dispatchEvent(new Event('resize'));
    });
};

function open(settings: Record<string, unknown> = {}) {
    render(
        <LightGallery
            zoomFromOrigin={false}
            speed={400}
            backdropDuration={300}
            {...settings}
        >
            {items.map((item) => (
                <LightGalleryItem
                    key={item.src}
                    item={item}
                    href={item.src}
                    data-testid={`trigger-${item.alt}`}
                >
                    <img src={item.thumb} alt={`${item.alt} thumbnail`} />
                </LightGalleryItem>
            ))}
        </LightGallery>,
    );
    fireEvent.click(screen.getByTestId('trigger-Photo 0'));
    // The fade open: the gallery is open and visible, and the photo's
    // rest recorded, once the backdrop is in.
    tick(600);
}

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
        act(() => {
            vi.runOnlyPendingTimers();
        });
        vi.useRealTimers();
        rectSpy.mockRestore();
    });

    it('springs the photo from its old fit to the new one on a resize', () => {
        open();
        expect(wrap().style.transform).toBe('');
        resize(narrow);
        // The first frame goes out with the relayout: the new fit, drawn
        // where the old one was (centre delta, width ratio).
        expect(parsePose(wrap().style.transform)).toEqual({
            x: 200,
            y: 150,
            scale: 2,
        });
        expect(wrap().style.transitionProperty).toBe('none');
        tick(120);
        const mid = parsePose(wrap().style.transform)!;
        expect(mid.scale).toBeLessThan(2);
        expect(mid.scale).toBeGreaterThan(1);
        expect(mid.x).toBeLessThan(200);
        expect(mid.x).toBeGreaterThan(0);
        // At rest the wrap is the stylesheet's again.
        tick(1500);
        expect(wrap().style.transform).toBe('');
        expect(wrap().style.transitionProperty).toBe('');
        // The new fit is the rest the next refit measures from.
        resize(wide);
        expect(parsePose(wrap().style.transform)).toEqual({
            x: -200,
            y: -150,
            scale: 0.5,
        });
    });

    it('retargets a refit a second relayout interrupts, from where the photo is', () => {
        open();
        resize(narrow);
        tick(100);
        const before = parsePose(wrap().style.transform)!;
        const visual = getRefitRect(narrow, before);
        resize(tall);
        const after = parsePose(wrap().style.transform)!;
        const drawn = getRefitRect(tall, after);
        // No jump: the new pose draws the photo where it was a frame ago.
        expect(drawn.left).toBeCloseTo(visual.left, 3);
        expect(drawn.top).toBeCloseTo(visual.top, 3);
        expect(drawn.width).toBeCloseTo(visual.width, 3);
        tick(2000);
        expect(wrap().style.transform).toBe('');
    });

    it('leaves a relayout under a pixel alone', () => {
        open();
        resize({ ...wide, left: 100.4 });
        expect(wrap().style.transform).toBe('');
    });

    it('keeps the instant layout with motion reduced, the rest still recorded', () => {
        open({ motion: 'reduced' });
        resize(narrow);
        expect(wrap().style.transform).toBe('');
        resize(wide);
        expect(wrap().style.transform).toBe('');
    });

    it('keeps the instant layout while the zoom plugin holds the photo off its fit', () => {
        open({ plugins: [Zoom] });
        const img = document.querySelector<HTMLElement>(
            '.lg-item.lg-current img.lg-image',
        )!;
        fireEvent.load(img);
        // Zoomed in (the outer's class), a relayout keeps the layout.
        fireEvent.dblClick(img);
        tick(2000);
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-zoomed');
        resize(narrow);
        expect(wrap().style.transform).toBe('');
        tick(2000);
        // On the way back to fit the class is gone at once, but the
        // wrappers still carry the zoom: a relayout mid-flight keeps the
        // layout too, instead of springing the wrap from a zoomed box.
        fireEvent.dblClick(img);
        tick(50);
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-zoomed',
        );
        resize(wide);
        expect(wrap().style.transform).toBe('');
        tick(2000);
        expect(wrap().style.transform).toBe('');
        // At fit again the refit is back.
        resize(narrow);
        expect(parsePose(wrap().style.transform)).not.toBeNull();
        tick(2000);
    });

    it('ends a running refit when a slide change or the close starts', () => {
        open();
        resize(narrow);
        const moving = wrap();
        expect(moving.style.transform).not.toBe('');
        fireEvent.click(document.querySelector('.lg-next')!);
        // The navigation starts on its own tick (slideDelay).
        tick(1);
        expect(moving.style.transform).toBe('');
        expect(moving.style.transitionProperty).toBe('');
        tick(1000);
        resize(wide);
        expect(wrap().style.transform).not.toBe('');
        const closing = wrap();
        fireEvent.click(screen.getByLabelText('Close gallery'));
        expect(closing.style.transform).toBe('');
    });
});
