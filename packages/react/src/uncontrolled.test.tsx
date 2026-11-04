import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    LightGallery,
    LightGalleryItem,
    type GalleryItem,
    type LightGalleryRefHandle,
} from './index';

const items: GalleryItem[] = [
    { src: 'a.jpg', alt: 'a', thumb: 'a-thumb.jpg' },
    { src: 'b.jpg', alt: 'b', thumb: 'b-thumb.jpg' },
    { src: 'c.jpg', alt: 'c', thumb: 'c-thumb.jpg' },
];

function tick(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
}

function Grid(props: Record<string, unknown>) {
    return (
        <LightGallery {...props}>
            {items.map((item) => (
                <LightGalleryItem
                    key={item.src}
                    item={item}
                    href={item.src}
                    data-testid={`trigger-${item.alt}`}
                >
                    <img src={item.thumb} alt={`${item.alt} thumbnail`} />
                </LightGalleryItem>
            ))}
        </LightGallery>
    );
}

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    act(() => {
        vi.runOnlyPendingTimers();
    });
    vi.useRealTimers();
});

describe('uncontrolled mode', () => {
    it('renders the trigger children inline and no gallery', () => {
        render(<Grid />);
        expect(screen.getByTestId('trigger-a').tagName).toBe('A');
        expect(screen.getByAltText('a thumbnail')).toBeInTheDocument();
        expect(document.querySelector('.lg-container')).toBeNull();
    });

    it('decode-gates the slide completion (no partial paint)', async () => {
        render(<Grid />);
        fireEvent.click(screen.getByTestId('trigger-a'));
        tick(450);
        const img = screen.getByAltText('a') as HTMLImageElement;
        // jsdom has no decode() — the gate is synchronous there; a
        // controlled decode makes the ordering observable.
        let settleDecode!: () => void;
        Object.defineProperty(img, 'decode', {
            value: () =>
                new Promise<void>((resolve) => {
                    settleDecode = resolve;
                }),
        });
        fireEvent.load(img);
        // Loaded but not decoded: the slide must NOT complete — a
        // completion here is exactly the partial paint the gate blocks.
        expect(
            document.querySelector('.lg-item.lg-current.lg-complete'),
        ).toBeNull();
        await act(async () => {
            settleDecode();
            await Promise.resolve();
        });
        expect(
            document.querySelector('.lg-item.lg-current.lg-complete'),
        ).not.toBeNull();
    });

    it('completes under StrictMode (double-mount must not swallow loads)', () => {
        // StrictMode's mount→cleanup→remount cycle flips unmount flags;
        // a flag that is only SET in cleanup (never reset on mount)
        // silently swallows every slide completion in dev.
        render(
            <StrictMode>
                <Grid />
            </StrictMode>,
        );
        fireEvent.click(screen.getByTestId('trigger-a'));
        tick(450);
        fireEvent.load(screen.getByAltText('a'));
        expect(
            document.querySelector('.lg-item.lg-current.lg-complete'),
        ).not.toBeNull();
    });

    it('opens at the clicked item, navigates, and closes on ESC', () => {
        render(<Grid />);

        fireEvent.click(screen.getByTestId('trigger-b'));
        expect(document.querySelector('.lg-container')).toBeInTheDocument();
        expect(document.querySelector('.lg-counter-current')?.textContent).toBe(
            '2',
        );
        expect(screen.getByAltText('b')).toHaveClass('lg-image');
        tick(450);

        fireEvent.load(screen.getByAltText('b'));
        fireEvent.click(screen.getByLabelText('Next slide'));
        tick(600);
        expect(document.querySelector('.lg-counter-current')?.textContent).toBe(
            '3',
        );

        fireEvent.keyDown(document, { key: 'Escape' });
        // No trigger to fly back to: the chrome leaves (142 ms), then the
        // centre close runs for startAnimationDuration (400) before the
        // container hides.
        tick(700);
        expect(document.querySelector('.lg-container.lg-show')).toBeNull();
        // Triggers survive the close.
        expect(screen.getByTestId('trigger-a')).toBeInTheDocument();
    });

    it('notifies onClose in uncontrolled mode too', () => {
        const onClose = vi.fn();
        render(<Grid onClose={onClose} />);
        fireEvent.click(screen.getByTestId('trigger-a'));
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
        tick(450);
    });

    it('drives the gallery through the imperative ref handle', () => {
        const ref = createRef<LightGalleryRefHandle>();
        const onInit = vi.fn();
        render(
            <LightGallery ref={ref} slides={items} onInit={onInit}>
                {null}
            </LightGallery>,
        );
        expect(onInit).toHaveBeenCalledTimes(1);
        expect(onInit.mock.calls[0]![0]!.instance).toBe(ref.current);

        act(() => ref.current!.openGallery(2));
        expect(document.querySelector('.lg-container')).toBeInTheDocument();
        expect(document.querySelector('.lg-counter-current')?.textContent).toBe(
            '3',
        );
        tick(450);

        fireEvent.load(screen.getByAltText('c'));
        act(() => ref.current!.prevSlide());
        tick(600);
        expect(document.querySelector('.lg-counter-current')?.textContent).toBe(
            '2',
        );

        act(() => ref.current!.closeGallery());
        // No trigger to fly back to: the chrome leaves (142 ms), then the
        // centre close runs for startAnimationDuration (400) before the
        // container hides.
        tick(700);
        expect(document.querySelector('.lg-container.lg-show')).toBeNull();
    });
});

