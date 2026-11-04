import { Component, signal, viewChild, type ElementRef } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { withVideo } from '@lightgallery/angular/plugins/video';

import { LgGalleryComponent } from './gallery.component';
import { LgGalleryItemDirective } from './item.directive';
import { LgCaptionDirective, LgCounterDirective } from './slots';
import type {
    InitDetail,
    LgGalleryHandle,
    LgGalleryItem,
    SlideEventDetail,
} from './types';

const ITEMS: LgGalleryItem[] = [
    { src: 'a.jpg', thumb: 'a-t.jpg', alt: 'a', caption: 'Caption A' },
    { src: 'b.jpg', thumb: 'b-t.jpg', alt: 'b' },
    { src: 'c.jpg', thumb: 'c-t.jpg', alt: 'c', caption: 'Caption C' },
];

// Default core timings (asserted against the resolved settings defaults):
// backdropDuration 300, speed 400.
const BACKDROP = 300;
const SPEED = 400;
// A close runs its exit motion for startAnimationDuration (400) and hides
// once that or the backdrop is done.
// The chrome leaves first (142 ms on the snap spring), then the flight.
const CHROME_EXIT = 142;
const CLOSE_EXIT = CHROME_EXIT + Math.max(400, BACKDROP) + 100;
// A press flies the slides on a spring; this is past its rest.
const FLIGHT_SETTLE = 700;

@Component({
    imports: [LgGalleryComponent, LgGalleryItemDirective, LgCaptionDirective],
    template: `
        <lg-gallery
            [zoomFromOrigin]="false"
            (beforeOpen)="log.push('beforeOpen')"
            (afterOpen)="log.push('afterOpen')"
            (slideItemLoad)="log.push('slideItemLoad:' + $event.index)"
            (beforeNextSlide)="log.push('beforeNextSlide:' + $event.index)"
            (beforeSlide)="logSlide('beforeSlide', $event)"
            (afterSlide)="logSlide('afterSlide', $event)"
            (closed)="log.push('closed')"
            (beforeClose)="log.push('beforeClose')"
            (afterClose)="log.push('afterClose')"
        >
            @for (item of items; track item.src) {
            <a href="#" class="trigger" [lgGalleryItem]="item">
                <img [src]="item.thumb" [alt]="item.alt" />
            </a>
            }
            <ng-template lgCaption let-item let-index="index">
                <h4 class="test-caption">{{ item?.alt }} ({{ index }})</h4>
            </ng-template>
        </lg-gallery>
    `,
})
class UncontrolledHost {
    readonly gallery = viewChild.required(LgGalleryComponent);
    readonly items = ITEMS;
    readonly log: string[] = [];

    logSlide(name: string, detail: SlideEventDetail): void {
        this.log.push(`${name}:${detail.prevIndex}>${detail.index}`);
    }
}

@Component({
    imports: [LgGalleryComponent, LgCounterDirective],
    template: `
        <lg-gallery
            [slides]="items"
            [zoomFromOrigin]="false"
            [open]="opened()"
            (closed)="opened.set(false)"
            [(index)]="index"
        >
            <ng-template lgCounter let-current let-total="total">
                <span class="test-counter">{{ current }} of {{ total }}</span>
            </ng-template>
        </lg-gallery>
    `,
})
class ControlledHost {
    readonly gallery = viewChild.required(LgGalleryComponent);
    readonly items = ITEMS;
    readonly opened = signal(false);
    readonly index = signal(1);
}

@Component({
    imports: [LgGalleryComponent],
    template: `
        <lg-gallery [slides]="items" [zoomFromOrigin]="false" [loop]="false" />
    `,
})
class EndsHost {
    readonly gallery = viewChild.required(LgGalleryComponent);
    readonly items = ITEMS;
}

@Component({
    imports: [LgGalleryComponent],
    template: `
        <div #inlineHost class="inline-host"></div>
        <lg-gallery
            [slides]="items"
            [zoomFromOrigin]="false"
            [container]="inlineEl()?.nativeElement ?? null"
            [showMaximizeIcon]="true"
        />
    `,
})
class InlineHost {
    readonly gallery = viewChild.required(LgGalleryComponent);
    readonly inlineEl = viewChild<ElementRef<HTMLDivElement>>('inlineHost');
    readonly items = ITEMS;
}

@Component({
    imports: [LgGalleryComponent],
    template: `
        <lg-gallery
            [slides]="items"
            [zoomFromOrigin]="false"
            [open]="true"
            [index]="1"
            (init)="onInit($event)"
            (beforeOpen)="log.push('beforeOpen')"
            (afterOpen)="log.push('afterOpen')"
        />
    `,
})
class OpenAtMountHost {
    readonly gallery = viewChild.required(LgGalleryComponent);
    readonly items = ITEMS;
    readonly log: string[] = [];
    initInstance: LgGalleryHandle | null = null;

    onInit(detail: InitDetail): void {
        this.log.push('init');
        this.initInstance = detail.instance;
    }
}

