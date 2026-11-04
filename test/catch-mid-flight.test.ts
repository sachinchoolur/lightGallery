/**
 * A navigation in flight can be caught: the finger takes the slides
 * over where they are and drags them on or back, and the caption bar
 * reads the same travel as the slides.
 */
import '@testing-library/jest-dom';

import lightGallery from '../src';
import { LightGallery } from '../src/lightgallery';

const fireTouch = (target: Element, type: string, pageX: number) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    const touch = { pageX, pageY: 200 };
    Object.defineProperty(event, 'touches', {
        value: type === 'touchend' ? [] : [touch],
    });
    Object.defineProperty(event, 'changedTouches', { value: [touch] });
    target.dispatchEvent(event);
};

/** A second finger lands: a touchstart carrying two touches. */
const fireSecondTouch = (target: Element, pageX1: number, pageX2: number) => {
    const event = new Event('touchstart', { bubbles: true, cancelable: true });
    const touches = [
        { pageX: pageX1, pageY: 200 },
        { pageX: pageX2, pageY: 200 },
    ];
    Object.defineProperty(event, 'touches', { value: touches });
    Object.defineProperty(event, 'changedTouches', { value: [touches[1]] });
    target.dispatchEvent(event);
};

const position = (lg: LightGallery): number =>
    (lg as unknown as { position: { state: { position: number } } }).position
        .state.position;

/** Run frames until `done`, 16 ms at a time, never past `limitMs`. */
const advanceUntil = (done: () => boolean, limitMs = 1200): void => {
    for (let t = 0; t < limitMs && !done(); t += 16) {
        jest.advanceTimersByTime(16);
    }
};

interface SlideDetail {
    prevIndex: number;
    index: number;
    fromTouch: boolean;
}

