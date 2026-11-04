/**
 * Scrubbed indicators: the counter's digits, the thumbnail ring and the
 * pager's capsule read the navigation's travel, so they move with the
 * finger and with a flight instead of jumping when the gesture ends.
 */
import { COUNTER_ROW_EM } from '@lightgallery/headless';
import { createRingDriver } from './indicatorRunners';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LightGallery } from './LightGallery';
import Pager from './plugins/pager';
import Thumbnail from './plugins/thumbnail';
import type { GalleryItem, LightGalleryRefHandle } from './types';
import { createRef } from 'react';

// The default strip: 100 px thumbs 5 px apart.
const PITCH = 105;
const RING_BODY = 100 - 12;
// The pager row as the plugin measures it: dots 22 px apart, the first
// 5 px in.
const DOT_FIRST = 5;
const DOT_PITCH = 22;

const slides: GalleryItem[] = Array.from({ length: 10 }, (_, i) => ({
    src: `img-${i}.jpg`,
    thumb: `thumb-${i}.jpg`,
    alt: `slide ${i}`,
    caption: `Caption ${i}`,
}));

function tick(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
}

// One long act swallows the renders a flight's commit queues, and the
// settle then reads a stale index: run a long stretch in short acts.
function run(ms: number) {
    for (let t = 0; t < ms; t += 50) {
        tick(50);
    }
}

function firePointer(
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup',
    x: number,
) {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: 100,
    });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'pointerType', { value: 'touch' });
    Object.defineProperty(event, 'isPrimary', { value: true });
    act(() => {
        target.dispatchEvent(event);
    });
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

describe('scrubbed indicators (React)', () => {
    let handle: ReturnType<typeof createRef<LightGalleryRefHandle>>;

    const open = (props: Record<string, unknown> = {}) => {
        handle = createRef<LightGalleryRefHandle>();
        render(
            <LightGallery
                ref={handle}
                slides={slides}
                plugins={[Thumbnail, Pager]}
                zoomFromOrigin={false}
                open={true}
                onClose={() => undefined}
                {...props}
            />,
        );
        tick(450);
        fireEvent.load(document.querySelector('img.lg-image[data-index="0"]')!);
        tick(100);
    };

    beforeEach(() => {
        vi.useFakeTimers();
        // jsdom has no layout: the slides need a width for a drag to
        // mean anything, and the pager's dots a place in their row.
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
        act(() => {
            vi.runOnlyPendingTimers();
        });
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('builds the counter as a rolling column beside the stable text, with the ring and the capsule at rest', () => {
        open();
        const current = query('.lg-counter-current');
        expect(current.querySelector('.lg-counter-roll')).toHaveAttribute(
            'aria-hidden',
            'true',
        );
        expect(roll()).toEqual({ numbers: ['1'], offset: 0 });
        expect(query('.lg-counter-text').textContent).toBe('1');
        expect(query('.lg-counter-current').textContent).toBe('1');
        expect(current.style.minWidth).toBe('2ch');

        const ring = query('.lg-thumb-ring');
        expect(ring.parentElement).toHaveClass('lg-thumb');
        expect(ring).toHaveAttribute('aria-hidden', 'true');
        expect(ringLeft()).toBe(0);
        expect(ringWidth()).toBe(RING_BODY);

        expect(query('.lg-pager-worm')).toHaveAttribute('aria-hidden', 'true');
        expect(worm()).toEqual({ x: DOT_FIRST, stretch: 0 });
    });

    it('rolls the digits, glides the ring and stretches the capsule with a flight, landing at the commit', () => {
        open();
        fireEvent.click(screen.getByLabelText('Next slide'));
        tick(100);
        // Next rolls up: the arriving number waits below.
        expect(roll().numbers).toEqual(['1', '2']);
        expect(roll().offset).toBeGreaterThan(0);
        expect(roll().offset).toBeLessThan(1);
        expect(query('.lg-counter-text').textContent).toBe('1');
        // The ring follows the position on its own spring (its centre:
        // the stretch widens it about the thumb).
        const centre = ringLeft() + (ringWidth() - RING_BODY) / 2;
        expect(centre).toBeGreaterThan(0);
        expect(centre).toBeLessThan(PITCH);
        // The capsule stretches from the first dot.
        expect(worm().stretch).toBeGreaterThan(0);

        run(1500);
        expect(query('.lg-counter-text').textContent).toBe('2');
        expect(roll()).toEqual({ numbers: ['2'], offset: 0 });
        expect(ringLeft()).toBe(PITCH);
        expect(ringWidth()).toBe(RING_BODY);
        expect(worm()).toEqual({ x: DOT_FIRST + DOT_PITCH, stretch: 0 });
        expect(query('.lg-thumb-item[data-lg-item-id="1"]')).toHaveClass(
            'active',
        );
        expect(query('.lg-pager-cont[data-lg-item-id="1"]')).toHaveClass(
            'lg-pager-active',
        );
    });

    it('places the ring and the capsule on the finger during a drag', () => {
        open();
        firePointer(item(0), 'pointerdown', 300);
        firePointer(window, 'pointermove', 280);
        firePointer(window, 'pointermove', 240);
        const travel = roll().offset;
        expect(roll().numbers).toEqual(['1', '2']);
        expect(travel).toBeGreaterThan(0);
        expect(travel).toBeLessThan(0.5);
        // A drag places the ring directly, no stretch.
        expect(ringLeft()).toBeCloseTo(PITCH * travel, 2);
        expect(ringWidth()).toBe(RING_BODY);
        // The leading edge runs ahead over the first half.
        expect(worm().x).toBe(DOT_FIRST);
        expect(worm().stretch).toBeCloseTo(DOT_PITCH * 2 * travel, 2);

        firePointer(window, 'pointerup', 240);
        // The release spring, then the ring's own glide to the landing.
        run(2500);
        const landed = Number(query('.lg-counter-text').textContent) - 1;
        expect(roll()).toEqual({ numbers: [String(landed + 1)], offset: 0 });
        expect(ringLeft()).toBe(PITCH * landed);
        expect(worm()).toEqual({
            x: DOT_FIRST + DOT_PITCH * landed,
            stretch: 0,
        });
    });

    it('runs the whole way on a press to a far slide', () => {
        open();
        act(() => {
            handle.current!.goToSlide(5);
        });
        tick(100);
        expect(roll().numbers).toEqual(['1', '6']);
        const centre = ringLeft() + (ringWidth() - RING_BODY) / 2;
        expect(centre).toBeGreaterThan(0);
        expect(centre).toBeLessThan(5 * PITCH);
        run(1500);
        expect(roll()).toEqual({ numbers: ['6'], offset: 0 });
        expect(ringLeft()).toBe(5 * PITCH);
        expect(worm()).toEqual({ x: DOT_FIRST + 5 * DOT_PITCH, stretch: 0 });
    });

    it('jumps every indicator at the commit under reduced motion', () => {
        open({ motion: 'reduced' });
        fireEvent.click(screen.getByLabelText('Next slide'));
        tick(50);
        expect(query('.lg-counter-text').textContent).toBe('1');
        expect(roll()).toEqual({ numbers: ['1'], offset: 0 });
        expect(ringLeft()).toBe(0);
        expect(worm()).toEqual({ x: DOT_FIRST, stretch: 0 });
        for (
            let t = 0;
            t < 1000 && query('.lg-counter-text').textContent !== '2';
            t += 16
        ) {
            tick(16);
        }
        expect(query('.lg-counter-text').textContent).toBe('2');
        tick(32);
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
