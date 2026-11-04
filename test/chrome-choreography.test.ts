/**
 * The chrome choreography: the photo arrives first, the controls second.
 * The runtime publishes one clock for the stylesheet (the snap spring,
 * when the chrome may enter, the shared exit), flips every piece at
 * once at open, and on close lets the chrome leave before the flight.
 */
import '@testing-library/jest-dom';

import {
    CHROME_CHOREOGRAPHY,
    cssEasingTimeAt,
    getChromeTiming,
    getFlightChromeEnterMs,
} from '@lightgallery/headless';

import lightGallery from '../src';
import { LightGallery } from '../src/lightgallery';

describe('chrome choreography', () => {
    let lg: LightGallery;
    const build = (settings: Record<string, unknown> = {}): LightGallery => {
        document.body.innerHTML = `<div id="lightGallery">${[0, 1, 2]
            .map(
                (i) =>
                    `<a href="img-${i}.jpg" data-lg-size="1600-1067" data-sub-html="<h4>Caption ${i}</h4>"><img src="thumb-${i}.jpg" /></a>`,
            )
            .join('')}</div>`;
        lg = lightGallery(
            document.getElementById('lightGallery') as HTMLElement,
            {
                speed: 400,
                backdropDuration: 300,
                startAnimationDuration: 400,
                ...settings,
            },
        );
        return lg;
    };
    const outer = (): HTMLElement => document.querySelector('.lg-outer')!;
    const container = (): HTMLElement =>
        document.querySelector('.lg-container')!;
    const variable = (name: string): string =>
        outer().style.getPropertyValue(name);

    beforeEach(() => {
        jest.useFakeTimers();
    });
    afterEach(() => {
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        document.body.innerHTML = '';
    });

    it('publishes the snap spring, and counts from the open the gallery gets', () => {
        build({ zoomFromOrigin: true });
        // Before any open, the clock assumes the flight the settings ask
        // for (a spring open, see flight.test.ts for its value).
        expect(variable('--lg-chrome-in')).toBe(
            `${getFlightChromeEnterMs() - 10}ms`,
        );
        // Opened without a trigger there is nothing to fly from: the open
        // is the backdrop fade, and the clock counts from it.
        lg.openGallery(0);
        const timing = getChromeTiming(300, 'full', cssEasingTimeAt('ease-in'));
        expect(variable('--lg-chrome-in')).toBe(`${timing.enterDelayMs}ms`);
        expect(variable('--lg-chrome-duration')).toBe(`${timing.durationMs}ms`);
        expect(variable('--lg-chrome-out')).toBe(`${timing.exitMs}ms`);
        expect(variable('--lg-chrome-easing')).not.toBe('');
        expect(timing.exitMs).toBeLessThan(timing.durationMs);
    });

    it('counts from the backdrop fade when there is no flight', () => {
        build({ zoomFromOrigin: false, backdropDuration: 300 });
        lg.openGallery(0);
        expect(variable('--lg-chrome-in')).toBe(
            `${
                getChromeTiming(300, 'full', cssEasingTimeAt('ease-in'))
                    .enterDelayMs
            }ms`,
        );
    });

    it('publishes the reduced profile: a short fade, no travel', () => {
        build({ motion: 'reduced' });
        lg.openGallery(0);
        expect(variable('--lg-chrome-duration')).toBe(
            `${CHROME_CHOREOGRAPHY.reducedFadeMs}ms`,
        );
        expect(variable('--lg-chrome-out')).toBe(
            `${CHROME_CHOREOGRAPHY.reducedFadeMs}ms`,
        );
        expect(variable('--lg-chrome-easing')).toBe('ease-out');
        expect(outer()).toHaveClass('lg-motion-reduced');
    });

    it('flips every piece on one clock at open', () => {
        build();
        lg.openGallery(0);
        expect(container()).not.toHaveClass('lg-show-in');
        expect(outer()).not.toHaveClass('lg-components-open');
        jest.advanceTimersByTime(10);
        // The toolbar, arrows, strip and caption all flip now; the
        // stylesheet's offsets from `--lg-chrome-in` stagger them.
        expect(container()).toHaveClass('lg-show-in');
        expect(outer()).toHaveClass('lg-components-open');
    });

    it('lets the chrome leave before the close flight, and tears down after both', () => {
        build({ zoomFromOrigin: false });
        lg.openGallery(0);
        jest.advanceTimersByTime(1000);
        const item = lg.getSlideItem(0).get();
        lg.closeGallery();
        const exit = getChromeTiming(400).exitMs;
        // At once: the chrome's exit (lg-closing, the components bar,
        // lg-show-in gone); the photo still in place.
        expect(outer()).toHaveClass('lg-closing');
        expect(outer()).not.toHaveClass('lg-components-open');
        expect(container()).not.toHaveClass('lg-show-in');
        expect(outer()).toHaveClass('lg-visible');
        expect(item).not.toHaveClass('lg-start-end-progress');
        jest.advanceTimersByTime(exit - 1);
        expect(item).not.toHaveClass('lg-start-end-progress');
        jest.advanceTimersByTime(1);
        // Then the flight: the photo shrinks, the backdrop fades.
        expect(item).toHaveClass('lg-start-end-progress');
        expect(item.style.transform).not.toBe('');
        expect(outer()).not.toHaveClass('lg-visible');
        expect(document.querySelector('.lg-backdrop')).not.toHaveClass('in');
        // Teardown waits for the exit plus the flight.
        jest.advanceTimersByTime(300);
        expect(outer()).toHaveClass('lg-closing');
        jest.advanceTimersByTime(400);
        expect(outer()).not.toHaveClass('lg-closing');
    });

    it('a gallery torn down during the chrome exit flies nothing', () => {
        build({ zoomFromOrigin: false });
        lg.openGallery(0);
        jest.advanceTimersByTime(1000);
        const item = lg.getSlideItem(0).get();
        lg.closeGallery();
        // The outer leaves the document before the exit is over (a page
        // teardown): the deferred flight finds nothing to fly.
        document.body.innerHTML = '';
        expect(() => jest.advanceTimersByTime(200)).not.toThrow();
        expect(item).not.toHaveClass('lg-start-end-progress');
    });
});