describe('zoom-from-origin dummy image', () => {
    it('lands the real image once the open springs rest', () => {
        // The open flies on springs; the first slide's real image mounts
        // when they rest, not on a fixed offset (a cached image landing
        // mid-flight would swap in over the still-scaling thumb).
        const rectSpy = vi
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
            } as DOMRect);
        render(
            <LightGallery>
                {items.map((item) => (
                    <LightGalleryItem
                        key={item.src}
                        item={{ ...item, lgSize: '1600-1067' }}
                        href={item.src}
                        data-testid={`trigger-${item.alt}`}
                    >
                        <img src={item.thumb} alt={`${item.alt} thumbnail`} />
                    </LightGalleryItem>
                ))}
            </LightGallery>,
        );
        fireEvent.click(screen.getByTestId('trigger-a'));
        tick(20);
        const item = document.querySelector('.lg-item.lg-current')!;
        expect(document.querySelector('img.lg-dummy-img')).toBeInTheDocument();
        expect(item).toHaveClass('lg-start-end-progress');

        // Mid-flight: still flying, the real image held back.
        tick(300);
        expect(document.querySelector('img.lg-object')).toBeNull();
        expect(item).toHaveClass('lg-start-end-progress');

        // At rest the slide lands and the real image mounts.
        tick(1500);
        expect(document.querySelector('img.lg-object')).toBeInTheDocument();
        expect(item).not.toHaveClass('lg-start-end-progress');
        rectSpy.mockRestore();
    });

    it('flies the dummy at the natural size when the image is smaller than the stage', () => {
        // Same flight preconditions as the test below; a 40×30 image fits
        // the 100×80 stage unscaled, so the dummy must not fill the stage.
        const rectSpy = vi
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
            } as DOMRect);
        render(
            <LightGallery>
                {items.map((item) => (
                    <LightGalleryItem
                        key={item.src}
                        item={{ ...item, lgSize: '40-30' }}
                        href={item.src}
                        data-testid={`trigger-${item.alt}`}
                    >
                        <img src={item.thumb} alt={`${item.alt} thumbnail`} />
                    </LightGalleryItem>
                ))}
            </LightGallery>,
        );
        fireEvent.click(screen.getByTestId('trigger-a'));
        tick(20);

        const dummy =
            document.querySelector<HTMLImageElement>('img.lg-dummy-img');
        expect(dummy).toBeInTheDocument();
        expect(dummy!.style.width).toBe('40px');
        expect(dummy!.style.height).toBe('30px');
        rectSpy.mockRestore();
    });

    it('flies the thumb as lg-dummy-img and drops it after the load settles', () => {
        // jsdom rects are 0×0; a real-looking rect makes computeOrigin
        // produce a flight (lgSize is the other precondition).
        const rectSpy = vi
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
            } as DOMRect);
        render(
            <LightGallery>
                {items.map((item) => (
                    <LightGalleryItem
                        key={item.src}
                        item={{ ...item, lgSize: '1600-1067' }}
                        href={item.src}
                        data-testid={`trigger-${item.alt}`}
                    >
                        <img src={item.thumb} alt={`${item.alt} thumbnail`} />
                    </LightGalleryItem>
                ))}
            </LightGallery>,
        );
        fireEvent.click(screen.getByTestId('trigger-a'));
        tick(20);

        // 2.x first-slide contract: ONLY the thumb-dummy exists during
        // the flight — the real image must not fetch/decode mid-flight.
        const dummy = document.querySelector('img.lg-dummy-img');
        expect(dummy).toBeInTheDocument();
        expect(dummy).toHaveAttribute('src', 'a-thumb.jpg');
        expect(document.querySelector('img.lg-object')).toBeNull();
        expect(
            document.querySelector('.lg-item.lg-first-slide'),
        ).toBeInTheDocument();
        expect(
            document.querySelector('.lg-outer.lg-first-slide-loading'),
        ).toBeInTheDocument();

        // Flight lands (no transition here: the fallback offset), the
        // real image mounts and the dummy stays on top.
        tick(620);
        const real = document.querySelector('img.lg-object');
        expect(real).toBeInTheDocument();
        expect(document.querySelector('img.lg-dummy-img')).toBeInTheDocument();

        // Real image load settles (deferred completion), then the 300ms
        // drop buffer removes the dummy and the loading classes.
        fireEvent.load(real!);
        tick(400 + 130);
        tick(310);
        expect(document.querySelector('img.lg-dummy-img')).toBeNull();
        expect(document.querySelector('.lg-item.lg-first-slide')).toBeNull();
        expect(
            document.querySelector('.lg-outer.lg-first-slide-loading'),
        ).toBeNull();
        // The real image is now the visible one.
        expect(
            document.querySelector('.lg-item.lg-current.lg-complete'),
        ).toBeInTheDocument();
        rectSpy.mockRestore();
    });
});

