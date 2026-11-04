/**
 * Scrubbed indicators: the counter's digits, the thumbnail ring and the
 * pager's capsule read the navigation's travel, so they move with the
 * finger and with a flight instead of jumping when the gesture ends.
 */
import '@testing-library/jest-dom';

import {
    COUNTER_ROW_EM,
    getThumbLeft,
    getThumbTotalWidth,
} from '@lightgallery/headless';

import lightGallery from '../src';
import { LightGallery } from '../src/lightgallery';
import Pager from '../src/plugins/pager/lg-pager';
import Thumbnails from '../src/plugins/thumbnail/lg-thumbnail';

const THUMB_WIDTH = 64;
const THUMB_MARGIN = 6;
const PITCH = THUMB_WIDTH + THUMB_MARGIN;
const COUNT = 10;
const STRIP_WIDTH = getThumbTotalWidth(COUNT, THUMB_WIDTH, THUMB_MARGIN);
// The pager row as the plugin measures it: dots 22 px apart, the first
// 5 px in.
const DOT_FIRST = 5;
const DOT_PITCH = 22;

const fireTouch = (target: Element, type: string, pageX: number) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    const touch = { pageX, pageY: 200 };
    Object.defineProperty(event, 'touches', {
        value: type === 'touchend' ? [] : [touch],
    });
    Object.defineProperty(event, 'changedTouches', { value: [touch] });
    target.dispatchEvent(event);
};

const position = (lg: LightGallery): number =>
    (lg as unknown as { position: { state: { position: number } } }).position
        .state.position;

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

