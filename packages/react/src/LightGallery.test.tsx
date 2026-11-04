import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LightGallery, type GalleryItem } from './index';

const slides: GalleryItem[] = [
    { src: 'a.jpg', alt: 'a', caption: <h4>Caption A</h4> },
    { src: 'b.jpg', alt: 'b' },
    { src: 'c.jpg', alt: 'c', captionHtml: '<h4 id="raw-c">Raw C</h4>' },
    { src: 'd.jpg', alt: 'd' },
    { src: 'e.jpg', alt: 'e' },
];

// Defaults: backdropDuration 300, speed 400 → transition settles at 500.
const BACKDROP = 300;
// A close with no trigger to fly back to shrinks to the centre for
// startAnimationDuration (400) and hides once that or the backdrop is done.
// The chrome leaves first (142 ms on the snap spring), then the flight.
const CHROME_EXIT = 142;
const CLOSE_EXIT = CHROME_EXIT + Math.max(400, BACKDROP) + 100;
const SLIDE_SETTLE = 400 + 100 + 50;

function tick(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
}

function openSettled() {
    tick(BACKDROP + 150);
}

function Harness({
    startOpen = true,
    onClose,
    ...rest
}: { startOpen?: boolean } & Record<string, unknown>) {
    const [open, setOpen] = useState(startOpen);
    return (
        <LightGallery
            slides={slides}
            open={open}
            onClose={() => {
                setOpen(false);
                (onClose as (() => void) | undefined)?.();
            }}
            {...rest}
        />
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

describe('open/close lifecycle (controlled)', () => {
    it('renders nothing while closed', () => {
        render(<Harness startOpen={false} />);
        expect(document.querySelector('.lg-container')).toBeNull();
    });

    it('opens into a body portal with the vanilla lg-* class timeline', () => {
        render(<Harness />);

        const container = document.querySelector('.lg-container');
        expect(container).toBeInTheDocument();
        expect(container?.parentElement).toBe(document.body);
        expect(container).toHaveClass('lg-show');
        expect(container).not.toHaveClass('lg-show-in');

        const outer = document.querySelector('.lg-outer');
        expect(outer).toHaveClass('lg-use-css3', 'lg-css3', 'lg-slide');
        // No lgSize on the items → startClass fallback path.
        expect(outer).toHaveClass('lg-start-zoom');
        expect(outer?.querySelector('.lg-inner')).toBeInTheDocument();
        expect(outer?.querySelector('.lg-toolbar')).toBeInTheDocument();

        tick(10);
        expect(container).toHaveClass('lg-show-in');
        expect(document.querySelector('.lg-backdrop')).toHaveClass('in');

        tick(BACKDROP);
        expect(outer).toHaveClass('lg-visible');
    });

    it('publishes the chrome clock, flips the chrome together, and lets it leave before the close flight', () => {
        const onClose = vi.fn();
        render(<Harness onClose={onClose} />);
        const outer = document.querySelector<HTMLElement>('.lg-outer')!;
        const container = document.querySelector('.lg-container')!;
        // The stylesheet's clock: the snap spring, the entrance after the
        // photo, the shared exit.
        expect(outer.style.getPropertyValue('--lg-chrome-duration')).toBe(
            '237ms',
        );
        expect(outer.style.getPropertyValue('--lg-chrome-out')).toBe('142ms');
        expect(outer.style.getPropertyValue('--lg-chrome-in')).toMatch(/\d+ms/);
        expect(outer.style.getPropertyValue('--lg-chrome-easing')).not.toBe('');
        // One clock: the toolbar, arrows, strip and caption flip together.
        expect(outer).not.toHaveClass('lg-components-open');
        tick(10);
        expect(container).toHaveClass('lg-show-in');
        expect(outer).toHaveClass('lg-components-open');
        tick(BACKDROP + 100);
        expect(outer).toHaveClass('lg-visible');

        fireEvent.keyDown(document, { key: 'Escape' });
        // At once: the chrome's exit; the photo and backdrop still in place.
        expect(outer).toHaveClass('lg-closing');
        expect(outer).not.toHaveClass('lg-components-open');
        expect(container).not.toHaveClass('lg-show-in');
        expect(outer).toHaveClass('lg-visible');
        expect(document.querySelector('.lg-backdrop')).toHaveClass('in');
        expect(outer).not.toHaveClass('lg-close-to-center');
        tick(CHROME_EXIT);
        // Then the flight: the photo shrinks, the backdrop fades.
        expect(outer).toHaveClass('lg-close-to-center');
        expect(outer).not.toHaveClass('lg-visible');
        expect(document.querySelector('.lg-backdrop')).not.toHaveClass('in');
        tick(CLOSE_EXIT);
        expect(document.querySelector('.lg-container.lg-show')).toBeNull();
    });

    it('fires init and the open lifecycle callbacks in order', () => {
        const calls: string[] = [];
        render(
            <Harness
                onInit={() => calls.push('init')}
                onBeforeOpen={() => calls.push('beforeOpen')}
                onAfterOpen={() => calls.push('afterOpen')}
            />,
        );
        // Mounted open: init first, as in vanilla, Vue and Angular.
        expect(calls).toEqual(['init', 'beforeOpen', 'afterOpen']);
    });

    it('opens at mount inline in a container element (carousel pattern)', () => {
        function Carousel() {
            const [host, setHost] = useState<HTMLElement | null>(null);
            return (
                <>
                    <div className="inline-host" ref={setHost} />
                    {host && (
                        <LightGallery
                            container={host}
                            open
                            closable={false}
                            index={1}
                            slides={slides}
                        />
                    )}
                </>
            );
        }
        render(<Carousel />);

        const container = document.querySelector('.inline-host .lg-container');
        expect(container).toBeInTheDocument();
        expect(container).toHaveClass('lg-show', 'lg-inline');
        // Opens at the bound index.
        expect(document.querySelector('.lg-counter-current')?.textContent).toBe(
            '2',
        );
        // No body scroll-lock/classes in inline mode.
        expect(document.documentElement).not.toHaveClass('lg-on');
    });

    it('closes on ESC with the closing animation, then unmounts', () => {
        const onClose = vi.fn();
        const onBeforeClose = vi.fn();
        const onAfterClose = vi.fn();
        render(
            <Harness
                onClose={onClose}
                onBeforeClose={onBeforeClose}
                onAfterClose={onAfterClose}
            />,
        );
        openSettled();

        fireEvent.keyDown(document, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(onBeforeClose).toHaveBeenCalledTimes(1);
        // Portal stays mounted for the exit animation.
        const container = document.querySelector('.lg-container');
        expect(container).toBeInTheDocument();
        expect(container).not.toHaveClass('lg-show-in');
        expect(onAfterClose).not.toHaveBeenCalled();

        tick(CLOSE_EXIT);
        // v2 parity: the container persists after close, hidden by
        // dropping lg-show (CSS display:none).
        expect(document.querySelector('.lg-container.lg-show')).toBeNull();
        expect(document.querySelector('.lg-container')).toBeInTheDocument();
        expect(onAfterClose).toHaveBeenCalledTimes(1);
    });

    it('empties the slide items after close and remounts them on reopen', () => {
        function ReopenHarness() {
            const [open, setOpen] = useState(true);
            return (
                <>
                    <button onClick={() => setOpen(true)}>reopen</button>
                    <LightGallery
                        slides={slides}
                        open={open}
                        onClose={() => setOpen(false)}
                    />
                </>
            );
        }
        render(<ReopenHarness />);
        openSettled();
        expect(
            document.querySelector('.lg-item.lg-current'),
        ).toBeInTheDocument();

        fireEvent.keyDown(document, { key: 'Escape' });
        // Mid-close the items — AND their content — must survive for the
        // exit animation: the close flight on an empty item is invisible.
        expect(document.querySelector('.lg-item')).toBeInTheDocument();
        expect(
            document.querySelector('.lg-item img.lg-object'),
        ).toBeInTheDocument();
        tick(CLOSE_EXIT);
        // 2.x `$inner.empty()`: the persistent shell keeps .lg-inner, but
        // the stale items — and their lg-current — unmount with the close.
        expect(document.querySelector('.lg-inner')).toBeInTheDocument();
        expect(document.querySelector('.lg-item')).toBeNull();

        fireEvent.click(screen.getByText('reopen'));
        openSettled();
        expect(
            document.querySelector('.lg-item.lg-current'),
        ).toBeInTheDocument();
    });

    it('ignores ESC when escKey is off and close button when closable is off', () => {
        const onClose = vi.fn();
        const { unmount } = render(
            <Harness onClose={onClose} escKey={false} />,
        );
        openSettled();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(onClose).not.toHaveBeenCalled();
        unmount();

        render(<Harness onClose={onClose} closable={false} />);
        openSettled();
        // No close button rendered at all.
        expect(document.querySelector('.lg-close')).toBeNull();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(onClose).not.toHaveBeenCalled();
    });

    it('closes on tap of the empty area but not on the image', () => {
        const onClose = vi.fn();
        render(<Harness onClose={onClose} />);
        openSettled();

        // closeOnTap listens to POINTER events (the synthesized mouse
        // burst after an iOS tap must never close the gallery).
        const img = screen.getByAltText('a');
        fireEvent.pointerDown(img);
        fireEvent.pointerUp(img);
        expect(onClose).not.toHaveBeenCalled();

        const item = document.querySelector('.lg-item.lg-current')!;
        fireEvent.pointerDown(item);
        fireEvent.pointerUp(item);
        expect(onClose).toHaveBeenCalledTimes(1);

        // The mouse burst alone must not close.
        fireEvent.mouseDown(item);
        fireEvent.mouseUp(item);
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});

describe('body state', () => {
    it('locks html/body classes symmetrically', () => {
        render(<Harness hideScrollbar={true} />);
        expect(document.documentElement).toHaveClass('lg-on');
        expect(document.body).toHaveClass('lg-overlay-open');

        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.documentElement).not.toHaveClass('lg-on');
        expect(document.body).not.toHaveClass('lg-overlay-open');
        tick(CLOSE_EXIT);
        expect(document.querySelector('.lg-container.lg-show')).toBeNull();
    });
});

describe('navigation and transitions', () => {
    it('navigates on the position flight and fires callbacks once', () => {
        const before = vi.fn();
        const after = vi.fn();
        render(<Harness onBeforeSlide={before} onAfterSlide={after} />);
        openSettled();
        // Complete the first slide so navigation animates.
        fireEvent.load(screen.getByAltText('a'));

        fireEvent.click(screen.getByLabelText('Next slide'));
        // A press flies the slides on the position engine: the index
        // commits at the flight's midpoint, a few frames in.
        tick(150);
        expect(before).toHaveBeenCalledTimes(1);
        expect(before).toHaveBeenCalledWith({
            index: 1,
            prevIndex: 0,
            fromTouch: false,
            fromThumb: false,
        });
        expect(after).not.toHaveBeenCalled();

        // Mid-flight: the classes have landed under the inline transforms
        // (the touch commit path), the outer is in its gesture state.
        const outer = document.querySelector('.lg-outer');
        expect(outer).toHaveClass('lg-dragging');
        const items = document.querySelectorAll('.lg-item');
        expect(items[1]).toHaveClass('lg-current');
        expect(items[0]).toHaveClass('lg-prev-slide');
        expect(items[0]).not.toHaveClass('lg-current');
        expect((items[1] as HTMLElement).style.transform).not.toBe('');

        // At rest the inline writes are gone and afterSlide has fired once.
        tick(SLIDE_SETTLE);
        expect(outer).not.toHaveClass('lg-dragging');
        expect((items[1] as HTMLElement).style.transform).toBe('');
        expect(after).toHaveBeenCalledTimes(1);
        expect(after).toHaveBeenCalledWith({
            index: 1,
            prevIndex: 0,
            fromTouch: false,
            fromThumb: false,
        });
        expect(before).toHaveBeenCalledTimes(1);
    });

    it('blocks further navigation while a transition is running', () => {
        render(<Harness />);
        openSettled();
        fireEvent.load(screen.getByAltText('a'));

        fireEvent.click(screen.getByLabelText('Next slide'));
        fireEvent.click(screen.getByLabelText('Next slide'));
        tick(SLIDE_SETTLE + 50);
        expect(document.querySelector('.lg-counter-current')?.textContent).toBe(
            '2',
        );
    });

    it('updates the counter and loops past the last slide', () => {
        render(<Harness />);
        openSettled();
        expect(document.querySelector('.lg-counter-current')?.textContent).toBe(
            '1',
        );
        expect(document.querySelector('.lg-counter-all')?.textContent).toBe(
            '5',
        );

        fireEvent.click(screen.getByLabelText('Previous slide'));
        tick(SLIDE_SETTLE + 50);
        expect(document.querySelector('.lg-counter-current')?.textContent).toBe(
            '5',
        );
    });

    it('bounces at the end without loop instead of wrapping', () => {
        render(<Harness loop={false} index={4} />);
        openSettled();

        fireEvent.click(screen.getByLabelText('Next slide'));
        const outer = document.querySelector('.lg-outer');
        const current = document.querySelector<HTMLElement>(
            '.lg-item.lg-current',
        )!;
        // The bump is a spring impulse on the current slide: it moves
        // toward the next side (leftward) and nothing wraps.
        tick(32);
        expect(outer).toHaveClass('lg-dragging');
        expect(current.style.transform).toMatch(/translate3d\(-\d/);
        expect(document.querySelector('.lg-counter-current')?.textContent).toBe(
            '5',
        );
        // At rest the inline transform is gone and transitions are back.
        tick(1500);
        expect(current.style.transform).toBe('');
        expect(outer).not.toHaveClass('lg-dragging');
    });

    it('disables the end controls with hideControlOnEnd', () => {
        render(
            <Harness
                loop={false}
                slideEndAnimation={false}
                hideControlOnEnd={true}
            />,
        );
        openSettled();
        expect(screen.getByLabelText('Previous slide')).toBeDisabled();
        expect(screen.getByLabelText('Next slide')).not.toBeDisabled();
    });
});

describe('image loading', () => {
    it('marks slides complete on load (spinner until then) and preloads neighbors', () => {
        const onSlideItemLoad = vi.fn();
        render(<Harness onSlideItemLoad={onSlideItemLoad} />);
        openSettled();

        // All 5 slides are mounted (numberOfSlideItemsInDom default) but only
        // the current one has content before it completes.
        expect(document.querySelectorAll('.lg-item').length).toBe(5);
        expect(document.querySelectorAll('img.lg-image').length).toBe(1);

        const current = document.querySelector('.lg-item.lg-current');
        expect(current).not.toHaveClass('lg-complete');

        fireEvent.load(screen.getByAltText('a'));
        expect(current).toHaveClass('lg-complete');
        expect(onSlideItemLoad).toHaveBeenCalledWith({
            index: 0,
            delay: 410,
            isFirstSlide: true,
        });

        // preload=2 → slides 1 and 2 load after the current completes.
        expect(document.querySelectorAll('img.lg-image').length).toBe(3);
        expect(screen.getByAltText('b')).toBeInTheDocument();
        expect(screen.getByAltText('c')).toBeInTheDocument();
    });

    it('shows the error message when the image fails', () => {
        render(<Harness />);
        openSettled();
        fireEvent.error(screen.getByAltText('a'));
        expect(
            screen.getByText('Oops... Failed to load content...'),
        ).toHaveClass('lg-error-msg');
        expect(document.querySelector('.lg-item.lg-current')).toHaveClass(
            'lg-complete',
        );
    });
});

describe('iframe slides', () => {
    const iframeSlides: GalleryItem[] = [
        { src: 'https://example.com/a', iframe: true, iframeTitle: 'Frame A' },
        { src: 'https://example.com/b', iframe: true, title: 'Slide B' },
        { src: 'https://example.com/c', iframe: true },
    ];

    it('renders the 2.x iframe markup and completes the slide on load', () => {
        const onSlideItemLoad = vi.fn();
        render(
            <Harness
                slides={iframeSlides}
                zoomFromOrigin={false}
                onSlideItemLoad={onSlideItemLoad}
            />,
        );
        openSettled();

        const current = document.querySelector('.lg-item.lg-current')!;
        const cont = current.querySelector<HTMLElement>(
            ':scope > .lg-media-cont.lg-has-iframe',
        )!;
        expect(cont).not.toBeNull();
        expect(cont.style.width).toBe('100%');
        expect(cont.style.maxWidth).toBe('100%');
        expect(cont.style.height).toBe('100%');
        expect(cont.style.maxHeight).toBe('100%');
        const frame = cont.querySelector<HTMLIFrameElement>(
            ':scope > iframe.lg-object',
        )!;
        expect(frame).not.toBeNull();
        expect(frame.getAttribute('src')).toBe('https://example.com/a');
        expect(frame.getAttribute('frameborder')).toBe('0');
        expect(frame.hasAttribute('allowfullscreen')).toBe(true);

        // Spinner state until the frame loads; neighbours wait for it.
        expect(current).toHaveClass('lg-loaded');
        expect(current).not.toHaveClass('lg-complete');
        expect(document.querySelectorAll('.lg-item iframe').length).toBe(1);
        expect(onSlideItemLoad).not.toHaveBeenCalled();

        fireEvent.load(frame);
        expect(current).toHaveClass('lg-complete');
        expect(onSlideItemLoad).toHaveBeenCalledTimes(1);
        expect(onSlideItemLoad.mock.calls[0]![0].index).toBe(0);
        // The load releases the preload of the neighbouring slides.
        expect(document.querySelectorAll('.lg-item iframe').length).toBe(3);
    });

    it('sizes the frame from the iframe settings', () => {
        render(
            <Harness
                slides={iframeSlides}
                iframeWidth="80%"
                iframeHeight="75%"
                iframeMaxWidth="960px"
                iframeMaxHeight="600px"
            />,
        );
        openSettled();

        const cont = document.querySelector<HTMLElement>(
            '.lg-media-cont.lg-has-iframe',
        )!;
        expect(cont.style.width).toBe('80%');
        expect(cont.style.height).toBe('75%');
        expect(cont.style.maxWidth).toBe('960px');
        expect(cont.style.maxHeight).toBe('600px');
    });

    it('titles the frame from iframeTitle, then title, then a fallback', () => {
        render(<Harness slides={iframeSlides} zoomFromOrigin={false} />);
        openSettled();
        fireEvent.load(screen.getByTitle('Frame A'));

        expect(screen.getByTitle('Frame A')).toHaveAttribute(
            'src',
            'https://example.com/a',
        );
        expect(screen.getByTitle('Slide B')).toHaveAttribute(
            'src',
            'https://example.com/b',
        );
        expect(screen.getByTitle('Embedded content')).toHaveAttribute(
            'src',
            'https://example.com/c',
        );
    });
});

describe('captions', () => {
    it('renders ReactNode captions in the caption bar', () => {
        render(<Harness />);
        openSettled();
        const subHtml = document.querySelector('.lg-components .lg-sub-html');
        expect(subHtml).toBeInTheDocument();
        expect(subHtml).not.toHaveClass('lg-empty-html');
        expect(screen.getByText('Caption A')).toBeInTheDocument();
    });

    it('marks slides without captions as empty', () => {
        render(<Harness index={1} />);
        openSettled();
        expect(document.querySelector('.lg-sub-html')).toHaveClass(
            'lg-empty-html',
        );
    });

    it('renders raw HTML only via the captionHtml opt-in', () => {
        render(<Harness index={2} />);
        openSettled();
        expect(document.querySelector('#raw-c')).toHaveTextContent('Raw C');
    });

    it('supports the render.caption slot and captionPosition="slide"', () => {
        render(
            <Harness
                captionPosition="slide"
                render={{
                    caption: (_item: GalleryItem, index: number) => (
                        <em>slot caption {index}</em>
                    ),
                }}
            />,
        );
        openSettled();
        expect(
            document.querySelector('.lg-item .lg-sub-html'),
        ).toHaveTextContent('slot caption 0');
        expect(
            document.querySelector('.lg-components .lg-sub-html'),
        ).toBeNull();
    });
});

describe('controlled index', () => {
    function IndexHarness({
        onIndexChange,
    }: {
        onIndexChange: (i: number) => void;
    }) {
        const [index, setIndex] = useState(0);
        return (
            <LightGallery
                slides={slides}
                open={true}
                onClose={() => undefined}
                index={index}
                onIndexChange={(next) => {
                    setIndex(next);
                    onIndexChange(next);
                }}
            />
        );
    }

    it('round-trips internal navigation through onIndexChange', () => {
        const onIndexChange = vi.fn();
        render(<IndexHarness onIndexChange={onIndexChange} />);
        openSettled();
        fireEvent.load(screen.getByAltText('a'));

        fireEvent.click(screen.getByLabelText('Next slide'));
        // A press flies the slides on the position engine: the index
        // commits at the flight's midpoint, a few frames in.
        tick(150);
        expect(onIndexChange).toHaveBeenCalledWith(1);
        tick(SLIDE_SETTLE + 50);
        expect(document.querySelector('.lg-counter-current')?.textContent).toBe(
            '2',
        );
    });
});

describe('cleanup', () => {
    it('unmounting while open removes the portal, listeners, timers and body lock', () => {
        const docAdd = vi.spyOn(document, 'addEventListener');
        const docRemove = vi.spyOn(document, 'removeEventListener');
        const winAdd = vi.spyOn(window, 'addEventListener');
        const winRemove = vi.spyOn(window, 'removeEventListener');

        const { unmount } = render(<Harness />);
        openSettled();
        expect(document.documentElement).toHaveClass('lg-on');

        unmount();

        expect(document.querySelector('.lg-container')).toBeNull();
        expect(document.documentElement).not.toHaveClass('lg-on');
        expect(vi.getTimerCount()).toBe(0);

        const added = docAdd.mock.calls.map(([type]) => type);
        const removed = docRemove.mock.calls.map(([type]) => type);
        expect(removed.sort()).toEqual(added.sort());
        const addedWin = winAdd.mock.calls.map(([type]) => type);
        const removedWin = winRemove.mock.calls.map(([type]) => type);
        expect(removedWin.sort()).toEqual(addedWin.sort());

        docAdd.mockRestore();
        docRemove.mockRestore();
        winAdd.mockRestore();
        winRemove.mockRestore();
    });
});
