/**
 * Sharpen on load: a loading slide shows its thumbnail, blurred, in the
 * photo's box; the spinner waits 300 ms; the photo fades in over the
 * placeholder when it took longer than a frame, lands at once when it
 * was cached, and the placeholder leaves once the fade is over.
 */
import '@testing-library/jest-dom';

import lightGallery from '../src';
import { LightGallery } from '../src/lightgallery';
import { lgQuery } from '../src/lgQuery';

describe('sharpen on load', () => {
    let lg: LightGallery | undefined;

    const build = (
        settings: Record<string, unknown> = {},
        size: string | null = '1600-1067',
    ): LightGallery => {
        const sizeAttr = size ? `data-lg-size="${size}"` : '';
        document.body.innerHTML = `<div id="lightGallery">${[0, 1, 2]
            .map(
                (i) =>
                    `<a href="img-${i}.jpg" ${sizeAttr}><img src="thumb-${i}.jpg" alt="Photo ${i}" /></a>`,
            )
            .join('')}</div>`;
        lg = lightGallery(
            document.getElementById('lightGallery') as HTMLElement,
            {
                zoomFromOrigin: false,
                speed: 400,
                backdropDuration: 0,
                startAnimationDuration: 0,
                ...settings,
            },
        );
        return lg;
    };
    const slide = (index: number): HTMLElement => lg!.getSlideItem(index).get();
    const image = (index: number): HTMLImageElement =>
        slide(index).querySelector<HTMLImageElement>('img.lg-image')!;
    const placeholder = (index: number): HTMLElement | null =>
        slide(index).querySelector<HTMLElement>('.lg-placeholder-box');
    // The open appends the slide on a timer: run the clock until it is there.
    const open = (index: number) => {
        lg!.openGallery(index);
        // The append rides a zero-delay timer; longer clocks step on.
        jest.advanceTimersByTime(0);
        for (
            let t = 0;
            t < 200 && !slide(index).querySelector('.lg-img-wrap');
            t++
        ) {
            jest.advanceTimersByTime(1);
        }
    };
    // jsdom has no layout: give the trigger and the stage a size so the
    // origin flight exists (a trigger without a box cannot anchor one).
    const sizeTheStage = () => {
        jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(
            1200,
        );
        jest.spyOn(
            HTMLElement.prototype,
            'offsetHeight',
            'get',
        ).mockReturnValue(800);
        jest.spyOn(
            Element.prototype,
            'getBoundingClientRect',
        ).mockImplementation(function (this: Element) {
            const stage = this.classList.contains('lg-outer');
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
    };
    const load = (index: number) => {
        image(index).dispatchEvent(new Event('load'));
        // The complete class lands on a timer of 0 ms.
        jest.advanceTimersByTime(1);
    };

    beforeEach(() => {
        jest.useFakeTimers();
        // jsdom has no layout: the stage needs a size for the placeholder's
        // box (the outer's own measure; the toolbar and caption keep none).
        jest.spyOn(lgQuery.prototype, 'width').mockReturnValue(800);
        jest.spyOn(lgQuery.prototype, 'height').mockImplementation(function (
            this: lgQuery,
        ) {
            return this.hasClass('lg-outer') ? 600 : 0;
        });
    });
    afterEach(() => {
        lg?.destroy();
        lg = undefined;
        jest.restoreAllMocks();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        document.body.innerHTML = '';
    });

    it('shows the thumbnail, blurred, in the photo box while the photo loads', () => {
        build();
        open(0);
        const box = placeholder(0)!;
        expect(box).not.toBeNull();
        expect(box).toHaveAttribute('aria-hidden', 'true');
        expect(box.parentElement).toHaveClass('lg-img-wrap');
        expect(slide(0)).toHaveClass('lg-has-placeholder');
        // The photo's 1600×1067 fitted into an 800×600 stage.
        expect(box.style.width).toBe('800px');
        expect(box.style.height).toBe('533.5px');
        const thumb =
            box.querySelector<HTMLImageElement>('img.lg-placeholder')!;
        expect(thumb.getAttribute('src')).toBe('thumb-0.jpg');
        expect(thumb.alt).toBe('');
        // The placeholder sits before the photo in the wrap.
        expect(box.nextElementSibling).toBe(image(0));
    });

    // A dynamic gallery has no trigger element in the page: the item's
    // own `thumb` and `lgSize` stand in, for the open flight's dummy image
    // and for the placeholder box alike. Without them the first slide
    // flew empty: a black box over a darkening page on a slow network.
    const buildDynamic = (settings: Record<string, unknown>): LightGallery => {
        lg = lightGallery(document.createElement('div'), {
            dynamic: true,
            dynamicEl: [
                { src: 'img-0.jpg', thumb: 'thumb-0.jpg', lgSize: '1600-1067' },
                { src: 'img-1.jpg', thumb: 'thumb-1.jpg', lgSize: '1600-1067' },
            ],
            speed: 400,
            backdropDuration: 0,
            startAnimationDuration: 0,
            ...settings,
        });
        return lg;
    };

    it('loads the thumbnail ahead of the open flight and flies once it has pixels', async () => {
        // The thumbnail has to be fetched (no pixels yet): its decode
        // settles on our word.
        let resolveDecode!: () => void;
        const decode = jest.fn(
            () => new Promise<void>((resolve) => (resolveDecode = resolve)),
        );
        Object.defineProperty(HTMLImageElement.prototype, 'decode', {
            value: decode,
            configurable: true,
        });
        sizeTheStage();
        try {
            build({ zoomFromOrigin: true });
            (document.querySelector('#lightGallery a') as HTMLElement).click();
            jest.advanceTimersByTime(50);
            const outer = document.querySelector('.lg-outer')!;
            // The flight waits: nothing flies empty.
            expect(decode).toHaveBeenCalledTimes(1);
            expect(outer).not.toHaveClass('lg-zoom-from-image');
            expect(slide(0).querySelector('.lg-dummy-img')).toBeNull();
            resolveDecode();
            await Promise.resolve();
            await Promise.resolve();
            // The flight start rides a zero-delay timer after the wait.
            jest.advanceTimersByTime(20);
            expect(outer).toHaveClass('lg-zoom-from-image');
            const dummy =
                slide(0).querySelector<HTMLImageElement>('.lg-dummy-img');
            expect(dummy).not.toBeNull();
            expect(dummy!.getAttribute('src')).toBe('thumb-0.jpg');
            expect(slide(0)).toHaveClass('lg-first-slide');
        } finally {
            delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
        }
    });

    it('flies anyway once the thumbnail wait is capped', () => {
        Object.defineProperty(HTMLImageElement.prototype, 'decode', {
            value: () => new Promise<void>(() => undefined),
            configurable: true,
        });
        sizeTheStage();
        try {
            build({ zoomFromOrigin: true });
            (document.querySelector('#lightGallery a') as HTMLElement).click();
            const outer = document.querySelector('.lg-outer')!;
            jest.advanceTimersByTime(299);
            expect(outer).not.toHaveClass('lg-zoom-from-image');
            // The cap, then the flight start on its zero-delay timer.
            jest.advanceTimersByTime(20);
            expect(outer).toHaveClass('lg-zoom-from-image');
            expect(slide(0).querySelector('.lg-dummy-img')).not.toBeNull();
        } finally {
            delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
        }
    });

    it("flies a dynamic item's thumbnail in the open", () => {
        document.body.innerHTML =
            '<img id="cover" src="thumb-0.jpg" width="240" height="160" />';
        const cover = document.getElementById('cover') as HTMLElement;
        buildDynamic({ zoomFromOrigin: true });
        lg!.openGallery(0, cover);
        jest.advanceTimersByTime(0);
        for (
            let t = 0;
            t < 200 && !slide(0).querySelector('.lg-img-wrap');
            t++
        ) {
            jest.advanceTimersByTime(1);
        }
        const dummy = slide(0).querySelector<HTMLImageElement>('.lg-dummy-img');
        expect(dummy).not.toBeNull();
        expect(dummy!.getAttribute('src')).toBe('thumb-0.jpg');
        expect(slide(0)).toHaveClass('lg-first-slide');
    });

    it("shows a dynamic item's thumbnail as the placeholder, sized by its lgSize", () => {
        buildDynamic({ zoomFromOrigin: false });
        open(0);
        const box = placeholder(0);
        expect(box).not.toBeNull();
        expect(box!.style.width).toBe('800px');
        expect(box!.style.height).toBe('533.5px');
        expect(
            box!
                .querySelector<HTMLImageElement>('img.lg-placeholder')!
                .getAttribute('src'),
        ).toBe('thumb-0.jpg');
        expect(slide(0)).toHaveClass('lg-has-placeholder');
    });

    it('waits 300 ms before the spinner shows', () => {
        build();
        open(0);
        expect(slide(0)).not.toHaveClass('lg-loading');
        jest.advanceTimersByTime(299);
        expect(slide(0)).not.toHaveClass('lg-loading');
        jest.advanceTimersByTime(1);
        expect(slide(0)).toHaveClass('lg-loading');
        load(0);
        expect(slide(0)).not.toHaveClass('lg-loading');
    });

    it('fades a slow photo in over the placeholder, then lets the placeholder go', () => {
        build();
        open(0);
        jest.advanceTimersByTime(500);
        load(0);
        expect(slide(0)).toHaveClass(
            'lg-complete',
            'lg-arrive',
            'lg-has-placeholder',
        );
        expect(placeholder(0)).not.toBeNull();
        // The snap spring's settle, plus a margin.
        jest.advanceTimersByTime(300);
        expect(placeholder(0)).toBeNull();
        expect(slide(0)).not.toHaveClass('lg-has-placeholder');
        expect(slide(0)).not.toHaveClass('lg-arrive');
        expect(slide(0)).toHaveClass('lg-complete');
    });

    it('lands a cached photo at once, with no fade', () => {
        build();
        open(0);
        load(0);
        expect(slide(0)).toHaveClass('lg-complete');
        expect(slide(0)).not.toHaveClass('lg-arrive');
        expect(slide(0)).not.toHaveClass('lg-has-placeholder');
        expect(placeholder(0)).toBeNull();
        expect(slide(0)).not.toHaveClass('lg-loading');
        jest.advanceTimersByTime(400);
        expect(slide(0)).not.toHaveClass('lg-loading');
    });

    it('skips the placeholder without a size, keeping the spinner', () => {
        build({}, null);
        open(0);
        expect(placeholder(0)).toBeNull();
        expect(slide(0)).not.toHaveClass('lg-has-placeholder');
        jest.advanceTimersByTime(300);
        expect(slide(0)).toHaveClass('lg-loading');
        jest.advanceTimersByTime(200);
        load(0);
        expect(slide(0)).toHaveClass('lg-complete');
        expect(slide(0)).not.toHaveClass('lg-loading');
        expect(slide(0)).not.toHaveClass('lg-arrive');
    });

    it('drops the placeholder and the spinner when the photo fails', () => {
        build();
        open(0);
        jest.advanceTimersByTime(400);
        expect(slide(0)).toHaveClass('lg-loading');
        image(0).dispatchEvent(new Event('error'));
        jest.advanceTimersByTime(1);
        expect(slide(0)).not.toHaveClass('lg-loading');
        expect(slide(0)).not.toHaveClass('lg-has-placeholder');
        expect(slide(0).querySelector('.lg-error-msg')).not.toBeNull();
    });

    it('resizes the placeholder box with the stage', () => {
        build();
        open(0);
        jest.spyOn(lgQuery.prototype, 'width').mockReturnValue(400);
        (lg as unknown as { refreshOnResize(): void }).refreshOnResize();
        expect(placeholder(0)!.style.width).toBe('400px');
        expect(placeholder(0)!.style.height).toBe('266.75px');
    });
});