describe('catch mid-flight', () => {
    let lg: LightGallery;
    let before: jest.Mock;
    let after: jest.Mock;

    const open = (settings: Record<string, unknown> = {}): LightGallery => {
        document.body.innerHTML = `<div id="lightGallery">${[0, 1, 2]
            .map(
                (i) =>
                    `<a href="img-${i}.jpg" data-sub-html="<h4>Caption ${i}</h4>"><img src="thumb-${i}.jpg" /></a>`,
            )
            .join('')}</div>`;
        const el = document.getElementById('lightGallery') as HTMLElement;
        before = jest.fn();
        after = jest.fn();
        el.addEventListener('lgBeforeSlide', (e) =>
            before((e as CustomEvent<SlideDetail>).detail),
        );
        el.addEventListener('lgAfterSlide', (e) =>
            after((e as CustomEvent<SlideDetail>).detail),
        );
        lg = lightGallery(el, {
            zoomFromOrigin: false,
            speed: 400,
            backdropDuration: 0,
            startAnimationDuration: 0,
            ...settings,
        });
        lg.openGallery(0);
        jest.advanceTimersByTime(500);
        // The open itself commits slide 0; the tests count from here.
        before.mockClear();
        after.mockClear();
        return lg;
    };
    const slide = (index: number): HTMLElement => lg.getSlideItem(index).get();
    const outer = (): HTMLElement => document.querySelector('.lg-outer')!;

    beforeEach(() => {
        jest.useFakeTimers();
        // jsdom has no layout: the slides need a width for the drag to
        // mean anything in slide units.
        jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(
            400,
        );
    });
    afterEach(() => {
        jest.restoreAllMocks();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        document.body.innerHTML = '';
    });

    it('takes a flight over where it is, without a jump, and lets it go home', () => {
        open();
        lg.goToNextSlide();
        jest.advanceTimersByTime(100);
        expect(lg.index).toBe(0);
        const caught = position(lg);
        expect(caught).toBeGreaterThan(0);
        expect(caught).toBeLessThan(0.5);
        const item = slide(0);
        const frame = item.style.transform;

        // The finger lands: the spring stops, the frame stays put.
        fireTouch(item, 'touchstart', 200);
        jest.advanceTimersByTime(48);
        expect(position(lg)).toBe(caught);
        expect(item.style.transform).toBe(frame);
        expect(outer()).toHaveClass('lg-dragging');
        expect(item).toHaveClass('lg-current');
        expect(lg.lgBusy).toBe(true);

        // Dragging back (toward the slide it left) moves the position
        // down from where it was caught.
        fireTouch(item, 'touchmove', 260);
        expect(position(lg)).toBeLessThan(caught);
        expect(position(lg)).toBeGreaterThanOrEqual(0);

        // Let go before the midpoint: it springs home, nothing navigated.
        fireTouch(item, 'touchend', 260);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(0);
        expect(item).toHaveClass('lg-current');
        expect(item.style.transform).toBe('');
        expect(outer()).not.toHaveClass('lg-dragging');
        expect(lg.lgBusy).toBe(false);
        expect(before).not.toHaveBeenCalled();
        expect(after).not.toHaveBeenCalled();
    });

    it('lets a caught flight go on when a second finger lands (a pinch)', () => {
        open();
        lg.goToNextSlide();
        jest.advanceTimersByTime(100);
        const item = slide(0);
        fireTouch(item, 'touchstart', 200);
        jest.advanceTimersByTime(48);
        expect(outer()).toHaveClass('lg-dragging');
        expect(lg.touchAction).toBe('swipe');
        // The second finger: the swipe stands down and the flight it
        // held goes on by momentum, as a release without a swipe does
        // (caught before the midpoint, it springs home); nothing stays
        // held, dragging or busy for the pinch that follows.
        fireSecondTouch(item, 200, 300);
        expect(lg.touchAction).toBeUndefined();
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(0);
        expect(item).toHaveClass('lg-current');
        expect(item.style.transform).toBe('');
        expect(slide(1).style.transform).toBe('');
        expect(outer()).not.toHaveClass('lg-dragging');
        expect(lg.lgBusy).toBe(false);
        expect(after).not.toHaveBeenCalled();
        // The next flick still navigates.
        fireTouch(item, 'touchstart', 300);
        jest.advanceTimersByTime(16);
        fireTouch(item, 'touchmove', 200);
        jest.advanceTimersByTime(16);
        fireTouch(item, 'touchend', 200);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(1);
    });

    it('treats a cancelled touch as a release without momentum', () => {
        open();
        const item = slide(0);
        // A swipe the system takes mid-drag: the slides come home,
        // nothing stays dragging or armed.
        fireTouch(item, 'touchstart', 200);
        jest.advanceTimersByTime(16);
        fireTouch(item, 'touchmove', 140);
        expect(outer()).toHaveClass('lg-dragging');
        fireTouch(item, 'touchcancel', 140);
        expect(lg.touchAction).toBeUndefined();
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(0);
        expect(position(lg)).toBe(0);
        expect(item.style.transform).toBe('');
        expect(outer()).not.toHaveClass('lg-dragging');
        // A caught flight the system takes the finger from goes on by
        // momentum (caught early, it springs home) and the next flick
        // navigates.
        lg.goToNextSlide();
        jest.advanceTimersByTime(100);
        fireTouch(item, 'touchstart', 200);
        jest.advanceTimersByTime(48);
        fireTouch(item, 'touchcancel', 200);
        expect(lg.touchAction).toBeUndefined();
        jest.advanceTimersByTime(1500);
        expect(lg.lgBusy).toBe(false);
        expect(outer()).not.toHaveClass('lg-dragging');
        expect(item.style.transform).toBe('');
        fireTouch(slide(lg.index), 'touchstart', 300);
        jest.advanceTimersByTime(16);
        fireTouch(slide(lg.index), 'touchmove', 200);
        jest.advanceTimersByTime(16);
        fireTouch(slide(lg.index), 'touchend', 200);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(1);
    });

    it('springs a dragged slide home when a second finger lands', () => {
        open();
        const item = slide(0);
        fireTouch(item, 'touchstart', 200);
        jest.advanceTimersByTime(16);
        fireTouch(item, 'touchmove', 140);
        expect(outer()).toHaveClass('lg-dragging');
        expect(position(lg)).toBeGreaterThan(0);
        fireSecondTouch(item, 140, 240);
        expect(lg.touchAction).toBeUndefined();
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(0);
        expect(position(lg)).toBe(0);
        expect(item.style.transform).toBe('');
        expect(outer()).not.toHaveClass('lg-dragging');
        expect(after).not.toHaveBeenCalled();
    });

    it('dragged back across the midpoint after the commit, navigates back', () => {
        open();
        lg.goToNextSlide();
        advanceUntil(() => lg.index === 1);
        expect(lg.index).toBe(1);
        expect(before).toHaveBeenCalledTimes(1);
        expect(before).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 0, index: 1 }),
        );
        // The classes have not landed yet: the outgoing slide is still
        // the one the finger meets.
        const item = slide(0);
        expect(item).toHaveClass('lg-current');

        fireTouch(item, 'touchstart', 200);
        fireTouch(item, 'touchmove', 500);
        // Back across the midpoint: the index commits back at once.
        expect(lg.index).toBe(0);
        expect(before).toHaveBeenCalledTimes(2);
        expect(before).toHaveBeenLastCalledWith(
            expect.objectContaining({
                prevIndex: 1,
                index: 0,
                fromTouch: false,
            }),
        );
        expect(after).not.toHaveBeenCalled();

        fireTouch(item, 'touchend', 500);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(0);
        expect(item).toHaveClass('lg-current');
        expect(after).toHaveBeenCalledTimes(1);
        expect(after).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 0 }),
        );
        expect(lg.lgBusy).toBe(false);
    });

    it('catches on the outgoing photo after the midpoint commit', () => {
        open();
        lg.goToNextSlide();
        advanceUntil(() => lg.index === 1);
        // The index has moved on, the classes have not landed: the finger
        // meets the outgoing slide's content, not the current slide's.
        const outgoing = slide(0);
        const photo = document.createElement('img');
        outgoing.appendChild(photo);
        fireTouch(photo, 'touchstart', 200);
        fireTouch(photo, 'touchmove', 300);
        fireTouch(photo, 'touchmove', 500);
        expect(lg.index).toBe(0);
        fireTouch(photo, 'touchend', 500);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(0);
        expect(outgoing).toHaveClass('lg-current');
        expect(lg.lgBusy).toBe(false);
    });

    it('catches on the stage between the slides while a flight runs', () => {
        open();
        lg.goToNextSlide();
        jest.advanceTimersByTime(100);
        // The gutter between two moving slides is under the finger: the
        // touch lands on the stage itself, and still catches the flight.
        const stage = document.querySelector('.lg-inner') as HTMLElement;
        const outgoing = slide(0);
        fireTouch(stage, 'touchstart', 200);
        jest.advanceTimersByTime(48);
        const frame = outgoing.style.transform;
        expect(frame).not.toBe('');
        fireTouch(stage, 'touchmove', 200);
        expect(outgoing.style.transform).toBe(frame);
        fireTouch(stage, 'touchmove', 240);
        expect(outgoing.style.transform).not.toBe(frame);
        fireTouch(stage, 'touchend', 240);
        jest.advanceTimersByTime(1500);
        expect(lg.lgBusy).toBe(false);
        expect(outgoing.style.transform).toBe('');
    });

    it('thrown on, goes beyond the slide it was heading for', () => {
        open();
        lg.goToNextSlide();
        jest.advanceTimersByTime(100);
        const item = slide(0);
        // A swipe of the finger's own during the flight counts one more
        // slide from the one the flight was heading for: the flight lands
        // there and a new one leaves for the slide beyond.
        fireTouch(item, 'touchstart', 200);
        fireTouch(item, 'touchmove', 120);
        fireTouch(item, 'touchmove', 40);
        fireTouch(item, 'touchend', 40);
        jest.advanceTimersByTime(2500);
        expect(lg.index).toBe(2);
        expect(slide(2)).toHaveClass('lg-current');
        expect(slide(2).style.transform).toBe('');
        expect(before).toHaveBeenCalledTimes(2);
        expect(after).toHaveBeenCalledTimes(2);
        expect(after).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({ prevIndex: 0, index: 1 }),
        );
        expect(after).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 2 }),
        );
        expect(lg.lgBusy).toBe(false);
    });

    it('held and let go without a swipe, lands by momentum', () => {
        open();
        lg.goToNextSlide();
        jest.advanceTimersByTime(200);
        const item = slide(0);
        // A touch that holds the flight and lets go where it is: past the
        // midpoint it lands on the slide it was heading for, no more.
        fireTouch(item, 'touchstart', 200);
        fireTouch(item, 'touchmove', 190);
        fireTouch(item, 'touchend', 190);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(1);
        expect(slide(1)).toHaveClass('lg-current');
        expect(before).toHaveBeenCalledTimes(1);
        expect(after).toHaveBeenCalledTimes(1);
    });

    it('still refuses a second press while the flight runs', () => {
        open();
        lg.goToNextSlide();
        jest.advanceTimersByTime(100);
        lg.goToNextSlide();
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(1);
    });

    describe('caption scrub', () => {
        const caption = (): HTMLElement =>
            document.querySelector('.lg-components .lg-sub-html')!;

        it('fades out to the midpoint, swaps, and fades the new one in as it rises', () => {
            open();
            expect(caption().innerHTML).toContain('Caption 0');
            lg.goToNextSlide();
            advanceUntil(() => position(lg) > 0.2);
            expect(position(lg)).toBeLessThan(0.5);
            const fading = parseFloat(caption().style.opacity);
            expect(fading).toBeGreaterThan(0);
            expect(fading).toBeLessThan(1);
            expect(caption().style.transform).toBe('');
            expect(caption().innerHTML).toContain('Caption 0');

            advanceUntil(() => lg.index === 1);
            expect(caption().innerHTML).toContain('Caption 1');
            const rising = parseFloat(caption().style.opacity);
            expect(rising).toBeLessThan(1);
            expect(caption().style.transform).toMatch(
                /translate3d\(0(px)?, [1-6](\.\d+)?px, 0\)/,
            );

            jest.advanceTimersByTime(1500);
            expect(caption().style.opacity).toBe('');
            expect(caption().style.transform).toBe('');
            expect(caption().innerHTML).toContain('Caption 1');
        });

        it('only crossfades under reduced motion', () => {
            open({ motion: 'reduced' });
            lg.goToNextSlide();
            advanceUntil(() => lg.index === 1);
            expect(caption().innerHTML).toContain('Caption 1');
            expect(caption().style.transform).toBe('');
            expect(parseFloat(caption().style.opacity)).toBeLessThan(1);
        });

        it('leaves a caption inside the slide to ride its slide', () => {
            open({ appendSubHtmlTo: '.lg-item' });
            lg.goToNextSlide();
            advanceUntil(() => position(lg) > 0.2);
            const inSlide =
                slide(0).querySelector<HTMLElement>('.lg-sub-html')!;
            expect(inSlide).not.toBeNull();
            expect(inSlide.style.opacity).toBe('');
        });
    });
});

