import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getNavSpring } from '@lightgallery/headless';

import { LightGallery, LightGalleryItem, type GalleryItem } from './index';
import { getSpringTransition } from './springEasing';
import Thumbnail, { thumbnailSettings } from './plugins/thumbnail';
import Video from './plugins/video';
import Zoom, { zoomSettings } from './plugins/zoom';
import type { LgPlugin } from './plugins/types';

const slides: GalleryItem[] = [
    { src: 'a.jpg', alt: 'a', thumb: 'a-t.jpg' },
    { src: 'b.jpg', alt: 'b', thumb: 'b-t.jpg' },
    { src: 'c.jpg', alt: 'c', thumb: 'c-t.jpg' },
];

function tick(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
}

function renderGallery(props: Record<string, unknown> = {}) {
    const utils = render(
        <LightGallery
            slides={slides}
            open={true}
            onClose={() => undefined}
            {...props}
        />,
    );
    tick(450);
    return utils;
}

function loadCurrent(alt = 'a') {
    // Thumb images share alt text with slide images; target the slide img.
    fireEvent.load(document.querySelector(`img.lg-image[alt="${alt}"]`)!);
}

function counterText(): string | undefined {
    return (
        document.querySelector('.lg-counter-current')?.textContent ?? undefined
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

describe('plugin runtime', () => {
    it('renders slots in plugins-array order and runs usePlugin hooks', () => {
        const calls: string[] = [];
        const makePlugin = (name: string): LgPlugin => ({
            name,
            slots: {
                toolbar: () => (
                    <button type="button" data-testid={`btn-${name}`} />
                ),
            },
            usePlugin: () => {
                useEffect(() => {
                    calls.push(`${name}:mount`);
                    return () => {
                        calls.push(`${name}:unmount`);
                    };
                }, []);
            },
        });
        const { unmount } = renderGallery({
            plugins: [makePlugin('one'), makePlugin('two')],
        });

        const toolbar = document.querySelector('.lg-toolbar')!;
        const buttons = toolbar.querySelectorAll('[data-testid^="btn-"]');
        expect(
            [...buttons].map((el) => el.getAttribute('data-testid')),
        ).toEqual(['btn-one', 'btn-two']);
        expect(calls).toEqual(['one:mount', 'two:mount']);

        unmount();
        expect(calls).toContain('one:unmount');
        expect(calls).toContain('two:unmount');
    });

    it('merges plugin defaults and per-plugin props without mutating them', () => {
        const userZoom = { scale: 3 };
        const defaultsSnapshot = JSON.parse(JSON.stringify(zoomSettings));
        let seenScale: unknown;
        const probe: LgPlugin = {
            name: 'probe',
            usePlugin: (ctx) => {
                seenScale = ctx.settings.scale;
            },
        };
        renderGallery({ plugins: [Zoom, probe], zoom: userZoom });

        expect(seenScale).toBe(3);
        expect(userZoom).toEqual({ scale: 3 });
        expect(zoomSettings).toEqual(defaultsSnapshot);
        expect(thumbnailSettings.thumbWidth).toBe(100);
    });

    it('applies presets below user settings and supports transformItems', async () => {
        const plugin: LgPlugin = {
            name: 'preset-plugin',
            presets: { counter: false, speed: 999 },
            transformItems: (items) => [
                ...items,
                { src: 'extra.jpg', alt: 'extra' },
            ],
        };
        renderGallery({ plugins: [plugin], speed: 100 });
        // transformItems resolves through the async pipeline.
        await act(async () => undefined);
        // Preset wins over the default; user wins over the preset.
        expect(document.querySelector('.lg-counter')).toBeNull();
        expect(
            (document.querySelector('.lg-inner') as HTMLElement).style
                .transitionDuration,
        ).toBe('100ms');
        // 3 base + 1 transformed item, all mounted (tiny gallery).
        expect(document.querySelectorAll('.lg-item').length).toBe(4);
    });

    it('lets slideWrapper wrap and slideRenderer replace slide content', () => {
        const plugin: LgPlugin = {
            name: 'wrapper-plugin',
            slots: {
                slideWrapper: ({ children, index }) => (
                    <div data-testid={`wrap-${index}`}>{children}</div>
                ),
            },
            slideRenderer: (item, index) =>
                index === 1 ? (
                    <em data-testid="replaced">{item.alt}</em>
                ) : undefined,
        };
        renderGallery({ plugins: [plugin] });
        loadCurrent();
        // Slide 0: default image inside the wrapper.
        expect(
            screen.getByTestId('wrap-0').querySelector('img.lg-image'),
        ).not.toBeNull();
        // Slide 1: replaced content, also wrapped.
        expect(
            screen
                .getByTestId('wrap-1')
                .querySelector('[data-testid="replaced"]'),
        ).not.toBeNull();
    });

    it('supports the optimizer recipe contract (docs/recipes)', () => {
        // The next/image recipe shape: a custom slideRenderer whose img
        // manages its own srcset, completes the slide through the
        // public ctx dispatch, and declares the true resolution via
        // lgSize so actual-size zoom survives the optimizer's
        // density-corrected naturalWidth.
        const recipe: LgPlugin = {
            name: 'optimizerRecipe',
            slideRenderer: (item, index, ctx) => (
                <picture className="lg-img-wrap">
                    <img
                        className="lg-object lg-image optimizer-img"
                        data-index={index}
                        src={item.src}
                        sizes="100vw"
                        alt={item.alt}
                        onLoad={() =>
                            ctx.actions.dispatch({
                                type: 'SLIDE_LOADED',
                                index,
                            })
                        }
                    />
                </picture>
            ),
        };
        renderGallery({
            plugins: [recipe, Zoom],
            slides: [{ src: 'opt.jpg', alt: 'optimized', lgSize: '1600-1067' }],
        });
        // The custom renderer replaced the built-in image slide...
        const img =
            document.querySelector<HTMLImageElement>('img.optimizer-img')!;
        expect(img).not.toBeNull();
        // ...and the zoom plugin's wrapper chain still wraps it.
        expect(
            document.querySelector('.lg-zoom-pan .lg-zoom-scale')!,
        ).toContainElement(img);

        // Completion flows through the public dispatch.
        expect(
            document.querySelector('.lg-item.lg-current.lg-complete'),
        ).toBeNull();
        fireEvent.load(img);
        expect(
            document.querySelector('.lg-item.lg-current.lg-complete'),
        ).not.toBeNull();

        // Double-click zoom works on the custom slide (the lg-image
        // class is the zoom target contract).
        tick(350);
        fireEvent.dblClick(img);
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-zoomed');
        tick(2000);
        expect(
            document.querySelector<HTMLElement>('.lg-zoom-scale')!.style
                .transform,
        ).toBe('scale3d(2, 2, 1)');
    });
});

describe('thumbnail plugin', () => {
    it('does not animate the strip while the gallery opens', () => {
        // Opening from the end of the strip would otherwise slide it
        // across while the image is still flying in.
        render(
            <LightGallery
                slides={slides}
                open={true}
                onClose={() => undefined}
                plugins={[Thumbnail]}
            />,
        );
        tick(50);
        const track = document.querySelector<HTMLElement>('.lg-thumb')!;
        expect(track.style.transitionDuration).toBe('0ms');

        tick(600);
        // The strip travels on the navigation spring derived from
        // `speed`: within 1% at 400 ms, at rest at the curve's end.
        const travel = getSpringTransition(getNavSpring(400));
        expect(travel.duration).toBeGreaterThan(400);
        expect(track.style.transitionDuration).toBe(`${travel.duration}ms`);
        expect(track.style.transitionTimingFunction).toBe(travel.easing);
    });

    it('sizes the thumbnails smaller on a mobile device through the default mobile settings', () => {
        renderGallery({ plugins: [Thumbnail], isMobile: () => true });
        loadCurrent();
        const thumb = document.querySelector<HTMLElement>('.lg-thumb-item')!;
        expect(thumb.style.width).toBe('60px');
        expect(thumb.style.height).toBe('48px');
    });

    it('renders the strip with active sync and click navigation', () => {
        renderGallery({ plugins: [Thumbnail] });
        loadCurrent();

        const strip = document.querySelector('.lg-components .lg-thumb-outer');
        expect(strip).not.toBeNull();
        const thumbs = document.querySelectorAll('.lg-thumb-item');
        expect(thumbs.length).toBe(3);
        expect(thumbs[0]).toHaveClass('active');
        expect(document.querySelector('.lg-outer')).toHaveClass(
            'lg-has-thumb',
            'lg-animate-thumb',
        );
        // Strip images are lazy so a closed gallery fetches none of them.
        thumbs.forEach((thumb) => {
            const img = thumb.querySelector('img')!;
            expect(img).toHaveAttribute('loading', 'lazy');
            expect(img).toHaveAttribute('decoding', 'async');
        });

        fireEvent.click(thumbs[2]!);
        // A press flies the slides on the position engine: the index
        // commits at the flight's midpoint, a few frames in.
        tick(150);
        expect(counterText()).toBe('3');
        tick(600);
        expect(thumbs[2]).toHaveClass('active');
        expect(thumbs[0]).not.toHaveClass('active');
    });

    it('wraps the static strip instead of clipping it (animateThumb: false)', () => {
        renderGallery({
            plugins: [Thumbnail],
            thumbnail: { animateThumb: false },
        });
        loadCurrent();

        // 2.x parity: no fixed width/transform on the track — the items
        // wrap into rows, so every thumbnail stays reachable without the
        // drag machinery (which static mode disables).
        const track = document.querySelector('.lg-thumb')!;
        expect(track.getAttribute('style')).toBeNull();
        const outer = document.querySelector('.lg-thumb-outer')!;
        expect(outer.getAttribute('style')).toBeNull();
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-animate-thumb',
        );
    });

    it('hides the toggle button unless allowMediaOverlap permits it', () => {
        renderGallery({
            plugins: [Thumbnail],
            thumbnail: { toggleThumb: true },
        });
        expect(document.querySelector('.lg-toggle-thumb')).toBeNull();
    });

    it('can be disabled entirely', () => {
        renderGallery({
            plugins: [Thumbnail],
            thumbnail: { thumbnail: false },
        });
        expect(document.querySelector('.lg-thumb-outer')).toBeNull();
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-has-thumb',
        );
    });
});