@Component({
    imports: [LgGalleryComponent],
    template: `
        <lg-gallery
            [slides]="items"
            [zoomFromOrigin]="false"
            (init)="$event.instance.openGallery(1)"
        />
    `,
})
class OpenFromInitHost {
    readonly items = ITEMS;
}

@Component({
    imports: [LgGalleryComponent],
    template: `
        <div #host class="inline-host"></div>
        <lg-gallery
            [container]="host"
            [open]="true"
            [closable]="false"
            [slides]="items"
            [zoomFromOrigin]="false"
        />
    `,
})
class CarouselHost {
    readonly items = ITEMS;
}

function query(selector: string): HTMLElement | null {
    // CDK attaches the overlay to the document-level overlay container.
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

function loadImage(index: number): void {
    const img = document.querySelector<HTMLImageElement>(
        `img.lg-image[data-index="${index}"]`,
    );
    expect(img).not.toBeNull();
    img!.dispatchEvent(new Event('load'));
}

describe('LgGalleryComponent (core gallery)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('decode-gates the slide completion (no partial paint)', async () => {
        const fixture = TestBed.createComponent(UncontrolledHost);
        await flush(fixture);
        queryAll('.trigger')[0]!.click();
        await flush(fixture);
        await advance(fixture, BACKDROP + 20);
        const img = document.querySelector<HTMLImageElement>(
            'img.lg-image[data-index="0"]',
        )!;
        // jsdom has no decode() — the gate is synchronous there; a
        // controlled decode makes the ordering observable.
        let settleDecode!: () => void;
        Object.defineProperty(img, 'decode', {
            value: () =>
                new Promise<void>((resolve) => {
                    settleDecode = resolve;
                }),
        });
        img.dispatchEvent(new Event('load'));
        await flush(fixture);
        // Loaded but not decoded: the slide must NOT complete — a
        // completion here is exactly the partial paint the gate blocks.
        expect(query('.lg-item.lg-current.lg-complete')).toBeNull();
        settleDecode();
        // Drain the decode promise chain (two hops: decode().then →
        // awaitDecode resolve → completion) — zoneless whenStable does
        // not track bare microtasks.
        await Promise.resolve();
        await Promise.resolve();
        await flush(fixture);
        expect(query('.lg-item.lg-current.lg-complete')).not.toBeNull();
    });

    it('publishes the chrome clock, flips the chrome together, and lets it leave before the close flight', async () => {
        const fixture = TestBed.createComponent(UncontrolledHost);
        await flush(fixture);
        queryAll('.trigger')[1]!.click();
        await flush(fixture);

        const outer = query('.lg-outer')!;
        const container = query('.lg-container')!;
        // The stylesheet's clock: the snap spring, the entrance after the
        // photo, the shared exit.
        expect(outer.style.getPropertyValue('--lg-chrome-duration')).toBe(
            '237ms',
        );
        expect(outer.style.getPropertyValue('--lg-chrome-out')).toBe('142ms');
        expect(outer.style.getPropertyValue('--lg-chrome-in')).toMatch(/\d+ms/);
        expect(outer.style.getPropertyValue('--lg-chrome-easing')).not.toBe('');
        // One clock: the toolbar, arrows, strip and caption flip together.
        expect(outer.classList.contains('lg-components-open')).toBe(false);
        await advance(fixture, 10);
        expect(container.classList.contains('lg-show-in')).toBe(true);
        expect(outer.classList.contains('lg-components-open')).toBe(true);
        await advance(fixture, BACKDROP + 100);
        expect(outer.classList.contains('lg-visible')).toBe(true);

        (query('.lg-close') as HTMLButtonElement).click();
        await flush(fixture);
        // At once: the chrome's exit; the photo and backdrop still in place.
        expect(outer.classList.contains('lg-closing')).toBe(true);
        expect(outer.classList.contains('lg-components-open')).toBe(false);
        expect(container.classList.contains('lg-show-in')).toBe(false);
        expect(outer.classList.contains('lg-visible')).toBe(true);
        expect(query('.lg-backdrop')!.classList.contains('in')).toBe(true);
        expect(outer.classList.contains('lg-close-to-center')).toBe(false);
        await advance(fixture, CHROME_EXIT);
        // Then the flight: the photo shrinks, the backdrop fades.
        expect(outer.classList.contains('lg-close-to-center')).toBe(true);
        expect(outer.classList.contains('lg-visible')).toBe(false);
        expect(query('.lg-backdrop')!.classList.contains('in')).toBe(false);
        await advance(fixture, CLOSE_EXIT);
        expect(query('.lg-container.lg-show')).toBeNull();
    });

    it('runs the uncontrolled lifecycle: open from item, navigate, close', async () => {
        const fixture = TestBed.createComponent(UncontrolledHost);
        const host = fixture.componentInstance;
        await flush(fixture);
        expect(query('.lg-container')).toBeNull();

        // Open from the second trigger.
        queryAll('.trigger')[1]!.click();
        await flush(fixture);

        const container = query('.lg-container');
        expect(container).not.toBeNull();
        expect(container!.getAttribute('role')).toBe('dialog');
        expect(container!.classList.contains('lg-show')).toBe(true);
        // Backdrop still transparent in pre-open.
        expect(container!.classList.contains('lg-show-in')).toBe(false);
        const outer = query('.lg-outer')!;
        expect(outer.classList.contains('lg-slide')).toBe(true);
        // No zoom transform available -> startClass entrance.
        expect(outer.classList.contains('lg-start-zoom')).toBe(true);
        expect(document.documentElement.classList.contains('lg-on')).toBe(true);

        // Entrance timeline: 10ms -> opening, +backdrop -> open/visible.
        await advance(fixture, 10);
        expect(query('.lg-container')!.classList.contains('lg-show-in')).toBe(
            true,
        );
        expect(query('.lg-backdrop')!.classList.contains('in')).toBe(true);
        await advance(fixture, BACKDROP);
        expect(query('.lg-outer')!.classList.contains('lg-visible')).toBe(true);
        expect(
            query('.lg-outer')!.classList.contains('lg-components-open'),
        ).toBe(true);

        // Current slide content mounted, spinner state until load completes.
        const current = query('.lg-item.lg-current')!;
        expect(current.classList.contains('lg-loaded')).toBe(true);
        expect(current.classList.contains('lg-complete')).toBe(false);
        expect(current.querySelector('img.lg-image')!.getAttribute('src')).toBe(
            'b.jpg',
        );
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');
        expect(query('.lg-sub-html .test-caption')!.textContent).toContain(
            'b (1)',
        );

        // Only the current slide loads before the current media completes.
        expect(queryAll('img.lg-image').length).toBe(1);
        loadImage(1);
        await flush(fixture);
        expect(
            query('.lg-item.lg-current')!.classList.contains('lg-complete'),
        ).toBe(true);
        // Preload window mounts the neighbors once the current slide loads.
        expect(queryAll('img.lg-image').length).toBe(3);

        // Navigate: galleryOn -> a press flies the slides on the position
        // engine. The index commits at the flight's midpoint, a few frames
        // in, under the inline transforms; the classes land at rest.
        host.gallery().nextSlide();
        await advance(fixture, 150);
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            true,
        );
        const flown = query('.lg-item.lg-current') as HTMLElement;
        expect(flown.querySelector('img.lg-image')!.getAttribute('src')).toBe(
            'c.jpg',
        );
        expect(flown.style.transform).not.toBe('');
        // Navigation is gated while the flight runs.
        host.gallery().nextSlide();
        await flush(fixture);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('3');
        await advance(fixture, FLIGHT_SETTLE);
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            false,
        );
        expect(flown.style.transform).toBe('');
        expect(query('.lg-sub-html .test-caption')!.textContent).toContain(
            'c (2)',
        );

        // Close via the toolbar button; overlay stays until the animation
        // finishes, then detaches.
        (query('.lg-close') as HTMLButtonElement).click();
        await flush(fixture);
        expect(query('.lg-container')).not.toBeNull();
        // The chrome leaves first; the flight starts once it has gone.
        // zoomFromOrigin is off here, so the zoom close shrinks to the
        // centre instead of flying.
        expect(query('.lg-outer')!.classList.contains('lg-closing')).toBe(true);
        await advance(fixture, CHROME_EXIT + 8);
        expect(
            query('.lg-outer')!.classList.contains('lg-close-to-center'),
        ).toBe(true);
        await advance(fixture, CLOSE_EXIT);
        // v2 parity: the container persists after close, hidden by
        // dropping lg-show (CSS display:none).
        expect(query('.lg-container.lg-show')).toBeNull();
        expect(query('.lg-container')).not.toBeNull();
        expect(document.documentElement.classList.contains('lg-on')).toBe(
            false,
        );

        expect(host.log).toEqual([
            'beforeOpen',
            'afterOpen',
            'slideItemLoad:1',
            'beforeNextSlide:2',
            'beforeSlide:1>2',
            'afterSlide:1>2',
            'closed',
            'beforeClose',
            'afterClose',
        ]);
    });

    it('supports the controlled round-trip with [open]/(closed)/[(index)]', async () => {
        const fixture = TestBed.createComponent(ControlledHost);
        const host = fixture.componentInstance;
        await flush(fixture);
        expect(query('.lg-container')).toBeNull();

        // Imperative open is a no-op in controlled mode.
        host.gallery().openGallery(0);
        await flush(fixture);
        expect(query('.lg-container')).toBeNull();

        host.opened.set(true);
        await flush(fixture);
        expect(query('.lg-container')).not.toBeNull();
        // Opens at the bound index, rendered via the counter slot template.
        expect(query('.test-counter')!.textContent).toBe('2 of 3');

        // External index writes navigate (no animation before galleryOn).
        host.index.set(2);
        await flush(fixture);
        expect(query('.test-counter')!.textContent).toBe('3 of 3');

        // Internal navigation writes the model back (loop wraps to 0).
        host.gallery().nextSlide();
        await flush(fixture);
        expect(host.index()).toBe(0);
        expect(query('.test-counter')!.textContent).toBe('1 of 3');

        // ESC requests close -> (closed) -> host flips [open] -> closes.
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush(fixture);
        expect(host.opened()).toBe(false);
        await advance(fixture, CLOSE_EXIT);
        expect(query('.lg-container.lg-show')).toBeNull();
        expect(query('.lg-container')).not.toBeNull();
    });

    it('shows the error state when media fails to load', async () => {
        const fixture = TestBed.createComponent(UncontrolledHost);
        await flush(fixture);
        queryAll('.trigger')[0]!.click();
        await flush(fixture);

        const img = document.querySelector<HTMLImageElement>(
            'img.lg-image[data-index="0"]',
        )!;
        img.dispatchEvent(new Event('error'));
        await flush(fixture);

        const current = query('.lg-item.lg-current')!;
        expect(current.classList.contains('lg-complete')).toBe(true);
        expect(current.querySelector('.lg-error-msg')!.textContent).toContain(
            'Failed to load content',
        );
    });

    it('cleans up on destroy while open: overlay, body state, timers', async () => {
        const fixture = TestBed.createComponent(UncontrolledHost);
        await flush(fixture);
        queryAll('.trigger')[0]!.click();
        await flush(fixture);
        expect(query('.lg-container')).not.toBeNull();
        expect(document.documentElement.classList.contains('lg-on')).toBe(true);
        expect(vi.getTimerCount()).toBeGreaterThan(0);

        fixture.destroy();
        expect(query('.lg-container')).toBeNull();
        expect(query('.lg-outer')).toBeNull();
        expect(document.documentElement.classList.contains('lg-on')).toBe(
            false,
        );
        expect(document.body.classList.contains('lg-overlay-open')).toBe(false);
        // Every gallery-owned animation/idle timer is cleared with the
        // instance; what remains are Angular's own one-shot scheduler ticks.
        // Flush them: nothing may fire afterwards and nothing may resurrect.
        vi.runOnlyPendingTimers();
        expect(vi.getTimerCount()).toBe(0);
        expect(query('.lg-container')).toBeNull();
        expect(document.documentElement.classList.contains('lg-on')).toBe(
            false,
        );
    });

    it('renders inline into a [container] element (2.x container parity)', async () => {
        const fixture = TestBed.createComponent(InlineHost);
        const host = fixture.componentInstance;
        await flush(fixture);
        host.gallery().openGallery(0);
        await flush(fixture);

        // The gallery mounts inside the given element, not a CDK overlay.
        const container = fixture.nativeElement.querySelector(
            '.inline-host .lg-container',
        ) as HTMLElement;
        expect(container).not.toBeNull();
        expect(container.classList.contains('lg-inline')).toBe(true);
        expect(query('.cdk-overlay-container .lg-container')).toBeNull();
        // No body scroll-lock/classes in inline mode.
        expect(document.documentElement.classList.contains('lg-on')).toBe(
            false,
        );

        // Maximize toggles lg-inline off (fills the viewport) and back.
        (container.querySelector('.lg-maximize') as HTMLButtonElement).click();
        await flush(fixture);
        expect(container.classList.contains('lg-inline')).toBe(false);
        (container.querySelector('.lg-maximize') as HTMLButtonElement).click();
        await flush(fixture);
        expect(container.classList.contains('lg-inline')).toBe(true);

        fixture.destroy();
        expect(document.querySelector('.inline-host .lg-container')).toBeNull();
    });

    it('opens at mount when [open] is already true', async () => {
        const fixture = TestBed.createComponent(OpenAtMountHost);
        const host = fixture.componentInstance;
        await flush(fixture);

        const container = query('.lg-container')!;
        expect(container).not.toBeNull();
        expect(container.classList.contains('lg-show')).toBe(true);
        expect(document.documentElement.classList.contains('lg-on')).toBe(true);
        // Opens at the bound index.
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');
        expect(
            query('.lg-item.lg-current img.lg-image')!.getAttribute('src'),
        ).toBe('b.jpg');

        // The same entrance timeline as an open after mount.
        await advance(fixture, 10);
        expect(container.classList.contains('lg-show-in')).toBe(true);
        await advance(fixture, BACKDROP);
        expect(query('.lg-outer')!.classList.contains('lg-visible')).toBe(true);
        // Mounted open: init first, as in vanilla, React and Vue, with the
        // component itself as the init payload.
        expect(host.log).toEqual(['init', 'beforeOpen', 'afterOpen']);
        expect(host.initInstance).toBe(host.gallery());
    });

    it('opens from the (init) handler through the emitted instance', async () => {
        const fixture = TestBed.createComponent(OpenFromInitHost);
        await flush(fixture);

        const container = query('.lg-container')!;
        expect(container).not.toBeNull();
        expect(container.classList.contains('lg-show')).toBe(true);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');
    });

    it('opens at mount inline in a [container] element (carousel pattern)', async () => {
        const fixture = TestBed.createComponent(CarouselHost);
        await flush(fixture);

        const container = fixture.nativeElement.querySelector(
            '.inline-host .lg-container',
        ) as HTMLElement;
        expect(container).not.toBeNull();
        expect(container.classList.contains('lg-show')).toBe(true);
        expect(container.classList.contains('lg-inline')).toBe(true);
        expect(query('.lg-item.lg-current img.lg-image')).not.toBeNull();
        // No body scroll-lock/classes in inline mode.
        expect(document.documentElement.classList.contains('lg-on')).toBe(
            false,
        );
    });

    it('honors ends without loop: spring bump and no wrap', async () => {
        const fixture = TestBed.createComponent(EndsHost);
        const host = fixture.componentInstance;
        await flush(fixture);
        host.gallery().openGallery(2);
        await flush(fixture);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('3');

        // At the last slide without loop: no wrap; the bump is a spring
        // impulse on the current slide toward the next side (leftward).
        host.gallery().nextSlide();
        await flush(fixture);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('3');
        await advance(fixture, 32);
        const current = query('.lg-item.lg-current')!;
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            true,
        );
        expect(current.style.transform).toMatch(/translate3d\(-\d/);
        // At rest the inline transform is gone and transitions are back.
        await advance(fixture, 1500);
        expect(current.style.transform).toBe('');
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            false,
        );
    });
});