describe('closing without a thumbnail to return to', () => {
    // A collage hides its overflow items behind a "+N photos" tile: their
    // triggers measure 0×0 at the viewport origin, and the close flight
    // used to aim there, shrinking the slide into the top-left corner.
    const CENTER = 'translate3d(0, 0, 0) scale3d(0.5, 0.5, 1)';
    const rect = (left: number, top: number, width: number, height: number) =>
        ({
            left,
            top,
            width,
            height,
            right: left + width,
            bottom: top + height,
            x: left,
            y: top,
            toJSON: () => ({}),
        } as DOMRect);
    let rectSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        rectSpy = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockImplementation(function (this: Element) {
                return this.closest('[hidden]')
                    ? rect(0, 0, 0, 0)
                    : rect(10, 10, 100, 80);
            });
    });
    afterEach(() => {
        rectSpy.mockRestore();
    });

    const renderGallery = (
        props: Partial<React.ComponentProps<typeof LightGallery>> = {},
    ) => {
        const ref = createRef<LightGalleryRefHandle>();
        render(
            <LightGallery ref={ref} {...props}>
                {items.map((item) => (
                    <LightGalleryItem
                        key={item.src}
                        item={{ ...item, lgSize: '1600-1067' }}
                        href={item.src}
                        data-testid={`trigger-${item.alt}`}
                    >
                        <img src={item.thumb} alt={`${item.alt} thumbnail`} />
                    </LightGalleryItem>
                ))}
            </LightGallery>,
        );
        return ref;
    };
    const currentItem = () =>
        document.querySelector('.lg-item.lg-current') as HTMLElement;
    const expectCenterClose = () => {
        const outer = document.querySelector('.lg-outer')!;
        expect(outer).toHaveClass('lg-closing');
        expect(outer).toHaveClass('lg-zoom-from-image');
        expect(outer).toHaveClass('lg-close-to-center');
        expect(currentItem()).toHaveClass('lg-start-end-progress');
        expect(currentItem().style.transform).toBe(CENTER);
    };

    it('shrinks to the centre when the trigger it flew from is now hidden', () => {
        const ref = renderGallery();
        fireEvent.click(screen.getByTestId('trigger-a'));
        tick(20);
        expect(currentItem()).toHaveClass('lg-start-end-progress');
        // Land the flight on its fixed offset.
        tick(800);
        expect(currentItem()).not.toHaveClass('lg-start-end-progress');

        // The grid collapses behind a "+N photos" tile before the close.
        screen.getByTestId('trigger-a').hidden = true;
        act(() => ref.current!.closeGallery());
        // The chrome leaves first; the flight starts once it has gone.
        tick(150);
        expectCenterClose();

        tick(600);
        expect(
            document.querySelector('.lg-outer.lg-close-to-center'),
        ).toBeNull();
    });

    it('shrinks to the centre after opening on a hidden trigger', () => {
        const ref = renderGallery();
        screen.getByTestId('trigger-b').hidden = true;
        act(() => ref.current!.openGallery(1));
        tick(20);
        // No flight to aim: the start class scales up from the centre.
        expect(document.querySelector('.lg-outer')).toHaveClass(
            'lg-start-zoom',
        );
        expect(currentItem()).not.toHaveClass('lg-start-end-progress');
        tick(400);

        act(() => ref.current!.closeGallery());
        tick(150);
        expectCenterClose();
    });

    it('still flies back to a visible trigger', () => {
        const ref = renderGallery();
        fireEvent.click(screen.getByTestId('trigger-a'));
        tick(820);

        act(() => ref.current!.closeGallery());
        const outer = document.querySelector('.lg-outer')!;
        // The chrome leaves at once; the flight starts once it has gone.
        expect(outer).toHaveClass('lg-closing');
        expect(currentItem()).not.toHaveClass('lg-start-end-progress');
        tick(150);
        expect(outer).not.toHaveClass('lg-close-to-center');
        expect(currentItem()).toHaveClass('lg-start-end-progress');
        expect(currentItem().style.transform).toContain('scale3d(');
        expect(currentItem().style.transform).not.toBe(CENTER);
    });
});
