/**
 * Rotate plugin on springs: a rotate or flip turns the wrapper on
 * springs for the angle and the two scales that settle in
 * `rotateSpeed`, a press mid-turn continues from the running pose, the
 * events fire when the springs rest, a slide change lands a turn at
 * once, and reduced motion (or a speed of 0) applies the pose at once.
 */
import '@testing-library/jest-dom';

import lightGallery from '../src';
import { LightGallery } from '../src/lightgallery';
import { lgQuery } from '../src/lgQuery';
import Rotate from '../src/plugins/rotate/lg-rotate';

const parse = (
    transform: string,
): { angle: number; scaleX: number; scaleY: number } | null => {
    const match =
        /^rotate\(([-\d.e]+)deg\) scale3d\(([-\d.e]+), ([-\d.e]+), 1\)$/.exec(
            transform,
        );
    return match
        ? {
              angle: Number(match[1]),
              scaleX: Number(match[2]),
              scaleY: Number(match[3]),
          }
        : null;
};

describe('rotate plugin on springs', () => {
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
                plugins: [Rotate],
                zoomFromOrigin: false,
                speed: 400,
                backdropDuration: 300,
                resetScrollPosition: false,
                ...settings,
            },
        );
        return lg;
    };
    const wrapper = (): HTMLElement =>
        document.querySelector('.lg-item.lg-current .lg-img-rotate')!;
    const button = (id: string): HTMLElement => document.getElementById(id)!;
    const open = () => {
        (document.querySelector('#lightGallery a') as HTMLElement).click();
        jest.advanceTimersByTime(600);
        // jsdom never loads the photo: the load event makes the plugin
        // wrap it (slideItemLoad).
        document
            .querySelector('.lg-item.lg-current .lg-object')!
            .dispatchEvent(new Event('load'));
        jest.advanceTimersByTime(50);
    };

    beforeEach(() => {
        jest.useFakeTimers();
        spies = [
            jest.spyOn(lgQuery.prototype, 'width').mockReturnValue(800),
            jest
                .spyOn(lgQuery.prototype, 'height')
                .mockImplementation(function (this: lgQuery) {
                    return this.hasClass('lg-outer') ? 600 : 0;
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

    it('turns a quarter on springs that settle in rotateSpeed, the event at rest', () => {
        build();
        open();
        const events: number[] = [];
        lg!.LGel.on('lgRotateRight', (event: CustomEvent) => {
            events.push(event.detail.rotate);
        });
        expect(wrapper()).toBeTruthy();
        button('lg-rotate-right').click();
        // The first frame is the pose shown so far, with the stylesheet's
        // transition off: the springs write every frame.
        expect(parse(wrapper().style.transform)).toEqual({
            angle: 0,
            scaleX: 1,
            scaleY: 1,
        });
        expect(wrapper().style.transitionProperty).toBe('none');
        jest.advanceTimersByTime(100);
        const mid = parse(wrapper().style.transform)!;
        expect(mid.angle).toBeGreaterThan(10);
        expect(mid.angle).toBeLessThan(89);
        expect(events).toEqual([]);
        jest.advanceTimersByTime(330);
        // Settled within 1% by rotateSpeed (400 ms, plus a frame).
        expect(parse(wrapper().style.transform)!.angle).toBeGreaterThan(89);
        jest.advanceTimersByTime(700);
        expect(parse(wrapper().style.transform)).toEqual({
            angle: 90,
            scaleX: 1,
            scaleY: 1,
        });
        expect(wrapper().style.transitionProperty).toBe('');
        expect(events).toEqual([90]);
    });

    it('continues a turn a second press interrupts, and composes a flip mid-turn', () => {
        build();
        open();
        const events: string[] = [];
        lg!.LGel.on('lgRotateLeft', () => events.push('left'));
        lg!.LGel.on('lgFlipHorizontal', (event: CustomEvent) =>
            events.push(`flipH:${event.detail.flipHorizontal}`),
        );
        button('lg-rotate-left').click();
        jest.advanceTimersByTime(120);
        const running = parse(wrapper().style.transform)!;
        expect(running.angle).toBeLessThan(0);
        expect(running.angle).toBeGreaterThan(-90);
        button('lg-rotate-left').click();
        // No restart: the second turn starts where the first was.
        expect(parse(wrapper().style.transform)!.angle).toBeCloseTo(
            running.angle,
            6,
        );
        jest.advanceTimersByTime(50);
        const later = parse(wrapper().style.transform)!;
        expect(later.angle).toBeLessThan(running.angle);
        expect(later.angle).toBeGreaterThan(-180);
        // A flip mid-turn joins the same run. The axis follows the stored
        // angle (-180, upright again), not the matrix mid-turn: the
        // horizontal button flips the horizontal scale.
        button('lg-flip-hor').click();
        jest.advanceTimersByTime(60);
        const flipping = parse(wrapper().style.transform)!;
        expect(flipping.scaleX).toBeLessThan(1);
        expect(flipping.scaleX).toBeGreaterThan(-1);
        expect(flipping.scaleY).toBe(1);
        expect(flipping.angle).toBeLessThan(later.angle);
        expect(events).toEqual([]);
        jest.advanceTimersByTime(1500);
        expect(parse(wrapper().style.transform)).toEqual({
            angle: -180,
            scaleX: -1,
            scaleY: 1,
        });
        // Every press's event fires once the run rests, in order.
        expect(events).toEqual(['left', 'left', 'flipH:-1']);
    });

    it('lands a turn at once when the slide change commits', () => {
        build();
        open();
        const events: string[] = [];
        lg!.LGel.on('lgRotateRight', () => events.push('right'));
        button('lg-rotate-right').click();
        jest.advanceTimersByTime(80);
        const turning = wrapper();
        // A press flies the slides on the engine: the change commits at
        // the midpoint (beforeSlide), where the turn lands.
        lg!.slide(1, false, false);
        jest.advanceTimersByTime(300);
        expect(parse(turning.style.transform)).toEqual({
            angle: 90,
            scaleX: 1,
            scaleY: 1,
        });
        expect(turning.style.transitionProperty).toBe('');
        expect(events).toEqual(['right']);
    });

    it('applies the pose at once with motion reduced or a speed of 0', () => {
        build({ motion: 'reduced' });
        open();
        const events: string[] = [];
        lg!.LGel.on('lgFlipVertical', () => events.push('flipV'));
        button('lg-flip-ver').click();
        expect(parse(wrapper().style.transform)).toEqual({
            angle: 0,
            scaleX: 1,
            scaleY: -1,
        });
        expect(wrapper().style.transitionProperty).toBe('');
        expect(events).toEqual(['flipV']);
        lg!.destroy();
        jest.runOnlyPendingTimers();
        document.body.innerHTML = '';

        build({ rotateSpeed: 0 });
        open();
        button('lg-rotate-right').click();
        expect(parse(wrapper().style.transform)!.angle).toBe(90);
    });
});
