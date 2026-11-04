/**
 * Autoplay: the slideshow counts down only from a loaded slide. On a slow
 * connection the show must hold on the image that is still downloading
 * instead of advancing past it, and a failed load must not stall it.
 */
import '@testing-library/jest-dom';

import lightGallery from '../src';
import { LightGallerySettings } from '../src/lg-settings';
import { LightGallery } from '../src/lightgallery';
import Autoplay from '../src/plugins/autoplay/lg-autoplay';

function buildGallery(): void {
    document.body.innerHTML = `<div id="lightGallery">${[0, 1, 2]
        .map(
            (i) => `
        <a href="img-${i}.jpg">
            <img src="thumb-${i}.jpg" alt="Slide ${i}" />
        </a>`,
        )
        .join('')}</div>`;
}

describe('autoplay (vanilla)', () => {
    let instance: LightGallery | undefined;

    const create = (settings: LightGallerySettings = {}): LightGallery => {
        buildGallery();
        instance = lightGallery(
            document.getElementById('lightGallery') as HTMLElement,
            {
                plugins: [Autoplay],
                speed: 0,
                backdropDuration: 0,
                startAnimationDuration: 0,
                zoomFromOrigin: false,
                download: false,
                slideShowAutoplay: true,
                slideShowInterval: 100,
                ...settings,
            },
        );
        instance.openGallery(0);
        jest.advanceTimersByTime(50);
        return instance;
    };

    const settle = (index: number, type: 'load' | 'error') =>
        instance!
            .getSlideItem(index)
            .get()
            .querySelector('img.lg-object')!
            .dispatchEvent(new Event(type));

    const currentDomIndex = () =>
        Number(
            document.querySelector('.lg-item.lg-current')!.id.split('-').pop(),
        );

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

    it('holds the countdown until the slide on screen has loaded', () => {
        const lg = create();
        const outer = document.querySelector('.lg-outer')!;
        expect(outer).not.toHaveClass('lg-show-autoplay');
        settle(0, 'load');
        jest.advanceTimersByTime(1);
        expect(outer).toHaveClass('lg-show-autoplay');

        jest.advanceTimersByTime(100);
        expect(lg.index).toBe(1);

        // Slide 1 is still downloading: the show holds and the progress
        // bar sits at zero, however long that takes.
        jest.advanceTimersByTime(5000);
        expect(lg.index).toBe(1);
        expect(document.querySelector('.lg-progress-bar')).not.toHaveClass(
            'lg-start',
        );

        // Once it lands the full interval counts from there.
        settle(1, 'load');
        jest.advanceTimersByTime(25);
        expect(document.querySelector('.lg-progress-bar')).toHaveClass(
            'lg-start',
        );
        jest.advanceTimersByTime(50);
        expect(lg.index).toBe(1);
        jest.advanceTimersByTime(50);
        expect(lg.index).toBe(2);
    });

    it('moves on from a slide that failed to load', () => {
        const lg = create();
        settle(0, 'load');
        jest.advanceTimersByTime(101);
        expect(lg.index).toBe(1);
        settle(1, 'error');
        jest.advanceTimersByTime(101);
        expect(lg.index).toBe(2);
    });

    it('stops holding when the show is switched off', () => {
        const lg = create();
        settle(0, 'load');
        jest.advanceTimersByTime(101);
        expect(lg.index).toBe(1);
        document
            .querySelector<HTMLButtonElement>('.lg-autoplay-button')!
            .click();
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-show-autoplay',
        );
        // The awaited load arrives after the stop: nothing restarts.
        settle(1, 'load');
        jest.advanceTimersByTime(1000);
        expect(lg.index).toBe(1);
    });

    it('does not skip slides when a cycle lands mid-transition', () => {
        // A navigation is a flight on the position spring (about 140 ms
        // to rest at speed 100); the 50 ms cycle lands inside it several
        // times and must retry, never move the index without the slide.
        // The index commits at the flight's midpoint and lg-current lands
        // at rest, so the two agree whenever the gallery is not busy, and
        // the index never advances by more than one slide at a time.
        const lg = create({
            speed: 100,
            slideDelay: 400,
            slideShowInterval: 50,
        });
        settle(0, 'load');
        // The open holds the lock for 500 ms; the first advance lands at
        // about 600 ms and its index commits at the flight's midpoint,
        // a few frames later.
        jest.advanceTimersByTime(601 + 64);
        expect(lg.index).toBe(1);
        settle(1, 'load');

        let last = lg.index;
        let advances = 0;
        for (let t = 0; t < 1500; t += 10) {
            jest.advanceTimersByTime(10);
            if (lg.index !== last) {
                expect(lg.index).toBe((last + 1) % 3);
                last = lg.index;
                advances++;
                settle(lg.index, 'load');
            }
            if (!lg.lgBusy) {
                expect(currentDomIndex()).toBe(lg.index);
            }
        }
        expect(advances).toBeGreaterThan(1);
    });
});

