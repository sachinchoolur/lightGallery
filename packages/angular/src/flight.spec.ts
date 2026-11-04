/**
 * Flight 2.0: the open and close flights run on springs written by the
 * gesture directive, x and y on the flight family, the scale critically
 * damped; the backdrop and a shadow under the photo read the flight's
 * progress; the chrome's entrance is timed from the same curve; a close
 * that interrupts an open carries its pose and velocity; an instant
 * flight and the calm profile keep their paths. A feature's flight (the
 * origin crop's boxes) keeps the CSS curve, covered by its own tests.
 */
import { Component, input } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    getChromeTiming,
    getFlightChromeEnterMs,
} from '@lightgallery/headless';

import {
    LgGalleryComponent,
    LgGalleryItemDirective,
    type LgGalleryItem,
} from '@lightgallery/angular';

const parsePose = (transform: string): number[] | null => {
    const match =
        /^translate3d\(([-\d.e]+)px, ([-\d.e]+)px, 0\) scale3d\(([-\d.e]+), ([-\d.e]+), 1\)$/.exec(
            transform,
        );
    return match ? match.slice(1).map(Number) : null;
};

const ITEMS: LgGalleryItem[] = [0, 1, 2].map((i) => ({
    src: `img-${i}.jpg`,
    thumb: `thumb-${i}.jpg`,
    alt: `Photo ${i}`,
    lgSize: '1600-1067',
}));

@Component({
    imports: [LgGalleryComponent, LgGalleryItemDirective],
    template: `
        <lg-gallery
            [startAnimationDuration]="startAnimationDuration()"
            [backdropDuration]="300"
            [motion]="motion()"
        >
            @for (item of items; track item.src) {
            <a href="#" class="trigger" [lgGalleryItem]="item">
                <img [src]="item.thumb" [alt]="item.alt" />
            </a>
            }
        </lg-gallery>
    `,
})
class FlightHost {
    readonly items = ITEMS;
    readonly startAnimationDuration = input(400);
    readonly motion = input<'auto' | 'full' | 'reduced'>('auto');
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
const query = (selector: string): HTMLElement | null =>
    document.querySelector(selector);
const outer = (): HTMLElement => query('.lg-outer')!;
const backdrop = (): HTMLElement => query('.lg-backdrop')!;
const current = (): HTMLElement => query('.lg-item.lg-current')!;
const shadow = (): HTMLElement | null => query('.lg-flight-shadow');
const has = (el: Element, cls: string) => el.classList.contains(cls);

async function open(
    inputs: { startAnimationDuration?: number; motion?: 'reduced' } = {},
): Promise<ComponentFixture<FlightHost>> {
    const fixture = TestBed.createComponent(FlightHost);
    if (inputs.startAnimationDuration !== undefined) {
        fixture.componentRef.setInput(
            'startAnimationDuration',
            inputs.startAnimationDuration,
        );
    }
    if (inputs.motion) {
        fixture.componentRef.setInput('motion', inputs.motion);
    }
    await flush(fixture);
    document.querySelectorAll<HTMLElement>('.trigger')[0]!.click();
    await flush(fixture);
    // The first frame lands with the open; the runner starts on the next
    // animation frame, once the slide has rendered.
    await advance(fixture, 20);
    return fixture;
}
async function close<T>(fixture: ComponentFixture<T>): Promise<void> {
    query('.lg-close')!.click();
    await flush(fixture);
}

describe('flight 2.0', () => {
    let rectSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({ imports: [FlightHost] });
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
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
        rectSpy.mockRestore();
        document.body.innerHTML = '';
    });