describe('video plugin', () => {
    const videoSlides: GalleryItem[] = [
        { src: '//www.youtube.com/watch?v=abc123', alt: 'yt' },
        { src: 'b.jpg', alt: 'b' },
        {
            src: 'https://vimeo.com/112836958',
            alt: 'vimeo',
            poster: 'poster.jpg',
        },
    ];

    it('renders the YouTube embed and marks the slide complete', () => {
        // loadYouTubePoster off: test the immediate-embed path.
        renderGallery({
            slides: videoSlides,
            plugins: [Video],
            loadYouTubePoster: false,
        });
        const frame = document.querySelector<HTMLIFrameElement>(
            'iframe.lg-video-object.lg-youtube',
        );
        expect(frame).not.toBeNull();
        expect(frame!.src).toContain('/embed/abc123');
        expect(frame!.src).toContain('enablejsapi=1');
        expect(document.querySelector('.lg-item.lg-current')).toHaveClass(
            'lg-complete',
        );
        expect(
            document
                .querySelector('.lg-outer')
                ?.getAttribute('data-lg-slide-type'),
        ).toBe('video');
    });

    it('shows the poster first and swaps to the player on click', () => {
        const onPosterClick = vi.fn();
        renderGallery({
            slides: videoSlides,
            plugins: [Video],
            index: 2,
            onPosterClick,
        });
        expect(document.querySelector('img.lg-video-poster')).not.toBeNull();
        expect(document.querySelector('iframe.lg-vimeo')).toBeNull();

        fireEvent.click(screen.getByLabelText('Play video'));
        expect(onPosterClick).toHaveBeenCalledTimes(1);
        const frame = document.querySelector<HTMLIFrameElement>(
            'iframe.lg-video-object.lg-vimeo',
        );
        expect(frame).not.toBeNull();
        expect(frame!.src).toContain('player.vimeo.com/video/112836958');
    });

    it('keeps the poster up until the player has loaded, then lets it go after the crossfade', () => {
        renderGallery({ slides: videoSlides, plugins: [Video], index: 2 });
        fireEvent.click(screen.getByLabelText('Play video'));
        const cont = document.querySelector(
            '.lg-item.lg-current .lg-video-cont',
        )!;
        const frame = cont.querySelector('iframe.lg-video-object')!;
        // The player is still loading: the poster and its ring stay.
        expect(cont).toHaveClass('lg-has-video', 'lg-video-loading');
        expect(cont).not.toHaveClass('lg-video-loaded');
        expect(cont.querySelector('img.lg-video-poster')).not.toBeNull();

        fireEvent.load(frame);
        // Loaded: the crossfade runs with the poster still in place.
        expect(cont).toHaveClass('lg-video-loaded');
        expect(cont).not.toHaveClass('lg-video-loading');
        expect(cont.querySelector('img.lg-video-poster')).not.toBeNull();

        tick(300);
        expect(cont.querySelector('img.lg-video-poster')).toBeNull();
        expect(cont).toHaveClass('lg-video-loaded');
    });

    it('settles the slide when the poster fails to load', () => {
        const onSlideItemLoad = vi.fn();
        renderGallery({
            slides: videoSlides,
            plugins: [Video],
            index: 2,
            onSlideItemLoad,
        });
        fireEvent.error(document.querySelector('img.lg-video-poster')!);
        expect(document.querySelector('.lg-item.lg-current')).toHaveClass(
            'lg-complete',
        );
        expect(onSlideItemLoad).toHaveBeenCalledWith(
            expect.objectContaining({ index: 2 }),
        );
        // The slide stays playable.
        expect(document.querySelector('.lg-video-poster-wrap')).not.toBeNull();
    });

    it('facades a posterless provider slide via the thumb fallback', () => {
        renderGallery({
            slides: [
                {
                    src: 'https://vimeo.com/112836958',
                    alt: 'vimeo',
                    thumb: 'v-t.jpg',
                },
            ],
            plugins: [Video],
        });
        // The vimeoThumbnail-style thumb feeds the facade — no iframe
        // before user intent.
        const posterImg = document.querySelector<HTMLImageElement>(
            'img.lg-video-poster',
        );
        expect(posterImg).not.toBeNull();
        expect(posterImg!.getAttribute('src')).toBe('v-t.jpg');
        expect(document.querySelector('iframe')).toBeNull();

        fireEvent.click(screen.getByLabelText('Play video'));
        expect(document.querySelector('iframe.lg-vimeo')).not.toBeNull();
    });

    it('embeds YouTube through nocookie by default, youtube.com on revert', () => {
        const { unmount } = renderGallery({
            slides: [videoSlides[0]],
            plugins: [Video],
            loadYouTubePoster: false,
        });
        expect(
            document.querySelector<HTMLIFrameElement>('iframe.lg-youtube')!.src,
        ).toContain('www.youtube-nocookie.com/embed/abc123');
        unmount();

        renderGallery({
            slides: [videoSlides[0]],
            plugins: [Video],
            loadYouTubePoster: false,
            video: { youTubeNoCookie: false },
        });
        expect(
            document.querySelector<HTMLIFrameElement>('iframe.lg-youtube')!.src,
        ).toContain('www.youtube.com/embed/abc123');
    });

    it('videoFacade:false keeps the eager iframe for posterless slides', () => {
        renderGallery({
            slides: [
                {
                    src: 'https://vimeo.com/112836958',
                    alt: 'vimeo',
                    thumb: 'v-t.jpg',
                },
            ],
            plugins: [Video],
            video: { videoFacade: false },
        });
        expect(document.querySelector('iframe.lg-vimeo')).not.toBeNull();
        expect(document.querySelector('img.lg-video-poster')).toBeNull();
    });

    it('flies the trigger thumb as a dummy over the poster (2.x)', () => {
        renderGallery({
            slides: [
                {
                    src: 'https://vimeo.com/112836958',
                    alt: 'vimeo',
                    poster: 'poster.jpg',
                    thumb: 'v-thumb.jpg',
                    lgSize: '1280-720',
                },
            ],
            plugins: [Video],
        });
        // 2.x video-poster dummy: the already-decoded thumb rides the
        // origin flight while the poster loads beneath it.
        const dummy = document.querySelector('img.lg-dummy-img');
        expect(dummy).not.toBeNull();
        expect(dummy).toHaveAttribute('src', 'v-thumb.jpg');
        expect(document.querySelector('img.lg-video-poster')).not.toBeNull();
        expect(
            document.querySelector('.lg-item.lg-current.lg-complete'),
        ).toBeNull();

        // Poster load settles the slide; the dummy drops after 300ms.
        fireEvent.load(document.querySelector('img.lg-video-poster')!);
        tick(310);
        expect(document.querySelector('img.lg-dummy-img')).toBeNull();
        expect(
            document.querySelector('.lg-item.lg-current.lg-complete'),
        ).not.toBeNull();
    });

    it('pauses the video when navigating away', () => {
        renderGallery({
            slides: videoSlides,
            plugins: [Video],
            loadYouTubePoster: false,
        });
        const frame =
            document.querySelector<HTMLIFrameElement>('iframe.lg-youtube')!;
        const postMessage = vi.fn();
        Object.defineProperty(frame, 'contentWindow', {
            value: { postMessage },
        });

        fireEvent.click(screen.getByLabelText('Next slide'));
        // A press flies the slides on the position engine: the index
        // commits at the flight's midpoint, a few frames in.
        tick(150);
        expect(postMessage).toHaveBeenCalledWith(
            '{"event":"command","func":"pauseVideo","args":""}',
            '*',
        );
        tick(600);
    });
});

