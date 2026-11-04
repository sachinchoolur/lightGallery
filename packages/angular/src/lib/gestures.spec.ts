import { Component, signal, viewChild, type DoCheck } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { GalleryMode } from '@lightgallery/headless';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LgGalleryComponent } from './gallery.component';
import { LgGalleryRuntime } from './runtime';
import type { LgGalleryItem, SlideEventDetail } from './types';

const ITEMS: LgGalleryItem[] = [
    { src: 'a.jpg', alt: 'a' },
    { src: 'b.jpg', alt: 'b' },
    { src: 'c.jpg', alt: 'c' },
    { src: 'd.jpg', alt: 'd' },
    { src: 'e.jpg', alt: 'e' },
];

const SPEED = 400;
// A press flies the slides on a spring; this is past its rest.
const FLIGHT_SETTLE = 700;

/**
 * Change-detection probe: `ngDoCheck` runs on
 * every application tick that reaches this non-OnPush component, so a
 * pointermove storm must leave the counter untouched.
 */
@Component({
    selector: 'cd-probe',
    template: '',
})
class CdProbe implements DoCheck {
    static checks = 0;

    ngDoCheck(): void {
        CdProbe.checks++;
    }
}

@Component({
    imports: [LgGalleryComponent, CdProbe],
    template: `
        <cd-probe />
        <lg-gallery
            [slides]="items"
            [zoomFromOrigin]="false"
            [mode]="mode()"
            [mousewheel]="true"
            [direction]="direction()"
            [closable]="closable()"
            (afterSlide)="afterSlides.push($event)"
        />
    `,
})
class GestureHost {
    readonly gallery = viewChild.required(LgGalleryComponent);
    readonly items = ITEMS;
    readonly mode = signal<GalleryMode>('lg-slide');
    readonly direction = signal<'ltr' | 'rtl' | 'auto' | undefined>(undefined);
    readonly closable = signal(true);
    readonly afterSlides: SlideEventDetail[] = [];
}

function query(selector: string): HTMLElement | null {
    return document.querySelector(selector);
}

async function flush(fixture: ComponentFixture<GestureHost>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

async function advance(
    fixture: ComponentFixture<GestureHost>,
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
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    init: {
        x?: number;
        y?: number;
        pointerId?: number;
        pointerType?: string;
    },
): void {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: init.x ?? 0,
        clientY: init.y ?? 0,
    });
    Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 });
    Object.defineProperty(event, 'pointerType', {
        value: init.pointerType ?? 'touch',
    });
    target.dispatchEvent(event);
}

async function openAndLoad(
    fixture: ComponentFixture<GestureHost>,
): Promise<void> {
    fixture.componentInstance.gallery().openGallery(0);
    await flush(fixture);
    await advance(fixture, 450);
    const img = document.querySelector<HTMLImageElement>(
        'img.lg-image[data-index="0"]',
    )!;
    img.dispatchEvent(new Event('load'));
    await flush(fixture);
}

function currentSlide(): HTMLElement {
    return query('.lg-item.lg-current')!;
}

