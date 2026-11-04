import { Component, inject, input, signal, viewChild } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    LG_PLUGIN_CONTEXT,
    LgGalleryComponent,
    LgGalleryItemDirective,
    LgGalleryRuntime,
    getSpringTransition,
    type LgFeature,
    type LgGalleryItem,
} from '@lightgallery/angular';
import { withThumbnail } from '@lightgallery/angular/plugins/thumbnail';
import { getNavSpring } from '@lightgallery/headless';
import { withVideo } from '@lightgallery/angular/plugins/video';
import { withZoom } from '@lightgallery/angular/plugins/zoom';

const ITEMS: LgGalleryItem[] = [
    { src: 'a.jpg', thumb: 'a-t.jpg', alt: 'a' },
    { src: 'b.jpg', thumb: 'b-t.jpg', alt: 'b' },
    {
        src: 'https://www.youtube.com/watch?v=abc123xyz90',
        alt: 'video slide',
    },
];

function query(selector: string): HTMLElement | null {
    return document.querySelector(selector);
}

function queryAll(selector: string): HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>(selector)];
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

/**
 * jsdom has no PointerEvent constructor; a MouseEvent with the pointer
 * fields defined on it walks and quacks enough for the native listeners.
 */
function firePointer(
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup',
    init: { x: number; y: number; pointerId?: number },
): void {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: init.x,
        clientY: init.y,
    });
    Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 });
    Object.defineProperty(event, 'pointerType', { value: 'touch' });
    target.dispatchEvent(event);
}

@Component({
    imports: [LgGalleryComponent],
    template: `
        <lg-gallery
            [slides]="items"
            [zoomFromOrigin]="false"
            [features]="features"
            [pinchToClose]="pinchToClose()"
            [motion]="motion()"
            [isMobile]="isMobile()"
            (posterClick)="posterClicks = posterClicks + 1"
            (hasVideo)="hasVideos.push($event.index)"
        />
    `,
})
class Wave1Host {
    readonly gallery = viewChild.required(LgGalleryComponent);
    readonly items = ITEMS;
    features: LgFeature<object>[] = [withThumbnail(), withZoom(), withVideo()];
    readonly pinchToClose = signal(true);
    readonly motion = signal<'auto' | 'reduced'>('auto');
    readonly isMobile = signal<(() => boolean) | undefined>(undefined);
    posterClicks = 0;
    readonly hasVideos: number[] = [];
}

@Component({
    imports: [LgGalleryComponent, LgGalleryItemDirective],
    template: `
        <lg-gallery [features]="features" [startAnimationDuration]="400">
            @for (item of items; track item.src) {
            <a href="#" class="trigger" [lgGalleryItem]="item">
                <img [src]="item.thumb" [alt]="item.alt + ' thumb'" />
            </a>
            }
        </lg-gallery>
    `,
})
class OriginHost {
    readonly items: LgGalleryItem[] = ITEMS.slice(0, 2).map((item) => ({
        ...item,
        lgSize: '1600-1200',
    }));
    features: LgFeature<object>[] = [withZoom()];
}

@Component({
    imports: [LgGalleryComponent],
    template: `
        <lg-gallery
            [slides]="items"
            [zoomFromOrigin]="false"
            [features]="features"
        />
    `,
})
class FacadeVideoHost {
    readonly gallery = viewChild.required(LgGalleryComponent);
    readonly items: LgGalleryItem[] = [
        {
            src: 'https://vimeo.com/112836958',
            alt: 'vimeo',
            thumb: 'v-t.jpg',
        },
    ];
    features: LgFeature<object>[] = [withVideo({ autoplayFirstVideo: false })];
}

const scaleOf = (): number =>
    parseFloat(
        /scale3d\(([\d.e-]+)/.exec(
            query('.lg-item.lg-current .lg-zoom-scale')!.style.transform,
        )![1]!,
    );
const panOf = (): { x: number; y: number } => {
    const m = /translate3d\(([-\d.e]+)px, ([-\d.e]+)px/.exec(
        query('.lg-item.lg-current .lg-zoom-pan')!.style.transform,
    )!;
    return { x: parseFloat(m[1]!), y: parseFloat(m[2]!) };
};
// jsdom has no layout: the photo is fitted at 400 × 300 in a 400 × 300
// slide, natural 1600, so actual size is 4 and the pan bounds there
// ±600 × ±450.
function stubGeometry(): HTMLElement {
    const img = query('img.lg-image[data-index="0"]')!;
    Object.defineProperty(img, 'offsetWidth', { value: 400 });
    Object.defineProperty(img, 'offsetHeight', { value: 300 });
    Object.defineProperty(img, 'naturalWidth', { value: 1600 });
    const slide = img.closest<HTMLElement>('.lg-item')!;
    Object.defineProperty(slide, 'offsetWidth', { value: 400 });
    Object.defineProperty(slide, 'offsetHeight', { value: 300 });
    return img;
}
const dblclick = (img: HTMLElement, x = 50, y = 50): void => {
    img.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y }),
    );
};

function runtimeOf(fixture: ComponentFixture<Wave1Host>): LgGalleryRuntime {
    return fixture.debugElement
        .query((el) => el.name === 'lg-gallery')!
        .injector.get(LgGalleryRuntime);
}

async function openAndLoad(
    fixture: ComponentFixture<Wave1Host>,
    index = 0,
): Promise<void> {
    fixture.componentInstance.gallery().openGallery(index);
    await flush(fixture);
    await advance(fixture, 450);
    const img = document.querySelector<HTMLImageElement>(
        `img.lg-image[data-index="${index}"]`,
    );
    img?.dispatchEvent(new Event('load'));
    await flush(fixture);
}