describe('persistent container (v2 close contract)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('keeps the shell, empties the items, and remounts on reopen', async () => {
        const fixture = TestBed.createComponent(UncontrolledHost);
        const host = fixture.componentInstance;
        await flush(fixture);
        queryAll('.trigger')[0]!.click();
        await flush(fixture);
        await advance(fixture, BACKDROP + 150);
        expect(query('.lg-item.lg-current')).not.toBeNull();

        host.gallery().closeGallery();
        await flush(fixture);
        // Mid-close the items — AND their content — must survive for the
        // exit animation: the close flight on an empty item is invisible.
        expect(query('.lg-item, lg-slide')).not.toBeNull();
        expect(query('.lg-item img.lg-image')).not.toBeNull();
        await advance(fixture, CLOSE_EXIT);
        // 2.x $inner.empty(): the persistent shell keeps .lg-inner, but
        // the stale items — and their lg-current — unmount with the
        // close.
        expect(query('.lg-container')).not.toBeNull();
        expect(query('.lg-container.lg-show')).toBeNull();
        expect(query('.lg-inner')).not.toBeNull();
        expect(query('.lg-item, lg-slide')).toBeNull();

        // Reopen at a DIFFERENT index: fresh items, correct current.
        queryAll('.trigger')[2]!.click();
        await flush(fixture);
        await advance(fixture, BACKDROP + 150);
        expect(query('.lg-container.lg-show')).not.toBeNull();
        const current = query('.lg-item.lg-current');
        expect(current).not.toBeNull();
        expect(
            current!.querySelector('img.lg-image')!.getAttribute('src'),
        ).toBe('c.jpg');
    });
});