describe('autoplay Ken Burns (vanilla)', () => {
    let instance: LightGallery | undefined;

    const create = (settings: LightGallerySettings = {}): LightGallery => {
        document.body.innerHTML = `<div id="lightGallery">
            <a href="img-0.jpg" data-focal-point="0.25,0.75">
                <img src="thumb-0.jpg" alt="Slide 0" />
            </a>
            <a href="img-1.jpg"><img src="thumb-1.jpg" alt="Slide 1" /></a>
            <a href="img-2.jpg"><img src="thumb-2.jpg" alt="Slide 2" /></a>
        </div>`;
        instance = lightGallery(
            document.getElementById('lightGallery') as HTMLElement,
            {
                plugins: [Autoplay],
                speed: 0,
                backdropDuration: 0,
                startAnimationDuration: 0,
                zoomFromOrigin: false,
                download: false,
                slideShowAutoplay: true,
                slideShowInterval: 1000,
                kenBurns: true,
                ...settings,
            },
        );
        instance.openGallery(0);
        jest.advanceTimersByTime(50);
        return instance;
    };
    const slideAt = (index: number) => instance!.getSlideItem(index).get();
    const photoAt = (index: number) =>
        slideAt(index).querySelector<HTMLElement>('img.lg-object')!;
    const settle = (index: number) =>
        photoAt(index).dispatchEvent(new Event('load'));
    const scaleOf = (el: HTMLElement): number => {
        const m = /scale\(([\d.]+)\)/.exec(el.style.transform);
        return m ? Number(m[1]) : 1;
    };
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

    it('drifts the photo to 1.06 about its focal point through the dwell, and lets it go once the slide has gone', () => {
        const lg = create();
        settle(0);
        jest.advanceTimersByTime(1);
        const photo = photoAt(0);
        expect(photo.style.transformOrigin).toBe('25% 75%');
        expect(photo.style.willChange).toBe('transform');

        // Halfway through the dwell the ease-in-out sine is at half the
        // travel; the frame loop lands within a frame of it.
        jest.advanceTimersByTime(500);
        expect(scaleOf(photo)).toBeGreaterThan(1.027);
        expect(scaleOf(photo)).toBeLessThan(1.033);

        jest.advanceTimersByTime(520);
        expect(photo.style.transform).toBe('scale(1.06)');
        // The advance fired: the departing photo keeps its scale until
        // the slide has gone, then the styles go with it.
        jest.advanceTimersByTime(100);
        expect(lg.index).toBe(1);
        expect(photo.style.transform).toBe('');
        expect(photo.style.transformOrigin).toBe('');
        expect(photo.style.willChange).toBe('');

        // The next slide dwells from its load, about its centre.
        settle(1);
        jest.advanceTimersByTime(1);
        expect(photoAt(1).style.transformOrigin).toBe('50% 50%');
        jest.advanceTimersByTime(500);
        expect(scaleOf(photoAt(1))).toBeGreaterThan(1.027);
    });

    it('eases the photo back on the drift spring when a drag interrupts the dwell', () => {
        // A five-second dwell: the resumed show must still be on this
        // slide when the exit lands, so the new dwell starts here.
        create({ slideShowInterval: 5000 });
        settle(0);
        jest.advanceTimersByTime(2501);
        const photo = photoAt(0);
        const slide = slideAt(0);
        const before = scaleOf(photo);
        expect(before).toBeGreaterThan(1.02);
        // A mouse drag on the slide (the plugin pauses on dragStart).
        const down = new MouseEvent('mousedown', {
            bubbles: true,
            cancelable: true,
            clientX: 200,
            clientY: 100,
        });
        slide.dispatchEvent(down);
        // The drag stopped the show; the photo is still where it was,
        // not snapped home.
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-show-autoplay',
        );
        expect(scaleOf(photo)).toBeCloseTo(before, 3);
        // The drift spring brings it back over about a second and a half.
        jest.advanceTimersByTime(300);
        const mid = scaleOf(photo);
        expect(mid).toBeLessThan(before);
        expect(mid).toBeGreaterThan(1);
        // The release resumes the show at once (the core raises dragEnd
        // for a drag that moved); the photo keeps easing back and the
        // new dwell waits for it, then starts from rest.
        window.dispatchEvent(
            new MouseEvent('mousemove', {
                bubbles: true,
                clientX: 150,
                clientY: 100,
            }),
        );
        window.dispatchEvent(
            new MouseEvent('mouseup', { bubbles: true, clientX: 150 }),
        );
        expect(document.querySelector('.lg-outer')).toHaveClass(
            'lg-show-autoplay',
        );
        jest.advanceTimersByTime(300);
        const later = scaleOf(photo);
        expect(later).toBeLessThan(mid);
        // The exit lands within about a second and a half; the new dwell
        // starts the moment it does.
        let landed = false;
        for (let i = 0; i < 60 && !landed; i++) {
            jest.advanceTimersByTime(50);
            landed = photo.style.transform === '';
        }
        expect(landed).toBe(true);
        expect(photo.style.willChange).toBe('transform');
        jest.advanceTimersByTime(2500);
        expect(scaleOf(photo)).toBeGreaterThan(1.02);
    });

    it('pauses under a touch on the outer and eases the photo back, resuming when it lifts', () => {
        create({ slideShowInterval: 5000 });
        settle(0);
        jest.advanceTimersByTime(2501);
        const photo = photoAt(0);
        const slide = slideAt(0);
        const before = scaleOf(photo);
        expect(before).toBeGreaterThan(1.02);
        const touch = (type: string) => {
            const event = new Event(type, { bubbles: true, cancelable: true });
            Object.defineProperty(event, 'touches', {
                value: type === 'touchend' ? [] : [{ pageX: 200, pageY: 100 }],
            });
            Object.defineProperty(event, 'changedTouches', {
                value: [{ pageX: 200, pageY: 100 }],
            });
            slide.dispatchEvent(event);
        };
        touch('touchstart');
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-show-autoplay',
        );
        expect(scaleOf(photo)).toBeCloseTo(before, 3);
        jest.advanceTimersByTime(300);
        expect(scaleOf(photo)).toBeLessThan(before);
        touch('touchend');
        expect(document.querySelector('.lg-outer')).toHaveClass(
            'lg-show-autoplay',
        );
    });

    it('stays still under reduced motion', () => {
        create({ motion: 'reduced' });
        settle(0);
        jest.advanceTimersByTime(600);
        expect(photoAt(0).style.transform).toBe('');
        expect(photoAt(0).style.willChange).toBe('');
    });

    it('stays still with the setting off', () => {
        create({ kenBurns: false });
        settle(0);
        jest.advanceTimersByTime(600);
        expect(photoAt(0).style.transform).toBe('');
        expect(photoAt(0).style.willChange).toBe('');
    });

    it('clears the drift at close', () => {
        const lg = create();
        settle(0);
        jest.advanceTimersByTime(500);
        const photo = photoAt(0);
        expect(scaleOf(photo)).toBeGreaterThan(1.02);
        lg.closeGallery();
        expect(photo.style.transform).toBe('');
        expect(photo.style.transformOrigin).toBe('');
        expect(photo.style.willChange).toBe('');
    });
});