describe('wave-1 features', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
    });

    it('does not animate the thumbnail strip while the gallery opens', async () => {
        // Opening from the end of the strip would otherwise slide it
        // across while the image is still flying in.
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        fixture.componentInstance.gallery().openGallery(0);
        await flush(fixture);
        await advance(fixture, 50);
        const track = query('.lg-thumb')!;
        expect(track.style.transitionDuration).toBe('0ms');

        await advance(fixture, 600);
        await flush(fixture);
        // The strip travels on the navigation spring derived from
        // `speed`: within 1% at 400 ms, at rest at the curve's end.
        const travel = getSpringTransition(getNavSpring(400));
        expect(travel.duration).toBeGreaterThan(400);
        expect(track.style.transitionDuration).toBe(`${travel.duration}ms`);
        expect(track.style.transitionTimingFunction).toBe(travel.easing);
    });

    it('composes all three without ordering bugs and sets outer classes', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);

        const outer = query('.lg-outer')!;
        expect(outer.classList.contains('lg-has-thumb')).toBe(true);
        expect(outer.classList.contains('lg-animate-thumb')).toBe(true);
        expect(outer.classList.contains('lg-use-transition-for-zoom')).toBe(
            true,
        );
        expect(query('.lg-thumb-outer')).not.toBeNull();
        expect(query('[aria-label="View actual size"]')).not.toBeNull();
    });

    it('thumbnail: static mode wraps instead of clipping (animateThumb: false)', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.features = [
            withThumbnail({ animateThumb: false }),
        ];
        await flush(fixture);
        await openAndLoad(fixture);

        // 2.x parity: no fixed width/transform on the track — the items
        // wrap into rows, so every thumbnail stays reachable without the
        // drag machinery (which static mode disables).
        expect(query('.lg-thumb')!.getAttribute('style')).toBeNull();
        // The test DOM has no touchAction in its style declaration —
        // assert on the attribute instead.
        expect(
            query('.lg-thumb-outer')!.getAttribute('style') ?? '',
        ).not.toContain('touch-action');
        expect(query('.lg-outer')!.classList.contains('lg-animate-thumb')).toBe(
            false,
        );
    });

    it('thumbnail: sizes the thumbnails smaller on a mobile device through the default mobile settings', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.isMobile.set(() => true);
        await flush(fixture);
        await openAndLoad(fixture);
        const thumb = query('.lg-thumb-item')!;
        expect(thumb.style.width).toBe('60px');
        expect(thumb.style.height).toBe('48px');
    });

    it('thumbnail: renders every item, tracks the active index, navigates on click', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);

        const thumbs = queryAll('.lg-thumb-item');
        expect(thumbs.length).toBe(3);
        expect(thumbs[0]!.classList.contains('active')).toBe(true);
        // The video item derives its thumb from img.youtube.com (2.x).
        expect(thumbs[2]!.querySelector('img')!.getAttribute('src')).toContain(
            'img.youtube.com/vi/abc123xyz90',
        );
        // Strip images are lazy so a closed gallery fetches none of them.
        for (const thumb of thumbs) {
            const img = thumb.querySelector('img')!;
            expect(img.getAttribute('loading')).toBe('lazy');
            expect(img.getAttribute('decoding')).toBe('async');
        }

        thumbs[1]!.click();
        await flush(fixture);
        await advance(fixture, 500);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');
        expect(
            queryAll('.lg-thumb-item')[1]!.classList.contains('active'),
        ).toBe(true);
    });

    it('zoom: the actual-size button follows the zoom state and carries both zoom icons', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        const actual = query('[aria-label="View actual size"]')!;
        // Vanilla parity: the zoom-in class until the slide is zoomed,
        // both zoom icons inside so the class can pick the one that shows.
        expect(actual.classList.contains('lg-zoom-in')).toBe(true);
        expect(actual.classList.contains('lg-actual-size')).toBe(false);
        expect(actual.querySelector('.lg-ci-zoom-in')).not.toBeNull();
        expect(actual.querySelector('.lg-ci-zoom-out')).not.toBeNull();

        actual.click();
        await flush(fixture);
        expect(actual.classList.contains('lg-zoom-out')).toBe(true);
        expect(actual.classList.contains('lg-zoom-in')).toBe(false);

        actual.click();
        await flush(fixture);
        expect(actual.classList.contains('lg-zoom-in')).toBe(true);
    });

    it('zoom: strips the zoom transform instantly when the gallery closes', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        query('[aria-label="View actual size"]')!.click();
        await flush(fixture);
        vi.advanceTimersByTime(2000);
        const pan = query('.lg-zoom-pan')!;
        const scaleEl = query('.lg-zoom-scale')!;
        expect(scaleEl.style.transform).not.toBe('scale3d(1, 1, 1)');
        expect(query('.lg-outer')!.classList.contains('lg-zoomed')).toBe(true);

        // Vanilla parity: the close flight shrinks the slide item, so the
        // zoom wrappers must be at identity in its first frame.
        (query('.lg-close') as HTMLButtonElement).click();
        await flush(fixture);
        expect(scaleEl.style.transform).toBe('scale3d(1, 1, 1)');
        expect(pan.style.transform).toBe('translate3d(0px, 0px, 0)');
        expect(query('.lg-outer')!.classList.contains('lg-zoomed')).toBe(false);
    });

    it('zoom: keeps fixed classes on zoom in/out and follows actualSizeIcons on actual size', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.features = [
            withZoom({
                showZoomInOutIcons: true,
                actualSizeIcons: {
                    zoomIn: 'lg-actual-size',
                    zoomOut: 'lg-zoom-out',
                },
            }),
        ];
        await flush(fixture);
        await openAndLoad(fixture);
        // actualSizeIcons never reaches the dedicated zoom buttons.
        expect(
            query('[aria-label="Zoom in"]')!.classList.contains('lg-zoom-in'),
        ).toBe(true);
        expect(
            query('[aria-label="Zoom out"]')!.classList.contains('lg-zoom-out'),
        ).toBe(true);
        const actual = query('[aria-label="View actual size"]')!;
        expect(actual.classList.contains('lg-actual-size')).toBe(true);

        actual.click();
        await flush(fixture);
        expect(actual.classList.contains('lg-zoom-out')).toBe(true);
        expect(actual.classList.contains('lg-actual-size')).toBe(false);

        actual.click();
        await flush(fixture);
        expect(actual.classList.contains('lg-actual-size')).toBe(true);
    });

    it('thumbnail: treats a press below the swipe threshold as a click, not a glide', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.features = [
            withThumbnail({ scrubThumbnails: true }),
        ];
        await flush(fixture);
        await openAndLoad(fixture);
        const track = query('.lg-thumb')!;
        const outer = query('.lg-outer')!;
        const thumb = queryAll('.lg-thumb-item')[1]!;
        // A click with a 3px wobble: below the swipe threshold no scrub
        // session starts and the gallery does not move...
        firePointer(thumb, 'pointerdown', { x: 600, y: 0 });
        await flush(fixture);
        firePointer(window, 'pointermove', { x: 597, y: 0 });
        await flush(fixture);
        expect(outer.classList.contains('lg-thumb-scrubbing')).toBe(false);
        expect(
            query('.lg-thumb-item.active')!.getAttribute('data-lg-item-id'),
        ).toBe('0');
        firePointer(window, 'pointerup', { x: 597, y: 0 });
        await flush(fixture);
        // ...and the release runs no glide: the strip snaps back.
        expect(outer.classList.contains('lg-thumb-scrubbing')).toBe(false);
        await advance(fixture, 48);
        expect(track.style.transform).toBe('translate3d(-49px, 0px, 0px)');

        // The click then navigates and the strip centers on the slide
        // (105px unit × 1 - 1 + 50 for the 0-width jsdom strip).
        thumb.click();
        // The index commits at the flight's midpoint, a few frames in.
        await advance(fixture, 150);
        expect(
            query('.lg-thumb-item.active')!.getAttribute('data-lg-item-id'),
        ).toBe('1');
        expect(track.style.transform).toBe('translate3d(-154px, 0px, 0px)');
    });

    it('zoom: actual-size toggles committed scale, claims the seam, resets on navigation', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        const runtime = runtimeOf(fixture);

        (query('[aria-label="View actual size"]') as HTMLButtonElement).click();
        await flush(fixture);

        const scaleEl = query(
            '.lg-item.lg-current .lg-zoom-scale',
        ) as HTMLElement;
        // The landing state shows at once; the spring lands later.
        expect(query('.lg-outer')!.classList.contains('lg-zoomed')).toBe(true);
        // Core swipe stands down while zoomed.
        expect(runtime.gestureSeam.lockOwner).toBe('zoomSwipe');
        vi.advanceTimersByTime(2000);
        // jsdom has no image metrics -> actual-size falls back to scale 2.
        expect(scaleEl.style.transform).toBe('scale3d(2, 2, 1)');

        // Toggling back returns to identity and releases the lock.
        (query('[aria-label="View actual size"]') as HTMLButtonElement).click();
        await flush(fixture);
        expect(runtime.gestureSeam.lockOwner).toBeNull();
        expect(query('.lg-outer')!.classList.contains('lg-zoomed')).toBe(false);

        // Zoom again, then navigate: the wrapper resets (2.x parity).
        (query('[aria-label="View actual size"]') as HTMLButtonElement).click();
        await flush(fixture);
        expect(runtime.gestureSeam.lockOwner).toBe('zoomSwipe');
        fixture.componentInstance.gallery().nextSlide();
        await flush(fixture);
        await advance(fixture, 500);
        expect(runtime.gestureSeam.lockOwner).toBeNull();
        expect(query('.lg-outer')!.classList.contains('lg-zoomed')).toBe(false);
    });

    it('zoom: does not leak a tap into a phantom pinch (pointer ledger)', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        // Pointer interactions arm `enableZoomAfter` ms after the load.
        await advance(fixture, 350);
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;
        const scaleEl = query('.lg-item.lg-current .lg-zoom-scale')!;

        // A plain tap on the (unzoomed) slide: down + up, no gesture.
        firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 11 });
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 11 });

        // Next single finger must NOT read as a second pinch pointer.
        firePointer(panEl, 'pointerdown', { x: 200, y: 100, pointerId: 12 });
        firePointer(window, 'pointermove', { x: 260, y: 160, pointerId: 12 });
        vi.advanceTimersByTime(16);
        // A leaked tap pointer would misroute this into a pinch and
        // scale the slide; the rendered rest transform must not change.
        expect(scaleEl.style.transform).toBe('scale3d(1, 1, 1)');
        firePointer(window, 'pointerup', { x: 260, y: 160, pointerId: 12 });
    });

    it('zoom: pans (not pinches) after a double-tap zoom', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        await advance(fixture, 350);
        const img = query('img.lg-image[data-index="0"]')!;
        const scaleEl = query('.lg-item.lg-current .lg-zoom-scale')!;

        // Touch double-tap on the image zooms in (fallback scale 2).
        firePointer(img, 'pointerdown', { x: 50, y: 50, pointerId: 21 });
        firePointer(window, 'pointerup', { x: 50, y: 50, pointerId: 21 });
        vi.advanceTimersByTime(100);
        firePointer(img, 'pointerdown', { x: 50, y: 50, pointerId: 22 });
        firePointer(window, 'pointerup', { x: 50, y: 50, pointerId: 22 });
        vi.advanceTimersByTime(2000);
        expect(scaleEl.style.transform).toBe('scale3d(2, 2, 1)');

        // The next single finger pans — a leaked tap pointer would
        // misroute this into a pinch and change the scale.
        firePointer(img, 'pointerdown', { x: 60, y: 60, pointerId: 23 });
        firePointer(window, 'pointermove', { x: 120, y: 120, pointerId: 23 });
        vi.advanceTimersByTime(16);
        expect(scaleEl.style.transform).toBe('scale3d(2, 2, 1)');
        firePointer(window, 'pointerup', { x: 120, y: 120, pointerId: 23 });
        vi.advanceTimersByTime(2000);
    });

    it('zoom: pans instead of toggling when a tap is followed by a pan', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        await advance(fixture, 350);
        const img = query('img.lg-image[data-index="0"]')!;
        const scaleEl = query('.lg-item.lg-current .lg-zoom-scale')!;
        // The toggle waits for the second tap's lift: the finger may
        // still pan.
        firePointer(img, 'pointerdown', { x: 50, y: 50, pointerId: 31 });
        firePointer(window, 'pointerup', { x: 50, y: 50, pointerId: 31 });
        vi.advanceTimersByTime(100);
        firePointer(img, 'pointerdown', { x: 50, y: 50, pointerId: 32 });
        expect(scaleEl.style.transform).toBe('scale3d(1, 1, 1)');
        firePointer(window, 'pointerup', { x: 50, y: 50, pointerId: 32 });
        vi.advanceTimersByTime(2000);
        expect(scaleEl.style.transform).toBe('scale3d(2, 2, 1)');

        // A tap (one that stops a glide, say), then a finger landing on
        // the same spot 120 ms later that pans: a pan, not a double tap.
        firePointer(img, 'pointerdown', { x: 60, y: 60, pointerId: 33 });
        firePointer(window, 'pointerup', { x: 60, y: 60, pointerId: 33 });
        vi.advanceTimersByTime(120);
        firePointer(img, 'pointerdown', { x: 60, y: 60, pointerId: 34 });
        firePointer(window, 'pointermove', { x: 120, y: 60, pointerId: 34 });
        firePointer(window, 'pointerup', { x: 120, y: 60, pointerId: 34 });
        vi.advanceTimersByTime(2000);
        expect(scaleEl.style.transform).toBe('scale3d(2, 2, 1)');

        // A finger that panned, then a tap 120 ms after it lifts: the
        // pan was no tap. Nor is a tap 100 px away from the last one.
        firePointer(img, 'pointerdown', { x: 60, y: 60, pointerId: 35 });
        firePointer(window, 'pointermove', { x: 100, y: 60, pointerId: 35 });
        firePointer(window, 'pointerup', { x: 100, y: 60, pointerId: 35 });
        vi.advanceTimersByTime(120);
        firePointer(img, 'pointerdown', { x: 100, y: 60, pointerId: 36 });
        firePointer(window, 'pointerup', { x: 100, y: 60, pointerId: 36 });
        vi.advanceTimersByTime(120);
        firePointer(img, 'pointerdown', { x: 200, y: 60, pointerId: 37 });
        firePointer(window, 'pointerup', { x: 200, y: 60, pointerId: 37 });
        vi.advanceTimersByTime(2000);
        expect(scaleEl.style.transform).toBe('scale3d(2, 2, 1)');
    });

    it('zoom: snaps a pinch release into [1, actual size] despite infiniteZoom', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        // pinchToClose off: the under-fit part of this test exercises the
        // disarmed spring-back (armed default would close the gallery).
        fixture.componentInstance.pinchToClose.set(false);
        await flush(fixture);
        await openAndLoad(fixture);
        await advance(fixture, 350);
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;
        const scaleEl = query('.lg-item.lg-current .lg-zoom-scale')!;

        // Pinch far beyond the actual-size scale (jsdom fallback max: 2),
        // the pinch locked at a spread of 110 first.
        firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 41 });
        firePointer(panEl, 'pointerdown', { x: 200, y: 100, pointerId: 42 });
        firePointer(window, 'pointermove', { x: 210, y: 100, pointerId: 42 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointermove', { x: 500, y: 100, pointerId: 42 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 41 });
        // 2.x pinch touchend rule: release lands on actual size even with
        // the infiniteZoom default (the spring settles it).
        vi.advanceTimersByTime(2000);
        expect(scaleEl.style.transform).toBe('scale3d(2, 2, 1)');
        firePointer(window, 'pointerup', { x: 500, y: 100, pointerId: 42 });

        // Reset to the unzoomed state, then pinch inwards below fit and
        // release: back to scale 1. Starting from scale 1 guards the
        // commit-equals-previous-state path (the styles must still land).
        query('img.lg-image[data-index="0"]')!.dispatchEvent(
            new MouseEvent('dblclick', { bubbles: true }),
        );
        vi.advanceTimersByTime(2000);
        firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 43 });
        firePointer(panEl, 'pointerdown', { x: 300, y: 100, pointerId: 44 });
        firePointer(window, 'pointermove', { x: 290, y: 100, pointerId: 44 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointermove', { x: 140, y: 100, pointerId: 44 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 43 });
        vi.advanceTimersByTime(2000);
        expect(scaleEl.style.transform).toBe('scale3d(1, 1, 1)');
        firePointer(window, 'pointerup', { x: 140, y: 100, pointerId: 44 });
    });

    it('supports the optimizer recipe contract (docs/recipes)', async () => {
        // The NgOptimizedImage recipe shape: a custom slideRenderer
        // component that manages its own srcset, injects the plugin
        // context for completion, and keeps the lg-image class (the
        // zoom target contract).
        @Component({
            template: `
                <picture class="lg-img-wrap">
                    <img
                        class="lg-object lg-image optimizer-img"
                        [attr.data-index]="index()"
                        [attr.src]="item().src ?? null"
                        sizes="100vw"
                        [alt]="item().alt ?? ''"
                        (load)="markLoaded()"
                    />
                </picture>
            `,
        })
        class OptimizerSlideComponent {
            readonly item = input.required<LgGalleryItem>();
            readonly index = input.required<number>();
            private readonly ctx = inject(LG_PLUGIN_CONTEXT);
            markLoaded(): void {
                this.ctx.actions.dispatch({
                    type: 'SLIDE_LOADED',
                    index: this.index(),
                });
            }
        }
        const recipe: LgFeature = {
            name: 'optimizerRecipe',
            slideRenderer: {
                component: OptimizerSlideComponent,
                canRender: (item) => item.src === 'a.jpg',
            },
        };
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.features = [recipe, withZoom(), withVideo()];
        await flush(fixture);
        // Open WITHOUT the helper's load dispatch — completion timing
        // is what this test asserts.
        fixture.componentInstance.gallery().openGallery(0);
        await flush(fixture);
        await advance(fixture, 450);

        // The custom renderer replaced the built-in image slide, and
        // the zoom wrapper chain still wraps it.
        const img =
            document.querySelector<HTMLImageElement>('img.optimizer-img')!;
        expect(img).not.toBeNull();
        expect(
            document
                .querySelector('.lg-item.lg-current .lg-zoom-scale')!
                .contains(img),
        ).toBe(true);

        // Completion flows through the public dispatch.
        expect(query('.lg-item.lg-current.lg-complete')).toBeNull();
        img.dispatchEvent(new Event('load'));
        await flush(fixture);
        expect(query('.lg-item.lg-current.lg-complete')).not.toBeNull();

        // Double-click zoom works on the custom slide.
        await advance(fixture, 350);
        img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await flush(fixture);
        vi.advanceTimersByTime(2000);
        expect(
            query('.lg-item.lg-current .lg-zoom-scale')!.style.transform,
        ).toBe('scale3d(2, 2, 1)');
        expect(query('.lg-outer.lg-zoomed')).not.toBeNull();
    });

    it('zoom: a tap that kills a release glide re-settles the scale', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.pinchToClose.set(false);
        fixture.componentInstance.features = [
            withThumbnail(),
            withZoom({ infiniteZoom: false }),
            withVideo(),
        ];
        await flush(fixture);
        await openAndLoad(fixture);
        await advance(fixture, 350);
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;
        const scaleEl = query('.lg-item.lg-current .lg-zoom-scale')!;

        // Pinch far beyond the cap (jsdom fallback max: 2) and release —
        // the spring starts gliding the scale back down to the cap.
        firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 81 });
        firePointer(panEl, 'pointerdown', { x: 200, y: 100, pointerId: 82 });
        firePointer(window, 'pointermove', { x: 210, y: 100, pointerId: 82 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointermove', { x: 500, y: 100, pointerId: 82 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 81 });
        firePointer(window, 'pointerup', { x: 500, y: 100, pointerId: 82 });

        // A few frames in: mid-glide, still above the cap.
        vi.advanceTimersByTime(48);
        const midGlide = parseFloat(
            /scale3d\(([\d.]+)/.exec(scaleEl.style.transform)![1]!,
        );
        expect(midGlide).toBeGreaterThan(2);

        // Tap: pointerdown grabs the glide (kills the spring); the
        // no-move release must settle the scale back into [1, cap] —
        // pre-fix it committed the stranded mid-glide value.
        firePointer(panEl, 'pointerdown', { x: 150, y: 100, pointerId: 83 });
        firePointer(window, 'pointerup', { x: 150, y: 100, pointerId: 83 });
        vi.advanceTimersByTime(2000);
        expect(scaleEl.style.transform).toBe('scale3d(2, 2, 1)');
    });

    it('zoom: pans with the pinch midpoint (fused zoom-and-pan)', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.pinchToClose.set(false);
        await flush(fixture);
        await openAndLoad(fixture);
        await advance(fixture, 350);
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;

        // Two fingers 100 apart, the pinch locked at a spread of 200
        // (re-based there: scale 1, the midpoint at 200). Then move
        // BOTH +60px right, spread unchanged: scale stays 1, the image
        // follows the midpoint 1:1.
        firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 61 });
        firePointer(panEl, 'pointerdown', { x: 200, y: 100, pointerId: 62 });
        firePointer(window, 'pointermove', { x: 300, y: 100, pointerId: 62 });
        vi.advanceTimersByTime(16);
        expect(panEl.style.transform).toBe('translate3d(0px, 0px, 0)');
        firePointer(window, 'pointermove', { x: 160, y: 100, pointerId: 61 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointermove', { x: 360, y: 100, pointerId: 62 });
        vi.advanceTimersByTime(16);
        expect(
            query('.lg-item.lg-current .lg-zoom-scale')!.style.transform,
        ).toBe('scale3d(1, 1, 1)');
        expect(panEl.style.transform).toBe('translate3d(60px, 0px, 0)');

        // Release: same-tick samples read zero velocity (windowed guard),
        // and scale 1 clamps the pan back to center on the spring.
        firePointer(window, 'pointerup', { x: 160, y: 100, pointerId: 61 });
        vi.advanceTimersByTime(2000);
        expect(panEl.style.transform).toBe('translate3d(0px, 0px, 0)');
        firePointer(window, 'pointerup', { x: 360, y: 100, pointerId: 62 });
    });

    it('zoom: re-baselines the pinch when a pair finger lifts under a third', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.pinchToClose.set(false);
        await flush(fixture);
        await openAndLoad(fixture);
        await advance(fixture, 350);
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;

        // Pinch 61+62 locked at a spread of 200 (midpoint 200): spread
        // 200 → 320 (scale 1.6), midpoint 200 → 260.
        // pan = startMid·(1−1.6) + travel = (−120, −60) + (60, 0).
        firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 61 });
        firePointer(panEl, 'pointerdown', { x: 200, y: 100, pointerId: 62 });
        firePointer(window, 'pointermove', { x: 300, y: 100, pointerId: 62 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointermove', { x: 420, y: 100, pointerId: 62 });
        vi.advanceTimersByTime(16);
        expect(panEl.style.transform).toBe('translate3d(-60px, -60px, 0)');

        // Third finger rests, then pair finger 61 lifts: re-baseline,
        // no midpoint leap.
        firePointer(panEl, 'pointerdown', { x: 560, y: 100, pointerId: 63 });
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 61 });
        expect(panEl.style.transform).toBe('translate3d(-60px, -60px, 0)');

        // Both remaining fingers +10px, spread unchanged: pan 1:1.
        firePointer(window, 'pointermove', { x: 430, y: 100, pointerId: 62 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointermove', { x: 570, y: 100, pointerId: 63 });
        vi.advanceTimersByTime(16);
        expect(panEl.style.transform).toBe('translate3d(-50px, -60px, 0)');

        firePointer(window, 'pointerup', { x: 430, y: 100, pointerId: 62 });
        firePointer(window, 'pointerup', { x: 570, y: 100, pointerId: 63 });
        vi.advanceTimersByTime(2000);
    });

    it('zoom: closes on a pinch released below fit (default pinchToClose)', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        await advance(fixture, 350);
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;

        // Squeeze from fit: the pinch locked at a spread of 190, then
        // to 40 (scale 0.21), release.
        firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 51 });
        firePointer(panEl, 'pointerdown', { x: 300, y: 100, pointerId: 52 });
        firePointer(window, 'pointermove', { x: 290, y: 100, pointerId: 52 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointermove', { x: 140, y: 100, pointerId: 52 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 51 });
        await flush(fixture);
        await advance(fixture, 1000);
        expect(query('.lg-container.lg-show')).toBeNull();
        firePointer(window, 'pointerup', { x: 140, y: 100, pointerId: 52 });
    });

    it('zoom: applies a pinch once per frame from both fingers, never from a half-updated pair', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.pinchToClose.set(false);
        await flush(fixture);
        await openAndLoad(fixture);
        stubGeometry();
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;
        firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 71 });
        firePointer(panEl, 'pointerdown', { x: 200, y: 100, pointerId: 72 });
        firePointer(window, 'pointermove', { x: 210, y: 100, pointerId: 72 });
        vi.advanceTimersByTime(16);
        // Both fingers move apart by 20 px in one frame, 8 ms apart, the
        // midpoint still. Each finger's pointermove arrives on its own:
        // a frame computed per event would shift the midpoint 10 px
        // between them, pan the image by it and read it as momentum.
        firePointer(window, 'pointermove', { x: 80, y: 100, pointerId: 71 });
        expect(panOf()).toEqual({ x: 0, y: 0 });
        vi.advanceTimersByTime(8);
        firePointer(window, 'pointermove', { x: 230, y: 100, pointerId: 72 });
        expect(panOf()).toEqual({ x: 0, y: 0 });
        vi.advanceTimersByTime(16);
        // One frame: the spread 150 over the locked 110, the focal point
        // (the midpoint, 155 right and 100 below the stage centre) held.
        const ratio = 150 / 110;
        expect(scaleOf()).toBeCloseTo(ratio, 6);
        expect(panOf().x).toBeCloseTo(155 * (1 - ratio), 6);
        expect(panOf().y).toBeCloseTo(100 * (1 - ratio), 6);
        // The release carries no momentum from the zigzag: the image
        // settles where the fingers left it (inside the bounds).
        firePointer(window, 'pointerup', { x: 80, y: 100, pointerId: 71 });
        firePointer(window, 'pointerup', { x: 230, y: 100, pointerId: 72 });
        vi.advanceTimersByTime(2000);
        expect(scaleOf()).toBeCloseTo(ratio, 6);
        expect(panOf().x).toBeCloseTo(155 * (1 - ratio), 6);
        expect(panOf().y).toBeCloseTo(100 * (1 - ratio), 6);
    });

    it('zoom: meets the edge wall live while pinching past the stage bounds', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.pinchToClose.set(false);
        await flush(fixture);
        await openAndLoad(fixture);
        stubGeometry();
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;
        // Lock at a 110 spread about a midpoint 400 px below the stage
        // centre, then out to 200: the focal projection would put the
        // image 327 px up, past the 123 px bound at that scale.
        firePointer(panEl, 'pointerdown', { x: 100, y: 400, pointerId: 71 });
        firePointer(panEl, 'pointerdown', { x: 200, y: 400, pointerId: 72 });
        firePointer(window, 'pointermove', { x: 210, y: 400, pointerId: 72 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointermove', { x: 300, y: 400, pointerId: 72 });
        vi.advanceTimersByTime(16);
        const ratio = 200 / 110;
        expect(scaleOf()).toBeCloseTo(ratio, 6);
        const bound = (300 * ratio - 300) / 2;
        const free = 400 * (1 - ratio);
        // Live: past the bound the pan meets the edge wall, short of
        // the free projection and short of the bound.
        expect(panOf().y).toBeGreaterThan(free + 1);
        expect(panOf().y).toBeLessThan(-bound - 1);
        // The focal projection plus the midpoint's 45 px travel (one finger moved).
        expect(panOf().x).toBeCloseTo(155 * (1 - ratio) + 45, 4);
        // Held still before the lift (no momentum): the release settles
        // the rest, onto the bound.
        vi.advanceTimersByTime(200);
        firePointer(window, 'pointerup', { x: 100, y: 400, pointerId: 71 });
        firePointer(window, 'pointerup', { x: 300, y: 400, pointerId: 72 });
        vi.advanceTimersByTime(2000);
        expect(panOf().y).toBeCloseTo(-bound, 4);
        // The focal projection plus the midpoint's 45 px travel (one finger moved).
        expect(panOf().x).toBeCloseTo(155 * (1 - ratio) + 45, 4);
    });

    it('zoom: a pinch locks past the slop and leaves the start scale continuously', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.pinchToClose.set(false);
        await flush(fixture);
        await openAndLoad(fixture);
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;
        const scaleEl = query('.lg-item.lg-current .lg-zoom-scale')!;

        firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 41 });
        firePointer(panEl, 'pointerdown', { x: 200, y: 100, pointerId: 42 });
        // 4 px of spread: nothing.
        firePointer(window, 'pointermove', { x: 204, y: 100, pointerId: 42 });
        vi.advanceTimersByTime(16);
        expect(scaleEl.style.transform).toBe('scale3d(1, 1, 1)');
        // 10 px: the pinch locks at the scale shown, re-based to this
        // spread; 11 px more read as 1.1, not 1.21.
        firePointer(window, 'pointermove', { x: 210, y: 100, pointerId: 42 });
        vi.advanceTimersByTime(16);
        expect(scaleEl.style.transform).toBe('scale3d(1, 1, 1)');
        firePointer(window, 'pointermove', { x: 221, y: 100, pointerId: 42 });
        vi.advanceTimersByTime(16);
        expect(scaleOf()).toBeCloseTo(1.1, 6);
        // No CSS transition takes part, live or at rest.
        expect(panEl.style.transition).toBe('');
        expect(scaleEl.style.transition).toBe('');
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 41 });
        firePointer(window, 'pointerup', { x: 221, y: 100, pointerId: 42 });
        vi.advanceTimersByTime(2000);
        expect(scaleEl.style.transition).toBe('');
    });

    it('zoom: projects a zoomed-pan release with 2.x momentum, clamped to bounds', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        // Pointer interactions arm `enableZoomAfter` ms after the load.
        await advance(fixture, 350);

        // jsdom has no layout: stub the metrics the pan bounds derive
        // from. Image fitted at 400x300, natural 1600 → actual-size scale
        // 4; at that scale the pan bounds are ±600 x, ±450 y.
        const img = query('img.lg-image[data-index="0"]')!;
        Object.defineProperty(img, 'offsetWidth', { value: 400 });
        Object.defineProperty(img, 'offsetHeight', { value: 300 });
        Object.defineProperty(img, 'naturalWidth', { value: 1600 });
        const slide = img.closest<HTMLElement>('.lg-item')!;
        Object.defineProperty(slide, 'offsetWidth', { value: 400 });
        Object.defineProperty(slide, 'offsetHeight', { value: 300 });

        (query('[aria-label="View actual size"]') as HTMLButtonElement).click();
        await flush(fixture);
        vi.advanceTimersByTime(2000);
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;
        expect(
            query('.lg-item.lg-current .lg-zoom-scale')!.style.transform,
        ).toBe('scale3d(4, 4, 1)');

        const panX = (): number =>
            parseFloat(
                panEl.style.transform.match(/translate3d\((-?[\d.]+)px/)![1]!,
            );

        // 100px drag over 100ms (1 px/ms release), 85 once the slop is
        // taken: the spring glides the pan to current + project(v) =
        // -85 - 199 = -284, inside bounds.
        firePointer(panEl, 'pointerdown', { x: 300, y: 100, pointerId: 61 });
        vi.advanceTimersByTime(100);
        firePointer(window, 'pointermove', { x: 200, y: 100, pointerId: 61 });
        firePointer(window, 'pointerup', { x: 200, y: 100, pointerId: 61 });
        vi.advanceTimersByTime(2000);
        expect(panX()).toBeCloseTo(-284, 0);

        // A flick (100px in 20ms, 5 px/ms): projection -369 - 995 clamps
        // into the -600 bound; the spring bounces softly against it.
        firePointer(panEl, 'pointerdown', { x: 300, y: 100, pointerId: 62 });
        vi.advanceTimersByTime(20);
        firePointer(window, 'pointermove', { x: 200, y: 100, pointerId: 62 });
        firePointer(window, 'pointerup', { x: 200, y: 100, pointerId: 62 });
        vi.advanceTimersByTime(3000);
        expect(panX()).toBeCloseTo(-600, 0);
    });

    it('zoom: springs from the double click, anchored at the click, and lands at actual size', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        const img = stubGeometry();
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;
        const scaleEl = query('.lg-item.lg-current .lg-zoom-scale')!;
        dblclick(img);
        expect(scaleEl.style.transform).toBe('scale3d(1, 1, 1)');
        expect(panEl.style.transform).toBe('translate3d(0px, 0px, 0)');
        await flush(fixture);
        expect(query('.lg-outer')!.classList.contains('lg-zoomed')).toBe(true);
        vi.advanceTimersByTime(100);
        expect(scaleOf()).toBeGreaterThan(1.1);
        expect(scaleOf()).toBeLessThan(3.9);
        // The pan heads for the click: the tapped point stays put.
        expect(panOf().x).toBeLessThan(-5);
        expect(panOf().x).toBeGreaterThan(-150);
        vi.advanceTimersByTime(2000);
        expect(scaleEl.style.transform).toBe('scale3d(4, 4, 1)');
        expect(panEl.style.transform).toBe('translate3d(-150px, -150px, 0)');
        expect(panEl.style.transition).toBe('');
        expect(scaleEl.style.transition).toBe('');

        // A second double click 120 ms into the next toggle continues
        // from the running pose: the landing state flips at once, the
        // scale goes on with the velocity it had, then turns. A change
        // detection pass mid-flight leaves the spring's frame alone (the
        // bindings write only when the committed slice changes).
        dblclick(img);
        vi.advanceTimersByTime(120);
        await flush(fixture);
        const running = scaleOf();
        expect(running).toBeLessThan(4);
        expect(running).toBeGreaterThan(1);
        dblclick(img);
        await flush(fixture);
        expect(query('.lg-outer')!.classList.contains('lg-zoomed')).toBe(true);
        expect(scaleOf()).toBeCloseTo(running, 2);
        vi.advanceTimersByTime(16);
        expect(scaleOf()).toBeLessThan(running);
        vi.advanceTimersByTime(2000);
        expect(scaleEl.style.transform).toBe('scale3d(4, 4, 1)');
    });

    it('zoom: steps from the toolbar buttons on springs, a zoom-out mid-flight continuing', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.features = [
            withZoom({ showZoomInOutIcons: true, scale: 0.5 }),
        ];
        await flush(fixture);
        await openAndLoad(fixture);
        stubGeometry();
        const scaleEl = query('.lg-item.lg-current .lg-zoom-scale')!;
        query('[aria-label="Zoom in"]')!.click();
        expect(scaleEl.style.transform).toBe('scale3d(1, 1, 1)');
        vi.advanceTimersByTime(100);
        expect(scaleOf()).toBeGreaterThan(1.05);
        expect(scaleOf()).toBeLessThan(1.5);
        vi.advanceTimersByTime(2000);
        expect(scaleEl.style.transform).toBe('scale3d(1.5, 1.5, 1)');

        query('[aria-label="Zoom in"]')!.click();
        vi.advanceTimersByTime(100);
        query('[aria-label="Zoom out"]')!.click();
        const caught = scaleOf();
        expect(caught).toBeGreaterThan(1.5);
        expect(caught).toBeLessThan(2);
        vi.advanceTimersByTime(16);
        expect(scaleOf()).toBeGreaterThan(caught);
        vi.advanceTimersByTime(2000);
        expect(scaleOf()).toBeCloseTo(caught - 0.5, 6);
    });

    it('zoom: a touch holds a toggle where it is and a tap lets it finish', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        const img = stubGeometry();
        firePointer(img, 'pointerdown', { x: 50, y: 50, pointerId: 21 });
        firePointer(window, 'pointerup', { x: 50, y: 50, pointerId: 21 });
        vi.advanceTimersByTime(100);
        firePointer(img, 'pointerdown', { x: 50, y: 50, pointerId: 22 });
        firePointer(window, 'pointerup', { x: 50, y: 50, pointerId: 22 });
        vi.advanceTimersByTime(100);
        const running = scaleOf();
        expect(running).toBeGreaterThan(1);
        expect(running).toBeLessThan(4);
        vi.advanceTimersByTime(400);
        firePointer(img, 'pointerdown', { x: 60, y: 60, pointerId: 23 });
        const held = scaleOf();
        vi.advanceTimersByTime(100);
        expect(scaleOf()).toBe(held);
        await flush(fixture);
        expect(query('.lg-outer')!.classList.contains('lg-zoomed')).toBe(true);
        firePointer(window, 'pointerup', { x: 60, y: 60, pointerId: 23 });
        vi.advanceTimersByTime(100);
        expect(scaleOf()).toBeGreaterThan(held);
        vi.advanceTimersByTime(2000);
        expect(scaleOf()).toBe(4);
        expect(panOf()).toEqual({ x: -150, y: -150 });
    });

    it('zoom: a drag past the slop keeps the catch and pans from where the photo is', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        const img = stubGeometry();
        dblclick(img);
        vi.advanceTimersByTime(120);
        firePointer(img, 'pointerdown', { x: 300, y: 100, pointerId: 31 });
        const held = scaleOf();
        const heldPan = panOf();
        firePointer(window, 'pointermove', { x: 310, y: 100, pointerId: 31 });
        expect(panOf()).toEqual(heldPan);
        firePointer(window, 'pointermove', { x: 330, y: 100, pointerId: 31 });
        expect(panOf().x).toBeCloseTo(heldPan.x + 15, 6);
        firePointer(window, 'pointermove', { x: 350, y: 100, pointerId: 31 });
        expect(panOf().x).toBeCloseTo(heldPan.x + 35, 6);
        // The finger had the toggle's pan; the release finishes its
        // scale to the toggle's target (4), the pan carried along (the
        // image point under the stage centre kept) and clamped there.
        firePointer(window, 'pointerup', { x: 350, y: 100, pointerId: 31 });
        vi.advanceTimersByTime(2000);
        expect(scaleOf()).toBeCloseTo(4, 6);
        const ratio = 4 / held;
        expect(panOf().x).toBeCloseTo(
            Math.max(-600, Math.min(600, (heldPan.x + 35) * ratio)),
            4,
        );
        expect(panOf().y).toBeCloseTo(
            Math.max(-450, Math.min(450, heldPan.y * ratio)),
            4,
        );
    });

    it('zoom: lets two fingers that never pinch finish a caught toggle', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.pinchToClose.set(false);
        await flush(fixture);
        await openAndLoad(fixture);
        const img = stubGeometry();
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;
        dblclick(img);
        vi.advanceTimersByTime(120);
        const held = scaleOf();
        expect(held).toBeGreaterThan(1);
        expect(held).toBeLessThan(4);
        // Two fingers land on the toggle and lift without pinching.
        firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 91 });
        firePointer(panEl, 'pointerdown', { x: 200, y: 100, pointerId: 92 });
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 91 });
        firePointer(window, 'pointerup', { x: 200, y: 100, pointerId: 92 });
        vi.advanceTimersByTime(2000);
        expect(scaleOf()).toBeCloseTo(4, 6);
    });

    it('zoom: a resize mid-toggle carries it on to its scale from the centre', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        const img = stubGeometry();
        dblclick(img);
        vi.advanceTimersByTime(150);
        expect(panOf().x).toBeLessThan(-5);
        window.dispatchEvent(new Event('resize'));
        vi.advanceTimersByTime(2000);
        expect(scaleOf()).toBe(4);
        expect(panOf()).toEqual({ x: 0, y: 0 });
        await flush(fixture);
        expect(query('.lg-outer')!.classList.contains('lg-zoomed')).toBe(true);
    });

    it('zoom: writes the target at once with motion reduced', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        fixture.componentInstance.motion.set('reduced');
        await flush(fixture);
        await openAndLoad(fixture);
        const img = stubGeometry();
        dblclick(img);
        expect(scaleOf()).toBe(4);
        expect(panOf()).toEqual({ x: -150, y: -150 });
        dblclick(img);
        expect(scaleOf()).toBe(1);
        await flush(fixture);
        expect(query('.lg-outer')!.classList.contains('lg-zoomed')).toBe(false);
    });

    it('zoom: closes from the pinched pose, the slide taking the scale over', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;
        const scaleEl = query('.lg-item.lg-current .lg-zoom-scale')!;
        // The pinch locked at a spread of 190, then squeezed to 152: 0.8.
        firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 51 });
        firePointer(panEl, 'pointerdown', { x: 300, y: 100, pointerId: 52 });
        firePointer(window, 'pointermove', { x: 290, y: 100, pointerId: 52 });
        vi.advanceTimersByTime(16);
        firePointer(window, 'pointermove', { x: 252, y: 100, pointerId: 52 });
        vi.advanceTimersByTime(16);
        expect(scaleOf()).toBeCloseTo(0.8, 6);
        const heldPan = panOf();

        // The release closes from there: the slide takes the pose over
        // in the change detection pass that strips the zoom wrappers,
        // and the flight shrinks on from it (no snap back to fit first).
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 51 });
        await flush(fixture);
        const slide = query('.lg-item.lg-current')!;
        const pose =
            /^translate3d\(([-\d.e]+)px, ([-\d.e]+)px, 0\) scale3d\(([-\d.e]+), ([-\d.e]+), 1\)$/.exec(
                slide.style.transform,
            )!;
        expect(pose).not.toBeNull();
        expect(parseFloat(pose[3]!)).toBeCloseTo(0.8, 6);
        expect(parseFloat(pose[1]!)).toBeCloseTo(heldPan.x, 6);
        expect(parseFloat(pose[2]!)).toBeCloseTo(heldPan.y, 6);
        expect(scaleEl.style.transform).toBe('scale3d(1, 1, 1)');
        expect(panEl.style.transform).toBe('translate3d(0px, 0px, 0)');
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            true,
        );
        vi.advanceTimersByTime(100);
        const later = parseFloat(
            /scale3d\(([-\d.e]+)/.exec(slide.style.transform)![1]!,
        );
        expect(later).toBeLessThan(0.8);
        expect(later).toBeGreaterThan(0.5);
        firePointer(window, 'pointerup', { x: 252, y: 100, pointerId: 52 });
        await advance(fixture, 3000);
    });

    it('zoom: pinches once the first slide has landed, before its photo loads', async () => {
        // The origin open: the stage is 1200 × 800, the thumbnail 100 ×
        // 80 at (10, 10), so the first slide flies its dummy image and
        // the photo is appended at the landing.
        const rectSpy = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockImplementation(function (this: Element) {
                const stage =
                    this.classList.contains('lg-outer') ||
                    this.classList.contains('lg-inner');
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
        try {
            const fixture = TestBed.createComponent(OriginHost);
            await flush(fixture);
            document.querySelectorAll<HTMLElement>('.trigger')[0]!.click();
            await flush(fixture);
            await advance(fixture, 20);
            // In the air: the dummy flies alone, two fingers do nothing.
            expect(query('.lg-dummy-img')).not.toBeNull();
            expect(query('img.lg-image')).toBeNull();
            const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;
            const scaleEl = query('.lg-item.lg-current .lg-zoom-scale')!;
            firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 1 });
            firePointer(panEl, 'pointerdown', { x: 200, y: 100, pointerId: 2 });
            firePointer(window, 'pointermove', {
                x: 300,
                y: 100,
                pointerId: 2,
            });
            vi.advanceTimersByTime(16);
            expect(scaleEl.style.transform).toBe('scale3d(1, 1, 1)');
            firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 1 });
            firePointer(window, 'pointerup', { x: 300, y: 100, pointerId: 2 });
            // Landed: the photo is in the slide, unloaded (no box); the
            // dummy has the fitted box the photo takes on load.
            await advance(fixture, 1500);
            const img = query('img.lg-image')!;
            expect(img).not.toBeNull();
            const dummy = query('.lg-dummy-img')!;
            Object.defineProperty(dummy, 'offsetWidth', { value: 400 });
            Object.defineProperty(dummy, 'offsetHeight', { value: 300 });
            const slide = img.closest<HTMLElement>('.lg-item')!;
            Object.defineProperty(slide, 'offsetWidth', { value: 400 });
            Object.defineProperty(slide, 'offsetHeight', { value: 300 });
            // A pinch locked at a spread of 110, out to 165: 1.5 on the
            // wrapper (the dummy inside scales along).
            firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 3 });
            firePointer(panEl, 'pointerdown', { x: 200, y: 100, pointerId: 4 });
            firePointer(window, 'pointermove', {
                x: 210,
                y: 100,
                pointerId: 4,
            });
            vi.advanceTimersByTime(16);
            firePointer(window, 'pointermove', {
                x: 265,
                y: 100,
                pointerId: 4,
            });
            vi.advanceTimersByTime(16);
            expect(scaleOf()).toBeCloseTo(1.5, 6);
            // The release clamps the pan against the dummy's box (±100 ×
            // ±75 at 1.5), not the empty photo's (0).
            firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 3 });
            firePointer(window, 'pointerup', { x: 265, y: 100, pointerId: 4 });
            vi.advanceTimersByTime(2000);
            expect(scaleOf()).toBeCloseTo(1.5, 6);
            expect(panOf()).toEqual({ x: 100, y: 75 });
            // The load changes nothing.
            img.dispatchEvent(new Event('load'));
            await advance(fixture, 1000);
            expect(scaleOf()).toBeCloseTo(1.5, 6);
            expect(panOf()).toEqual({ x: 100, y: 75 });
        } finally {
            rectSpy.mockRestore();
        }
    });

    it('video: facades a posterless provider slide via the thumb fallback', async () => {
        const fixture = TestBed.createComponent(FacadeVideoHost);
        const host = fixture.componentInstance;
        await flush(fixture);
        host.gallery().openGallery(0);
        await flush(fixture);
        vi.advanceTimersByTime(450);
        await flush(fixture);

        // The thumb feeds the facade — no iframe before user intent.
        const cont = query('.lg-item.lg-current .lg-video-cont')!;
        const posterImg = cont.querySelector<HTMLImageElement>(
            'img.lg-video-poster',
        )!;
        expect(posterImg.getAttribute('src')).toBe('v-t.jpg');
        expect(cont.querySelector('iframe')).toBeNull();

        (
            cont.querySelector('.lg-video-poster-wrap') as HTMLButtonElement
        ).click();
        await flush(fixture);
        expect(cont.querySelector('iframe.lg-vimeo')).not.toBeNull();
        fixture.destroy();
    });

    it('video: keeps the poster up until the player has loaded, then lets it go after the crossfade', async () => {
        const fixture = TestBed.createComponent(FacadeVideoHost);
        const host = fixture.componentInstance;
        await flush(fixture);
        host.gallery().openGallery(0);
        await flush(fixture);
        vi.advanceTimersByTime(450);
        await flush(fixture);

        const cont = query('.lg-item.lg-current .lg-video-cont')!;
        (
            cont.querySelector('.lg-video-poster-wrap') as HTMLButtonElement
        ).click();
        await flush(fixture);
        const frame = cont.querySelector('iframe.lg-video-object')!;
        // The player is still loading: the poster and its ring stay.
        expect(cont.classList.contains('lg-has-video')).toBe(true);
        expect(cont.classList.contains('lg-video-loading')).toBe(true);
        expect(cont.classList.contains('lg-video-loaded')).toBe(false);
        expect(cont.querySelector('img.lg-video-poster')).not.toBeNull();

        frame.dispatchEvent(new Event('load'));
        await flush(fixture);
        // Loaded: the crossfade runs with the poster still in place.
        expect(cont.classList.contains('lg-video-loaded')).toBe(true);
        expect(cont.classList.contains('lg-video-loading')).toBe(false);
        expect(cont.querySelector('img.lg-video-poster')).not.toBeNull();

        vi.advanceTimersByTime(300);
        await flush(fixture);
        expect(cont.querySelector('img.lg-video-poster')).toBeNull();
        expect(cont.classList.contains('lg-video-loaded')).toBe(true);
        fixture.destroy();
    });

    it('video: a poster that fails to load still settles the slide', async () => {
        const fixture = TestBed.createComponent(FacadeVideoHost);
        const host = fixture.componentInstance;
        await flush(fixture);
        host.gallery().openGallery(0);
        await flush(fixture);
        vi.advanceTimersByTime(450);
        await flush(fixture);

        const current = query('.lg-item.lg-current')!;
        expect(current.classList.contains('lg-complete')).toBe(false);
        current
            .querySelector('img.lg-video-poster')!
            .dispatchEvent(new Event('error'));
        await flush(fixture);
        expect(current.classList.contains('lg-complete')).toBe(true);
        // The slide stays playable.
        expect(current.querySelector('.lg-video-poster-wrap')).not.toBeNull();
        fixture.destroy();
    });

    it('video: videoFacade:false keeps the eager iframe for posterless slides', async () => {
        const fixture = TestBed.createComponent(FacadeVideoHost);
        const host = fixture.componentInstance;
        host.features = [
            withVideo({ autoplayFirstVideo: false, videoFacade: false }),
        ];
        await flush(fixture);
        host.gallery().openGallery(0);
        await flush(fixture);
        vi.advanceTimersByTime(450);
        await flush(fixture);

        const cont = query('.lg-item.lg-current .lg-video-cont')!;
        expect(cont.querySelector('iframe.lg-vimeo')).not.toBeNull();
        expect(cont.querySelector('img.lg-video-poster')).toBeNull();
        fixture.destroy();
    });

    it('video: renders the video slide, swaps poster for the player, pauses on leave', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        const host = fixture.componentInstance;
        await flush(fixture);
        // Open at the video slide directly.
        await openAndLoad(fixture, 2);
        await flush(fixture);

        // Renderer selection: the video item renders lg-video-cont, with a
        // derived YouTube poster (loadYouTubePoster default).
        const cont = query('.lg-item.lg-current .lg-video-cont')!;
        expect(cont.classList.contains('lg-has-youtube')).toBe(true);
        expect(host.hasVideos).toContain(2);
        const posterImg = cont.querySelector<HTMLImageElement>(
            'img.lg-video-poster',
        )!;
        expect(posterImg.getAttribute('src')).toContain(
            'img.youtube.com/vi/abc123xyz90/maxresdefault.jpg',
        );
        expect(cont.querySelector('iframe')).toBeNull();
        // Poster load marks the slide loaded (drives the spinner + galleryOn).
        posterImg.dispatchEvent(new Event('load'));
        await flush(fixture);
        expect(
            query('.lg-item.lg-current')!.classList.contains('lg-complete'),
        ).toBe(true);

        // Poster click -> player swap + posterClick output.
        (
            cont.querySelector('.lg-video-poster-wrap') as HTMLButtonElement
        ).click();
        await flush(fixture);
        expect(host.posterClicks).toBe(1);
        const frame = query(
            '.lg-video-cont iframe.lg-youtube',
        ) as HTMLIFrameElement;
        expect(frame).not.toBeNull();
        expect(frame.getAttribute('src')).toContain(
            'youtube-nocookie.com/embed/abc123xyz90',
        );

        // Navigating away pauses the player (postMessage command).
        const postMessage = vi.fn();
        Object.defineProperty(frame, 'contentWindow', {
            value: { postMessage },
        });
        fixture.componentInstance.gallery().prevSlide();
        // The index commits at the flight's midpoint, a few frames in.
        await advance(fixture, 150);
        expect(postMessage).toHaveBeenCalledWith(
            '{"event":"command","func":"pauseVideo","args":""}',
            '*',
        );
    });

    it('leak check: destroy while open releases timers, locks and DOM', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        const runtime = runtimeOf(fixture);
        (query('[aria-label="View actual size"]') as HTMLButtonElement).click();
        await flush(fixture);
        expect(runtime.gestureSeam.lockOwner).toBe('zoomSwipe');

        fixture.destroy();
        expect(query('.lg-container')).toBeNull();
        expect(runtime.gestureSeam.lockOwner).toBeNull();
        vi.runOnlyPendingTimers();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('leak check: destroy mid-pinch releases the seam lock', async () => {
        const fixture = TestBed.createComponent(Wave1Host);
        await flush(fixture);
        await openAndLoad(fixture);
        await advance(fixture, 350);
        const runtime = runtimeOf(fixture);
        const panEl = query('.lg-item.lg-current .lg-zoom-pan')!;

        // A forming pinch claims the seam BEFORE anything is zoomed.
        firePointer(panEl, 'pointerdown', { x: 100, y: 100, pointerId: 71 });
        firePointer(panEl, 'pointerdown', { x: 200, y: 100, pointerId: 72 });
        expect(runtime.gestureSeam.lockOwner).toBe('pinch');

        // Fingers never lift: the gallery is destroyed mid-gesture. The
        // lock must not survive into the next open (core swipe would
        // stay stood down).
        fixture.destroy();
        expect(runtime.gestureSeam.lockOwner).toBeNull();
        vi.runOnlyPendingTimers();
    });
});