@Component({
    imports: [LgGalleryComponent, LgGalleryItemDirective],
    template: `
        <lg-gallery>
            @for (item of items; track item.src) {
            <a href="#" class="trigger" [lgGalleryItem]="item">
                <img [src]="item.thumb" [alt]="item.alt" />
            </a>
            }
        </lg-gallery>
    `,
})
class SmallDummyFlightHost {
    readonly items = ITEMS.map((item) => ({ ...item, lgSize: '40-30' }));
}

@Component({
    imports: [LgGalleryComponent, LgGalleryItemDirective],
    template: `
        <lg-gallery>
            @for (item of items; track item.src) {
            <a href="#" class="trigger" [lgGalleryItem]="item">
                <img [src]="item.thumb" [alt]="item.alt" />
            </a>
            }
        </lg-gallery>
    `,
})
class DummyFlightHost {
    readonly items = ITEMS.map((item) => ({
        ...item,
        lgSize: '1600-1067',
    }));
}

@Component({
    imports: [LgGalleryComponent, LgGalleryItemDirective],
    template: `
        <lg-gallery [features]="features">
            @for (item of items; track item.src) {
            <a href="#" class="trigger" [lgGalleryItem]="item">
                <img [src]="item.thumb" [alt]="item.alt" />
            </a>
            }
        </lg-gallery>
    `,
})
class VideoDummyFlightHost {
    readonly features = [withVideo()];
    readonly items: LgGalleryItem[] = [
        {
            src: 'https://vimeo.com/112836958',
            poster: 'poster.jpg',
            thumb: 'v-t.jpg',
            alt: 'vimeo',
            lgSize: '1280-720',
        },
    ];
}

