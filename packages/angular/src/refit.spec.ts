/**
 * The FLIP refit: when the open photo gets a new fit (a resize, the
 * fullscreen toggle, the inline maximize) the gesture directive
 * measures where it was and where it is and springs the difference on
 * glide, on the image wrap, instead of letting the layout jump. A
 * relayout during a refit retargets from where the photo is. A slide
 * change and reduced motion keep the instant layout (the zoomed and
 * rotated rules read the DOM the same way vanilla's tests cover).
 */
import { Component, input } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getRefitRect } from '@lightgallery/headless';

import {
    LgGalleryComponent,
    LgGalleryItemDirective,
    type LgFeature,
    type LgGalleryItem,
} from '@lightgallery/angular';
import { withZoom } from '@lightgallery/angular/plugins/zoom';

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

@Component({
    imports: [LgGalleryComponent, LgGalleryItemDirective],
    template: `
        <lg-gallery
            [zoomFromOrigin]="false"
            [speed]="400"
            [backdropDuration]="300"
            [motion]="motion()"
            [features]="features"
        >
            @for (item of items; track item.src) {
            <a href="#" class="trigger" [lgGalleryItem]="item">
                <img [src]="item.thumb" [alt]="item.alt" />
            </a>
            }
        </lg-gallery>
    `,
})
class RefitHost {
    readonly items = ITEMS;
    readonly motion = input<'auto' | 'full' | 'reduced'>('auto');
    features: LgFeature<object>[] = [];
}

const wide: Box = { left: 100, top: 100, width: 600, height: 400 };
const narrow: Box = { left: 50, top: 50, width: 300, height: 200 };
const tall: Box = { left: 0, top: 200, width: 450, height: 300 };
let imgBox: Box = wide;

const wrap = (): HTMLElement =>
    document.querySelector('.lg-item.lg-current .lg-img-wrap')!;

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
async function resize<T>(
    fixture: ComponentFixture<T>,
    box: Box,
): Promise<void> {
    imgBox = box;
    window.dispatchEvent(new Event('resize'));
    await flush(fixture);
}

async function open(
    inputs: { motion?: 'reduced'; features?: LgFeature<object>[] } = {},
): Promise<ComponentFixture<RefitHost>> {
    const fixture = TestBed.createComponent(RefitHost);
    if (inputs.motion) {
        fixture.componentRef.setInput('motion', inputs.motion);
    }
    if (inputs.features) {
        fixture.componentInstance.features = inputs.features;
    }
    await flush(fixture);
    document.querySelectorAll<HTMLElement>('.trigger')[0]!.click();
    await flush(fixture);
    // The fade open: the gallery is open and visible, and the photo's
    // rest recorded, once the backdrop is in.
    await advance(fixture, 600);
    return fixture;
}

describe('FLIP refit', () => {
    let rectSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        vi.useFakeTimers();
        imgBox = wide;
        TestBed.configureTestingModule({ imports: [RefitHost] });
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
        const fixture = await open();
        expect(wrap().style.transform).toBe('');
        await resize(fixture, narrow);
        // The first frame goes out with the relayout: the new fit, drawn
        // where the old one was (centre delta, width ratio).
        expect(parsePose(wrap().style.transform)).toEqual({
            x: 200,
            y: 150,
            scale: 2,
        });
        expect(wrap().style.transitionProperty).toBe('none');
        await advance(fixture, 120);
        const mid = parsePose(wrap().style.transform)!;
        expect(mid.scale).toBeLessThan(2);
        expect(mid.scale).toBeGreaterThan(1);
        expect(mid.x).toBeLessThan(200);
        expect(mid.x).toBeGreaterThan(0);
        // At rest the wrap is the stylesheet's again.
        await advance(fixture, 1500);
        expect(wrap().style.transform).toBe('');
        expect(wrap().style.transitionProperty).toBe('');
        // The new fit is the rest the next refit measures from.
        await resize(fixture, wide);
        expect(parsePose(wrap().style.transform)).toEqual({
            x: -200,
            y: -150,
            scale: 0.5,
        });
    });

    it('retargets a refit a second relayout interrupts, from where the photo is', async () => {
        const fixture = await open();
        await resize(fixture, narrow);
        await advance(fixture, 100);
        const before = parsePose(wrap().style.transform)!;
        const visual = getRefitRect(narrow, before);
        await resize(fixture, tall);
        const after = parsePose(wrap().style.transform)!;
        const drawn = getRefitRect(tall, after);
        // No jump: the new pose draws the photo where it was a frame ago.
        expect(drawn.left).toBeCloseTo(visual.left, 3);
        expect(drawn.top).toBeCloseTo(visual.top, 3);
        expect(drawn.width).toBeCloseTo(visual.width, 3);
        await advance(fixture, 2000);
        expect(wrap().style.transform).toBe('');
    });

    it('leaves a relayout under a pixel alone', async () => {
        const fixture = await open();
        await resize(fixture, { ...wide, left: 100.4 });
        expect(wrap().style.transform).toBe('');
    });

    it('keeps the instant layout with motion reduced, the rest still recorded', async () => {
        const fixture = await open({ motion: 'reduced' });
        await resize(fixture, narrow);
        expect(wrap().style.transform).toBe('');
        await resize(fixture, wide);
        expect(wrap().style.transform).toBe('');
    });

    it('keeps the instant layout while the zoom feature holds the photo off its fit', async () => {
        const fixture = await open({ features: [withZoom()] });
        const img = document.querySelector<HTMLElement>(
            '.lg-item.lg-current img.lg-image',
        )!;
        img.dispatchEvent(new Event('load'));
        await flush(fixture);
        const dblclick = (): void => {
            img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        };
        // Zoomed in (the outer's class), a relayout keeps the layout.
        dblclick();
        await advance(fixture, 2000);
        expect(
            document
                .querySelector('.lg-outer')!
                .classList.contains('lg-zoomed'),
        ).toBe(true);
        await resize(fixture, narrow);
        expect(wrap().style.transform).toBe('');
        await advance(fixture, 2000);
        // On the way back to fit the class is gone at once, but the
        // wrappers still carry the zoom: a relayout mid-flight keeps the
        // layout too, instead of springing the wrap from a zoomed box.
        dblclick();
        await advance(fixture, 50);
        expect(
            document
                .querySelector('.lg-outer')!
                .classList.contains('lg-zoomed'),
        ).toBe(false);
        await resize(fixture, wide);
        expect(wrap().style.transform).toBe('');
        await advance(fixture, 2000);
        expect(wrap().style.transform).toBe('');
        // At fit again the refit is back.
        await resize(fixture, narrow);
        expect(parsePose(wrap().style.transform)).not.toBeNull();
        await advance(fixture, 2000);
    });

    it('ends a running refit when a slide change or the close starts', async () => {
        const fixture = await open();
        await resize(fixture, narrow);
        const moving = wrap();
        expect(moving.style.transform).not.toBe('');
        document.querySelector<HTMLElement>('.lg-next')!.click();
        await advance(fixture, 1);
        expect(moving.style.transform).toBe('');
        expect(moving.style.transitionProperty).toBe('');
        await advance(fixture, 1000);
        await resize(fixture, wide);
        expect(wrap().style.transform).not.toBe('');
        const closing = wrap();
        document.querySelector<HTMLElement>('.lg-close')!.click();
        await flush(fixture);
        expect(closing.style.transform).toBe('');
    });
});
