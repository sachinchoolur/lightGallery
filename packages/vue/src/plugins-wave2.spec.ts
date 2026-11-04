import { enableAutoUnmount, mount } from '@vue/test-utils';
import { defineComponent, h, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LightGallery from './LightGallery.vue';
import { LG_RUNTIME, type LgGalleryRuntime } from './runtime';
import type { LgGalleryItem } from './types';
import Autoplay from './plugins/autoplay';
import Comment from './plugins/comment';
import Fullscreen from './plugins/fullscreen';
import Hash from './plugins/hash';
import MediumZoom from './plugins/mediumZoom';
import Pager from './plugins/pager';
import RelativeCaption from './plugins/relativeCaption';
import Rotate from './plugins/rotate';
import Share from './plugins/share';
import Thumbnail from './plugins/thumbnail';
import Video from './plugins/video';
import VimeoThumbnail from './plugins/vimeoThumbnail';
import Zoom from './plugins/zoom';

const ITEMS: LgGalleryItem[] = [
    { src: 'a.jpg', thumb: 'a-t.jpg', alt: 'a', caption: 'Caption A' },
    { src: 'b.jpg', thumb: 'b-t.jpg', alt: 'b', caption: 'Caption B' },
    { src: 'c.jpg', thumb: 'c-t.jpg', alt: 'c', caption: 'Caption C' },
];

function query(selector: string): HTMLElement | null {
    return document.querySelector(selector);
}

/** jsdom has no PointerEvent constructor; listeners go by event type. */
function press(target: Element): boolean {
    return target.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, cancelable: true }),
    );
}

async function advance(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms);
    await nextTick();
}

async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
        await nextTick();
    }
}

const Host = defineComponent({
    components: { LightGallery },
    props: {
        plugins: { type: Array, required: true },
        log: { type: Array, required: true },
    },
    setup: () => ({ items: ITEMS }),
    template: `
        <LightGallery
            :slides="items"
            :zoom-from-origin="false"
            :plugins="plugins"
            :enable-swipe="true"
            :enable-drag="true"
            :autoplay="{ slideShowInterval: 100 }"
            @autoplay-start="log.push('autoplayStart')"
            @autoplay="log.push('autoplay:' + $event.index)"
            @autoplay-stop="log.push('autoplayStop')"
            @rotate-right="log.push('rotateRight:' + $event.rotate)"
        >
            <template #comments="{ item, index }">
                <p class="test-comments">{{ item?.alt }} ({{ index }})</p>
            </template>
        </LightGallery>
    `,
});

function mountHost(plugins: readonly unknown[]): {
    wrapper: ReturnType<typeof mount>;
    log: string[];
} {
    const log: string[] = [];
    const wrapper = mount(Host, {
        props: { plugins: plugins as never[], log },
        attachTo: document.body,
    });
    return { wrapper, log };
}

async function openAndLoad(
    wrapper: ReturnType<typeof mount>,
    index = 0,
): Promise<void> {
    (
        wrapper.findComponent(LightGallery).vm as unknown as {
            openGallery(i?: number): void;
        }
    ).openGallery(index);
    await settle();
    await advance(450);
    document
        .querySelector<HTMLImageElement>(`img.lg-image[data-index="${index}"]`)
        ?.dispatchEvent(new Event('load'));
    await settle();
}

function galleryVm(wrapper: ReturnType<typeof mount>): {
    nextSlide(): void;
    prevSlide(): void;
    closeGallery(): void;
} {
    return wrapper.findComponent(LightGallery).vm as never;
}

function runtimeOf(wrapper: ReturnType<typeof mount>): LgGalleryRuntime {
    return (
        wrapper.findComponent(LightGallery).vm.$ as unknown as {
            provides: Record<symbol, unknown>;
        }
    ).provides[LG_RUNTIME as symbol] as LgGalleryRuntime;
}

enableAutoUnmount(afterEach);

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    document.body.innerHTML = '';
    window.location.hash = '';
});