describe('zoom-from-origin dummy image', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('lands the real image once the open springs rest', async () => {
        // The open flies on springs; the first slide's real image mounts
        // when they rest, not on a fixed offset (a cached image landing
        // mid-flight would swap in over the still-scaling thumb).
        const rectSpy = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockReturnValue({
                left: 10,
                top: 10,
                width: 100,
                height: 80,
                right: 110,
                bottom: 90,
                x: 10,
                y: 10,
                toJSON: () => ({}),
            } as DOMRect);
        const fixture = TestBed.createComponent(DummyFlightHost);
        await flush(fixture);
        queryAll('.trigger')[0]!.click();
        await flush(fixture);
        await advance(fixture, 20);
        const item = query('.lg-item.lg-current')!;
        expect(query('img.lg-dummy-img')).not.toBeNull();
        expect(item.classList.contains('lg-start-end-progress')).toBe(true);

        // Mid-flight: still flying, the real image held back.
        await advance(fixture, 300);
        expect(query('.lg-item.lg-current img.lg-image')).toBeNull();
        expect(item.classList.contains('lg-start-end-progress')).toBe(true);

        // At rest the slide lands and the real image mounts.
        await advance(fixture, 1500);
        expect(query('.lg-item.lg-current img.lg-image')).not.toBeNull();
        expect(item.classList.contains('lg-start-end-progress')).toBe(false);
        rectSpy.mockRestore();
    });

    it('flies the dummy at the natural size when the image is smaller than the stage', async () => {
        // Same flight preconditions as the test below; a 40×30 image fits
        // the 100×80 stage unscaled, so the dummy must not fill the stage.
        const rectSpy = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockReturnValue({
                left: 10,
                top: 10,
                width: 100,
                height: 80,
                right: 110,
                bottom: 90,
                x: 10,
                y: 10,
                toJSON: () => ({}),
            } as DOMRect);
        const fixture = TestBed.createComponent(SmallDummyFlightHost);
        await flush(fixture);
        queryAll('.trigger')[0]!.click();
        await flush(fixture);
        await advance(fixture, 20);

        const dummy = query('img.lg-dummy-img');
        expect(dummy).not.toBeNull();
        expect(dummy!.style.width).toBe('40px');
        expect(dummy!.style.height).toBe('30px');
        rectSpy.mockRestore();
    });

    it('flies the thumb as lg-dummy-img and drops it after the load settles', async () => {
        // jsdom rects are 0×0; a real-looking rect makes computeOrigin
        // produce a flight (lgSize is the other precondition).
        const rectSpy = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockReturnValue({
                left: 10,
                top: 10,
                width: 100,
                height: 80,
                right: 110,
                bottom: 90,
                x: 10,
                y: 10,
                toJSON: () => ({}),
            } as DOMRect);
        const fixture = TestBed.createComponent(DummyFlightHost);
        await flush(fixture);
        queryAll('.trigger')[0]!.click();
        await flush(fixture);
        await advance(fixture, 20);

        // 2.x first-slide contract: ONLY the thumb-dummy exists during
        // the flight — the real image must not fetch/decode mid-flight.
        const dummy = query('img.lg-dummy-img');
        expect(dummy).not.toBeNull();
        expect(dummy!.getAttribute('src')).toBe('a-t.jpg');
        expect(query('.lg-item.lg-current img.lg-image')).toBeNull();
        expect(query('.lg-item.lg-first-slide')).not.toBeNull();
        expect(query('.lg-outer.lg-first-slide-loading')).not.toBeNull();

        // Flight lands: the real image mounts, the dummy stays on top.
        await advance(fixture, SPEED + 220);
        const real = query('.lg-item.lg-current img.lg-image');
        expect(real).not.toBeNull();
        expect(query('img.lg-dummy-img')).not.toBeNull();

        // Real image load settles, then the 300ms drop buffer removes
        // the dummy and the loading classes.
        real!.dispatchEvent(new Event('load'));
        await flush(fixture);
        await advance(fixture, 310);
        expect(query('img.lg-dummy-img')).toBeNull();
        expect(query('.lg-item.lg-first-slide')).toBeNull();
        expect(query('.lg-outer.lg-first-slide-loading')).toBeNull();
        expect(query('.lg-item.lg-current.lg-complete')).not.toBeNull();
        rectSpy.mockRestore();
    });

    it('flies the thumb over a video poster and drops it after the load', async () => {
        // Same flight preconditions as the image dummy: a real-looking
        // trigger rect and lgSize; the video feature supplies the
        // poster-first slide (2.x `getVideoPosterMarkup` + dummy).
        const rectSpy = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockReturnValue({
                left: 10,
                top: 10,
                width: 100,
                height: 80,
                right: 110,
                bottom: 90,
                x: 10,
                y: 10,
                toJSON: () => ({}),
            } as DOMRect);
        const fixture = TestBed.createComponent(VideoDummyFlightHost);
        await flush(fixture);
        queryAll('.trigger')[0]!.click();
        await flush(fixture);
        await advance(fixture, 20);

        // During the flight ONLY the thumb-dummy exists — the poster
        // must not mount (and fetch) mid-flight.
        const dummy = query('img.lg-dummy-img');
        expect(dummy).not.toBeNull();
        expect(dummy!.getAttribute('src')).toBe('v-t.jpg');
        expect(query('img.lg-video-poster')).toBeNull();
        expect(query('.lg-outer.lg-first-slide-loading')).not.toBeNull();

        // Flight lands: the poster mounts beneath the dummy.
        await advance(fixture, SPEED + 220);
        const posterEl = query('img.lg-video-poster');
        expect(posterEl).not.toBeNull();
        expect(query('img.lg-dummy-img')).not.toBeNull();

        // Poster load settles the slide; the 300ms buffer drops the
        // dummy and the loading classes.
        posterEl!.dispatchEvent(new Event('load'));
        await flush(fixture);
        await advance(fixture, 310);
        expect(query('img.lg-dummy-img')).toBeNull();
        expect(query('.lg-outer.lg-first-slide-loading')).toBeNull();
        expect(query('.lg-item.lg-current.lg-complete')).not.toBeNull();
        rectSpy.mockRestore();
    });
});

