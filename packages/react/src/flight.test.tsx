/**
 * Flight 2.0: the open and close flights run on springs written by the
 * gesture hook, x and y on the flight family, the scale critically
 * damped; the backdrop and a shadow under the photo read the flight's
 * progress; the chrome's entrance is timed from the same curve; a close
 * that interrupts an open carries its pose and velocity; an instant
 * flight and the calm profile keep their paths. A plugin's flight (the
 * origin crop's boxes) keeps the CSS curve, covered by its own tests.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    getChromeTiming,
    getFlightChromeEnterMs,
} from '@lightgallery/headless';

import { LightGallery, LightGalleryItem, type GalleryItem } from './index';

const parsePose = (transform: string): number[] | null => {
    const match =
        /^translate3d\(([-\d.e]+)px, ([-\d.e]+)px, 0\) scale3d\(([-\d.e]+), ([-\d.e]+), 1\)$/.exec(
            transform,
        );
    return match ? match.slice(1).map(Number) : null;
};

const items: GalleryItem[] = [0, 1, 2].map((i) => ({
    src: `img-${i}.jpg`,
    thumb: `thumb-${i}.jpg`,
    alt: `Photo ${i}`,
    lgSize: '1600-1067',
}));

function tick(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
}

const outer = (): HTMLElement => document.querySelector('.lg-outer')!;
const backdrop = (): HTMLElement => document.querySelector('.lg-backdrop')!;
const current = (): HTMLElement =>
    document.querySelector('.lg-item.lg-current')!;
const shadow = (): HTMLElement | null =>
    document.querySelector('.lg-flight-shadow');

function open(settings: Record<string, unknown> = {}) {
    render(
        <LightGallery
            startAnimationDuration={400}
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
    // The first frame lands with the open; the runner starts on the next
    // animation frame, once the slide has rendered.
    tick(20);
}
const close = () => {
    fireEvent.click(screen.getByLabelText('Close gallery'));
};

describe('flight 2.0', () => {
    let rectSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        vi.useFakeTimers();
        // jsdom has no layout: the stage (the outer) is 1200 × 800, every
        // other rect, the thumbnail's included, 100 × 80 at (10, 10).
        rectSpy = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockImplementation(function (this: Element) {
                const stage = this.classList.contains('lg-outer');
                const [left, top, width, height] = stage
                    ? [0, 0, 1200, 800]
                    : [10, 10, 100, 80];
                return {
                    left,
                    top,
                    width,
                    height,
                    right: left + width,
                    bottom: top + height,
                    x: left,
                    y: top,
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

    it('flies the photo on springs from the thumbnail, the backdrop and shadow on its progress', () => {
        open();
        const item = current();
        expect(item).toHaveClass('lg-start-end-progress');
        expect(item.style.transitionProperty).toBe('none');
        expect(outer()).toHaveClass('lg-zoom-from-image');
        const start = parsePose(item.style.transform)!;
        expect(start).not.toBeNull();
        expect(start[2]).toBeLessThan(1);
        // The shadow sits in the slide; the backdrop reads the flight.
        expect(shadow()!.parentElement).toBe(item);
        expect(backdrop().style.transitionDuration).toBe('0ms');
        expect(parseFloat(backdrop().style.opacity)).toBeLessThan(0.3);

        tick(150);
        const mid = parsePose(item.style.transform)!;
        expect(mid[2]).toBeGreaterThan(start[2]!);
        expect(mid[2]).toBeLessThan(1);
        expect(parseFloat(shadow()!.style.opacity)).toBeGreaterThan(0.2);
        const midBackdrop = parseFloat(backdrop().style.opacity);
        expect(midBackdrop).toBeGreaterThan(0);
        expect(midBackdrop).toBeLessThan(1);
        expect(outer()).not.toHaveClass('lg-visible');

        // At rest: the slide is itself again, the gallery visible.
        tick(1500);
        expect(item).not.toHaveClass('lg-start-end-progress');
        expect(item.style.transform).toBe('');
        expect(item.style.transitionProperty).toBe('');
        expect(shadow()).toBeNull();
        expect(backdrop().style.opacity).toBe('');
        expect(outer()).toHaveClass('lg-visible');
    });

    it('loads the thumbnail ahead of the flight and flies once it has pixels', async () => {
        // The thumbnail has to be fetched (no pixels yet): its decode
        // settles on our word.
        let resolveDecode!: () => void;
        const decode = vi.fn(
            () => new Promise<void>((resolve) => (resolveDecode = resolve)),
        );
        Object.defineProperty(HTMLImageElement.prototype, 'decode', {
            value: decode,
            configurable: true,
        });
        try {
            open();
            // The flight waits: nothing flies empty.
            expect(decode).toHaveBeenCalledTimes(1);
            expect(outer()).not.toHaveClass('lg-zoom-from-image');
            expect(current().style.transform).toBe('');
            resolveDecode();
            await act(async () => {
                await Promise.resolve();
                await Promise.resolve();
            });
            tick(0);
            expect(outer()).toHaveClass('lg-zoom-from-image');
            expect(parsePose(current().style.transform)).not.toBeNull();
        } finally {
            delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
        }
    });

    it('publishes the chrome clock from the scale spring', () => {
        open();
        expect(outer().style.getPropertyValue('--lg-chrome-in')).toBe(
            `${getFlightChromeEnterMs() - 10}ms`,
        );
    });

    it('closes on the exit springs once the chrome has left, and tears down at rest', () => {
        open();
        tick(1500);
        const item = current();
        close();
        const exit = getChromeTiming(400).exitMs;
        // The chrome leaves first; the photo waits in place.
        expect(outer()).toHaveClass('lg-closing');
        expect(item).not.toHaveClass('lg-start-end-progress');
        expect(item.style.transform).toBe('');
        tick(exit - 1);
        expect(item.style.transform).toBe('');
        tick(1);
        // Then the flight, from rest, on the springs: its first frame at once.
        expect(item).toHaveClass('lg-start-end-progress');
        expect(outer()).toHaveClass('lg-zoom-from-image', 'lg-dragging');
        expect(outer()).not.toHaveClass('lg-visible');
        expect(parsePose(item.style.transform)).toEqual([0, 0, 1, 1]);
        tick(120);
        expect(shadow()).not.toBeNull();
        const mid = parsePose(item.style.transform)!;
        expect(mid[2]).toBeLessThan(1);
        expect(parseFloat(backdrop().style.opacity)).toBeLessThan(1);
        expect(parseFloat(shadow()!.style.opacity)).toBeGreaterThan(0.1);
        // Rest tears the gallery down.
        tick(1500);
        expect(document.querySelector('.lg-container')).not.toHaveClass(
            'lg-show',
        );
        expect(outer()).not.toHaveClass('lg-closing');
        expect(outer()).not.toHaveClass('lg-dragging');
        expect(shadow()).toBeNull();
    });

    it('carries the pose and velocity when a close interrupts the open', () => {
        open();
        tick(120);
        const item = current();
        const before = parsePose(item.style.transform)!;
        expect(before[2]).toBeLessThan(1);
        close();
        // The close starts at once, from where the open was: no jump.
        expect(outer()).toHaveClass('lg-closing', 'lg-dragging');
        const after = parsePose(item.style.transform)!;
        after.forEach((value, i) => expect(value).toBeCloseTo(before[i]!, 1));
        tick(1500);
        expect(document.querySelector('.lg-container')).not.toHaveClass(
            'lg-show',
        );
    });

    it('keeps the instant path for startAnimationDuration 0', () => {
        open({ startAnimationDuration: 0 });
        expect(shadow()).toBeNull();
        expect(current().style.transitionDuration).toBe('0ms');
        expect(outer().style.getPropertyValue('--lg-chrome-in')).not.toBe(
            `${getFlightChromeEnterMs() - 10}ms`,
        );
    });

    it('keeps the calm profile: a fade in place, no flight', () => {
        open({ motion: 'reduced' });
        expect(outer()).toHaveClass('lg-start-zoom');
        expect(shadow()).toBeNull();
        expect(current().style.transform).toBe('');
    });
});
