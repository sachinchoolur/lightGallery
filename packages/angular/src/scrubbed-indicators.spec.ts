/**
 * Scrubbed indicators: the counter's digits, the thumbnail ring and the
 * pager's capsule read the navigation's travel, so they move with the
 * finger and with a flight instead of jumping when the gesture ends.
 */
import { COUNTER_ROW_EM } from '@lightgallery/headless';
import { createRingDriver } from './lib/indicator-runners';
import { Component, signal, viewChild } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { withPager } from '@lightgallery/angular/plugins/pager';
import { withThumbnail } from '@lightgallery/angular/plugins/thumbnail';

import { LgGalleryComponent } from './lib/gallery.component';
import type { LgGalleryItem } from './lib/types';

// The default strip: 100 px thumbs 5 px apart.
const PITCH = 105;
const RING_BODY = 100 - 12;
// The pager row as the feature measures it: dots 22 px apart, the first
// 5 px in.
const DOT_FIRST = 5;
const DOT_PITCH = 22;

const ITEMS: LgGalleryItem[] = Array.from({ length: 10 }, (_, i) => ({
    src: `img-${i}.jpg`,
    thumb: `thumb-${i}.jpg`,
    alt: `slide ${i}`,
    caption: `Caption ${i}`,
}));

@Component({
    imports: [LgGalleryComponent],
    template: `
        <lg-gallery
            [slides]="items"
            [zoomFromOrigin]="false"
            [features]="features"
            [motion]="motion()"
        />
    `,
})
class IndicatorsHost {
    readonly gallery = viewChild.required(LgGalleryComponent);
    readonly items = ITEMS;
    readonly features = [withThumbnail(), withPager()];
    readonly motion = signal<'full' | 'reduced'>('full');
}

function firePointer(
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup',
    x: number,
): void {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: 100,
    });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'pointerType', { value: 'touch' });
    target.dispatchEvent(event);
}