@Component({
    imports: [LgGalleryComponent, LgGalleryItemDirective],
    template: `
        <lg-gallery>
            @for (item of items; track item.src) {
            <a href="#" class="trigger" [lgGalleryItem]="item">
                <img [src]="item.thumb" [alt]="item.alt" />
            </a>
            }
        </lg-gallery>
    `,
})
class CenterCloseHost {
    readonly gallery = viewChild.required(LgGalleryComponent);
    readonly items = ITEMS.map((item) => ({ ...item, lgSize: '1600-1067' }));
}

describe('closing without a thumbnail to return to', () => {
    // A collage hides its overflow items behind a "+N photos" tile: their
    // triggers measure 0×0 at the viewport origin, and the close flight
    // used to aim there, shrinking the slide into the top-left corner.
    const CENTER = 'translate3d(0, 0, 0) scale3d(0.5, 0.5, 1)';
    const rect = (left: number, top: number, width: number, height: number) =>
        ({
            left,
            top,
            width,
            height,
            right: left + width,
            bottom: top + height,
            x: left,
            y: top,
            toJSON: () => ({}),
        } as DOMRect);
    let rectSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        vi.useFakeTimers();
        rectSpy = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockImplementation(function (this: Element) {
                return this.closest('[hidden]')
                    ? rect(0, 0, 0, 0)
                    : rect(10, 10, 100, 80);
            });
    });
    afterEach(() => {
        rectSpy.mockRestore();
        vi.useRealTimers();
    });

    const currentItem = () => query('.lg-item.lg-current')!;
    const expectCenterClose = () => {
        const outer = query('.lg-outer')!;
        expect(outer.classList.contains('lg-closing')).toBe(true);
        expect(outer.classList.contains('lg-zoom-from-image')).toBe(true);
        expect(outer.classList.contains('lg-close-to-center')).toBe(true);
        expect(currentItem().classList.contains('lg-start-end-progress')).toBe(
            true,
        );
        expect(currentItem().style.transform).toBe(CENTER);
    };

    it('shrinks to the centre when the trigger it flew from is now hidden', async () => {
        const fixture = TestBed.createComponent(CenterCloseHost);
        await flush(fixture);
        queryAll('.trigger')[0]!.click();
        await advance(fixture, 20);
        expect(currentItem().classList.contains('lg-start-end-progress')).toBe(
            true,
        );
        // Land the flight on its fixed offset.
        await advance(fixture, 800);
        expect(currentItem().classList.contains('lg-start-end-progress')).toBe(
            false,
        );

        // The grid collapses behind a "+N photos" tile before the close.
        queryAll('.trigger')[0]!.hidden = true;
        fixture.componentInstance.gallery().closeGallery();
        // The chrome leaves first; the flight starts once it has gone.
        await advance(fixture, 150);
        expectCenterClose();

        await advance(fixture, 600);
        expect(query('.lg-outer.lg-close-to-center')).toBeNull();
    });

    it('shrinks to the centre after opening on a hidden trigger', async () => {
        const fixture = TestBed.createComponent(CenterCloseHost);
        await flush(fixture);
        queryAll('.trigger')[1]!.hidden = true;
        fixture.componentInstance.gallery().openGallery(1);
        await advance(fixture, 20);
        // No flight to aim: the start class scales up from the centre.
        expect(query('.lg-outer')!.classList.contains('lg-start-zoom')).toBe(
            true,
        );
        expect(currentItem().classList.contains('lg-start-end-progress')).toBe(
            false,
        );
        await advance(fixture, 400);

        fixture.componentInstance.gallery().closeGallery();
        await advance(fixture, 150);
        expectCenterClose();
    });

    it('still flies back to a visible trigger', async () => {
        const fixture = TestBed.createComponent(CenterCloseHost);
        await flush(fixture);
        queryAll('.trigger')[0]!.click();
        await advance(fixture, 820);

        fixture.componentInstance.gallery().closeGallery();
        await flush(fixture);
        const outer = query('.lg-outer')!;
        // The chrome leaves at once; the flight starts once it has gone.
        expect(outer.classList.contains('lg-closing')).toBe(true);
        expect(currentItem().classList.contains('lg-start-end-progress')).toBe(
            false,
        );
        await advance(fixture, 150);
        expect(outer.classList.contains('lg-close-to-center')).toBe(false);
        expect(currentItem().classList.contains('lg-start-end-progress')).toBe(
            true,
        );
        expect(currentItem().style.transform).toContain('scale3d(');
        expect(currentItem().style.transform).not.toBe(CENTER);
    });
});