describe('catching a release spring', () => {
    // The spring after a swipe's release is a navigation in flight too:
    // a touch takes it over where it is, and the drag's own release can
    // navigate again at once.
    let lg: LightGallery;
    let before: jest.Mock;
    let after: jest.Mock;
    const open = (): LightGallery => {
        document.body.innerHTML = `<div id="lightGallery">${[0, 1, 2]
            .map(
                (i) =>
                    `<a href="img-${i}.jpg"><img src="thumb-${i}.jpg" /></a>`,
            )
            .join('')}</div>`;
        const el = document.getElementById('lightGallery') as HTMLElement;
        before = jest.fn();
        after = jest.fn();
        el.addEventListener('lgBeforeSlide', (e) =>
            before((e as CustomEvent<SlideDetail>).detail),
        );
        el.addEventListener('lgAfterSlide', (e) =>
            after((e as CustomEvent<SlideDetail>).detail),
        );
        lg = lightGallery(el, {
            zoomFromOrigin: false,
            speed: 400,
            backdropDuration: 0,
            startAnimationDuration: 0,
        });
        lg.openGallery(0);
        jest.advanceTimersByTime(500);
        before.mockClear();
        after.mockClear();
        return lg;
    };
    const slide = (index: number): HTMLElement => lg.getSlideItem(index).get();
    const swipeToNext = () => {
        const item = slide(0);
        fireTouch(item, 'touchstart', 300);
        fireTouch(item, 'touchmove', 240);
        fireTouch(item, 'touchmove', 160);
        fireTouch(item, 'touchend', 160);
        // The release is deferred a tick, then the spring starts.
        jest.advanceTimersByTime(40);
    };

    beforeEach(() => {
        jest.useFakeTimers();
        jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(
            400,
        );
    });
    afterEach(() => {
        jest.restoreAllMocks();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        document.body.innerHTML = '';
    });

    it('takes the spring over where it is and lets the drag go on', () => {
        open();
        swipeToNext();
        // The swipe committed; the spring is carrying the slides home.
        expect(lg.index).toBe(1);
        expect(lg.lgBusy).toBe(true);
        const outgoing = slide(0);
        const arriving = slide(1);
        const frame = arriving.style.transform;
        expect(frame).not.toBe('');
        expect(outgoing.style.transform).not.toBe('');

        // A touch mid-spring: the frame holds; the spring is now a held
        // flight (busy, catchable).
        fireTouch(arriving, 'touchstart', 200);
        jest.advanceTimersByTime(48);
        expect(arriving.style.transform).toBe(frame);
        expect(lg.lgBusy).toBe(true);
        // No motion of the finger: the slides stay where they were caught.
        fireTouch(arriving, 'touchmove', 200);
        expect(arriving.style.transform).toBe(frame);
        // Pulling back moves them from there, not from rest.
        fireTouch(arriving, 'touchmove', 240);
        expect(arriving.style.transform).not.toBe(frame);
        // Let go short of the midpoint: the flight goes back to the slide
        // the swipe left, and the swipe's early commit is undone there.
        fireTouch(arriving, 'touchend', 240);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(0);
        expect(slide(0)).toHaveClass('lg-current');
        expect(arriving.style.transform).toBe('');
        expect(before).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 0 }),
        );
        expect(after).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 0 }),
        );
        expect(lg.lgBusy).toBe(false);
    });

    it('swiped on, a caught spring goes to the slide beyond', () => {
        open();
        swipeToNext();
        // Past the midpoint: the arriving slide is the one on screen.
        jest.advanceTimersByTime(200);
        expect(lg.index).toBe(1);
        const arriving = slide(1);
        // A second swipe, caught and carried on: a drag past the
        // threshold in the same direction.
        fireTouch(arriving, 'touchstart', 300);
        jest.advanceTimersByTime(16);
        fireTouch(arriving, 'touchmove', 240);
        jest.advanceTimersByTime(16);
        fireTouch(arriving, 'touchmove', 180);
        fireTouch(arriving, 'touchend', 180);
        jest.advanceTimersByTime(2500);
        // Not the wall at the end of the pair: the slide beyond.
        expect(lg.index).toBe(2);
        expect(slide(2)).toHaveClass('lg-current');
        expect(slide(2).style.transform).toBe('');
        expect(slide(1).style.transform).toBe('');
        expect(before).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 2 }),
        );
        expect(after).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 2 }),
        );
        expect(lg.lgBusy).toBe(false);
    });

    it('swiped back twice, a flight sent back goes behind the slide it left', () => {
        open();
        swipeToNext();
        jest.advanceTimersByTime(200);
        // A second swipe on: the flight goes beyond, to slide 3.
        const second = slide(1);
        fireTouch(second, 'touchstart', 300);
        jest.advanceTimersByTime(16);
        fireTouch(second, 'touchmove', 240);
        jest.advanceTimersByTime(16);
        fireTouch(second, 'touchmove', 180);
        fireTouch(second, 'touchend', 180);
        jest.advanceTimersByTime(200);
        expect(lg.index).toBe(2);
        // A swipe back, caught with slide 3 on screen: the flight turns
        // around toward slide 2.
        const third = slide(2);
        fireTouch(third, 'touchstart', 100);
        jest.advanceTimersByTime(16);
        fireTouch(third, 'touchmove', 160);
        jest.advanceTimersByTime(16);
        fireTouch(third, 'touchmove', 220);
        fireTouch(third, 'touchend', 220);
        jest.advanceTimersByTime(150);
        expect(lg.index).toBe(1);
        // Another swipe back while it flies back: not the wall at slide 2
        // but the slide behind it.
        const fourth = slide(1);
        fireTouch(fourth, 'touchstart', 100);
        jest.advanceTimersByTime(16);
        fireTouch(fourth, 'touchmove', 160);
        jest.advanceTimersByTime(16);
        fireTouch(fourth, 'touchmove', 220);
        fireTouch(fourth, 'touchend', 220);
        jest.advanceTimersByTime(2500);
        expect(lg.index).toBe(0);
        expect(slide(0)).toHaveClass('lg-current');
        expect(slide(0).style.transform).toBe('');
        expect(slide(1).style.transform).toBe('');
        expect(after).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 0 }),
        );
        expect(lg.lgBusy).toBe(false);
    });

    it('a catch thrown back lands on the slide the swipe left', () => {
        open();
        swipeToNext();
        expect(lg.index).toBe(1);
        const arriving = slide(1);
        fireTouch(arriving, 'touchstart', 200);
        fireTouch(arriving, 'touchmove', 360);
        fireTouch(arriving, 'touchmove', 520);
        fireTouch(arriving, 'touchend', 520);
        jest.advanceTimersByTime(1500);
        expect(lg.index).toBe(0);
        expect(slide(0)).toHaveClass('lg-current');
        expect(slide(0).style.transform).toBe('');
        expect(after).toHaveBeenLastCalledWith(
            expect.objectContaining({ prevIndex: 1, index: 0 }),
        );
        expect(lg.lgBusy).toBe(false);
    });
});