async function flush(fixture: ComponentFixture<IndicatorsHost>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

async function advance(
    fixture: ComponentFixture<IndicatorsHost>,
    ms: number,
): Promise<void> {
    vi.advanceTimersByTime(ms);
    await flush(fixture);
}

const item = (index: number): HTMLElement =>
    document.querySelectorAll<HTMLElement>('.lg-item')[index]!;
const query = (selector: string): HTMLElement =>
    document.querySelector<HTMLElement>(selector)!;
// The indicators write inline transforms on their parts (a cap, the
// body, a cap): the ring's left edge is its first cap's translate, the
// length between the caps its rail's scale; the counter's column lifts
// by rows of COUNTER_ROW_EM.
const translateX = (transform: string): number =>
    parseFloat(/translate3d\(([-\d.e]+)px/.exec(transform)?.[1] ?? 'NaN');
const scaleX = (transform: string): number =>
    parseFloat(/scaleX\(([-\d.e]+)\)/.exec(transform)?.[1] ?? 'NaN');
const part = (selector: string, index: number): HTMLElement =>
    query(selector).children[index] as HTMLElement;
const roll = () => ({
    numbers: [...query('.lg-counter-roll').querySelectorAll('i')].map((i) =>
        i.getAttribute('data-lg-n'),
    ),
    offset:
        0 -
        parseFloat(
            /translate3d\(0, ([-\d.e]+)em/.exec(
                query('.lg-counter-roll').style.transform,
            )?.[1] ?? 'NaN',
        ) /
            COUNTER_ROW_EM,
});
const ringLeft = () => translateX(part('.lg-thumb-ring', 0).style.transform);
const ringWidth = () => scaleX(part('.lg-thumb-ring', 1).style.transform);
const worm = () => ({
    x: translateX(part('.lg-pager-worm', 0).style.transform),
    stretch: scaleX(part('.lg-pager-worm', 1).style.transform),
});
const text = () => query('.lg-counter-text').textContent?.trim();

describe('scrubbed indicators (Angular)', () => {
    let fixture: ComponentFixture<IndicatorsHost>;

    const open = async (motion: 'full' | 'reduced' = 'full') => {
        fixture = TestBed.createComponent(IndicatorsHost);
        fixture.componentInstance.motion.set(motion);
        await flush(fixture);
        fixture.componentInstance.gallery().openGallery(0);
        await flush(fixture);
        await advance(fixture, 450);
        document
            .querySelector<HTMLImageElement>('img.lg-image[data-index="0"]')
            ?.dispatchEvent(new Event('load'));
        await flush(fixture);
        await advance(fixture, 100);
    };

    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(
            400,
        );
        vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(
            function (this: HTMLElement) {
                if (this.classList.contains('lg-pager-cont')) {
                    return (
                        DOT_FIRST +
                        DOT_PITCH * Number(this.getAttribute('data-lg-item-id'))
                    );
                }
                return 0;
            },
        );
    });
    afterEach(() => {
        vi.runOnlyPendingTimers();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('builds the counter as a rolling column beside the stable text, with the ring and the capsule at rest', async () => {
        await open();
        const current = query('.lg-counter-current');
        expect(
            current
                .querySelector('.lg-counter-roll')!
                .getAttribute('aria-hidden'),
        ).toBe('true');
        expect(roll()).toEqual({ numbers: ['1'], offset: 0 });
        expect(text()).toBe('1');
        expect(current.textContent?.trim()).toBe('1');
        expect(current.style.minWidth).toBe('2ch');

        const ring = query('.lg-thumb-ring');
        expect(ring.parentElement!.classList.contains('lg-thumb')).toBe(true);
        expect(ring.getAttribute('aria-hidden')).toBe('true');
        expect(ringLeft()).toBe(0);
        expect(ringWidth()).toBe(RING_BODY);

        expect(query('.lg-pager-worm').getAttribute('aria-hidden')).toBe(
            'true',
        );
        expect(worm()).toEqual({ x: DOT_FIRST, stretch: 0 });
    });

    it('rolls the digits, glides the ring and stretches the capsule with a flight, landing at the commit', async () => {
        await open();
        fixture.componentInstance.gallery().nextSlide();
        await flush(fixture);
        await advance(fixture, 100);
        expect(roll().numbers).toEqual(['1', '2']);
        expect(roll().offset).toBeGreaterThan(0);
        expect(roll().offset).toBeLessThan(1);
        expect(text()).toBe('1');
        expect(ringLeft()).toBeGreaterThan(0);
        expect(ringLeft()).toBeLessThan(PITCH);
        expect(worm().stretch).toBeGreaterThan(0);

        await advance(fixture, 1500);
        expect(text()).toBe('2');
        expect(roll()).toEqual({ numbers: ['2'], offset: 0 });
        expect(ringLeft()).toBe(PITCH);
        expect(ringWidth()).toBe(RING_BODY);
        expect(worm()).toEqual({ x: DOT_FIRST + DOT_PITCH, stretch: 0 });
        expect(
            query('.lg-thumb-item[data-lg-item-id="1"]').classList.contains(
                'active',
            ),
        ).toBe(true);
    });

    it('places the ring and the capsule on the finger during a drag', async () => {
        await open();
        firePointer(item(0), 'pointerdown', 300);
        firePointer(window, 'pointermove', 280);
        firePointer(window, 'pointermove', 240);
        const travel = roll().offset;
        expect(roll().numbers).toEqual(['1', '2']);
        expect(travel).toBeGreaterThan(0);
        expect(travel).toBeLessThan(0.5);
        expect(ringLeft()).toBeCloseTo(PITCH * travel, 2);
        expect(ringWidth()).toBe(RING_BODY);
        expect(worm().x).toBe(DOT_FIRST);
        expect(worm().stretch).toBeCloseTo(DOT_PITCH * 2 * travel, 2);

        firePointer(window, 'pointerup', 240);
        await advance(fixture, 1500);
        const landed = Number(text()) - 1;
        expect(roll()).toEqual({ numbers: [String(landed + 1)], offset: 0 });
        expect(ringLeft()).toBe(PITCH * landed);
        expect(worm()).toEqual({
            x: DOT_FIRST + DOT_PITCH * landed,
            stretch: 0,
        });
    });

    it('runs the whole way on a press to a far slide', async () => {
        await open();
        fixture.componentInstance.gallery().goToSlide(5);
        await flush(fixture);
        await advance(fixture, 100);
        expect(roll().numbers).toEqual(['1', '6']);
        expect(ringLeft()).toBeGreaterThan(0);
        expect(ringLeft()).toBeLessThan(5 * PITCH);
        await advance(fixture, 1500);
        expect(roll()).toEqual({ numbers: ['6'], offset: 0 });
        expect(ringLeft()).toBe(5 * PITCH);
        expect(worm()).toEqual({ x: DOT_FIRST + 5 * DOT_PITCH, stretch: 0 });
    });

    it('jumps every indicator at the commit under reduced motion', async () => {
        await open('reduced');
        fixture.componentInstance.gallery().nextSlide();
        await flush(fixture);
        await advance(fixture, 50);
        expect(text()).toBe('1');
        expect(roll()).toEqual({ numbers: ['1'], offset: 0 });
        expect(ringLeft()).toBe(0);
        expect(worm()).toEqual({ x: DOT_FIRST, stretch: 0 });
        for (let t = 0; t < 1000 && text() !== '2'; t += 16) {
            await advance(fixture, 16);
        }
        expect(text()).toBe('2');
        await advance(fixture, 32);
        expect(roll()).toEqual({ numbers: ['2'], offset: 0 });
        expect(ringLeft()).toBe(PITCH);
        expect(worm()).toEqual({ x: DOT_FIRST + DOT_PITCH, stretch: 0 });
    });

    it('lands the ring after a stalled frame instead of replaying the pause', () => {
        // The driver alone: a ring with its three parts, a glide of three
        // thumbs, two frames, then 600 ms with no frame (an image decode,
        // a tab in the background). The next frame covers the pause, up
        // to the snap spring's own settle, so the ring is on the thumb at
        // once instead of replaying the pause at normal speed.
        const el = document.createElement('span');
        el.innerHTML = '<i></i><i></i><i></i>';
        document.body.appendChild(el);
        const driver = createRingDriver({
            el: () => el,
            thumbWidth: () => RING_BODY + 12,
            xAt: (position) => position * PITCH,
            motion: () => 'full',
        });
        const left = () =>
            translateX((el.children[0] as HTMLElement).style.transform);
        driver.move(0, 'jump');
        driver.move(3, 'glide');
        vi.advanceTimersByTime(32);
        expect(left()).toBeGreaterThan(0);
        expect(left()).toBeLessThan(1.5 * PITCH);
        vi.setSystemTime(Date.now() + 600);
        vi.advanceTimersByTime(16);
        expect(left()).toBeGreaterThan(3 * PITCH * 0.98);
        vi.advanceTimersByTime(300);
        expect(left()).toBe(3 * PITCH);
        driver.stop();
        el.remove();
    });
});