describe('scrubbed indicators', () => {
    let lg: LightGallery;

    const open = (settings: Record<string, unknown> = {}): LightGallery => {
        document.body.innerHTML = `<div id="lightGallery">${Array.from(
            { length: COUNT },
            (_, i) =>
                `<a href="img-${i}.jpg" data-sub-html="<h4>Caption ${i}</h4>"><img src="thumb-${i}.jpg" /></a>`,
        ).join('')}</div>`;
        lg = lightGallery(
            document.getElementById('lightGallery') as HTMLElement,
            {
                plugins: [Thumbnails, Pager],
                zoomFromOrigin: false,
                speed: 400,
                backdropDuration: 0,
                startAnimationDuration: 0,
                thumbWidth: THUMB_WIDTH,
                thumbMargin: THUMB_MARGIN,
                ...settings,
            },
        );
        lg.openGallery(0);
        jest.advanceTimersByTime(500);
        return lg;
    };
    const slide = (index: number): HTMLElement => lg.getSlideItem(index).get();

    beforeEach(() => {
        jest.useFakeTimers();
        // jsdom has no layout: the slides need a width for a drag to
        // mean anything, and the pager's dots a place in their row.
        jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(
            400,
        );
        jest.spyOn(
            HTMLElement.prototype,
            'offsetLeft',
            'get',
        ).mockImplementation(function (this: HTMLElement) {
            if (this.classList.contains('lg-pager-cont')) {
                return (
                    DOT_FIRST +
                    DOT_PITCH * Number(this.getAttribute('data-lg-item-id'))
                );
            }
            return 0;
        });
    });
    afterEach(() => {
        lg?.destroy();
        jest.restoreAllMocks();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        document.body.innerHTML = '';
    });

    it('builds the counter as a rolling column beside the stable text', () => {
        open();
        const current = query('.lg-counter-current');
        expect(current.querySelector('.lg-counter-roll')).toHaveAttribute(
            'aria-hidden',
            'true',
        );
        expect(roll()).toEqual({ numbers: ['1'], offset: 0 });
        // The text a screen reader, and a test, reads is unchanged.
        expect(query('.lg-counter-text').textContent).toBe('1 ');
        expect(
            query('.lg-counter').textContent!.replace(/\s+/g, ' ').trim(),
        ).toBe('1 / 10');
        // The window is as wide as the total, so nothing shifts.
        expect(current.style.minWidth).toBe('2ch');
    });

    it('rolls the digits with a flight and lands them at the commit', () => {
        open();
        lg.goToNextSlide();
        jest.advanceTimersByTime(100);
        const travel = position(lg);
        expect(travel).toBeGreaterThan(0);
        expect(travel).toBeLessThan(0.5);
        // Next rolls up: the arriving number waits below.
        expect(roll().numbers).toEqual(['1', '2']);
        expect(roll().offset).toBeCloseTo(travel, 3);
        expect(query('.lg-counter-text').textContent).toBe('1 ');

        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(1);
        expect(roll()).toEqual({ numbers: ['2'], offset: 0 });
        expect(query('.lg-counter-text').textContent).toBe('2 ');
    });

    it('scrubs the digits with the finger, down toward the previous slide', () => {
        open({ index: 2 });
        lg.slide(2, false, false, false);
        jest.advanceTimersByTime(1000);
        expect(roll()).toEqual({ numbers: ['3'], offset: 0 });
        const item = slide(2);
        fireTouch(item, 'touchstart', 100);
        fireTouch(item, 'touchmove', 180);
        const travel = position(lg) - 2;
        expect(travel).toBeLessThan(0);
        expect(travel).toBeGreaterThan(-0.5);
        // Prev rolls down: the column holds [2, 3], lifted by 1 + travel.
        expect(roll().numbers).toEqual(['2', '3']);
        expect(roll().offset).toBeCloseTo(1 + travel, 4);
        fireTouch(item, 'touchend', 180);
        jest.advanceTimersByTime(1500);
        // Wherever the release lands, the column rests on that slide.
        expect(roll()).toEqual({ numbers: [String(lg.index + 1)], offset: 0 });
    });

    it('lands the digits at once on a jump to a far slide', () => {
        open();
        lg.slide(6, false, false, false);
        jest.advanceTimersByTime(1000);
        expect(roll()).toEqual({ numbers: ['7'], offset: 0 });
        expect(query('.lg-counter-text').textContent).toBe('7 ');
    });

    it('marks the current thumb with a ring that sits on the finger', () => {
        open();
        const ring = query('.lg-thumb-ring');
        expect(ring.parentElement).toHaveClass('lg-thumb');
        expect(ring).toHaveAttribute('aria-hidden', 'true');
        expect(ringLeft()).toBe(0);
        // The length between the two 6 px caps.
        expect(ringWidth()).toBe(THUMB_WIDTH - 12);
        expect(query('.lg-thumb-item')).not.toHaveClass('lg-thumb-ring');

        const item = slide(0);
        fireTouch(item, 'touchstart', 300);
        fireTouch(item, 'touchmove', 220);
        const travel = position(lg);
        expect(travel).toBeGreaterThan(0);
        // A drag places the ring directly, no stretch.
        expect(ringLeft()).toBeCloseTo(PITCH * travel, 3);
        expect(ringWidth()).toBe(THUMB_WIDTH - 12);
        fireTouch(item, 'touchend', 220);
        jest.advanceTimersByTime(1500);
        expect(ringLeft()).toBe(PITCH * lg.index);
    });

    it('glides the ring to the next thumb on a flight and lands it there', () => {
        open();
        lg.goToNextSlide();
        jest.advanceTimersByTime(100);
        const travel = position(lg);
        expect(travel).toBeGreaterThan(0);
        // The ring follows the position on its own spring: moving, and
        // not yet where the slides are.
        expect(ringLeft()).toBeGreaterThan(0);
        expect(ringLeft()).toBeLessThan(PITCH);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(1);
        expect(ringLeft()).toBe(PITCH);
        expect(ringWidth()).toBe(THUMB_WIDTH - 12);
        expect(query('.lg-thumb-item[data-lg-item-id="1"]')).toHaveClass(
            'active',
        );
    });

    it('runs the ring the whole way on a thumb press to a far slide', () => {
        open();
        // The far slide flies in as the neighbour; the ring reads the
        // flight's fraction of the whole distance.
        lg.slide(5, false, true, false);
        jest.advanceTimersByTime(100);
        expect(lg.index).toBe(0);
        expect(ringLeft()).toBeGreaterThan(0);
        expect(ringLeft()).toBeLessThan(5 * PITCH);
        expect(roll().numbers).toEqual(['1', '6']);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(5);
        expect(ringLeft()).toBe(5 * PITCH);
        expect(roll()).toEqual({ numbers: ['6'], offset: 0 });
    });

    it('counts the ring from the right under rtl', () => {
        open({ direction: 'rtl' });
        expect(ringLeft()).toBe(
            getThumbLeft(0, THUMB_WIDTH, THUMB_MARGIN, STRIP_WIDTH, 'rtl'),
        );
        expect(ringLeft()).toBe(STRIP_WIDTH - THUMB_WIDTH);
    });

    it('stretches the pager capsule toward the neighbour and contracts on arrival', () => {
        open();
        expect(query('.lg-pager-worm')).toHaveAttribute('aria-hidden', 'true');
        expect(worm()).toEqual({ x: DOT_FIRST, stretch: 0 });

        const item = slide(0);
        fireTouch(item, 'touchstart', 300);
        fireTouch(item, 'touchmove', 240);
        const early = position(lg);
        expect(early).toBeGreaterThan(0);
        expect(early).toBeLessThan(0.5);
        // The leading edge runs ahead over the first half.
        expect(worm().x).toBe(DOT_FIRST);
        expect(worm().stretch).toBeCloseTo(DOT_PITCH * 2 * early, 2);

        fireTouch(item, 'touchmove', 20);
        const late = position(lg);
        expect(late).toBeGreaterThan(0.5);
        expect(late).toBeLessThan(1);
        // The trailing edge catches up over the second half.
        expect(worm().x).toBeCloseTo(DOT_FIRST + DOT_PITCH * (2 * late - 1), 2);
        expect(worm().stretch).toBeCloseTo(DOT_PITCH * (2 - 2 * late), 2);

        fireTouch(item, 'touchend', 20);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(1);
        expect(worm()).toEqual({ x: DOT_FIRST + DOT_PITCH, stretch: 0 });
        expect(query('.lg-pager-cont[data-lg-item-id="1"]')).toHaveClass(
            'lg-pager-active',
        );
    });

    it('jumps every indicator at the commit under reduced motion', () => {
        open({ motion: 'reduced' });
        const item = slide(0);
        fireTouch(item, 'touchstart', 300);
        fireTouch(item, 'touchmove', 240);
        expect(position(lg)).toBeGreaterThan(0);
        expect(lg.index).toBe(0);
        expect(roll()).toEqual({ numbers: ['1'], offset: 0 });
        expect(ringLeft()).toBe(0);
        expect(worm()).toEqual({ x: DOT_FIRST, stretch: 0 });

        // Past the midpoint the finger still holds the slides: nothing
        // has committed, nothing moves.
        fireTouch(item, 'touchmove', 20);
        expect(position(lg)).toBeGreaterThan(0.5);
        expect(lg.index).toBe(0);
        expect(roll()).toEqual({ numbers: ['1'], offset: 0 });
        expect(ringLeft()).toBe(0);
        expect(worm()).toEqual({ x: DOT_FIRST, stretch: 0 });

        // The release commits: every indicator jumps there.
        fireTouch(item, 'touchend', 20);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(1);
        expect(roll()).toEqual({ numbers: ['2'], offset: 0 });
        expect(ringLeft()).toBe(PITCH);
        expect(worm()).toEqual({ x: DOT_FIRST + DOT_PITCH, stretch: 0 });
    });

    it('stops watching the position on destroy', () => {
        open();
        const core = lg as unknown as {
            positionListeners: unknown[];
        };
        expect(core.positionListeners).toHaveLength(2);
        // The teardown follows the close.
        jest.advanceTimersByTime(lg.destroy() + 100);
        expect(core.positionListeners).toHaveLength(0);
        lg = undefined as unknown as LightGallery;
    });

    it('lands the ring after a stalled frame instead of replaying the pause', () => {
        open();
        // A touch navigation commits at once (no travel): the ring glides
        // to the new thumb on its own spring.
        lg.slide(3, true, false, false);
        jest.advanceTimersByTime(32);
        expect(ringLeft()).toBeGreaterThan(0);
        expect(ringLeft()).toBeLessThan(1.5 * PITCH);
        // 600 ms pass with no frame (an image decode, a tab in the
        // background); the next frame covers the pause, up to the snap
        // spring's own settle, so the ring is on the thumb at once.
        jest.setSystemTime(Date.now() + 600);
        jest.advanceTimersByTime(16);
        expect(ringLeft()).toBeGreaterThan(3 * PITCH * 0.98);
        jest.advanceTimersByTime(300);
        expect(ringLeft()).toBe(3 * PITCH);
    });
});