describe('wave-2 plugins', () => {
    it('autoplay Ken Burns: drifts the photo about its focal point through the dwell, eases it back on a drag', async () => {
        const KenBurnsHost = defineComponent({
            components: { LightGallery },
            setup: () => ({
                items: ITEMS.map((item, index) =>
                    index === 0
                        ? { ...item, focalPoint: { x: 0.25, y: 0.75 } }
                        : item,
                ),
                plugins: [Autoplay],
            }),
            template: `
                <LightGallery
                    :slides="items"
                    :zoom-from-origin="false"
                    :plugins="plugins"
                    :speed="0"
                    :enable-drag="true"
                    :autoplay="{ kenBurns: true, slideShowInterval: 5000 }"
                />
            `,
        });
        const wrapper = mount(KenBurnsHost, { attachTo: document.body });
        await openAndLoad(wrapper);
        (query('.lg-autoplay-button') as HTMLButtonElement).click();
        await settle();
        const slide = query('.lg-item.lg-current')!;
        const photo = slide.querySelector<HTMLElement>('img.lg-object')!;
        const scaleOf = (el: HTMLElement): number =>
            Number(/scale\(([\d.]+)\)/.exec(el.style.transform)?.[1] ?? 1);
        await advance(20);
        expect(photo.style.transformOrigin).toBe('25% 75%');
        expect(photo.style.willChange).toBe('transform');
        // Halfway through the five-second dwell (long enough that the
        // resumed show is still on this slide when the exit lands) the
        // ease-in-out sine is at half the travel; the frame loop lands
        // within a frame of it.
        await advance(2500);
        expect(scaleOf(photo)).toBeGreaterThan(1.025);
        expect(scaleOf(photo)).toBeLessThan(1.035);

        // A drag interrupts: the show stops and the photo eases back on
        // the drift spring from where it was, not a snap.
        const before = scaleOf(photo);
        Object.defineProperty(slide, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        const pointer = (type: string, x: number): MouseEvent => {
            const event = new MouseEvent(type, {
                bubbles: true,
                cancelable: true,
                clientX: x,
                clientY: 100,
            });
            Object.defineProperty(event, 'pointerId', { value: 1 });
            // A mouse drag: the show pauses on dragStart, which the
            // gesture code raises for a mouse (2.x behaviour).
            Object.defineProperty(event, 'pointerType', { value: 'mouse' });
            Object.defineProperty(event, 'isPrimary', { value: true });
            return event;
        };
        slide.dispatchEvent(pointer('pointerdown', 200));
        // Past the axis lock, short of the commit: the release snaps
        // back instead of navigating.
        window.dispatchEvent(pointer('pointermove', 185));
        await settle();
        expect(query('.lg-outer')!.classList.contains('lg-show-autoplay')).toBe(
            false,
        );
        expect(scaleOf(photo)).toBeCloseTo(before, 3);
        await advance(300);
        const mid = scaleOf(photo);
        expect(mid).toBeLessThan(before);
        expect(mid).toBeGreaterThan(1);
        // The release resumes the show at once; the photo keeps easing
        // back and the new dwell waits for it, then starts from rest.
        window.dispatchEvent(pointer('pointerup', 150));
        await settle();
        expect(query('.lg-outer')!.classList.contains('lg-show-autoplay')).toBe(
            true,
        );
        await advance(300);
        expect(scaleOf(photo)).toBeLessThan(mid);
        // The exit lands within about a second and a half; the new dwell
        // starts the moment it does.
        let landed = false;
        for (let i = 0; i < 60 && !landed; i++) {
            await advance(50);
            landed = photo.style.transform === '';
        }
        expect(landed).toBe(true);
        expect(photo.style.willChange).toBe('transform');
        await advance(2500);
        expect(scaleOf(photo)).toBeGreaterThan(1.02);
        wrapper.unmount();
    });

    it('autoplay: a touch on the outer pauses the show and its lift resumes it', async () => {
        const { wrapper } = mountHost([Autoplay]);
        await openAndLoad(wrapper);
        (query('.lg-autoplay-button') as HTMLButtonElement).click();
        await settle();
        const outer = query('.lg-outer')!;
        expect(outer.classList.contains('lg-show-autoplay')).toBe(true);
        const touch = (type: string): MouseEvent => {
            const event = new MouseEvent(type, {
                bubbles: true,
                cancelable: true,
                clientX: 200,
                clientY: 100,
            });
            Object.defineProperty(event, 'pointerId', { value: 1 });
            Object.defineProperty(event, 'pointerType', { value: 'touch' });
            Object.defineProperty(event, 'isPrimary', { value: true });
            return event;
        };
        query('.lg-item.lg-current')!.dispatchEvent(touch('pointerdown'));
        await settle();
        expect(outer.classList.contains('lg-show-autoplay')).toBe(false);
        window.dispatchEvent(touch('pointerup'));
        await settle();
        expect(outer.classList.contains('lg-show-autoplay')).toBe(true);
        wrapper.unmount();
    });

    it('autoplay: toggle starts/stops the slideshow and advances slides', async () => {
        const { wrapper, log } = mountHost([Autoplay]);
        await openAndLoad(wrapper);

        expect(query('.lg-progress-bar')).not.toBeNull();
        (query('.lg-autoplay-button') as HTMLButtonElement).click();
        await settle();
        expect(query('.lg-outer')!.classList.contains('lg-show-autoplay')).toBe(
            true,
        );
        expect(log).toContain('autoplayStart');

        // speed(400) + interval(100) later the show advances; its index
        // commits at the flight's midpoint, a few frames in.
        await advance(650);
        await settle();
        expect(log).toContain('autoplay:1');
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(600);
        (query('.lg-autoplay-button') as HTMLButtonElement).click();
        await settle();
        expect(log).toContain('autoplayStop');
        expect(query('.lg-outer')!.classList.contains('lg-show-autoplay')).toBe(
            false,
        );
    });

    it('autoplay: holds the countdown until the slide on screen has loaded', async () => {
        const { wrapper, log } = mountHost([Autoplay]);
        await openAndLoad(wrapper);
        (query('.lg-autoplay-button') as HTMLButtonElement).click();
        await settle();
        await advance(500);
        await settle();
        expect(log).toContain('autoplay:1');

        // Slide 1 is still downloading: the show holds and the progress
        // bar sits at zero, however long that takes.
        await advance(5000);
        await settle();
        expect(log).not.toContain('autoplay:2');
        expect(query('.lg-progress-bar')!.classList.contains('lg-start')).toBe(
            false,
        );

        // Once it lands the full interval counts from there.
        document
            .querySelector<HTMLImageElement>('img.lg-image[data-index="1"]')!
            .dispatchEvent(new Event('load'));
        await settle();
        await advance(25);
        expect(query('.lg-progress-bar')!.classList.contains('lg-start')).toBe(
            true,
        );
        await advance(400);
        await settle();
        expect(log).not.toContain('autoplay:2');
        await advance(100);
        await settle();
        expect(log).toContain('autoplay:2');
    });

    it('autoplay: moves on from a slide that failed to load', async () => {
        const { wrapper, log } = mountHost([Autoplay]);
        await openAndLoad(wrapper);
        (query('.lg-autoplay-button') as HTMLButtonElement).click();
        await settle();
        await advance(500);
        await settle();
        expect(log).toContain('autoplay:1');
        document
            .querySelector<HTMLImageElement>('img.lg-image[data-index="1"]')!
            .dispatchEvent(new Event('error'));
        await settle();
        // The flight rests (~650 ms), then the countdown runs again.
        await advance(1200);
        await settle();
        expect(log).toContain('autoplay:2');
    });

    it('fullscreen: no-ops without the API, toggles via it when present', async () => {
        // jsdom reports no Fullscreen API -> no-op (no button).
        const { wrapper: bare } = mountHost([Fullscreen]);
        await openAndLoad(bare);
        expect(query('.lg-fullscreen')).toBeNull();
        bare.unmount();
        document.body.innerHTML = '';

        // Feature detection is a mount-time check (non-reactive, sibling
        // parity): define the API before mounting.
        Object.defineProperty(document, 'fullscreenEnabled', {
            value: true,
            configurable: true,
        });
        const request = vi.fn(() => Promise.resolve());
        Object.defineProperty(document.documentElement, 'requestFullscreen', {
            value: request,
            configurable: true,
        });
        try {
            const { wrapper } = mountHost([Fullscreen]);
            await openAndLoad(wrapper);
            const button = query('.lg-fullscreen') as HTMLButtonElement;
            expect(button).not.toBeNull();
            button.click();
            expect(request).toHaveBeenCalled();
        } finally {
            Reflect.deleteProperty(document, 'fullscreenEnabled');
            Reflect.deleteProperty(
                document.documentElement,
                'requestFullscreen',
            );
        }
    });

    it('hash: opens from a deep link, writes and restores the hash', async () => {
        window.location.hash = '#lg=test-g&slide=1';
        const { wrapper } = mountHost([
            { ...Hash, defaults: { ...Hash.defaults!, galleryId: 'test-g' } },
        ]);
        await settle();
        expect(query('.lg-container')).toBeNull();

        // The setup watcher's deep-link timer opens at slide 1.
        await advance(150);
        await settle();
        await advance(450);
        expect(query('.lg-container')).not.toBeNull();
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');
        expect(document.body.classList.contains('lg-from-hash')).toBe(true);
        expect(window.location.hash).toBe('#lg=test-g&slide=1');

        galleryVm(wrapper).closeGallery();
        await settle();
        // The chrome leaves (142 ms), then the close runs.
        await advance(700);
        expect(query('.lg-container.lg-show')).toBeNull();
        expect(window.location.hash).toBe('');
        expect(document.body.classList.contains('lg-from-hash')).toBe(false);
    });

    it('hash: runs on the Navigation API driver with identical URLs', async () => {
        const calls: Array<[string, { history?: string }]> = [];
        const listeners = new Set<() => void>();
        const navigation = {
            currentEntry: { url: 'http://localhost/' },
            navigate: (url: string, options: { history?: string }) => {
                calls.push([url, options]);
                navigation.currentEntry = {
                    url: new URL(url, 'http://localhost/').href,
                };
                // The real API fires currententrychange for replaces
                // too — the handlers must be re-entrant-safe.
                listeners.forEach((listener) => listener());
                return {
                    committed: Promise.resolve(),
                    finished: Promise.resolve(),
                };
            },
            addEventListener: (type: string, listener: () => void) => {
                if (type === 'currententrychange') {
                    listeners.add(listener);
                }
            },
            removeEventListener: (_type: string, listener: () => void) => {
                listeners.delete(listener);
            },
        };
        Object.defineProperty(window, 'navigation', {
            value: navigation,
            configurable: true,
        });
        try {
            const { wrapper } = mountHost([
                {
                    ...Hash,
                    defaults: { ...Hash.defaults!, galleryId: 'nav-g' },
                },
            ]);
            await settle();
            (
                wrapper.findComponent(LightGallery).vm as unknown as {
                    openGallery(i?: number): void;
                }
            ).openGallery(0);
            await settle();
            await advance(450);

            const lastWrite = calls[calls.length - 1]!;
            expect(lastWrite[0]).toContain('#lg=nav-g&slide=0');
            expect(lastWrite[1]).toMatchObject({ history: 'replace' });

            // Back/forward: the entry changes → the gallery follows.
            navigation.currentEntry = {
                url: 'http://localhost/#lg=nav-g&slide=2',
            };
            listeners.forEach((listener) => listener());
            await settle();
            await advance(600);
            expect(query('.lg-counter-current')!.textContent!.trim()).toBe('3');
        } finally {
            delete (window as { navigation?: unknown }).navigation;
        }
    });

    it('pager: renders dots, tracks active, navigates on click', async () => {
        const { wrapper } = mountHost([Pager]);
        await openAndLoad(wrapper);

        const dots = [
            ...document.querySelectorAll<HTMLElement>('.lg-pager-cont'),
        ];
        expect(dots.length).toBe(3);
        expect(dots[0]!.classList.contains('lg-pager-active')).toBe(true);
        dots[2]!.click();
        await settle();
        await advance(500);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('3');
    });

    it('share: dropdown links from the headless builders, toggle + overlay close', async () => {
        const { wrapper } = mountHost([Share]);
        await openAndLoad(wrapper);

        // The dropdown is the button's sibling inside the wrapper that
        // anchors it, so it hangs under the button.
        const shareOuter = query('.lg-toolbar .lg-share-outer')!;
        expect(shareOuter.querySelector(':scope > .lg-share')).not.toBeNull();
        expect(
            shareOuter.querySelector(':scope > .lg-dropdown'),
        ).not.toBeNull();

        const links = [
            ...document.querySelectorAll<HTMLAnchorElement>('.lg-dropdown a'),
        ];
        expect(links.length).toBe(3);
        expect(links[0]!.getAttribute('href')).toContain('facebook.com/sharer');
        expect(links[1]!.getAttribute('href')).toContain('x.com/intent/post');
        expect(links[2]!.getAttribute('href')).toContain(
            'pinterest.com/pin/create',
        );

        (query('.lg-share') as HTMLButtonElement).click();
        await settle();
        expect(
            query('.lg-outer')!.classList.contains('lg-dropdown-active'),
        ).toBe(true);
        // A press inside the dropdown keeps it open; one on another
        // control closes it and passes through (not cancelled), so the
        // same click runs that control.
        press(links[0]!);
        await settle();
        expect(
            query('.lg-outer')!.classList.contains('lg-dropdown-active'),
        ).toBe(true);
        expect(press(query('.lg-close')!)).toBe(true);
        await settle();
        expect(
            query('.lg-outer')!.classList.contains('lg-dropdown-active'),
        ).toBe(false);
        expect(query('.lg-share')!.getAttribute('aria-expanded')).toBe('false');
    });

    it('share: backdrop press and Escape dismiss the dropdown, not the gallery', async () => {
        const { wrapper } = mountHost([Share]);
        await openAndLoad(wrapper);
        const button = query('.lg-share') as HTMLButtonElement;
        button.click();
        await settle();
        // The backdrop press is consumed: closeOnTap never arms, so the
        // release that follows does not close the gallery.
        const item = query('.lg-item')!;
        expect(press(item)).toBe(false);
        item.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
        await settle();
        expect(
            query('.lg-outer')!.classList.contains('lg-dropdown-active'),
        ).toBe(false);
        expect(
            wrapper.findComponent(LightGallery).emitted('before-close'),
        ).toBeUndefined();

        button.click();
        await settle();
        button.focus();
        button.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: 'Escape',
                bubbles: true,
                cancelable: true,
            }),
        );
        await settle();
        expect(
            query('.lg-outer')!.classList.contains('lg-dropdown-active'),
        ).toBe(false);
        expect(document.activeElement).toBe(button);
        expect(
            wrapper.findComponent(LightGallery).emitted('before-close'),
        ).toBeUndefined();
    });

    async function mountShareHost(shareCfg: Record<string, unknown>) {
        const ShareHost = defineComponent({
            components: { LightGallery },
            props: { shareCfg: { type: Object, required: true } },
            setup: () => ({ items: ITEMS, plugins: [Share] }),
            template: `
                <LightGallery
                    :slides="items"
                    :zoom-from-origin="false"
                    :plugins="plugins"
                    :share="shareCfg"
                />
            `,
        });
        const wrapper = mount(ShareHost, {
            props: { shareCfg },
            attachTo: document.body,
        });
        (
            wrapper.findComponent(LightGallery).vm as unknown as {
                openGallery(i?: number): void;
            }
        ).openGallery(0);
        await settle();
        await advance(450);
        return wrapper;
    }

    it('share: dropdown closes with the gallery', async () => {
        const { wrapper } = mountHost([Share]);
        await openAndLoad(wrapper);

        query('.lg-share')!.click();
        await settle();
        expect(
            query('.lg-outer')!.classList.contains('lg-dropdown-active'),
        ).toBe(true);

        // Closing with the dropdown open must not leave it open for the
        // next open.
        galleryVm(wrapper).closeGallery();
        await advance(600);
        await openAndLoad(wrapper);
        expect(
            query('.lg-outer')!.classList.contains('lg-dropdown-active'),
        ).toBe(false);
    });

    it('share: native sheet preferred when enabled and available', async () => {
        const share = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(window.navigator, 'share', {
            value: share,
            configurable: true,
        });
        try {
            await mountShareHost({ preferNativeShare: true });
            const button = query('.lg-share') as HTMLButtonElement;
            // Native-first buttons do not advertise a popup.
            expect(button.getAttribute('aria-haspopup')).toBeNull();
            button.click();
            await settle();
            expect(share).toHaveBeenCalledWith({
                url: window.location.href,
                title: 'a',
            });
            expect(
                query('.lg-outer')!.classList.contains('lg-dropdown-active'),
            ).toBe(false);
        } finally {
            delete (window.navigator as { share?: unknown }).share;
        }
    });

    it('share: dropdown kept when preferNativeShare is false', async () => {
        const share = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(window.navigator, 'share', {
            value: share,
            configurable: true,
        });
        try {
            await mountShareHost({ preferNativeShare: false });
            (query('.lg-share') as HTMLButtonElement).click();
            await settle();
            expect(share).not.toHaveBeenCalled();
            expect(
                query('.lg-outer')!.classList.contains('lg-dropdown-active'),
            ).toBe(true);
        } finally {
            delete (window.navigator as { share?: unknown }).share;
        }
    });

    it('share: canShare veto falls back to the dropdown', async () => {
        const share = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(window.navigator, 'share', {
            value: share,
            configurable: true,
        });
        Object.defineProperty(window.navigator, 'canShare', {
            value: () => false,
            configurable: true,
        });
        try {
            await mountShareHost({ preferNativeShare: true });
            (query('.lg-share') as HTMLButtonElement).click();
            await settle();
            expect(share).not.toHaveBeenCalled();
            expect(
                query('.lg-outer')!.classList.contains('lg-dropdown-active'),
            ).toBe(true);
        } finally {
            delete (window.navigator as { share?: unknown }).share;
            delete (window.navigator as { canShare?: unknown }).canShare;
        }
    });

    it('rotate: composes inside zoom, rotates/flips, fires public events', async () => {
        const { wrapper, log } = mountHost([Zoom, Rotate]);
        await openAndLoad(wrapper);

        // Zoom outermost, rotate inside (2.x DOM order).
        const pan = query('.lg-item.lg-current .lg-zoom-pan')!;
        const rotateEl = pan.querySelector<HTMLElement>('.lg-img-rotate')!;
        expect(rotateEl).not.toBeNull();
        expect(rotateEl.querySelector('img.lg-image')).not.toBeNull();

        (query('.lg-rotate-right') as HTMLButtonElement).click();
        await settle();
        // The first frame is the pose shown so far: the turn runs on
        // springs that settle in rotateSpeed, and the event fires at rest.
        expect(rotateEl.style.transform).toBe('rotate(0deg) scale3d(1, 1, 1)');
        expect(log).not.toContain('rotateRight:90');
        await advance(800);
        expect(rotateEl.style.transform).toBe('rotate(90deg) scale3d(1, 1, 1)');
        expect(log).toContain('rotateRight:90');

        (query('.lg-flip-hor') as HTMLButtonElement).click();
        await settle();
        await advance(800);
        // At 90 deg the visual flip axis swaps (headless rule).
        expect(rotateEl.style.transform).toBe(
            'rotate(90deg) scale3d(1, -1, 1)',
        );
    });

    it('rotate: refits a landscape image into the stage at 90 degrees', async () => {
        const { wrapper } = mountHost([Rotate]);
        await openAndLoad(wrapper);

        const rotateEl = query('.lg-item.lg-current .lg-img-rotate')!;
        const image = rotateEl.querySelector<HTMLElement>('.lg-object')!;
        // Landscape image (921x614) fitted into a 1265x614 stage — its
        // 921px width runs vertically after a 90° rotation.
        Object.defineProperty(image, 'offsetWidth', { value: 921 });
        Object.defineProperty(image, 'offsetHeight', { value: 614 });
        Object.defineProperty(rotateEl, 'clientWidth', { value: 1265 });
        Object.defineProperty(rotateEl, 'clientHeight', { value: 614 });

        (query('.lg-rotate-right') as HTMLButtonElement).click();
        await settle();
        await advance(800);
        const scale = 614 / 921;
        expect(rotateEl.style.transform).toBe(
            `rotate(90deg) scale3d(${scale}, ${scale}, 1)`,
        );

        // Back at 180° the laid-out fit applies again: scale 1.
        (query('.lg-rotate-right') as HTMLButtonElement).click();
        await settle();
        await advance(800);
        expect(rotateEl.style.transform).toBe(
            'rotate(180deg) scale3d(1, 1, 1)',
        );
    });

    it('comment: renders the #comments gallery slot, toggles the panel', async () => {
        const { wrapper } = mountHost([
            {
                ...Comment,
                defaults: { ...Comment.defaults!, commentBox: true },
            },
        ]);
        await openAndLoad(wrapper);

        expect(query('.lg-comment-box .test-comments')!.textContent).toBe(
            'a (0)',
        );
        (query('.lg-comment-toggle') as HTMLButtonElement).click();
        await settle();
        expect(
            query('.lg-outer')!.classList.contains('lg-comment-active'),
        ).toBe(true);
        (query('.lg-comment-overlay') as HTMLElement).click();
        await settle();
        expect(
            query('.lg-outer')!.classList.contains('lg-comment-active'),
        ).toBe(false);
    });

    it('media position: reserves the toolbar, caption and thumbnail strip', async () => {
        // jsdom has no layout: give the bars real-looking heights.
        const heights = vi
            .spyOn(Element.prototype, 'clientHeight', 'get')
            .mockImplementation(function (this: Element) {
                if (this.classList.contains('lg-toolbar')) return 40;
                if (this.classList.contains('lg-thumb-outer')) return 100;
                // A caption only takes space once it has content.
                if (this.classList.contains('lg-sub-html')) {
                    return this.textContent?.trim() ? 30 : 0;
                }
                return 0;
            });
        try {
            const { wrapper } = mountHost([Thumbnail]);
            await openAndLoad(wrapper);
            const content = query('.lg-content') as HTMLElement;
            expect(content.style.top).toBe('40px');
            expect(content.style.bottom).toBe('130px');
        } finally {
            heights.mockRestore();
        }
    });

    it('mediumZoom: presets strip the chrome, margin overrides media position', async () => {
        const { wrapper } = mountHost([MediumZoom]);
        await openAndLoad(wrapper);

        const outer = query('.lg-outer')!;
        expect(outer.classList.contains('lg-medium-zoom')).toBe(true);
        // Presets below user settings: chrome off.
        expect(query('.lg-prev')).toBeNull();
        expect(query('.lg-counter')).toBeNull();
        expect(query('.lg-close')).toBeNull();
        // overrideMediaPosition drives the content offsets.
        const content = query('.lg-content') as HTMLElement;
        expect(content.style.top).toBe('40px');
        expect(content.style.bottom).toBe('40px');
    });

    it('relativeCaption: forces slide captions and marks the outer element', async () => {
        const { wrapper } = mountHost([RelativeCaption]);
        await openAndLoad(wrapper);

        expect(
            query('.lg-outer')!.classList.contains('lg-relative-caption'),
        ).toBe(true);
        // captionPosition preset 'slide': the caption lives in the slide.
        expect(query('.lg-item.lg-current .lg-sub-html')).not.toBeNull();
        expect(query('.lg-components .lg-sub-html')).toBeNull();
    });

    it('vimeoThumbnail: fetches oEmbed thumbs through transformItems', async () => {
        const fetchMock = vi.fn(() =>
            Promise.resolve({
                json: () =>
                    Promise.resolve({
                        thumbnail_url: 'https://i.vimeocdn.com/video/x.jpg',
                    }),
            }),
        );
        vi.stubGlobal('fetch', fetchMock);
        const items = [
            ...ITEMS,
            { src: 'https://vimeo.com/112836958', alt: 'vimeo' },
        ];
        const HostWithVimeo = defineComponent({
            components: { LightGallery },
            setup: () => ({ items, plugins: [VimeoThumbnail] }),
            template: `
                <LightGallery
                    :slides="items"
                    :zoom-from-origin="false"
                    :plugins="plugins"
                />
            `,
        });
        const wrapper = mount(HostWithVimeo, { attachTo: document.body });
        await settle();
        for (let i = 0; i < 6; i++) {
            await Promise.resolve();
        }
        await settle();

        const runtime = runtimeOf(wrapper);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(runtime.items.value[3]!.thumb).toBe(
            'https://i.vimeocdn.com/video/x.jpg',
        );
        expect(runtime.items.value[0]!.thumb).toBe('a-t.jpg');
        vi.unstubAllGlobals();
    });

    it('all 13 plugins compose without conflict and tear down clean', async () => {
        const CommentsHost = defineComponent({
            components: { LightGallery },
            setup: () => ({
                items: ITEMS,
                plugins: [
                    Thumbnail,
                    Zoom,
                    Video,
                    Autoplay,
                    Fullscreen,
                    {
                        ...Hash,
                        defaults: {
                            ...Hash.defaults!,
                            galleryId: 'all13',
                        },
                    },
                    Pager,
                    Share,
                    Rotate,
                    {
                        ...Comment,
                        defaults: {
                            ...Comment.defaults!,
                            commentBox: true,
                        },
                    },
                    MediumZoom,
                    RelativeCaption,
                    VimeoThumbnail,
                ],
            }),
            render() {
                return h(
                    LightGallery,
                    {
                        slides: this.items,
                        zoomFromOrigin: false,
                        plugins: this.plugins as never,
                    },
                    {
                        comments: ({ item }: { item?: LgGalleryItem }) =>
                            h('p', { class: 'test-comments' }, item?.alt),
                    },
                );
            },
        });
        const wrapper = mount(CommentsHost, { attachTo: document.body });
        await settle();
        (
            wrapper.findComponent(LightGallery).vm as unknown as {
                openGallery(i?: number): void;
            }
        ).openGallery(0);
        await settle();
        await advance(450);
        document
            .querySelector<HTMLImageElement>('img.lg-image[data-index="0"]')
            ?.dispatchEvent(new Event('load'));
        await settle();

        const outer = query('.lg-outer')!;
        expect(outer.classList.contains('lg-has-thumb')).toBe(true);
        expect(outer.classList.contains('lg-medium-zoom')).toBe(true);
        expect(outer.classList.contains('lg-relative-caption')).toBe(true);
        expect(query('.lg-thumb-outer')).not.toBeNull();
        expect(query('.lg-pager-outer')).not.toBeNull();
        expect(query('.lg-progress-bar')).not.toBeNull();
        expect(query('.lg-comment-box')).not.toBeNull();
        // Wrapper chain: zoom outermost, rotate inside.
        expect(
            query('.lg-item.lg-current .lg-zoom-pan .lg-img-rotate'),
        ).not.toBeNull();

        const runtime = runtimeOf(wrapper);
        wrapper.unmount();
        expect(query('.lg-container')).toBeNull();
        expect(runtime.gestureSeam.lockOwner).toBeNull();
        vi.runOnlyPendingTimers();
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('plugin label strings (core alias)', () => {
    it('resolves labels from core strings, legacy plugin strings winning', async () => {
        const StringsHost = defineComponent({
            components: { LightGallery },
            setup: () => ({
                items: ITEMS,
                plugins: [Autoplay, Share],
                strings: { toggleAutoplay: 'Diaporama', share: 'Partager' },
                autoplay: {
                    autoplayPluginStrings: {
                        toggleAutoplay: 'Legacy autoplay',
                    },
                },
            }),
            template: `
                <LightGallery
                    :slides="items"
                    :zoom-from-origin="false"
                    :plugins="plugins"
                    :strings="strings"
                    :autoplay="autoplay"
                />
            `,
        });
        const wrapper = mount(StringsHost, { attachTo: document.body });
        await openAndLoad(wrapper);
        // The deprecated per-plugin alias wins where explicitly set…
        expect(query('.lg-autoplay-button')?.getAttribute('aria-label')).toBe(
            'Legacy autoplay',
        );
        // …and the core strings drive every other plugin label.
        expect(query('.lg-share')?.getAttribute('aria-label')).toBe('Partager');
    });
});