describe('LgGesturesDirective', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        CdProbe.checks = 0;
    });
    afterEach(() => {
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
    });

    it('tap release spares a flight-owned slide, still cleans the rest', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        await openAndLoad(fixture);
        const cur = currentSlide();
        const other =
            document.querySelectorAll<HTMLElement>('.lg-item')[1] ?? cur;
        // Simulate the backdrop-tap close interleave: the closing
        // transform is already painted (real events drain microtasks
        // between the outer closeOnTap listener and this window
        // release) when the tap's restore runs.
        cur.classList.add('lg-start-end-progress');
        cur.style.transform =
            'translate3d(-100px, -50px, 0) scale3d(0.2, 0.2, 1)';
        if (other !== cur) {
            other.style.transform = 'translate3d(50px, 0, 0)';
        }

        firePointer(cur, 'pointerdown', { x: 40, y: 200 });
        firePointer(window, 'pointerup', { x: 40, y: 200 });

        // The flight keeps its transform; stray drag leftovers clear.
        expect(cur.style.transform).toContain('scale3d(0.2');
        if (other !== cur) {
            expect(other.style.transform).toBe('');
        }
        cur.classList.remove('lg-start-end-progress');
        cur.style.transform = '';
    });

    it('follows the finger with direct DOM writes — zero CD per move — and commits past the threshold', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        const host = fixture.componentInstance;
        await openAndLoad(fixture);

        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await flush(fixture);
        // Drag start assigned neighbor position classes (the one render).
        expect(query('.lg-item.lg-next-slide')).not.toBeNull();

        const checksBefore = CdProbe.checks;
        firePointer(window, 'pointermove', { x: 180, y: 100 });
        expect(item.style.transform).toBe('translate3d(-20px, 0px, 0px)');
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            true,
        );
        // Pointermove storm: transforms are written directly to the DOM;
        // no signal writes, no change detection.
        for (let x = 179; x >= 120; x--) {
            firePointer(window, 'pointermove', { x, y: 100 });
        }
        expect(item.style.transform).toBe('translate3d(-80px, 0px, 0px)');
        await fixture.whenStable();
        expect(CdProbe.checks).toBe(checksBefore);

        firePointer(window, 'pointerup', { x: 120, y: 100 });
        await flush(fixture);
        // Inline transforms and drag classes are handed back to Angular.
        expect(item.style.transform).toBe('');
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            false,
        );
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(fixture, SPEED + 100);
        expect(host.afterSlides).toEqual([
            { index: 1, prevIndex: 0, fromTouch: true, fromThumb: false },
        ]);
    });

    it('snaps the released slide home before transitions come back', async () => {
        // The inline transform has to go while transition-property is
        // still none. Handing back first animates the snap, and the
        // outgoing slide is seen drifting toward the centre while its
        // fade is still running.
        // A custom transition does not follow the finger: the forced lg-slide
        // geometry must be gone by the hand-back too, or the slides animate
        // between the two modes.
        const fixture = TestBed.createComponent(GestureHost);
        fixture.componentInstance.mode.set('lg-custom' as GalleryMode);
        await openAndLoad(fixture);
        const item = currentSlide();
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await flush(fixture);
        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });

        const outer = query('.lg-outer')!;
        let transformAtHandback: string | undefined;
        let slideModeAtHandback: boolean | undefined;
        const realRemove = outer.classList.remove.bind(outer.classList);
        vi.spyOn(outer.classList, 'remove').mockImplementation(
            (...names: string[]) => {
                if (names.includes('lg-dragging')) {
                    transformAtHandback = item.style.transform;
                    slideModeAtHandback = outer.classList.contains('lg-slide');
                }
                realRemove(...names);
            },
        );

        vi.advanceTimersByTime(2000);
        await flush(fixture);
        expect(transformAtHandback).toBe('');
        expect(slideModeAtHandback).toBe(false);
        expect(item.style.transform).toBe('');
    });

    it('snaps back below the swipe threshold', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        await openAndLoad(fixture);

        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await flush(fixture);
        firePointer(window, 'pointermove', { x: 182, y: 100 });
        expect(item.style.transform).toBe('translate3d(-18px, 0px, 0px)');
        firePointer(window, 'pointerup', { x: 182, y: 100 });
        await flush(fixture);

        expect(item.style.transform).toBe('');
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('1');
    });

    it('stands down when a second pointer arrives (pinch seam) or the lock is claimed', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        await openAndLoad(fixture);
        const runtime = fixture.debugElement
            .query((el) => el.name === 'lg-gallery')!
            .injector.get(LgGalleryRuntime);

        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100, pointerId: 1 });
        firePointer(item, 'pointerdown', { x: 300, y: 100, pointerId: 2 });
        expect(runtime.gestureSeam.pointers.length).toBe(2);
        firePointer(window, 'pointermove', { x: 100, y: 100, pointerId: 1 });
        expect(item.style.transform).toBe('');
        // Same order the browser reports a released pinch: the second finger
        // first, then the session pointer (which detaches the listeners —
        // React-parity behavior; zoom tracks its own pointers when locked).
        firePointer(window, 'pointerup', { x: 300, y: 100, pointerId: 2 });
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 1 });
        await flush(fixture);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('1');
        expect(runtime.gestureSeam.pointers.length).toBe(0);

        // A claimed lock (zoom pinch) blocks new sessions.
        runtime.gestureSeam.claim('pinch');
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 100, y: 100 });
        expect(item.style.transform).toBe('');
        runtime.gestureSeam.claim(null);
    });

    it('fades the backdrop on vertical drag and closes past the threshold', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        await openAndLoad(fixture);

        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await flush(fixture);
        firePointer(window, 'pointermove', { x: 200, y: 120 });
        firePointer(window, 'pointermove', { x: 200, y: 460 });
        const backdrop = query('.lg-backdrop')!;
        expect(backdrop.style.opacity).not.toBe('');
        expect(Number(backdrop.style.opacity)).toBeLessThan(1);
        expect(item.style.transform).toContain('scale3d');
        expect(query('.lg-outer')!.classList.contains('lg-hide-items')).toBe(
            true,
        );

        firePointer(window, 'pointerup', { x: 200, y: 460 });
        await flush(fixture);
        // The release flings the slide home on springs: the backdrop
        // follows the flight instead of snapping, then everything is
        // returned once the springs rest and the close finishes.
        expect(Number(backdrop.style.opacity)).toBeLessThan(1);
        expect(item.style.transform).toContain('scale3d');
        vi.advanceTimersByTime(2000);
        await flush(fixture);
        expect(backdrop.style.opacity).toBe('');
        expect(query('.lg-container.lg-show')).toBeNull();
    });

    it('restores a sub-threshold vertical drag without closing', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        await openAndLoad(fixture);

        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await flush(fixture);
        firePointer(window, 'pointermove', { x: 200, y: 120 });
        firePointer(window, 'pointermove', { x: 200, y: 160 });
        firePointer(window, 'pointerup', { x: 200, y: 160 });
        // The release spring glides everything home, then restores.
        vi.advanceTimersByTime(2000);
        await flush(fixture);

        expect(query('.lg-container')).not.toBeNull();
        expect(query('.lg-backdrop')!.style.opacity).toBe('');
        expect(item.style.transform).toBe('');
    });

    it('does not move a vertical drag when the gallery cannot close', async () => {
        // closable:false (the inline setup) forces swipeToClose off, so
        // the drag applies nothing; springing on release would jump the
        // slide to the drag offset and animate it back.
        const fixture = TestBed.createComponent(GestureHost);
        fixture.componentInstance.closable.set(false);
        await openAndLoad(fixture);

        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await flush(fixture);
        firePointer(window, 'pointermove', { x: 200, y: 180 });
        firePointer(window, 'pointermove', { x: 200, y: 260 });
        expect(item.style.transform).toBe('');
        firePointer(window, 'pointerup', { x: 200, y: 260 });
        vi.advanceTimersByTime(2000);
        await flush(fixture);

        expect(item.style.transform).toBe('');
        expect(query('.lg-backdrop')!.style.opacity).toBe('');
    });

    it('springs the slide change and restores the forced slide mode at settle', async () => {
        // A custom transition does not follow the finger: the commit must force
        // lg-slide for the flight and hand it back only when the spring
        // settles (not on a timer).
        const fixture = TestBed.createComponent(GestureHost);
        fixture.componentInstance.mode.set('lg-custom' as GalleryMode);
        await openAndLoad(fixture);

        const item = currentSlide();
        // jsdom measures 0 — a real width routes the release through the
        // navigation spring instead of the degenerate fallback.
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await flush(fixture);
        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        await flush(fixture);

        const outer = query('.lg-outer')!;
        // Navigation commits immediately...
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');
        expect(outer.classList.contains('lg-custom')).toBe(true);
        expect(outer.classList.contains('lg-slide')).toBe(true);
        // ...while the spring still owns the visuals: the outgoing slide
        // keeps its inline transform, transitions are opted out inline.
        expect(item.style.transform).not.toBe('');
        expect(item.style.transitionProperty).toBe('none');

        await advance(fixture, 2000);
        // Settle hands everything back to Angular.
        expect(item.style.transform).toBe('');
        expect(item.style.transitionProperty).toBe('');
        expect(outer.classList.contains('lg-slide')).toBe(false);
    });

    it('scrubs a crossfade mode under the finger and springs it home in its own geometry', async () => {
        // lg-fade follows the finger: opacity moves between the current
        // slide and the one the drag reveals, lg-slide is never forced,
        // and the release spring lands on the mode's own resting state.
        const fixture = TestBed.createComponent(GestureHost);
        fixture.componentInstance.mode.set('lg-fade');
        await openAndLoad(fixture);
        const item = currentSlide();
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await flush(fixture);
        const next = query('.lg-item.lg-next-slide')!;
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        expect(item.style.opacity).toBe('0.8');
        expect(item.style.transform).toBe('translate3d(-3.5%, 0%, 0)');
        expect(next.style.opacity).toBe('0.2');
        expect(next.style.transform).toBe('translate3d(14%, 0%, 0)');
        const outer = query('.lg-outer')!;
        expect(outer.classList.contains('lg-slide')).toBe(false);

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        await flush(fixture);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');
        expect(outer.classList.contains('lg-slide')).toBe(false);
        expect(item.style.transitionProperty).toBe('none');

        await advance(fixture, 2000);
        expect(item.style.opacity).toBe('');
        expect(next.style.opacity).toBe('');
        expect(item.style.transform).toBe('');
        expect(outer.classList.contains('lg-slide')).toBe(false);
    });

    it('moves the parallax frame with the finger and its photo at half speed, home at rest', async () => {
        // lg-parallax: the slide frame is pinned to the finger and the
        // photo wrap inside counters half of it; the neighbour's photo
        // rests half a width toward the centre. At rest the wraps go
        // back to the stylesheet with the slides.
        const fixture = TestBed.createComponent(GestureHost);
        fixture.componentInstance.mode.set('lg-parallax');
        await openAndLoad(fixture);
        const item = currentSlide();
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        const wrap = item.querySelector<HTMLElement>('.lg-img-wrap')!;
        expect(wrap).not.toBeNull();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await flush(fixture);
        const next = query('.lg-item.lg-next-slide')!;
        const nextWrap = next.querySelector<HTMLElement>('.lg-img-wrap')!;
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        expect(item.style.transform).toBe('translate3d(-10%, 0%, 0)');
        expect(wrap.style.transform).toBe('translate3d(5%, 0%, 0)');
        expect(next.style.transform).toBe('translate3d(90%, 0%, 0)');
        expect(nextWrap.style.transform).toBe('translate3d(-45%, 0%, 0)');
        const outer = query('.lg-outer')!;
        expect(outer.classList.contains('lg-slide')).toBe(false);

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        await flush(fixture);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(fixture, 2000);
        expect(item.style.transform).toBe('');
        expect(wrap.style.transform).toBe('');
        expect(next.style.transform).toBe('');
        expect(nextWrap.style.transform).toBe('');
    });

    it('wipes the next photo in behind a lit cut in lg-wipe, the photo still, home at rest', async () => {
        // lg-wipe: the next card is a window pinned to the finger whose
        // photo wrap counters all of its travel; the cut's edge is lit
        // through --lg-shade. The current photo drifts and dims in
        // place, its wrap at the identity. At rest every inline style
        // is gone, wraps and edge with it.
        const fixture = TestBed.createComponent(GestureHost);
        fixture.componentInstance.mode.set('lg-wipe');
        await openAndLoad(fixture);
        const item = currentSlide();
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        const wrap = item.querySelector<HTMLElement>('.lg-img-wrap')!;
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await flush(fixture);
        const next = query('.lg-item.lg-next-slide')!;
        const nextWrap = next.querySelector<HTMLElement>('.lg-img-wrap')!;
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        expect(item.style.transform).toBe('translate3d(-1.5%, 0%, 0)');
        expect(item.style.opacity).toBe('0.96');
        expect(wrap.style.transform).toBe('translate3d(0%, 0%, 0)');
        expect(item.style.getPropertyValue('--lg-shade')).toBe('0');
        expect(next.style.transform).toBe('translate3d(90%, 0%, 0)');
        expect(nextWrap.style.transform).toBe('translate3d(-90%, 0%, 0)');
        expect(next.style.getPropertyValue('--lg-shade')).toBe('1');
        const outer = query('.lg-outer')!;
        expect(outer.classList.contains('lg-slide')).toBe(false);

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        await flush(fixture);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(fixture, 2000);
        expect(item.style.transform).toBe('');
        expect(wrap.style.transform).toBe('');
        expect(next.style.transform).toBe('');
        expect(nextWrap.style.transform).toBe('');
        expect(next.style.getPropertyValue('--lg-shade')).toBe('');
    });

    it('slides the next card over the current one in lg-stack, shade and all, home at rest', async () => {
        // lg-stack: the next card is pinned to the finger and casts the
        // edge shade (the --lg-shade property the stylesheet draws from);
        // the current card drifts, shrinks and dims toward its covered
        // rest. At rest every inline style is gone, the shade with it.
        const fixture = TestBed.createComponent(GestureHost);
        fixture.componentInstance.mode.set('lg-stack');
        await openAndLoad(fixture);
        const item = currentSlide();
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await flush(fixture);
        const next = query('.lg-item.lg-next-slide')!;
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        expect(item.style.transform).toBe(
            'scale3d(0.994, 0.994, 1) translate3d(-2.2%, 0%, 0)',
        );
        expect(item.style.opacity).toBe('0.95');
        expect(item.style.getPropertyValue('--lg-shade')).toBe('0');
        expect(next.style.transform).toBe(
            'scale3d(1, 1, 1) translate3d(90%, 0%, 0)',
        );
        expect(next.style.getPropertyValue('--lg-shade')).toBe('0.3');
        const outer = query('.lg-outer')!;
        expect(outer.classList.contains('lg-slide')).toBe(false);

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        await flush(fixture);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(fixture, 2000);
        expect(item.style.transform).toBe('');
        expect(item.style.getPropertyValue('--lg-shade')).toBe('');
        expect(next.style.transform).toBe('');
        expect(next.style.getPropertyValue('--lg-shade')).toBe('');
    });

    it('renders a mode removed in 3.1 as lg-slide and warns once', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const fixture = TestBed.createComponent(GestureHost);
        fixture.componentInstance.mode.set('lg-tube' as GalleryMode);
        await openAndLoad(fixture);
        const outer = query('.lg-outer')!;
        expect(outer.classList.contains('lg-slide')).toBe(true);
        expect(outer.classList.contains('lg-tube')).toBe(false);
        const removed = warn.mock.calls.filter((call) =>
            String(call[0]).includes('"lg-tube"'),
        );
        expect(removed).toHaveLength(1);
        expect(String(removed[0]![0])).toContain(
            '/docs/migration/#transition-modes',
        );
        warn.mockRestore();
    });

    it('navigates on mousewheel, throttled to one slide per second', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        await openAndLoad(fixture);
        const outer = query('.lg-outer')!;

        outer.dispatchEvent(
            new WheelEvent('wheel', { deltaY: 100, cancelable: true }),
        );
        // The index commits at the flight's midpoint, a few frames in.
        await advance(fixture, 150);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        // Within the 1000ms throttle window: ignored.
        outer.dispatchEvent(
            new WheelEvent('wheel', { deltaY: 100, cancelable: true }),
        );
        // The index commits at the flight's midpoint, a few frames in.
        await advance(fixture, 150);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(fixture, 1100);
        outer.dispatchEvent(
            new WheelEvent('wheel', { deltaY: -100, cancelable: true }),
        );
        // The index commits at the flight's midpoint, a few frames in.
        await advance(fixture, 150);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('1');
    });

    it('navigates with arrow keys when keyPress is on', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        await openAndLoad(fixture);

        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowRight' }),
        );
        // The index commits at the flight's midpoint, a few frames in.
        await advance(fixture, 150);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(fixture, FLIGHT_SETTLE);
        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowLeft' }),
        );
        // The index commits at the flight's midpoint, a few frames in.
        await advance(fixture, 150);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('1');
    });

    it('mirrors the physical arrows and stamps dir in rtl', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        fixture.componentInstance.direction.set('rtl');
        await openAndLoad(fixture);

        expect(query('.lg-container')!.getAttribute('dir')).toBe('rtl');
        // ArrowLeft advances in RTL (the strip flows right-to-left).
        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowLeft' }),
        );
        // The index commits at the flight's midpoint, a few frames in.
        await advance(fixture, 150);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(fixture, FLIGHT_SETTLE);
        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowRight' }),
        );
        // The index commits at the flight's midpoint, a few frames in.
        await advance(fixture, 150);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('1');
    });

    it('destroy mid-drag removes the window listeners', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        await openAndLoad(fixture);

        const item = currentSlide();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await flush(fixture);
        firePointer(window, 'pointermove', { x: 150, y: 100 });
        expect(item.style.transform).not.toBe('');

        const removeSpy = vi.spyOn(window, 'removeEventListener');
        fixture.destroy();
        const removed = removeSpy.mock.calls.map((call) => call[0]);
        expect(removed).toContain('pointermove');
        expect(removed).toContain('pointerup');
        expect(removed).toContain('pointercancel');
        removeSpy.mockRestore();
        // A stray move after destroy must be a no-op, not an error.
        firePointer(window, 'pointermove', { x: 100, y: 100 });
        expect(query('.lg-container')).toBeNull();
    });
});