    it('flies the photo on springs from the thumbnail, the backdrop and shadow on its progress', async () => {
        const fixture = await open();
        const item = current();
        expect(has(item, 'lg-start-end-progress')).toBe(true);
        expect(item.style.transitionProperty).toBe('none');
        expect(has(outer(), 'lg-zoom-from-image')).toBe(true);
        const start = parsePose(item.style.transform)!;
        expect(start).not.toBeNull();
        expect(start[2]).toBeLessThan(1);
        expect(shadow()!.parentElement).toBe(item);
        expect(backdrop().style.transitionDuration).toBe('0ms');
        expect(parseFloat(backdrop().style.opacity)).toBeLessThan(0.3);

        await advance(fixture, 150);
        const mid = parsePose(item.style.transform)!;
        expect(mid[2]).toBeGreaterThan(start[2]!);
        expect(mid[2]).toBeLessThan(1);
        expect(parseFloat(shadow()!.style.opacity)).toBeGreaterThan(0.2);
        const midBackdrop = parseFloat(backdrop().style.opacity);
        expect(midBackdrop).toBeGreaterThan(0);
        expect(midBackdrop).toBeLessThan(1);
        expect(has(outer(), 'lg-visible')).toBe(false);

        await advance(fixture, 1500);
        expect(has(item, 'lg-start-end-progress')).toBe(false);
        expect(item.style.transform).toBe('');
        expect(item.style.transitionProperty).toBe('');
        expect(shadow()).toBeNull();
        expect(backdrop().style.opacity).toBe('');
        expect(has(outer(), 'lg-visible')).toBe(true);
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
            const fixture = await open();
            // The flight waits: nothing flies empty.
            expect(decode).toHaveBeenCalledTimes(1);
            expect(has(outer(), 'lg-zoom-from-image')).toBe(false);
            expect(current().style.transform).toBe('');
            resolveDecode();
            await flush(fixture);
            await advance(fixture, 20);
            expect(has(outer(), 'lg-zoom-from-image')).toBe(true);
            expect(parsePose(current().style.transform)).not.toBeNull();
        } finally {
            delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
        }
    });

    it('publishes the chrome clock from the scale spring', async () => {
        await open();
        expect(outer().style.getPropertyValue('--lg-chrome-in')).toBe(
            `${getFlightChromeEnterMs() - 10}ms`,
        );
    });

    it('closes on the exit springs once the chrome has left, and tears down at rest', async () => {
        const fixture = await open();
        await advance(fixture, 1500);
        const item = current();
        await close(fixture);
        const exit = getChromeTiming(400).exitMs;
        expect(has(outer(), 'lg-closing')).toBe(true);
        expect(has(item, 'lg-start-end-progress')).toBe(false);
        expect(item.style.transform).toBe('');
        await advance(fixture, exit - 1);
        expect(item.style.transform).toBe('');
        await advance(fixture, 1);
        expect(has(item, 'lg-start-end-progress')).toBe(true);
        expect(has(outer(), 'lg-zoom-from-image')).toBe(true);
        expect(has(outer(), 'lg-dragging')).toBe(true);
        expect(has(outer(), 'lg-visible')).toBe(false);
        expect(parsePose(item.style.transform)).toEqual([0, 0, 1, 1]);
        await advance(fixture, 120);
        expect(shadow()).not.toBeNull();
        const mid = parsePose(item.style.transform)!;
        expect(mid[2]).toBeLessThan(1);
        expect(parseFloat(backdrop().style.opacity)).toBeLessThan(1);
        expect(parseFloat(shadow()!.style.opacity)).toBeGreaterThan(0.1);
        await advance(fixture, 1500);
        expect(has(query('.lg-container')!, 'lg-show')).toBe(false);
        expect(has(outer(), 'lg-closing')).toBe(false);
        expect(has(outer(), 'lg-dragging')).toBe(false);
        expect(shadow()).toBeNull();
    });

    it('carries the pose and velocity when a close interrupts the open', async () => {
        const fixture = await open();
        await advance(fixture, 120);
        const item = current();
        const before = parsePose(item.style.transform)!;
        expect(before[2]).toBeLessThan(1);
        await close(fixture);
        expect(has(outer(), 'lg-closing')).toBe(true);
        expect(has(outer(), 'lg-dragging')).toBe(true);
        const after = parsePose(item.style.transform)!;
        after.forEach((value, i) => expect(value).toBeCloseTo(before[i]!, 1));
        await advance(fixture, 1500);
        expect(has(query('.lg-container')!, 'lg-show')).toBe(false);
    });

    it('keeps the instant path for startAnimationDuration 0', async () => {
        await open({ startAnimationDuration: 0 });
        expect(shadow()).toBeNull();
        expect(current().style.transitionDuration).toBe('0ms');
    });

    it('keeps the calm profile: a fade in place, no flight', async () => {
        await open({ motion: 'reduced' });
        expect(has(outer(), 'lg-start-zoom')).toBe(true);
        expect(shadow()).toBeNull();
        expect(current().style.transform).toBe('');
    });
});