describe('zoom plugin', () => {
    function firePointer(
        target: EventTarget,
        type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
        init: { x: number; y: number; pointerId?: number },
    ) {
        const event = new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: init.x,
            clientY: init.y,
        });
        Object.defineProperty(event, 'pointerId', {
            value: init.pointerId ?? 1,
        });
        Object.defineProperty(event, 'pointerType', { value: 'touch' });
        act(() => {
            target.dispatchEvent(event);
        });
    }

    const pan = () => document.querySelector<HTMLElement>('.lg-zoom-pan')!;
    const scaleEl = () =>
        document.querySelector<HTMLElement>('.lg-zoom-scale')!;
    const image = () =>
        document.querySelector<HTMLElement>('.lg-zoom-pan img.lg-image')!;
    const scaleOf = () =>
        parseFloat(/scale3d\(([\d.e-]+)/.exec(scaleEl().style.transform)![1]!);
    const panOf = () => {
        const m = /translate3d\(([-\d.e]+)px, ([-\d.e]+)px/.exec(
            pan().style.transform,
        )!;
        return { x: parseFloat(m[1]!), y: parseFloat(m[2]!) };
    };
    // jsdom has no layout: the photo is fitted at 400 × 300 in a 400 ×
    // 300 slide, natural 1600, so actual size is 4 and the pan bounds
    // there ±600 × ±450.
    const stubGeometry = () => {
        const img = image();
        Object.defineProperty(img, 'offsetWidth', { value: 400 });
        Object.defineProperty(img, 'offsetHeight', { value: 300 });
        Object.defineProperty(img, 'naturalWidth', { value: 1600 });
        const slide = img.closest<HTMLElement>('.lg-item')!;
        Object.defineProperty(slide, 'offsetWidth', { value: 400 });
        Object.defineProperty(slide, 'offsetHeight', { value: 300 });
    };
    // Two fingers 100 px apart, the spread then changed by 10 px so the
    // pinch locks (and re-bases) before the move under test.
    const lockPinch = (a: number, b: number) => {
        firePointer(pan(), 'pointerdown', { x: 100, y: 100, pointerId: a });
        firePointer(pan(), 'pointerdown', { x: 200, y: 100, pointerId: b });
        firePointer(window, 'pointermove', { x: 210, y: 100, pointerId: b });
        // The pinch applies once per animation frame.
        tick(16);
    };

    function zoomIn() {
        loadCurrent();
        tick(350);
        // Double-click zoom is gated to the image itself (2.x behavior).
        fireEvent.dblClick(image());
    }

    it('shows the actual-size button and zooms on double click', () => {
        renderGallery({ plugins: [Zoom] });
        const actual = screen.getByLabelText('View actual size');
        // Vanilla parity: the button rides the zoom-in class until the
        // slide is zoomed, and carries both zoom icons so the class can
        // pick the one that shows.
        expect(actual).toHaveClass('lg-zoom-in');
        expect(actual).not.toHaveClass('lg-actual-size');
        expect(actual.querySelector('.lg-ci-zoom-in')).not.toBeNull();
        expect(actual.querySelector('.lg-ci-zoom-out')).not.toBeNull();
        // Zoom in/out buttons hidden by default (2.x showZoomInOutIcons):
        // the actual-size button is the only zoom-in classed element.
        expect(document.querySelectorAll('.lg-zoom-in')).toHaveLength(1);
        expect(screen.queryByLabelText('Zoom in')).toBeNull();

        zoomIn();
        // The landing state shows at once; the spring lands later.
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-zoomed');
        expect(actual).toHaveClass('lg-zoom-out');
        expect(actual).not.toHaveClass('lg-zoom-in');
        tick(2000);
        // jsdom has no layout → the actual-size fallback scale is 2.
        expect(scaleEl().style.transform).toBe('scale3d(2, 2, 1)');

        // Double click again zooms back out.
        fireEvent.dblClick(image());
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-zoomed',
        );
        expect(actual).toHaveClass('lg-zoom-in');
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
    });

    it('keeps fixed classes on zoom in/out and follows actualSizeIcons on actual size', () => {
        renderGallery({
            plugins: [Zoom],
            zoom: {
                showZoomInOutIcons: true,
                actualSizeIcons: {
                    zoomIn: 'lg-actual-size',
                    zoomOut: 'lg-zoom-out',
                },
            },
        });
        // actualSizeIcons never reaches the dedicated zoom buttons.
        expect(screen.getByLabelText('Zoom in')).toHaveClass('lg-zoom-in');
        expect(screen.getByLabelText('Zoom out')).toHaveClass('lg-zoom-out');
        const actual = screen.getByLabelText('View actual size');
        expect(actual).toHaveClass('lg-actual-size');

        zoomIn();
        expect(actual).toHaveClass('lg-zoom-out');
        expect(actual).not.toHaveClass('lg-actual-size');
        expect(screen.getByLabelText('Zoom in')).toHaveClass('lg-zoom-in');

        tick(2000);
        fireEvent.click(actual);
        expect(actual).toHaveClass('lg-actual-size');
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-zoomed',
        );
        tick(2000);
    });

    it('steps scale from the toolbar buttons on springs, a zoom-out mid-flight continuing', () => {
        renderGallery({
            plugins: [Zoom],
            zoom: { showZoomInOutIcons: true, scale: 0.5 },
        });
        loadCurrent();
        stubGeometry();
        fireEvent.click(screen.getByLabelText('Zoom in'));
        // The first frame is the pose shown; the spring takes it on.
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
        tick(100);
        expect(scaleOf()).toBeGreaterThan(1.05);
        expect(scaleOf()).toBeLessThan(1.5);
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(1.5, 1.5, 1)');

        // A second step in, interrupted by a step out 100 ms in: the
        // zoom-out continues from the running scale with its velocity
        // (one more frame up) before turning, and lands a step below
        // where it was caught.
        fireEvent.click(screen.getByLabelText('Zoom in'));
        tick(100);
        fireEvent.click(screen.getByLabelText('Zoom out'));
        const caught = scaleOf();
        expect(caught).toBeGreaterThan(1.5);
        expect(caught).toBeLessThan(2);
        tick(16);
        expect(scaleOf()).toBeGreaterThan(caught);
        tick(2000);
        expect(scaleOf()).toBeCloseTo(caught - 0.5, 6);
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-zoomed');
    });

    it('zooms on a spring from the double click, anchored at the click', () => {
        renderGallery({ plugins: [Zoom] });
        loadCurrent();
        stubGeometry();
        fireEvent.dblClick(image(), { clientX: 50, clientY: 50 });
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
        expect(pan().style.transform).toBe('translate3d(0px, 0px, 0)');
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-zoomed');
        tick(100);
        expect(scaleOf()).toBeGreaterThan(1.1);
        expect(scaleOf()).toBeLessThan(3.9);
        // The pan heads for the click: the tapped point stays put.
        expect(panOf().x).toBeLessThan(-5);
        expect(panOf().x).toBeGreaterThan(-150);
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(4, 4, 1)');
        expect(pan().style.transform).toBe('translate3d(-150px, -150px, 0)');
        // No CSS transition takes part: the springs write every frame.
        expect(pan().style.transition).toBe('');
        expect(scaleEl().style.transition).toBe('');
    });

    it('a second double click mid-flight continues from the running pose', () => {
        renderGallery({ plugins: [Zoom] });
        loadCurrent();
        stubGeometry();
        fireEvent.dblClick(image(), { clientX: 50, clientY: 50 });
        tick(120);
        const running = scaleOf();
        expect(running).toBeGreaterThan(1);
        expect(running).toBeLessThan(4);
        fireEvent.dblClick(image(), { clientX: 50, clientY: 50 });
        // The landing state flips at once; the scale continues with the
        // velocity it had (still growing a frame later), then turns.
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-zoomed',
        );
        expect(scaleOf()).toBeCloseTo(running, 2);
        tick(16);
        expect(scaleOf()).toBeGreaterThan(running);
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
        expect(pan().style.transform).toBe('translate3d(0px, 0px, 0)');
    });

    it('a touch holds a toggle where it is and a tap lets it finish', () => {
        renderGallery({ plugins: [Zoom] });
        loadCurrent();
        tick(350);
        stubGeometry();
        // Touch double-tap on the image zooms in, anchored at the tap.
        firePointer(image(), 'pointerdown', { x: 50, y: 50, pointerId: 21 });
        firePointer(window, 'pointerup', { x: 50, y: 50, pointerId: 21 });
        tick(100);
        firePointer(image(), 'pointerdown', { x: 50, y: 50, pointerId: 22 });
        firePointer(window, 'pointerup', { x: 50, y: 50, pointerId: 22 });
        tick(100);
        const running = scaleOf();
        expect(running).toBeGreaterThan(1);
        expect(running).toBeLessThan(4);
        // A finger down mid-flight holds the image: no frame moves it.
        tick(400);
        firePointer(image(), 'pointerdown', { x: 60, y: 60, pointerId: 23 });
        const held = scaleOf();
        tick(100);
        expect(scaleOf()).toBe(held);
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-zoomed');
        // Lifted without a drag: the toggle resumes toward its target.
        firePointer(window, 'pointerup', { x: 60, y: 60, pointerId: 23 });
        tick(100);
        expect(scaleOf()).toBeGreaterThan(held);
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(4, 4, 1)');
        expect(pan().style.transform).toBe('translate3d(-150px, -150px, 0)');
    });

    it('a drag past the slop keeps the catch and pans from where the photo is', () => {
        renderGallery({ plugins: [Zoom] });
        loadCurrent();
        tick(350);
        stubGeometry();
        fireEvent.dblClick(image(), { clientX: 50, clientY: 50 });
        tick(120);
        firePointer(image(), 'pointerdown', { x: 300, y: 100, pointerId: 31 });
        const held = scaleOf();
        const heldPan = panOf();
        // 10 px: under the slop, nothing moves yet.
        firePointer(window, 'pointermove', { x: 310, y: 100, pointerId: 31 });
        expect(panOf()).toEqual(heldPan);
        // 30 px: the pan locks and starts from where the photo is,
        // trailing the finger by the slop (15 of the 30).
        firePointer(window, 'pointermove', { x: 330, y: 100, pointerId: 31 });
        expect(panOf().x).toBeCloseTo(heldPan.x + 15, 6);
        // The next 20 px move it 20.
        firePointer(window, 'pointermove', { x: 350, y: 100, pointerId: 31 });
        expect(panOf().x).toBeCloseTo(heldPan.x + 35, 6);
        // The finger had the toggle's pan; the release finishes its
        // scale to the toggle's target (4), the pan carried along (the
        // image point under the stage centre kept) and clamped there.
        firePointer(window, 'pointerup', { x: 350, y: 100, pointerId: 31 });
        tick(2000);
        expect(scaleOf()).toBeCloseTo(4, 6);
        const ratio = 4 / held;
        expect(panOf().x).toBeCloseTo(
            Math.max(-600, Math.min(600, (heldPan.x + 35) * ratio)),
            4,
        );
        expect(panOf().y).toBeCloseTo(
            Math.max(-450, Math.min(450, heldPan.y * ratio)),
            4,
        );
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-zoomed');
    });

    it('lets two fingers that never pinch finish a caught toggle', () => {
        renderGallery({ plugins: [Zoom], pinchToClose: false });
        loadCurrent();
        tick(350);
        stubGeometry();
        fireEvent.dblClick(image(), { clientX: 50, clientY: 50 });
        tick(120);
        const held = scaleOf();
        expect(held).toBeGreaterThan(1);
        expect(held).toBeLessThan(4);
        // Two fingers land on the toggle and lift without pinching.
        firePointer(pan(), 'pointerdown', { x: 100, y: 100, pointerId: 91 });
        firePointer(pan(), 'pointerdown', { x: 200, y: 100, pointerId: 92 });
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 91 });
        firePointer(window, 'pointerup', { x: 200, y: 100, pointerId: 92 });
        tick(2000);
        expect(scaleOf()).toBeCloseTo(4, 6);
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-zoomed');
    });

    it('applies a pinch once per frame from both fingers, never from a half-updated pair', () => {
        renderGallery({ plugins: [Zoom], pinchToClose: false });
        loadCurrent();
        tick(350);
        stubGeometry();
        lockPinch(71, 72);
        // Both fingers move apart by 20 px in one frame, 8 ms apart, the
        // midpoint still. Each finger's pointermove arrives on its own:
        // a frame computed per event would shift the midpoint 10 px
        // between them, pan the image by it and read it as momentum.
        firePointer(window, 'pointermove', { x: 80, y: 100, pointerId: 71 });
        expect(panOf()).toEqual({ x: 0, y: 0 });
        tick(8);
        firePointer(window, 'pointermove', { x: 230, y: 100, pointerId: 72 });
        expect(panOf()).toEqual({ x: 0, y: 0 });
        tick(16);
        // One frame: the spread 150 over the locked 110, the focal point
        // (the midpoint, 155 right and 100 below the stage centre) held.
        const ratio = 150 / 110;
        expect(scaleOf()).toBeCloseTo(ratio, 6);
        expect(panOf().x).toBeCloseTo(155 * (1 - ratio), 6);
        expect(panOf().y).toBeCloseTo(100 * (1 - ratio), 6);
        // The release carries no momentum from the zigzag: the image
        // settles where the fingers left it (inside the bounds).
        firePointer(window, 'pointerup', { x: 80, y: 100, pointerId: 71 });
        firePointer(window, 'pointerup', { x: 230, y: 100, pointerId: 72 });
        tick(2000);
        expect(scaleOf()).toBeCloseTo(ratio, 6);
        expect(panOf().x).toBeCloseTo(155 * (1 - ratio), 6);
        expect(panOf().y).toBeCloseTo(100 * (1 - ratio), 6);
    });

    it('meets the edge wall live while pinching past the stage bounds', () => {
        renderGallery({ plugins: [Zoom], pinchToClose: false });
        loadCurrent();
        tick(350);
        stubGeometry();
        // Lock at a 110 spread about a midpoint 400 px below the stage
        // centre, then out to 200: the focal projection would put the
        // image 327 px up, past the 123 px bound at that scale.
        firePointer(pan(), 'pointerdown', { x: 100, y: 400, pointerId: 71 });
        firePointer(pan(), 'pointerdown', { x: 200, y: 400, pointerId: 72 });
        firePointer(window, 'pointermove', { x: 210, y: 400, pointerId: 72 });
        tick(16);
        firePointer(window, 'pointermove', { x: 300, y: 400, pointerId: 72 });
        tick(16);
        const ratio = 200 / 110;
        expect(scaleOf()).toBeCloseTo(ratio, 6);
        const bound = (300 * ratio - 300) / 2;
        const free = 400 * (1 - ratio);
        // Live: past the bound the pan meets the edge wall, short of
        // the free projection and short of the bound.
        expect(panOf().y).toBeGreaterThan(free + 1);
        expect(panOf().y).toBeLessThan(-bound - 1);
        // The focal projection plus the midpoint's 45 px travel (one finger moved).
        expect(panOf().x).toBeCloseTo(155 * (1 - ratio) + 45, 4);
        // Held still before the lift (no momentum): the release settles
        // the rest, onto the bound.
        tick(200);
        firePointer(window, 'pointerup', { x: 100, y: 400, pointerId: 71 });
        firePointer(window, 'pointerup', { x: 300, y: 400, pointerId: 72 });
        tick(2000);
        expect(panOf().y).toBeCloseTo(-bound, 4);
        // The focal projection plus the midpoint's 45 px travel (one finger moved).
        expect(panOf().x).toBeCloseTo(155 * (1 - ratio) + 45, 4);
    });

    it('a pinch locks past the slop and leaves the start scale continuously', () => {
        renderGallery({ plugins: [Zoom], pinchToClose: false });
        loadCurrent();
        tick(350);
        firePointer(pan(), 'pointerdown', { x: 100, y: 100, pointerId: 41 });
        firePointer(pan(), 'pointerdown', { x: 200, y: 100, pointerId: 42 });
        // 4 px of spread: nothing.
        firePointer(window, 'pointermove', { x: 204, y: 100, pointerId: 42 });
        tick(16);
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
        // 10 px: the pinch locks at the scale shown, re-based to this
        // spread; 11 px more read as 1.1, not 1.21.
        firePointer(window, 'pointermove', { x: 210, y: 100, pointerId: 42 });
        tick(16);
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
        firePointer(window, 'pointermove', { x: 221, y: 100, pointerId: 42 });
        tick(16);
        expect(scaleOf()).toBeCloseTo(1.1, 6);
        expect(pan().style.transition).toBe('');
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 41 });
        firePointer(window, 'pointerup', { x: 221, y: 100, pointerId: 42 });
        tick(2000);
    });

    it('a resize mid-toggle carries it on to its scale from the centre', () => {
        renderGallery({ plugins: [Zoom] });
        loadCurrent();
        stubGeometry();
        fireEvent.dblClick(image(), { clientX: 50, clientY: 50 });
        tick(150);
        expect(panOf().x).toBeLessThan(-5);
        act(() => {
            window.dispatchEvent(new Event('resize'));
        });
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(4, 4, 1)');
        expect(pan().style.transform).toBe('translate3d(0px, 0px, 0)');
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-zoomed');
    });

    it('writes the target at once with motion reduced', () => {
        renderGallery({ plugins: [Zoom], motion: 'reduced' });
        loadCurrent();
        stubGeometry();
        fireEvent.dblClick(image(), { clientX: 50, clientY: 50 });
        expect(scaleEl().style.transform).toBe('scale3d(4, 4, 1)');
        expect(pan().style.transform).toBe('translate3d(-150px, -150px, 0)');
        fireEvent.dblClick(image(), { clientX: 50, clientY: 50 });
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-zoomed',
        );
    });

    it('does not leak a tap into a phantom pinch (pointer ledger)', () => {
        renderGallery({ plugins: [Zoom] });
        loadCurrent();
        tick(350);

        // A plain tap on the (unzoomed) slide: down + up, no gesture.
        firePointer(pan(), 'pointerdown', { x: 100, y: 100, pointerId: 11 });
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 11 });

        // Next single finger must NOT read as a second pinch pointer.
        firePointer(pan(), 'pointerdown', { x: 200, y: 100, pointerId: 12 });
        firePointer(window, 'pointermove', {
            x: 260,
            y: 160,
            pointerId: 12,
        });
        tick(16);
        // A leaked tap pointer would misroute this into a pinch and
        // scale the slide; the rendered rest transform must not change.
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
        firePointer(window, 'pointerup', { x: 260, y: 160, pointerId: 12 });
    });

    it('pans (not pinches) after a double-tap zoom', () => {
        renderGallery({ plugins: [Zoom] });
        loadCurrent();
        tick(350);

        // Touch double-tap on the image zooms in (fallback scale 2).
        firePointer(image(), 'pointerdown', { x: 50, y: 50, pointerId: 21 });
        firePointer(window, 'pointerup', { x: 50, y: 50, pointerId: 21 });
        tick(100);
        firePointer(image(), 'pointerdown', { x: 50, y: 50, pointerId: 22 });
        firePointer(window, 'pointerup', { x: 50, y: 50, pointerId: 22 });
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(2, 2, 1)');

        // The next single finger pans — a leaked tap pointer would
        // misroute this into a pinch and change the scale.
        firePointer(image(), 'pointerdown', { x: 60, y: 60, pointerId: 23 });
        firePointer(window, 'pointermove', {
            x: 120,
            y: 120,
            pointerId: 23,
        });
        tick(16);
        expect(scaleEl().style.transform).toBe('scale3d(2, 2, 1)');
        firePointer(window, 'pointerup', { x: 120, y: 120, pointerId: 23 });
        tick(2000);
    });

    it('pans instead of toggling when a tap is followed by a pan', () => {
        renderGallery({ plugins: [Zoom] });
        loadCurrent();
        tick(350);

        // The toggle waits for the second tap's lift: the finger may
        // still pan.
        firePointer(image(), 'pointerdown', { x: 50, y: 50, pointerId: 31 });
        firePointer(window, 'pointerup', { x: 50, y: 50, pointerId: 31 });
        tick(100);
        firePointer(image(), 'pointerdown', { x: 50, y: 50, pointerId: 32 });
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
        firePointer(window, 'pointerup', { x: 50, y: 50, pointerId: 32 });
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(2, 2, 1)');

        // A tap (one that stops a glide, say), then a finger landing on
        // the same spot 120 ms later that pans: a pan, not a double tap,
        // and never a swipe.
        firePointer(image(), 'pointerdown', { x: 60, y: 60, pointerId: 33 });
        firePointer(window, 'pointerup', { x: 60, y: 60, pointerId: 33 });
        tick(120);
        firePointer(image(), 'pointerdown', { x: 60, y: 60, pointerId: 34 });
        firePointer(window, 'pointermove', { x: 120, y: 60, pointerId: 34 });
        firePointer(window, 'pointerup', { x: 120, y: 60, pointerId: 34 });
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(2, 2, 1)');
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-zoomed');
        expect(counterText()).toBe('1');

        // A finger that panned, then a tap 120 ms after it lifts: the
        // pan was no tap. Nor is a tap 100 px away from the last one.
        firePointer(image(), 'pointerdown', { x: 60, y: 60, pointerId: 35 });
        firePointer(window, 'pointermove', { x: 100, y: 60, pointerId: 35 });
        firePointer(window, 'pointerup', { x: 100, y: 60, pointerId: 35 });
        tick(120);
        firePointer(image(), 'pointerdown', { x: 100, y: 60, pointerId: 36 });
        firePointer(window, 'pointerup', { x: 100, y: 60, pointerId: 36 });
        tick(120);
        firePointer(image(), 'pointerdown', { x: 200, y: 60, pointerId: 37 });
        firePointer(window, 'pointerup', { x: 200, y: 60, pointerId: 37 });
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(2, 2, 1)');
    });

    it('snaps a pinch release into [1, actual size] despite infiniteZoom', () => {
        // pinchToClose off: the under-fit part of this test exercises the
        // disarmed spring-back (armed default would close the gallery).
        renderGallery({ plugins: [Zoom], pinchToClose: false });
        loadCurrent();
        tick(350);

        // Pinch far beyond the actual-size scale (jsdom fallback max: 2).
        lockPinch(41, 42);
        firePointer(window, 'pointermove', {
            x: 500,
            y: 100,
            pointerId: 42,
        });
        tick(16);
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 41 });
        // 2.x pinch touchend rule: release lands on actual size even with
        // the infiniteZoom default (the spring settles it).
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(2, 2, 1)');
        firePointer(window, 'pointerup', { x: 500, y: 100, pointerId: 42 });

        // Reset to the unzoomed state, then pinch inwards below fit and
        // release: back to scale 1. Starting from scale 1 exercises the
        // commit-equals-previous-state path (React must still write).
        fireEvent.dblClick(image());
        tick(2000);
        lockPinch(43, 44);
        firePointer(window, 'pointermove', {
            x: 140,
            y: 100,
            pointerId: 44,
        });
        tick(16);
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 43 });
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
        firePointer(window, 'pointerup', { x: 140, y: 100, pointerId: 44 });
    });

    it('a tap that kills a release glide re-settles the scale', () => {
        renderGallery({
            plugins: [Zoom],
            pinchToClose: false,
            zoom: { infiniteZoom: false },
        });
        loadCurrent();
        tick(350);

        // Pinch far beyond the cap (jsdom fallback max: 2) and release —
        // the spring starts gliding the scale back down to the cap.
        lockPinch(81, 82);
        firePointer(window, 'pointermove', {
            x: 500,
            y: 100,
            pointerId: 82,
        });
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 81 });
        firePointer(window, 'pointerup', { x: 500, y: 100, pointerId: 82 });

        // A few frames in: mid-glide, still above the cap.
        tick(48);
        expect(scaleOf()).toBeGreaterThan(2);

        // Tap: pointerdown grabs the glide (kills the spring); the
        // no-move release must settle the scale back into [1, cap] —
        // pre-fix it committed the stranded mid-glide value.
        firePointer(pan(), 'pointerdown', { x: 150, y: 100, pointerId: 83 });
        firePointer(window, 'pointerup', { x: 150, y: 100, pointerId: 83 });
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(2, 2, 1)');
    });

    it('pans with the pinch midpoint (fused zoom-and-pan)', () => {
        renderGallery({ plugins: [Zoom], pinchToClose: false });
        loadCurrent();
        tick(350);

        // Two fingers 100 apart, the pinch locked at a spread of 200
        // (re-based there: scale 1, the midpoint at 200). Then move
        // BOTH +60 px right, spread unchanged: scale stays 1, the image
        // follows the midpoint 1:1.
        firePointer(pan(), 'pointerdown', { x: 100, y: 100, pointerId: 61 });
        firePointer(pan(), 'pointerdown', { x: 200, y: 100, pointerId: 62 });
        firePointer(window, 'pointermove', { x: 300, y: 100, pointerId: 62 });
        tick(16);
        expect(pan().style.transform).toBe('translate3d(0px, 0px, 0)');
        firePointer(window, 'pointermove', {
            x: 160,
            y: 100,
            pointerId: 61,
        });
        tick(16);
        firePointer(window, 'pointermove', {
            x: 360,
            y: 100,
            pointerId: 62,
        });
        tick(16);
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
        expect(pan().style.transform).toBe('translate3d(60px, 0px, 0)');

        // Release: same-tick samples read zero velocity (windowed guard),
        // and scale 1 clamps the pan back to center on the spring.
        firePointer(window, 'pointerup', { x: 160, y: 100, pointerId: 61 });
        tick(2000);
        expect(pan().style.transform).toBe('translate3d(0px, 0px, 0)');
        firePointer(window, 'pointerup', { x: 360, y: 100, pointerId: 62 });
    });

    it('re-baselines the pinch when a pair finger lifts under a third', () => {
        renderGallery({ plugins: [Zoom], pinchToClose: false });
        loadCurrent();
        tick(350);

        // Pinch 61+62 locked at a spread of 200 (midpoint 200): spread
        // 200 → 320 (scale 1.6), midpoint 200 → 260.
        // pan = startMid·(1−1.6) + travel = (−120, −60) + (60, 0).
        firePointer(pan(), 'pointerdown', { x: 100, y: 100, pointerId: 61 });
        firePointer(pan(), 'pointerdown', { x: 200, y: 100, pointerId: 62 });
        firePointer(window, 'pointermove', { x: 300, y: 100, pointerId: 62 });
        tick(16);
        firePointer(window, 'pointermove', {
            x: 420,
            y: 100,
            pointerId: 62,
        });
        tick(16);
        expect(pan().style.transform).toBe('translate3d(-60px, -60px, 0)');

        // A third finger rests, then pair finger 61 lifts: the pinch
        // must re-baseline onto 62+63 (old code silently re-paired to
        // map order and leapt the midpoint by ~185px).
        firePointer(pan(), 'pointerdown', { x: 560, y: 100, pointerId: 63 });
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 61 });
        expect(pan().style.transform).toBe('translate3d(-60px, -60px, 0)');

        // Move BOTH remaining fingers +10px, spread unchanged: scale
        // stays 1.6 and the pan follows the midpoint exactly 1:1.
        firePointer(window, 'pointermove', {
            x: 430,
            y: 100,
            pointerId: 62,
        });
        tick(16);
        firePointer(window, 'pointermove', {
            x: 570,
            y: 100,
            pointerId: 63,
        });
        tick(16);
        expect(pan().style.transform).toBe('translate3d(-50px, -60px, 0)');

        firePointer(window, 'pointerup', { x: 430, y: 100, pointerId: 62 });
        firePointer(window, 'pointerup', { x: 570, y: 100, pointerId: 63 });
        tick(2000);
    });

    it('closes on a pinch released below fit (default pinchToClose)', () => {
        const onClose = vi.fn();
        renderGallery({ plugins: [Zoom], onClose });
        loadCurrent();
        tick(350);

        // Squeeze from fit: the pinch locked at a spread of 110, then
        // to 40 (scale 0.36), release.
        lockPinch(51, 52);
        firePointer(window, 'pointermove', {
            x: 140,
            y: 100,
            pointerId: 52,
        });
        tick(16);
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 51 });
        tick(1000);
        expect(onClose).toHaveBeenCalled();
        firePointer(window, 'pointerup', { x: 140, y: 100, pointerId: 52 });
    });

    it('closes from the pinched pose, the slide taking the scale over', () => {
        function Closable() {
            const [open, setOpen] = useState(true);
            return (
                <LightGallery
                    slides={slides}
                    open={open}
                    onClose={() => setOpen(false)}
                    plugins={[Zoom]}
                />
            );
        }
        render(<Closable />);
        tick(450);
        loadCurrent();
        tick(350);
        // The pinch locked at a spread of 190, then squeezed to 152: 0.8.
        firePointer(pan(), 'pointerdown', { x: 100, y: 100, pointerId: 51 });
        firePointer(pan(), 'pointerdown', { x: 300, y: 100, pointerId: 52 });
        firePointer(window, 'pointermove', { x: 290, y: 100, pointerId: 52 });
        tick(16);
        firePointer(window, 'pointermove', { x: 252, y: 100, pointerId: 52 });
        tick(16);
        expect(scaleOf()).toBeCloseTo(0.8, 6);
        const heldPan = panOf();

        // The release closes from there: the slide takes the pose over
        // in the same frame the zoom wrappers are stripped, and the
        // flight shrinks on from it (no snap back to fit first).
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 51 });
        const slide = document.querySelector<HTMLElement>(
            '.lg-item.lg-current',
        )!;
        const pose =
            /^translate3d\(([-\d.e]+)px, ([-\d.e]+)px, 0\) scale3d\(([-\d.e]+), ([-\d.e]+), 1\)$/.exec(
                slide.style.transform,
            )!;
        expect(pose).not.toBeNull();
        expect(parseFloat(pose[3]!)).toBeCloseTo(0.8, 6);
        expect(parseFloat(pose[1]!)).toBeCloseTo(heldPan.x, 6);
        expect(parseFloat(pose[2]!)).toBeCloseTo(heldPan.y, 6);
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
        expect(pan().style.transform).toBe('translate3d(0px, 0px, 0)');
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-dragging');
        tick(100);
        const later = parseFloat(
            /scale3d\(([-\d.e]+)/.exec(slide.style.transform)![1]!,
        );
        expect(later).toBeLessThan(0.8);
        expect(later).toBeGreaterThan(0.5);
        firePointer(window, 'pointerup', { x: 252, y: 100, pointerId: 52 });
        tick(3000);
    });

    it('pinches once the first slide has landed, before its photo loads', () => {
        // The origin open: the stage is 1200 × 800, the thumbnail 100 ×
        // 80 at (10, 10), so the first slide flies its dummy image and
        // the photo is appended at the landing.
        const rectSpy = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockImplementation(function (this: Element) {
                const stage =
                    this.classList.contains('lg-outer') ||
                    this.classList.contains('lg-content');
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
        try {
            render(
                <LightGallery plugins={[Zoom]} startAnimationDuration={400}>
                    {slides.map((item) => (
                        <LightGalleryItem
                            key={item.src}
                            item={{ ...item, lgSize: '1600-1200' }}
                            href={item.src}
                            data-testid={`trigger-${item.alt}`}
                        >
                            <img src={item.thumb} alt={`${item.alt} thumb`} />
                        </LightGalleryItem>
                    ))}
                </LightGallery>,
            );
            fireEvent.click(screen.getByTestId('trigger-a'));
            tick(20);
            // In the air: the dummy flies alone, two fingers do nothing.
            expect(document.querySelector('.lg-dummy-img')).not.toBeNull();
            expect(document.querySelector('img.lg-image')).toBeNull();
            firePointer(pan(), 'pointerdown', { x: 100, y: 100, pointerId: 1 });
            firePointer(pan(), 'pointerdown', { x: 200, y: 100, pointerId: 2 });
            firePointer(window, 'pointermove', {
                x: 300,
                y: 100,
                pointerId: 2,
            });
            tick(16);
            expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
            firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 1 });
            firePointer(window, 'pointerup', { x: 300, y: 100, pointerId: 2 });
            // Landed: the photo is in the slide, unloaded (no box); the
            // dummy has the fitted box the photo takes on load.
            tick(1500);
            const img = document.querySelector<HTMLElement>('img.lg-image')!;
            expect(img).not.toBeNull();
            const dummy = document.querySelector<HTMLElement>('.lg-dummy-img')!;
            Object.defineProperty(dummy, 'offsetWidth', { value: 400 });
            Object.defineProperty(dummy, 'offsetHeight', { value: 300 });
            const slide = img.closest<HTMLElement>('.lg-item')!;
            Object.defineProperty(slide, 'offsetWidth', { value: 400 });
            Object.defineProperty(slide, 'offsetHeight', { value: 300 });
            tick(350);
            // A pinch locked at a spread of 110, out to 165: 1.5 on the
            // wrapper (the dummy inside scales along).
            lockPinch(3, 4);
            firePointer(window, 'pointermove', {
                x: 265,
                y: 100,
                pointerId: 4,
            });
            tick(16);
            expect(scaleOf()).toBeCloseTo(1.5, 6);
            // The release clamps the pan against the dummy's box (±100 ×
            // ±75 at 1.5), not the empty photo's (0).
            firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 3 });
            firePointer(window, 'pointerup', { x: 265, y: 100, pointerId: 4 });
            tick(2000);
            expect(scaleOf()).toBeCloseTo(1.5, 6);
            expect(panOf()).toEqual({ x: 100, y: 75 });
            // The load changes nothing.
            fireEvent.load(img);
            tick(1000);
            expect(scaleOf()).toBeCloseTo(1.5, 6);
            expect(panOf()).toEqual({ x: 100, y: 75 });
        } finally {
            rectSpy.mockRestore();
        }
    });

    it('projects a zoomed-pan release with 2.x momentum, clamped to bounds', () => {
        renderGallery({ plugins: [Zoom] });
        loadCurrent();
        tick(350);
        stubGeometry();

        fireEvent.dblClick(image());
        tick(2000);
        expect(scaleEl().style.transform).toBe('scale3d(4, 4, 1)');

        // 100px drag over 100ms (1 px/ms release), 85 once the slop is
        // taken: the spring glides the pan to current + project(v) =
        // -85 - 199 = -284, inside bounds.
        firePointer(pan(), 'pointerdown', { x: 300, y: 100, pointerId: 51 });
        tick(100);
        firePointer(window, 'pointermove', { x: 200, y: 100, pointerId: 51 });
        firePointer(window, 'pointerup', { x: 200, y: 100, pointerId: 51 });
        tick(2000);
        expect(panOf().x).toBeCloseTo(-284, 0);

        // A flick (100px in 20ms, 5 px/ms): projection -369 - 995 clamps
        // into the -600 bound; the spring bounces softly against it.
        firePointer(pan(), 'pointerdown', { x: 300, y: 100, pointerId: 52 });
        tick(20);
        firePointer(window, 'pointermove', { x: 200, y: 100, pointerId: 52 });
        firePointer(window, 'pointerup', { x: 200, y: 100, pointerId: 52 });
        tick(3000);
        expect(panOf().x).toBeCloseTo(-600, 0);
    });

    it('suppresses swipe navigation while zoomed and resets on slide change', () => {
        renderGallery({ plugins: [Zoom] });
        zoomIn();
        expect(document.querySelector('.lg-outer')).toHaveClass('lg-zoomed');

        // A drag past the swipe threshold must NOT navigate while zoomed.
        const item = document.querySelector('.lg-item.lg-current')!;
        firePointer(item, 'pointerdown', { x: 300, y: 100 });
        firePointer(window, 'pointermove', { x: 100, y: 100 });
        firePointer(window, 'pointerup', { x: 100, y: 100 });
        expect(counterText()).toBe('1');

        // Navigation via the button resets the zoom.
        fireEvent.click(screen.getByLabelText('Next slide'));
        tick(600);
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-zoomed',
        );
        expect(counterText()).toBe('2');

        // And swipe works again after the reset, once the press's flight
        // has rested (a drag is refused while a navigation is in flight).
        tick(700);
        const next = document.querySelector('.lg-item.lg-current')!;
        fireEvent.load(screen.getByAltText('b'));
        firePointer(next, 'pointerdown', { x: 300, y: 100 });
        firePointer(window, 'pointermove', { x: 100, y: 100 });
        firePointer(window, 'pointerup', { x: 100, y: 100 });
        expect(counterText()).toBe('3');
        tick(600);
    });

    it('strips the zoom transform instantly when the gallery closes', () => {
        // The shared harness pins `open`; this one lets the close land.
        function Closable() {
            const [open, setOpen] = useState(true);
            return (
                <LightGallery
                    slides={slides}
                    open={open}
                    onClose={() => setOpen(false)}
                    plugins={[Zoom]}
                />
            );
        }
        render(<Closable />);
        tick(450);
        zoomIn();
        tick(2000);
        expect(scaleEl().style.transform).not.toBe('scale3d(1, 1, 1)');

        // Vanilla parity: the close flight shrinks the slide item, so the
        // zoom wrappers must be at identity in its first frame.
        fireEvent.click(screen.getByLabelText('Close gallery'));
        expect(scaleEl().style.transform).toBe('scale3d(1, 1, 1)');
        expect(pan().style.transform).toBe('translate3d(0px, 0px, 0)');
        expect(document.querySelector('.lg-outer')).not.toHaveClass(
            'lg-zoomed',
        );
        tick(1000);
    });
});