describe('catch mid-flight', () => {
    // A press flies the slides on the position engine; the finger can
    // land on the flight and drag it on or back from where it is.
    const widen = (): void => {
        document.querySelectorAll<HTMLElement>('.lg-item').forEach((item) => {
            Object.defineProperty(item, 'offsetWidth', {
                value: 400,
                configurable: true,
            });
        });
    };
    const counter = (): string =>
        query('.lg-counter-current')!.textContent!.trim();
    const untilCounter = async (
        fixture: ComponentFixture<GestureHost>,
        text: string,
    ): Promise<void> => {
        for (let t = 0; t < 1200 && counter() !== text; t += 16) {
            await advance(fixture, 16);
        }
    };

    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
    });

    it('takes a flight over where it is, without a jump, and lets it go home', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        const host = fixture.componentInstance;
        await openAndLoad(fixture);
        widen();
        host.gallery().nextSlide();
        await advance(fixture, 100);
        expect(counter()).toBe('1');
        const item = currentSlide();
        const frame = item.style.transform;
        expect(frame).not.toBe('');

        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await advance(fixture, 48);
        expect(item.style.transform).toBe(frame);
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            true,
        );

        firePointer(window, 'pointermove', { x: 260, y: 100 });
        expect(item.style.transform).not.toBe(frame);
        firePointer(window, 'pointerup', { x: 260, y: 100 });
        await advance(fixture, 2000);
        expect(counter()).toBe('1');
        expect(item.classList.contains('lg-current')).toBe(true);
        expect(item.style.transform).toBe('');
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            false,
        );
        expect(host.afterSlides).toEqual([]);
    });

    it('dragged back across the midpoint after the commit, navigates back', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        const host = fixture.componentInstance;
        await openAndLoad(fixture);
        widen();
        const item = currentSlide();
        host.gallery().nextSlide();
        await untilCounter(fixture, '2');
        expect(counter()).toBe('2');

        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 500, y: 100 });
        await flush(fixture);
        // Back across the midpoint: the index commits back at once.
        expect(counter()).toBe('1');
        expect(host.afterSlides).toEqual([]);

        firePointer(window, 'pointerup', { x: 500, y: 100 });
        await advance(fixture, 2000);
        expect(counter()).toBe('1');
        expect(item.classList.contains('lg-current')).toBe(true);
        expect(item.style.transform).toBe('');
        expect(host.afterSlides).toEqual([
            { index: 0, prevIndex: 1, fromTouch: false, fromThumb: false },
        ]);
    });

    it('catches on the stage between the slides while a flight runs', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        const host = fixture.componentInstance;
        await openAndLoad(fixture);
        widen();
        const outgoing = currentSlide();
        host.gallery().nextSlide();
        await advance(fixture, 100);
        // The gutter between two moving slides is under the finger: the
        // pointer lands on the stage itself, and still catches the flight.
        const stage = query('.lg-inner')!;
        firePointer(stage, 'pointerdown', { x: 200, y: 100 });
        await advance(fixture, 48);
        const frame = outgoing.style.transform;
        expect(frame).not.toBe('');
        firePointer(window, 'pointermove', { x: 200, y: 100 });
        expect(outgoing.style.transform).toBe(frame);
        firePointer(window, 'pointermove', { x: 240, y: 100 });
        expect(outgoing.style.transform).not.toBe(frame);
        firePointer(window, 'pointerup', { x: 240, y: 100 });
        await advance(fixture, 2000);
        expect(outgoing.style.transform).toBe('');
    });

    it('thrown on, goes beyond the slide it was heading for', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        const host = fixture.componentInstance;
        await openAndLoad(fixture);
        widen();
        const item = currentSlide();
        host.gallery().nextSlide();
        await advance(fixture, 100);
        // A swipe of the finger's own during the flight counts one more
        // slide from the one the flight was heading for: the flight lands
        // there and a new one leaves for the slide beyond.
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointermove', { x: 40, y: 100 });
        firePointer(window, 'pointerup', { x: 40, y: 100 });
        await advance(fixture, 2500);
        expect(counter()).toBe('3');
        expect(currentSlide().style.transform).toBe('');
        expect(host.afterSlides).toEqual([
            { index: 1, prevIndex: 0, fromTouch: false, fromThumb: false },
            { index: 2, prevIndex: 1, fromTouch: false, fromThumb: false },
        ]);
    });

    it('scrubs the caption bar with the travel', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        const host = fixture.componentInstance;
        await openAndLoad(fixture);
        widen();
        const caption = query('.lg-components .lg-sub-html')!;
        host.gallery().nextSlide();
        await advance(fixture, 100);
        // Before the midpoint: the caption fades, no rise.
        expect(counter()).toBe('1');
        const fading = parseFloat(caption.style.opacity);
        expect(fading).toBeGreaterThan(0);
        expect(fading).toBeLessThan(1);
        expect(caption.style.transform).toBe('');

        await untilCounter(fixture, '2');
        // After it: the arriving caption rises in.
        expect(parseFloat(caption.style.opacity)).toBeLessThan(1);
        expect(caption.style.transform).toMatch(
            /translate3d\(0, [\d.]+px, 0\)/,
        );

        await advance(fixture, 2000);
        expect(caption.style.opacity).toBe('');
        expect(caption.style.transform).toBe('');
    });
});

