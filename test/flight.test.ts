/**
 * Flight 2.0: the open and close flights run on springs, x and y on the
 * flight family (y a little slower, so the path bends), the scale
 * critically damped; the backdrop and a shadow under the photo read the
 * flight's progress; the chrome's entrance is timed from the same
 * curve; a close that interrupts an open carries its pose and velocity;
 * a plugin's own
 * transform, an instant flight and the calm profile keep the CSS path.
 */
import '@testing-library/jest-dom';

import {
    OPEN_FLIGHT_EASING,
    cssEasingTimeAt,
    getChromeTiming,
    getFlightChromeEnterMs,
} from '@lightgallery/headless';

import lightGallery from '../src';
import { LightGallery } from '../src/lightgallery';
import { lgQuery } from '../src/lgQuery';

const parsePose = (transform: string): number[] | null => {
    const match =
        /^translate3d\(([-\d.e]+)px, ([-\d.e]+)px, 0\) scale3d\(([-\d.e]+), ([-\d.e]+), 1\)$/.exec(
            transform,
        );
    return match ? match.slice(1).map(Number) : null;
};

describe('flight 2.0', () => {
    let lg: LightGallery | undefined;
    let spies: jest.SpyInstance[];

    const build = (settings: Record<string, unknown> = {}): LightGallery => {
        document.body.innerHTML = `<div id="lightGallery">${[0, 1, 2]
            .map(
                (i) =>
                    `<a href="img-${i}.jpg" data-lg-size="1600-1067"><img src="thumb-${i}.jpg" alt="Photo ${i}" /></a>`,
            )
            .join('')}</div>`;
        lg = lightGallery(
            document.getElementById('lightGallery') as HTMLElement,
            {
                zoomFromOrigin: true,
                speed: 400,
                startAnimationDuration: 400,
                backdropDuration: 300,
                ...settings,
            },
        );
        return lg;
    };
    const trigger = (index: number): HTMLElement =>
        document.querySelectorAll('#lightGallery a')[index] as HTMLElement;
    const outer = (): HTMLElement => document.querySelector('.lg-outer')!;
    const backdrop = (): HTMLElement => document.querySelector('.lg-backdrop')!;
    const current = (): HTMLElement =>
        document.querySelector('.lg-item.lg-current')!;
    const shadow = (): HTMLElement | null =>
        document.querySelector('.lg-flight-shadow');
    const open = (index = 0) => {
        trigger(index).click();
        // The open's own tick: the flight starts in a zero-delay timer.
        jest.advanceTimersByTime(1);
    };

    beforeEach(() => {
        jest.useFakeTimers();
        // jsdom has no layout: the stage is 800 × 600 (the outer's own
        // measure; the bars keep none), the thumbnail 100 × 80 at (10, 10).
        spies = [
            jest.spyOn(lgQuery.prototype, 'width').mockReturnValue(800),
            jest
                .spyOn(lgQuery.prototype, 'height')
                .mockImplementation(function (this: lgQuery) {
                    return this.hasClass('lg-outer') ? 600 : 0;
                }),
            jest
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
                } as DOMRect),
        ];
    });
    afterEach(() => {
        lg?.destroy();
        lg = undefined;
        spies.forEach((spy) => spy.mockRestore());
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        document.body.innerHTML = '';
    });

    it('flies the photo on springs from the thumbnail, the backdrop and shadow on its progress', () => {
        build();
        open();
        const item = current();
        // The first frame lands with the open, on the thumbnail's pose.
        expect(item).toHaveClass('lg-start-end-progress');
        expect(item.style.transitionProperty).toBe('none');
        expect(outer()).toHaveClass('lg-zoom-from-image');
        const start = parsePose(item.style.transform)!;
        expect(start).not.toBeNull();
        expect(start[2]).toBeLessThan(1);
        expect(start[3]).toBeLessThan(1);
        // The shadow sits under the photo, nothing yet; the backdrop is
        // dark and reads the flight, not its own clock.
        expect(shadow()!.parentElement).toBe(item);
        expect(shadow()!.style.opacity).toBe('0');
        expect(shadow()!.style.width).toBe('800px');
        expect(backdrop()).toHaveClass('in');
        expect(backdrop().style.transitionDuration).toBe('0ms');
        expect(backdrop().style.opacity).toBe('0');

        jest.advanceTimersByTime(150);
        const mid = parsePose(item.style.transform)!;
        expect(mid[2]).toBeGreaterThan(start[2]!);
        expect(mid[2]).toBeLessThan(1);
        // The thumbnail sits centred on x in this stage: y is the travel.
        expect(Math.abs(mid[1]!)).toBeLessThan(Math.abs(start[1]!));
        const midShadow = parseFloat(shadow()!.style.opacity);
        expect(midShadow).toBeGreaterThan(0.2);
        const midBackdrop = parseFloat(backdrop().style.opacity);
        expect(midBackdrop).toBeGreaterThan(0);
        expect(midBackdrop).toBeLessThan(1);
        expect(outer()).not.toHaveClass('lg-visible');

        // At rest: the slide is itself again, the gallery visible.
        jest.advanceTimersByTime(1500);
        expect(item).not.toHaveClass('lg-start-end-progress');
        expect(item.getAttribute('style')).toBeNull();
        expect(shadow()).toBeNull();
        expect(backdrop().style.opacity).toBe('');
        expect(backdrop().style.transitionDuration).toBe('300ms');
        expect(outer()).toHaveClass('lg-visible');
    });

    it('publishes the chrome clock from the scale spring', () => {
        build();
        open();
        // 65% of the way on the scale spring; the chrome's own clock
        // starts 10 ms after the flight.
        expect(outer().style.getPropertyValue('--lg-chrome-in')).toBe(
            `${getFlightChromeEnterMs() - 10}ms`,
        );
    });

    it("lands the first slide's real image once the springs rest", () => {
        build();
        open();
        expect(document.querySelector('.lg-dummy-img')).toHaveAttribute(
            'src',
            'thumb-0.jpg',
        );
        jest.advanceTimersByTime(300);
        expect(document.querySelector('.lg-object')).toBeNull();
        jest.advanceTimersByTime(1500);
        expect(document.querySelector('.lg-object')).toBeInTheDocument();
        expect(document.querySelector('.lg-dummy-img')).toBeInTheDocument();
    });

    it('closes on the exit springs once the chrome has left, and tears down at rest', () => {
        build();
        open();
        jest.advanceTimersByTime(1500);
        const item = current();
        lg!.closeGallery();
        const exit = getChromeTiming(400).exitMs;
        // The chrome leaves first; the photo waits in place.
        expect(outer()).toHaveClass('lg-closing');
        expect(item).not.toHaveClass('lg-start-end-progress');
        expect(item.style.transform).toBe('');
        jest.advanceTimersByTime(exit - 1);
        expect(item.style.transform).toBe('');
        jest.advanceTimersByTime(1);
        // Then the flight, from rest, on the springs: its first frame at once.
        expect(item).toHaveClass('lg-start-end-progress');
        expect(outer()).toHaveClass('lg-zoom-from-image', 'lg-dragging');
        expect(outer()).not.toHaveClass('lg-visible');
        expect(parsePose(item.style.transform)).toEqual([0, 0, 1, 1]);
        expect(shadow()).not.toBeNull();
        jest.advanceTimersByTime(120);
        const mid = parsePose(item.style.transform)!;
        expect(mid[2]).toBeLessThan(1);
        expect(parseFloat(backdrop().style.opacity)).toBeLessThan(1);
        expect(parseFloat(shadow()!.style.opacity)).toBeGreaterThan(0.1);
        // Rest tears the gallery down.
        jest.advanceTimersByTime(1500);
        expect(document.querySelector('.lg-container')).not.toHaveClass(
            'lg-show',
        );
        expect(outer()).not.toHaveClass('lg-closing');
        expect(outer()).not.toHaveClass('lg-dragging');
        expect(shadow()).toBeNull();
    });

    it('carries the pose and velocity when a close interrupts the open', () => {
        build();
        open();
        jest.advanceTimersByTime(120);
        const item = current();
        const before = parsePose(item.style.transform)!;
        expect(before[2]).toBeLessThan(1);
        lg!.closeGallery();
        // The close starts at once, from where the open was: no jump.
        expect(outer()).toHaveClass('lg-closing', 'lg-dragging');
        const after = parsePose(item.style.transform)!;
        after.forEach((value, i) => expect(value).toBeCloseTo(before[i]!, 1));
        expect(shadow()).not.toBeNull();
        jest.advanceTimersByTime(1500);
        expect(document.querySelector('.lg-container')).not.toHaveClass(
            'lg-show',
        );
    });

    it("keeps the CSS curve for a plugin's own transform", () => {
        build();
        lg!.getOriginTransform = () =>
            'translate3d(1px, 2px, 0) scale3d(0.5, 0.5, 1)';
        open();
        jest.advanceTimersByTime(20);
        const item = current();
        expect(item.style.transform).toBe(
            'translate3d(1px, 2px, 0) scale3d(0.5, 0.5, 1)',
        );
        expect(item.style.transitionDuration).toBe('400ms');
        expect(shadow()).toBeNull();
        expect(outer().style.getPropertyValue('--lg-chrome-in')).toBe(
            `${
                getChromeTiming(
                    400,
                    'full',
                    cssEasingTimeAt(OPEN_FLIGHT_EASING),
                ).enterDelayMs + 90
            }ms`,
        );
    });

    it('keeps the instant path for startAnimationDuration 0', () => {
        build({ startAnimationDuration: 0 });
        open();
        jest.advanceTimersByTime(20);
        expect(shadow()).toBeNull();
        expect(current().style.transitionDuration).toBe('0ms');
    });

    it('keeps the calm profile: a fade in place, no flight', () => {
        build({ motion: 'reduced' });
        open();
        expect(outer()).toHaveClass('lg-start-zoom');
        expect(shadow()).toBeNull();
    });
    it("starts the first slide's spinner clock when its photo lands with the flight", () => {
        build();
        open();
        // The flight is in the air; the clock has not started: 300 ms in,
        // no spinner is pending behind the flight.
        jest.advanceTimersByTime(350);
        expect(current()).not.toHaveClass('lg-loading');
        // The flight lands and the photo is appended: the clock starts
        // there, so a cached photo (decoded within the grace) never shows
        // the spinner.
        for (
            let t = 0;
            t < 1500 && !current().querySelector('img.lg-image');
            t++
        ) {
            jest.advanceTimersByTime(1);
        }
        const photo = current().querySelector('img.lg-image');
        expect(photo).toBeTruthy();
        expect(current()).not.toHaveClass('lg-loading');
        jest.advanceTimersByTime(299);
        expect(current()).not.toHaveClass('lg-loading');
        // A slow photo still gets the spinner, 300 ms after ITS append.
        jest.advanceTimersByTime(1);
        expect(current()).toHaveClass('lg-loading');
        photo!.dispatchEvent(new Event('load'));
        jest.advanceTimersByTime(1);
        expect(current()).not.toHaveClass('lg-loading');
        // The load schedules the neighbours' preload; let it run while
        // the gallery is still open.
        jest.advanceTimersByTime(1000);
    });
});