const IFRAME_ITEMS: LgGalleryItem[] = [
    { src: 'https://example.com/a', iframe: true, iframeTitle: 'Frame A' },
    { src: 'https://example.com/b', iframe: true, title: 'Slide B' },
    { src: 'https://example.com/c', iframe: true },
];

@Component({
    imports: [LgGalleryComponent],
    template: `
        <lg-gallery
            [slides]="items"
            [zoomFromOrigin]="false"
            [iframeWidth]="size().width"
            [iframeHeight]="size().height"
            [iframeMaxWidth]="size().maxWidth"
            [iframeMaxHeight]="size().maxHeight"
            (slideItemLoad)="log.push('slideItemLoad:' + $event.index)"
        />
    `,
})
class IframeHost {
    readonly gallery = viewChild.required(LgGalleryComponent);
    readonly items = IFRAME_ITEMS;
    readonly size = signal<{
        width?: string;
        height?: string;
        maxWidth?: string;
        maxHeight?: string;
    }>({});
    readonly log: string[] = [];
}

describe('iframe slides', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    function frameOf(src: string): HTMLIFrameElement | null {
        return document.querySelector<HTMLIFrameElement>(
            `.lg-item .lg-media-cont.lg-has-iframe > iframe[src="${src}"]`,
        );
    }

    it('renders the 2.x iframe markup and completes the slide on load', async () => {
        const fixture = TestBed.createComponent(IframeHost);
        const host = fixture.componentInstance;
        await flush(fixture);
        // A plain string bound to an iframe's src is an unsafe resource
        // URL to Angular (NG0904): the open itself must not throw.
        host.gallery().openGallery(0);
        await flush(fixture);
        await advance(fixture, BACKDROP + 20);

        const current = query('.lg-item.lg-current')!;
        const cont = current.querySelector<HTMLElement>(
            '.lg-media-cont.lg-has-iframe',
        )!;
        expect(cont).not.toBeNull();
        expect(cont.style.width).toBe('100%');
        expect(cont.style.maxWidth).toBe('100%');
        expect(cont.style.height).toBe('100%');
        expect(cont.style.maxHeight).toBe('100%');
        const frame = cont.querySelector<HTMLIFrameElement>(
            ':scope > iframe.lg-object',
        )!;
        expect(frame).not.toBeNull();
        expect(frame.getAttribute('src')).toBe('https://example.com/a');
        expect(frame.getAttribute('frameborder')).toBe('0');
        expect(frame.hasAttribute('allowfullscreen')).toBe(true);

        // Spinner state until the frame loads; neighbours wait for it.
        expect(current.classList.contains('lg-loaded')).toBe(true);
        expect(current.classList.contains('lg-complete')).toBe(false);
        expect(queryAll('.lg-item iframe')).toHaveLength(1);
        expect(host.log).toEqual([]);

        frame.dispatchEvent(new Event('load'));
        await flush(fixture);
        expect(current.classList.contains('lg-complete')).toBe(true);
        expect(host.log).toEqual(['slideItemLoad:0']);
        // The load releases the preload of the neighbouring slides.
        expect(queryAll('.lg-item iframe')).toHaveLength(3);
    });

    it('sizes the frame from the iframe settings', async () => {
        const fixture = TestBed.createComponent(IframeHost);
        const host = fixture.componentInstance;
        host.size.set({
            width: '80%',
            height: '75%',
            maxWidth: '960px',
            maxHeight: '600px',
        });
        await flush(fixture);
        host.gallery().openGallery(0);
        await flush(fixture);

        const cont = query('.lg-media-cont.lg-has-iframe')!;
        expect(cont.style.width).toBe('80%');
        expect(cont.style.height).toBe('75%');
        expect(cont.style.maxWidth).toBe('960px');
        expect(cont.style.maxHeight).toBe('600px');
    });

    it('titles the frame from iframeTitle, then title, then a fallback', async () => {
        const fixture = TestBed.createComponent(IframeHost);
        await flush(fixture);
        fixture.componentInstance.gallery().openGallery(0);
        await flush(fixture);
        frameOf('https://example.com/a')!.dispatchEvent(new Event('load'));
        await flush(fixture);

        expect(frameOf('https://example.com/a')!.title).toBe('Frame A');
        expect(frameOf('https://example.com/b')!.title).toBe('Slide B');
        expect(frameOf('https://example.com/c')!.title).toBe(
            'Embedded content',
        );
    });
});