describe('catching a release spring', () => {
    const widen = (): void => {
        document.querySelectorAll<HTMLElement>('.lg-item').forEach((item) => {
            Object.defineProperty(item, 'offsetWidth', {
                value: 400,
                configurable: true,
            });
        });
    };
    const counter = (): string =>
        query('.lg-counter-current')!.textContent!.trim();

    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
    });

    it('swiped on, a caught spring goes to the slide beyond', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        const host = fixture.componentInstance;
        await openAndLoad(fixture);
        widen();
        const outgoing = currentSlide();
        firePointer(outgoing, 'pointerdown', { x: 300, y: 100 });
        firePointer(window, 'pointermove', { x: 240, y: 100 });
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        firePointer(window, 'pointerup', { x: 160, y: 100 });
        await flush(fixture);
        expect(counter()).toBe('2');
        // Past the midpoint: the arriving slide is the one on screen.
        await advance(fixture, 200);
        const arriving = currentSlide();
        // A second swipe, caught and carried on: a drag past the
        // threshold in the same direction.
        firePointer(arriving, 'pointerdown', { x: 300, y: 100 });
        await advance(fixture, 16);
        firePointer(window, 'pointermove', { x: 240, y: 100 });
        await advance(fixture, 16);
        firePointer(window, 'pointermove', { x: 180, y: 100 });
        firePointer(window, 'pointerup', { x: 180, y: 100 });
        await advance(fixture, 2500);
        // Not the wall at the end of the pair: the slide beyond.
        expect(counter()).toBe('3');
        expect(currentSlide().style.transform).toBe('');
        expect(host.afterSlides[host.afterSlides.length - 1]).toEqual({
            index: 2,
            prevIndex: 1,
            fromTouch: false,
            fromThumb: false,
        });
    });

    it('swiped back twice, a flight sent back goes behind the slide it left', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        const host = fixture.componentInstance;
        await openAndLoad(fixture);
        widen();
        const swipe = async (from: number, to: number) => {
            firePointer(currentSlide(), 'pointerdown', { x: from, y: 100 });
            await advance(fixture, 16);
            firePointer(window, 'pointermove', { x: (from + to) / 2, y: 100 });
            await advance(fixture, 16);
            firePointer(window, 'pointermove', { x: to, y: 100 });
            firePointer(window, 'pointerup', { x: to, y: 100 });
        };
        await swipe(300, 160);
        await flush(fixture);
        expect(counter()).toBe('2');
        await advance(fixture, 200);
        // A second swipe on: the flight goes beyond, to slide 3.
        await swipe(300, 180);
        await advance(fixture, 200);
        expect(counter()).toBe('3');
        // A swipe back, caught with slide 3 on screen: the flight turns
        // around toward slide 2.
        await swipe(100, 220);
        await advance(fixture, 150);
        expect(counter()).toBe('2');
        // Another swipe back while it flies back: not the wall at slide 2
        // but the slide behind it.
        await swipe(100, 220);
        await advance(fixture, 2500);
        expect(counter()).toBe('1');
        expect(currentSlide().style.transform).toBe('');
        expect(host.afterSlides[host.afterSlides.length - 1]).toEqual({
            index: 0,
            prevIndex: 1,
            fromTouch: false,
            fromThumb: false,
        });
    });

    it('takes the spring over where it is and a throw back lands on the slide the swipe left', async () => {
        const fixture = TestBed.createComponent(GestureHost);
        const host = fixture.componentInstance;
        await openAndLoad(fixture);
        widen();
        const outgoing = currentSlide();
        firePointer(outgoing, 'pointerdown', { x: 300, y: 100 });
        firePointer(window, 'pointermove', { x: 240, y: 100 });
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        firePointer(window, 'pointerup', { x: 160, y: 100 });
        await flush(fixture);
        expect(counter()).toBe('2');
        await advance(fixture, 40);
        const frame = outgoing.style.transform;
        expect(frame).not.toBe('');

        firePointer(outgoing, 'pointerdown', { x: 200, y: 100 });
        await advance(fixture, 48);
        expect(outgoing.style.transform).toBe(frame);
        firePointer(window, 'pointermove', { x: 360, y: 100 });
        firePointer(window, 'pointermove', { x: 520, y: 100 });
        firePointer(window, 'pointerup', { x: 520, y: 100 });
        await advance(fixture, 2000);
        expect(counter()).toBe('1');
        expect(outgoing.classList.contains('lg-current')).toBe(true);
        expect(outgoing.style.transform).toBe('');
        expect(host.afterSlides[host.afterSlides.length - 1]).toEqual({
            index: 0,
            prevIndex: 1,
            fromTouch: false,
            fromThumb: false,
        });
    });
});
