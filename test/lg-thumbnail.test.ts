import '@testing-library/jest-dom';

import lightGallery from '../src';
import type { LightGallery } from '../src/lightgallery';
import Thumbnails from '../src/plugins/thumbnail/lg-thumbnail';
import { getSpringTransition } from '../src/lg-motion';
import { getNavSpring } from '@lightgallery/headless';

const SPEED = 400;

function initGallery(): LightGallery {
    document.body.innerHTML = `<div id="lightGallery">${Array.from(
        { length: 12 },
        (_, index) => `<a href="${index}.png"><img src="${index}-t.png" /></a>`,
    ).join('')}</div>`;
    return lightGallery(
        document.getElementById('lightGallery') as HTMLElement,
        {
            plugins: [Thumbnails],
            speed: SPEED,
            thumbWidth: 100,
            thumbMargin: 5,
        },
    );
}

const strip = () => document.querySelector<HTMLElement>('.lg-thumb');

describe('thumbnail strip', () => {
    let instance: LightGallery | undefined;

    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        instance?.destroy();
        instance = undefined;
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        document.body.innerHTML = '';
    });

    it('sizes the thumbnails smaller on a mobile device, the mobile settings replaceable', () => {
        const mount = (settings: Record<string, unknown>) => {
            document.body.innerHTML = `<div id="lightGallery">${Array.from(
                { length: 3 },
                (_, index) =>
                    `<a href="${index}.png"><img src="${index}-t.png" /></a>`,
            ).join('')}</div>`;
            const lg = lightGallery(
                document.getElementById('lightGallery') as HTMLElement,
                { plugins: [Thumbnails], speed: SPEED, ...settings },
            );
            lg.openGallery(0);
            jest.advanceTimersByTime(50);
            return lg;
        };
        // A phone: the default mobile settings carry the smaller size.
        let lg = mount({ isMobile: () => true });
        let thumb = document.querySelector<HTMLElement>('.lg-thumb-item')!;
        expect(thumb.style.width).toBe('60px');
        expect(thumb.style.height).toBe('48px');
        lg.destroy();
        jest.runOnlyPendingTimers();
        // A desktop: the plugin's own defaults.
        lg = mount({ isMobile: () => false });
        thumb = document.querySelector<HTMLElement>('.lg-thumb-item')!;
        expect(thumb.style.width).toBe('100px');
        expect(thumb.style.height).toBe('80px');
        lg.destroy();
        jest.runOnlyPendingTimers();
        // The user's own mobile settings replace the default object.
        lg = mount({
            isMobile: () => true,
            mobileSettings: { thumbWidth: 80 },
        });
        thumb = document.querySelector<HTMLElement>('.lg-thumb-item')!;
        expect(thumb.style.width).toBe('80px');
        expect(thumb.style.height).toBe('80px');
        lg.destroy();
        jest.runOnlyPendingTimers();
    });

    it('marks strip thumbnails lazy so a closed gallery fetches none', () => {
        // The strip is built at init while the gallery is still hidden;
        // an eager <img> would download every thumbnail at page load.
        instance = initGallery();
        const images =
            document.querySelectorAll<HTMLImageElement>('.lg-thumb img');
        expect(images.length).toBe(12);
        images.forEach((img) => {
            expect(img).toHaveAttribute('loading', 'lazy');
            expect(img).toHaveAttribute('decoding', 'async');
        });
    });

    it('positions the strip without animating while the gallery opens', () => {
        instance = initGallery();
        // Opening from the end of the strip would otherwise slide it across
        // while the image is still flying in.
        instance.openGallery(9);
        jest.advanceTimersByTime(100);
        expect(strip()!.style.transform).toContain('translate3d');
        expect(strip()!.style.transitionDuration).toBe('0ms');
    });

    it('animates the strip once the gallery has opened', () => {
        instance = initGallery();
        instance.openGallery(9);
        jest.advanceTimersByTime(1000);
        instance.slide(4, false, false, 'next');
        // The strip moves with the slide change, which commits when the
        // navigation flight crosses the midpoint (~100 ms at speed 400).
        jest.advanceTimersByTime(200);
        // The strip travels on the navigation spring derived from
        // `speed`: within 1% at SPEED ms, at rest at the curve's end.
        const travel = getSpringTransition(getNavSpring(SPEED));
        expect(travel.duration).toBeGreaterThan(SPEED);
        expect(strip()!.style.transitionDuration).toBe(`${travel.duration}ms`);
        expect(strip()!.style.transitionTimingFunction).toBe(travel.easing);
    });
});
