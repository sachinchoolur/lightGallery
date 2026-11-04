/**
 * The FLIP refit: when the open photo gets a new fit (a resize, an
 * orientation change, the fullscreen toggle, the inline maximize) the
 * core measures where it was and where it is and springs the difference
 * on glide, on the image wrap, instead of letting the layout jump. A
 * relayout during a refit retargets from where the photo is. A drag, a
 * slide transition, a flight, a zoomed or rotated photo and reduced
 * motion keep the instant layout.
 */
import '@testing-library/jest-dom';

import { getRefitRect } from '@lightgallery/headless';

import lightGallery from '../src';
import { LightGallery } from '../src/lightgallery';
import { lgQuery } from '../src/lgQuery';

interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
}

const parsePose = (
    transform: string,
): { x: number; y: number; scale: number } | null => {
    const match =
        /^translate3d\(([-\d.e]+)px, ([-\d.e]+)px, 0\) scale3d\(([-\d.e]+), ([-\d.e]+), 1\)$/.exec(
            transform,
        );
    return match
        ? { x: Number(match[1]), y: Number(match[2]), scale: Number(match[3]) }
        : null;
};

describe('FLIP refit', () => {
    let lg: LightGallery | undefined;
    let spies: jest.SpyInstance[];
    const wide: Box = { left: 100, top: 100, width: 600, height: 400 };
    const narrow: Box = { left: 50, top: 50, width: 300, height: 200 };
    const tall: Box = { left: 0, top: 200, width: 450, height: 300 };
    let imgBox: Box = wide;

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
                zoomFromOrigin: false,
                speed: 400,
                backdropDuration: 300,
                resetScrollPosition: false,
                ...settings,
            },
        );
        return lg;
    };
    const outer = (): HTMLElement => document.querySelector('.lg-outer')!;
    const wrap = (): HTMLElement =>
        document.querySelector('.lg-item.lg-current .lg-img-wrap')!;
    const open = (index = 0) => {
        (
            document.querySelectorAll('#lightGallery a')[index] as HTMLElement
        ).click();
        // The fade open: the gallery is visible, and the photo's rest
        // recorded, once the backdrop is in; the open's own slide
        // settles at speed + 100.
        jest.advanceTimersByTime(600);
    };
    const resize = (box: Box) => {
        imgBox = box;
        window.dispatchEvent(new Event('resize'));
    };

    beforeEach(() => {
        jest.useFakeTimers();
        imgBox = wide;
        spies = [
            jest.spyOn(lgQuery.prototype, 'width').mockReturnValue(800),
            jest
                .spyOn(lgQuery.prototype, 'height')
                .mockImplementation(function (this: lgQuery) {
                    return this.hasClass('lg-outer') ? 600 : 0;
                }),
            jest
                .spyOn(Element.prototype, 'getBoundingClientRect')
                .mockImplementation(function (this: Element) {
                    const box = this.classList.contains('lg-object')
                        ? imgBox
                        : { left: 10, top: 10, width: 100, height: 80 };
                    return {
                        ...box,
                        right: box.left + box.width,
                        bottom: box.top + box.height,
                        x: box.left,
                        y: box.top,
                        toJSON: () => ({}),
                    } as DOMRect;
                }),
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

    it('springs the photo from its old fit to the new one on a resize', () => {
        build();
        open();
        expect(wrap().style.transform).toBe('');
        resize(narrow);
        // The first frame goes out with the relayout: the new fit, drawn
        // where the old one was (centre delta, width ratio).
        const start = parsePose(wrap().style.transform)!;
        expect(start).toEqual({ x: 200, y: 150, scale: 2 });
        expect(wrap().style.transitionProperty).toBe('none');
        jest.advanceTimersByTime(120);
        const mid = parsePose(wrap().style.transform)!;
        expect(mid.scale).toBeLessThan(2);
        expect(mid.scale).toBeGreaterThan(1);
        expect(mid.x).toBeLessThan(200);
        expect(mid.x).toBeGreaterThan(0);
        // At rest the wrap is the stylesheet's again.
        jest.advanceTimersByTime(1500);
        expect(wrap().style.transform).toBe('');
        expect(wrap().style.transitionProperty).toBe('');
        // The new fit is the rest the next refit measures from.
        resize(wide);
        expect(parsePose(wrap().style.transform)).toEqual({
            x: -200,
            y: -150,
            scale: 0.5,
        });
    });

    it('retargets a refit a second relayout interrupts, from where the photo is', () => {
        build();
        open();
        resize(narrow);
        jest.advanceTimersByTime(100);
        const before = parsePose(wrap().style.transform)!;
        const visual = getRefitRect(narrow, before);
        resize(tall);
        const after = parsePose(wrap().style.transform)!;
        const drawn = getRefitRect(tall, after);
        // No jump: the new pose draws the photo where it was a frame ago.
        expect(drawn.left).toBeCloseTo(visual.left, 3);
        expect(drawn.top).toBeCloseTo(visual.top, 3);
        expect(drawn.width).toBeCloseTo(visual.width, 3);
        jest.advanceTimersByTime(2000);
        expect(wrap().style.transform).toBe('');
    });

    it('leaves a relayout under a pixel alone', () => {
        build();
        open();
        resize({ ...wide, left: 100.4 });
        expect(wrap().style.transform).toBe('');
    });

    it('keeps the instant layout when zoomed, rotated or with motion reduced', () => {
        build();
        open();
        outer().classList.add('lg-zoomed');
        resize(narrow);
        expect(wrap().style.transform).toBe('');
        outer().classList.remove('lg-zoomed');
        // The zoomed relayout still moved the rest: the next one springs
        // from the narrow fit.
        resize(wide);
        expect(parsePose(wrap().style.transform)!.scale).toBeCloseTo(0.5, 9);
        jest.advanceTimersByTime(2000);

        const rotate = document.createElement('div');
        rotate.className = 'lg-img-rotate';
        rotate.style.transform = 'rotate(90deg) scale3d(0.75, 0.75, 1)';
        const current = document.querySelector('.lg-item.lg-current')!;
        current.appendChild(rotate);
        resize(narrow);
        expect(wrap().style.transform).toBe('');
        rotate.remove();
        lg!.destroy();
        jest.runOnlyPendingTimers();
        document.body.innerHTML = '';

        build({ motion: 'reduced' });
        imgBox = wide;
        open();
        resize(narrow);
        expect(wrap().style.transform).toBe('');
    });

    it('ends a running refit when a slide change or the close starts', () => {
        build();
        open();
        resize(narrow);
        const moving = wrap();
        expect(moving.style.transform).not.toBe('');
        lg!.slide(1, false, false);
        expect(moving.style.transform).toBe('');
        expect(moving.style.transitionProperty).toBe('');
        jest.advanceTimersByTime(1000);
        resize(wide);
        expect(wrap().style.transform).not.toBe('');
        const closing = wrap();
        lg!.closeGallery();
        expect(closing.style.transform).toBe('');
    });
});
