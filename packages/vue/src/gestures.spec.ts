import { enableAutoUnmount, mount } from '@vue/test-utils';
import { defineComponent, h, inject, nextTick, onUpdated, watch } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LightGallery from './LightGallery.vue';
import { LG_RUNTIME, type LgGalleryRuntime } from './runtime';
import { LG_STORE } from './store';
import type { LgGalleryItem } from './types';

const ITEMS: LgGalleryItem[] = [
    { src: 'a.jpg', alt: 'a' },
    { src: 'b.jpg', alt: 'b' },
    { src: 'c.jpg', alt: 'c' },
    { src: 'd.jpg', alt: 'd' },
    { src: 'e.jpg', alt: 'e' },
];

const SPEED = 400;
// A press flies the slides on a spring; this is past its rest.
const FLIGHT_SETTLE = 700;

function query(selector: string): HTMLElement | null {
    return document.querySelector(selector);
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

/**
 * jsdom has no PointerEvent constructor; a MouseEvent with the pointer
 * fields defined on it walks and quacks enough for the native listeners.
 */
function firePointer(
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    init: {
        x?: number;
        y?: number;
        pointerId?: number;
        pointerType?: string;
    },
): void {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: init.x ?? 0,
        clientY: init.y ?? 0,
    });
    Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 });
    Object.defineProperty(event, 'pointerType', {
        value: init.pointerType ?? 'touch',
    });
    target.dispatchEvent(event);
}

/**
 * Reactivity probe: injected into the gallery's
 * store — any reactive write during a pointer storm would bump one of
 * these counters (a state write triggers the watcher; a re-render of a
 * store-tracking component triggers onUpdated).
 */
const probeCounters = { updates: 0, stateWrites: 0 };
const StoreProbe = defineComponent({
    name: 'StoreProbe',
    setup() {
        const store = inject(LG_STORE)!;
        watch(store.state, () => {
            probeCounters.stateWrites++;
        });
        onUpdated(() => {
            probeCounters.updates++;
        });
        return () =>
            h(
                'span',
                { class: 'store-probe' },
                String(store.state.value.currentIndex),
            );
    },
});

const Host = defineComponent({
    components: { LightGallery, StoreProbe },
    props: {
        mode: { type: String, default: 'lg-slide' },
        mousewheel: { type: Boolean, default: true },
        direction: { type: String, default: undefined },
        closable: { type: Boolean, default: true },
        log: { type: Array, required: true },
    },
    setup: () => ({ items: ITEMS }),
    template: `
        <LightGallery
            :slides="items"
            :zoom-from-origin="false"
            :mode="mode"
            :mousewheel="mousewheel"
            :direction="direction"
            :closable="closable"
            @after-slide="log.push('afterSlide:' + $event.index + ':' + $event.fromTouch)"
        >
            <StoreProbe />
        </LightGallery>
    `,
});

async function openAndLoad(
    log: string[] = [],
    extraProps: Record<string, unknown> = {},
) {
    const wrapper = mount(Host, {
        props: { log, ...extraProps },
        attachTo: document.body,
    });
    wrapper.findComponent(LightGallery).vm.openGallery(0);
    await settle();
    await advance(450);
    document
        .querySelector<HTMLImageElement>('img.lg-image[data-index="0"]')
        ?.dispatchEvent(new Event('load'));
    await settle();
    return wrapper;
}

function runtimeOf(wrapper: ReturnType<typeof mount>): LgGalleryRuntime {
    return (
        wrapper.findComponent(StoreProbe).vm.$ as unknown as {
            provides: Record<symbol, unknown>;
        }
    ).provides[LG_RUNTIME as symbol] as LgGalleryRuntime;
}

enableAutoUnmount(afterEach);

beforeEach(() => {
    vi.useFakeTimers();
    probeCounters.updates = 0;
    probeCounters.stateWrites = 0;
});
afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    document.body.innerHTML = '';
});

describe('useGalleryGestures', () => {
    it('tap release spares a flight-owned slide, still cleans the rest', async () => {
        const wrapper = await openAndLoad();
        const cur = query('.lg-item.lg-current')!;
        const other =
            document.querySelectorAll<HTMLElement>('.lg-item')[1] ?? cur;
        // Simulate the backdrop-tap close interleave: the closing
        // transform is already painted (real events drain microtasks
        // between the outer closeOnTap listener and this window
        // release) when the tap's restore runs.
        cur.classList.add('lg-start-end-progress');
        cur.style.transform =
            'translate3d(-100px, -50px, 0) scale3d(0.2, 0.2, 1)';
        if (other !== cur) {
            other.style.transform = 'translate3d(50px, 0, 0)';
        }

        firePointer(cur, 'pointerdown', { x: 40, y: 200 });
        firePointer(window, 'pointerup', { x: 40, y: 200 });

        // The flight keeps its transform; stray drag leftovers clear.
        expect(cur.style.transform).toContain('scale3d(0.2');
        if (other !== cur) {
            expect(other.style.transform).toBe('');
        }
        cur.classList.remove('lg-start-end-progress');
        cur.style.transform = '';
        wrapper.unmount();
    });

    it('follows the finger with direct DOM writes — zero reactive writes — and commits past the threshold', async () => {
        const log: string[] = [];
        const wrapper = await openAndLoad(log);

        const item = query('.lg-item.lg-current')!;
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await settle();
        // Drag start assigned neighbor position classes (the one render).
        expect(query('.lg-item.lg-next-slide')).not.toBeNull();

        const updatesBefore = probeCounters.updates;
        const writesBefore = probeCounters.stateWrites;
        firePointer(window, 'pointermove', { x: 180, y: 100 });
        expect(item.style.transform).toBe('translate3d(-20px, 0px, 0px)');
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            true,
        );
        // Pointermove storm: transforms written directly to the DOM; no
        // ref/reactive writes, no component updates.
        for (let x = 179; x >= 120; x--) {
            firePointer(window, 'pointermove', { x, y: 100 });
        }
        expect(item.style.transform).toBe('translate3d(-80px, 0px, 0px)');
        await settle();
        expect(probeCounters.updates).toBe(updatesBefore);
        expect(probeCounters.stateWrites).toBe(writesBefore);

        firePointer(window, 'pointerup', { x: 120, y: 100 });
        await settle();
        // Inline transforms and drag classes handed back to Vue.
        expect(item.style.transform).toBe('');
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            false,
        );
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(SPEED + 100);
        expect(log).toContain('afterSlide:1:true');
        wrapper.unmount();
    });

    it('snaps the released slide home before transitions come back', async () => {
        // The inline transform has to go while transition-property is
        // still none. Handing back first animates the snap, and the
        // outgoing slide is seen drifting toward the centre while its
        // fade is still running.
        // A custom transition does not follow the finger: the forced lg-slide
        // geometry must be gone by the hand-back too, or the slides animate
        // between the two modes.
        const wrapper = await openAndLoad([], { mode: 'lg-custom' });
        const item = query('.lg-item.lg-current')!;
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await settle();
        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });

        const outer = query('.lg-outer')!;
        let transformAtHandback: string | undefined;
        let slideModeAtHandback: boolean | undefined;
        const realRemove = outer.classList.remove.bind(outer.classList);
        vi.spyOn(outer.classList, 'remove').mockImplementation(
            (...names: string[]) => {
                if (names.includes('lg-dragging')) {
                    transformAtHandback = item.style.transform;
                    slideModeAtHandback = outer.classList.contains('lg-slide');
                }
                realRemove(...names);
            },
        );

        vi.advanceTimersByTime(2000);
        await settle();
        expect(transformAtHandback).toBe('');
        expect(slideModeAtHandback).toBe(false);
        expect(item.style.transform).toBe('');
        wrapper.unmount();
    });

    it('snaps back below the swipe threshold', async () => {
        const wrapper = await openAndLoad();

        const item = query('.lg-item.lg-current')!;
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await settle();
        firePointer(window, 'pointermove', { x: 182, y: 100 });
        expect(item.style.transform).toBe('translate3d(-18px, 0px, 0px)');
        firePointer(window, 'pointerup', { x: 182, y: 100 });
        await settle();

        expect(item.style.transform).toBe('');
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('1');
        wrapper.unmount();
    });

    it('springs the slide change and restores the forced slide mode at settle', async () => {
        // A custom transition does not follow the finger: the commit must force
        // lg-slide for the flight and hand it back only when the spring
        // settles (not on a timer).
        const wrapper = await openAndLoad([], { mode: 'lg-custom' });

        const item = query('.lg-item.lg-current')!;
        // jsdom measures 0 — a real width routes the release through the
        // navigation spring instead of the degenerate fallback.
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await settle();
        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        await settle();

        // Navigation commits immediately...
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');
        expect(query('.lg-outer')!.classList.contains('lg-custom')).toBe(true);
        expect(query('.lg-outer')!.classList.contains('lg-slide')).toBe(true);
        // ...while the spring still owns the visuals: the outgoing slide
        // keeps its inline transform, transitions are opted out inline.
        expect(item.style.transform).not.toBe('');
        expect(item.style.transitionProperty).toBe('none');

        await advance(2000);
        // Settle hands everything back to Vue.
        expect(item.style.transform).toBe('');
        expect(item.style.transitionProperty).toBe('');
        expect(query('.lg-outer')!.classList.contains('lg-slide')).toBe(false);
        wrapper.unmount();
    });

    it('scrubs a crossfade mode under the finger and springs it home in its own geometry', async () => {
        // lg-fade follows the finger: opacity moves between the current
        // slide and the one the drag reveals, lg-slide is never forced,
        // and the release spring lands on the mode's own resting state.
        const wrapper = await openAndLoad([], { mode: 'lg-fade' });
        const item = query('.lg-item.lg-current')!;
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await settle();
        const next = query('.lg-item.lg-next-slide')!;
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        expect(item.style.opacity).toBe('0.8');
        expect(item.style.transform).toBe('translate3d(-3.5%, 0%, 0)');
        expect(next.style.opacity).toBe('0.2');
        expect(next.style.transform).toBe('translate3d(14%, 0%, 0)');
        expect(query('.lg-outer')!.classList.contains('lg-slide')).toBe(false);

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        await settle();
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');
        expect(query('.lg-outer')!.classList.contains('lg-slide')).toBe(false);
        expect(item.style.transitionProperty).toBe('none');

        await advance(2000);
        expect(item.style.opacity).toBe('');
        expect(next.style.opacity).toBe('');
        expect(item.style.transform).toBe('');
        expect(query('.lg-outer')!.classList.contains('lg-slide')).toBe(false);
        wrapper.unmount();
    });

    it('moves the parallax frame with the finger and its photo at half speed, home at rest', async () => {
        // lg-parallax: the slide frame is pinned to the finger and the
        // photo wrap inside counters half of it; the neighbour's photo
        // rests half a width toward the centre. At rest the wraps go
        // back to the stylesheet with the slides.
        const wrapper = await openAndLoad([], { mode: 'lg-parallax' });
        const item = query('.lg-item.lg-current')!;
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        const wrap = item.querySelector<HTMLElement>('.lg-img-wrap')!;
        expect(wrap).not.toBeNull();
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await settle();
        const next = query('.lg-item.lg-next-slide')!;
        const nextWrap = next.querySelector<HTMLElement>('.lg-img-wrap')!;
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        expect(item.style.transform).toBe('translate3d(-10%, 0%, 0)');
        expect(wrap.style.transform).toBe('translate3d(5%, 0%, 0)');
        expect(next.style.transform).toBe('translate3d(90%, 0%, 0)');
        expect(nextWrap.style.transform).toBe('translate3d(-45%, 0%, 0)');
        expect(query('.lg-outer')!.classList.contains('lg-slide')).toBe(false);

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        await settle();
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(2000);
        expect(item.style.transform).toBe('');
        expect(wrap.style.transform).toBe('');
        expect(next.style.transform).toBe('');
        expect(nextWrap.style.transform).toBe('');
        wrapper.unmount();
    });

    it('wipes the next photo in behind a lit cut in lg-wipe, the photo still, home at rest', async () => {
        // lg-wipe: the next card is a window pinned to the finger whose
        // photo wrap counters all of its travel; the cut's edge is lit
        // through --lg-shade. The current photo drifts and dims in
        // place, its wrap at the identity. At rest every inline style
        // is gone, wraps and edge with it.
        const wrapper = await openAndLoad([], { mode: 'lg-wipe' });
        const item = query('.lg-item.lg-current')!;
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        const wrap = item.querySelector<HTMLElement>('.lg-img-wrap')!;
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await settle();
        const next = query('.lg-item.lg-next-slide')!;
        const nextWrap = next.querySelector<HTMLElement>('.lg-img-wrap')!;
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        expect(item.style.transform).toBe('translate3d(-1.5%, 0%, 0)');
        expect(item.style.opacity).toBe('0.96');
        expect(wrap.style.transform).toBe('translate3d(0%, 0%, 0)');
        expect(item.style.getPropertyValue('--lg-shade')).toBe('0');
        expect(next.style.transform).toBe('translate3d(90%, 0%, 0)');
        expect(nextWrap.style.transform).toBe('translate3d(-90%, 0%, 0)');
        expect(next.style.getPropertyValue('--lg-shade')).toBe('1');
        expect(query('.lg-outer')!.classList.contains('lg-slide')).toBe(false);

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        await settle();
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(2000);
        expect(item.style.transform).toBe('');
        expect(wrap.style.transform).toBe('');
        expect(next.style.transform).toBe('');
        expect(nextWrap.style.transform).toBe('');
        expect(next.style.getPropertyValue('--lg-shade')).toBe('');
        wrapper.unmount();
    });

    it('slides the next card over the current one in lg-stack, shade and all, home at rest', async () => {
        // lg-stack: the next card is pinned to the finger and casts the
        // edge shade (the --lg-shade property the stylesheet draws from);
        // the current card drifts, shrinks and dims toward its covered
        // rest. At rest every inline style is gone, the shade with it.
        const wrapper = await openAndLoad([], { mode: 'lg-stack' });
        const item = query('.lg-item.lg-current')!;
        Object.defineProperty(item, 'offsetWidth', {
            value: 400,
            configurable: true,
        });
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await settle();
        const next = query('.lg-item.lg-next-slide')!;
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        expect(item.style.transform).toBe(
            'scale3d(0.994, 0.994, 1) translate3d(-2.2%, 0%, 0)',
        );
        expect(item.style.opacity).toBe('0.95');
        expect(item.style.getPropertyValue('--lg-shade')).toBe('0');
        expect(next.style.transform).toBe(
            'scale3d(1, 1, 1) translate3d(90%, 0%, 0)',
        );
        expect(next.style.getPropertyValue('--lg-shade')).toBe('0.3');
        expect(query('.lg-outer')!.classList.contains('lg-slide')).toBe(false);

        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointerup', { x: 120, y: 100 });
        await settle();
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(2000);
        expect(item.style.transform).toBe('');
        expect(item.style.getPropertyValue('--lg-shade')).toBe('');
        expect(next.style.transform).toBe('');
        expect(next.style.getPropertyValue('--lg-shade')).toBe('');
        wrapper.unmount();
    });

    it('stands down for a second pointer (pinch seam) or a claimed lock', async () => {
        const wrapper = await openAndLoad();
        const runtime = runtimeOf(wrapper);

        const item = query('.lg-item.lg-current')!;
        firePointer(item, 'pointerdown', { x: 200, y: 100, pointerId: 1 });
        firePointer(item, 'pointerdown', { x: 300, y: 100, pointerId: 2 });
        expect(runtime.gestureSeam.pointers.length).toBe(2);
        firePointer(window, 'pointermove', { x: 100, y: 100, pointerId: 1 });
        expect(item.style.transform).toBe('');
        // Browser release order for a pinch: second finger, then the
        // session pointer (sibling-parity behavior).
        firePointer(window, 'pointerup', { x: 300, y: 100, pointerId: 2 });
        firePointer(window, 'pointerup', { x: 100, y: 100, pointerId: 1 });
        await settle();
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('1');
        expect(runtime.gestureSeam.pointers.length).toBe(0);

        // A claimed lock (zoom pinch) blocks new sessions.
        runtime.gestureSeam.claim('pinch');
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 100, y: 100 });
        expect(item.style.transform).toBe('');
        runtime.gestureSeam.claim(null);
        wrapper.unmount();
    });

    it('fades the backdrop on vertical drag and closes past the threshold', async () => {
        const wrapper = await openAndLoad();

        const item = query('.lg-item.lg-current')!;
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await settle();
        firePointer(window, 'pointermove', { x: 200, y: 120 });
        firePointer(window, 'pointermove', { x: 200, y: 460 });
        const backdrop = query('.lg-backdrop')!;
        expect(backdrop.style.opacity).not.toBe('');
        expect(Number(backdrop.style.opacity)).toBeLessThan(1);
        expect(item.style.transform).toContain('scale3d');
        expect(query('.lg-outer')!.classList.contains('lg-hide-items')).toBe(
            true,
        );

        firePointer(window, 'pointerup', { x: 200, y: 460 });
        await settle();
        // The release flings the slide home on springs: the backdrop
        // follows the flight instead of snapping, then everything is
        // returned once the springs rest and the close finishes.
        expect(Number(backdrop.style.opacity)).toBeLessThan(1);
        expect(item.style.transform).toContain('scale3d');
        vi.advanceTimersByTime(2000);
        await settle();
        expect(backdrop.style.opacity).toBe('');
        expect(query('.lg-container.lg-show')).toBeNull();
        wrapper.unmount();
    });

    it('restores a sub-threshold vertical drag without closing', async () => {
        const wrapper = await openAndLoad();

        const item = query('.lg-item.lg-current')!;
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await settle();
        firePointer(window, 'pointermove', { x: 200, y: 120 });
        firePointer(window, 'pointermove', { x: 200, y: 160 });
        firePointer(window, 'pointerup', { x: 200, y: 160 });
        // The release spring glides everything home, then restores.
        vi.advanceTimersByTime(2000);
        await settle();

        expect(query('.lg-container')).not.toBeNull();
        expect(query('.lg-backdrop')!.style.opacity).toBe('');
        expect(item.style.transform).toBe('');
        wrapper.unmount();
    });

    it('does not move a vertical drag when the gallery cannot close', async () => {
        // closable:false (the inline setup) forces swipeToClose off, so
        // the drag applies nothing; springing on release would jump the
        // slide to the drag offset and animate it back.
        const wrapper = await openAndLoad([], { closable: false });

        const item = query('.lg-item.lg-current')!;
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await settle();
        firePointer(window, 'pointermove', { x: 200, y: 180 });
        firePointer(window, 'pointermove', { x: 200, y: 260 });
        expect(item.style.transform).toBe('');
        firePointer(window, 'pointerup', { x: 200, y: 260 });
        vi.advanceTimersByTime(2000);
        await settle();

        expect(item.style.transform).toBe('');
        expect(query('.lg-backdrop')!.style.opacity).toBe('');
        wrapper.unmount();
    });

    it('navigates on mousewheel (throttled) and arrow keys', async () => {
        const wrapper = await openAndLoad();
        const outer = query('.lg-outer')!;

        outer.dispatchEvent(
            new WheelEvent('wheel', { deltaY: 100, cancelable: true }),
        );
        // The index commits at the flight's midpoint, a few frames in.
        await advance(150);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');
        // Within the 1000ms throttle window: ignored.
        outer.dispatchEvent(
            new WheelEvent('wheel', { deltaY: 100, cancelable: true }),
        );
        // The index commits at the flight's midpoint, a few frames in.
        await advance(150);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');

        await advance(1100);
        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowLeft' }),
        );
        // The index commits at the flight's midpoint, a few frames in.
        await advance(150);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('1');
        wrapper.unmount();
    });

    it('mirrors the physical arrows and stamps dir in rtl', async () => {
        const wrapper = await openAndLoad([], { direction: 'rtl' });
        expect(query('.lg-container')!.getAttribute('dir')).toBe('rtl');
        // ArrowLeft advances in RTL (the strip flows right-to-left).
        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowLeft' }),
        );
        // The index commits at the flight's midpoint, a few frames in.
        await advance(150);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('2');
        await advance(FLIGHT_SETTLE);
        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowRight' }),
        );
        // The index commits at the flight's midpoint, a few frames in.
        await advance(150);
        expect(query('.lg-counter-current')!.textContent!.trim()).toBe('1');
        wrapper.unmount();
    });

    it('unmount mid-drag removes the window listeners', async () => {
        const wrapper = await openAndLoad();

        const item = query('.lg-item.lg-current')!;
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await settle();
        firePointer(window, 'pointermove', { x: 150, y: 100 });
        expect(item.style.transform).not.toBe('');

        const removeSpy = vi.spyOn(window, 'removeEventListener');
        wrapper.unmount();
        const removed = removeSpy.mock.calls.map((call) => call[0]);
        expect(removed).toContain('pointermove');
        expect(removed).toContain('pointerup');
        expect(removed).toContain('pointercancel');
        removeSpy.mockRestore();
        // A stray move after unmount must be a no-op, not an error.
        firePointer(window, 'pointermove', { x: 100, y: 100 });
        expect(query('.lg-container')).toBeNull();
    });
});

describe('catch mid-flight', () => {
    // A press flies the slides on the position engine; the finger can
    // land on the flight and drag it on or back from where it is.
    const widen = (): void => {
        document.querySelectorAll<HTMLElement>('.lg-item').forEach((item) => {
            Object.defineProperty(item, 'offsetWidth', {
                value: 400,
                configurable: true,
            });
        });
    };
    const counter = (): string =>
        query('.lg-counter-current')!.textContent!.trim();
    const untilCounter = async (text: string): Promise<void> => {
        for (let t = 0; t < 1200 && counter() !== text; t += 16) {
            await advance(16);
        }
    };

    it('takes a flight over where it is, without a jump, and lets it go home', async () => {
        const log: string[] = [];
        const wrapper = await openAndLoad(log);
        widen();
        wrapper.findComponent(LightGallery).vm.nextSlide();
        await nextTick();
        await advance(100);
        expect(counter()).toBe('1');
        const item = query('.lg-item.lg-current')!;
        const frame = item.style.transform;
        expect(frame).not.toBe('');

        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        await advance(48);
        expect(item.style.transform).toBe(frame);
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            true,
        );

        firePointer(window, 'pointermove', { x: 260, y: 100 });
        expect(item.style.transform).not.toBe(frame);
        firePointer(window, 'pointerup', { x: 260, y: 100 });
        await advance(2000);
        await settle();
        expect(counter()).toBe('1');
        expect(item.classList.contains('lg-current')).toBe(true);
        expect(item.style.transform).toBe('');
        expect(query('.lg-outer')!.classList.contains('lg-dragging')).toBe(
            false,
        );
        expect(log).toEqual([]);
        wrapper.unmount();
    });

    it('dragged back across the midpoint after the commit, navigates back', async () => {
        const log: string[] = [];
        const wrapper = await openAndLoad(log);
        widen();
        const item = query('.lg-item.lg-current')!;
        wrapper.findComponent(LightGallery).vm.nextSlide();
        await nextTick();
        await untilCounter('2');
        expect(counter()).toBe('2');

        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 500, y: 100 });
        await settle();
        // Back across the midpoint: the index commits back at once.
        expect(counter()).toBe('1');
        expect(log).toEqual([]);

        firePointer(window, 'pointerup', { x: 500, y: 100 });
        await advance(2000);
        await settle();
        expect(counter()).toBe('1');
        expect(item.classList.contains('lg-current')).toBe(true);
        expect(item.style.transform).toBe('');
        expect(log).toEqual(['afterSlide:0:false']);
        wrapper.unmount();
    });

    it('catches on the stage between the slides while a flight runs', async () => {
        const wrapper = await openAndLoad();
        widen();
        const outgoing = query('.lg-item.lg-current')!;
        wrapper.findComponent(LightGallery).vm.nextSlide();
        await nextTick();
        await advance(100);
        // The gutter between two moving slides is under the finger: the
        // pointer lands on the stage itself, and still catches the flight.
        const stage = query('.lg-inner')!;
        firePointer(stage, 'pointerdown', { x: 200, y: 100 });
        await advance(48);
        const frame = outgoing.style.transform;
        expect(frame).not.toBe('');
        firePointer(window, 'pointermove', { x: 200, y: 100 });
        expect(outgoing.style.transform).toBe(frame);
        firePointer(window, 'pointermove', { x: 240, y: 100 });
        expect(outgoing.style.transform).not.toBe(frame);
        firePointer(window, 'pointerup', { x: 240, y: 100 });
        await advance(2000);
        await settle();
        expect(outgoing.style.transform).toBe('');
        wrapper.unmount();
    });

    it('thrown on, goes beyond the slide it was heading for', async () => {
        const log: string[] = [];
        const wrapper = await openAndLoad(log);
        widen();
        const item = query('.lg-item.lg-current')!;
        wrapper.findComponent(LightGallery).vm.nextSlide();
        await nextTick();
        await advance(100);
        // A swipe of the finger's own during the flight counts one more
        // slide from the one the flight was heading for: the flight lands
        // there and a new one leaves for the slide beyond.
        firePointer(item, 'pointerdown', { x: 200, y: 100 });
        firePointer(window, 'pointermove', { x: 120, y: 100 });
        firePointer(window, 'pointermove', { x: 40, y: 100 });
        firePointer(window, 'pointerup', { x: 40, y: 100 });
        await advance(2500);
        await settle();
        expect(counter()).toBe('3');
        expect(query('.lg-item.lg-current')!.style.transform).toBe('');
        expect(log).toEqual(['afterSlide:1:false', 'afterSlide:2:false']);
        wrapper.unmount();
    });

    it('scrubs the caption bar with the travel', async () => {
        const wrapper = await openAndLoad();
        widen();
        const caption = query('.lg-components .lg-sub-html')!;
        wrapper.findComponent(LightGallery).vm.nextSlide();
        await nextTick();
        await advance(100);
        // Before the midpoint: the caption fades, no rise.
        expect(counter()).toBe('1');
        const fading = parseFloat(caption.style.opacity);
        expect(fading).toBeGreaterThan(0);
        expect(fading).toBeLessThan(1);
        expect(caption.style.transform).toBe('');

        await untilCounter('2');
        // After it: the arriving caption rises in.
        expect(parseFloat(caption.style.opacity)).toBeLessThan(1);
        expect(caption.style.transform).toMatch(
            /translate3d\(0, [\d.]+px, 0\)/,
        );

        await advance(2000);
        await settle();
        expect(caption.style.opacity).toBe('');
        expect(caption.style.transform).toBe('');
        wrapper.unmount();
    });
});

describe('catching a release spring', () => {
    const widen = (): void => {
        document.querySelectorAll<HTMLElement>('.lg-item').forEach((item) => {
            Object.defineProperty(item, 'offsetWidth', {
                value: 400,
                configurable: true,
            });
        });
    };
    const counter = (): string =>
        query('.lg-counter-current')!.textContent!.trim();

    it('swiped on, a caught spring goes to the slide beyond', async () => {
        const log: string[] = [];
        const wrapper = await openAndLoad(log);
        widen();
        const outgoing = query('.lg-item.lg-current')!;
        firePointer(outgoing, 'pointerdown', { x: 300, y: 100 });
        firePointer(window, 'pointermove', { x: 240, y: 100 });
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        firePointer(window, 'pointerup', { x: 160, y: 100 });
        await settle();
        expect(counter()).toBe('2');
        // Past the midpoint: the arriving slide is the one on screen.
        await advance(200);
        const arriving = query('.lg-item.lg-current')!;
        // A second swipe, caught and carried on: a drag past the
        // threshold in the same direction.
        firePointer(arriving, 'pointerdown', { x: 300, y: 100 });
        await advance(16);
        firePointer(window, 'pointermove', { x: 240, y: 100 });
        await advance(16);
        firePointer(window, 'pointermove', { x: 180, y: 100 });
        firePointer(window, 'pointerup', { x: 180, y: 100 });
        await advance(2500);
        await settle();
        // Not the wall at the end of the pair: the slide beyond.
        expect(counter()).toBe('3');
        expect(query('.lg-item.lg-current')!.style.transform).toBe('');
        expect(log[log.length - 1]).toBe('afterSlide:2:false');
        wrapper.unmount();
    });

    it('swiped back twice, a flight sent back goes behind the slide it left', async () => {
        const log: string[] = [];
        const wrapper = await openAndLoad(log);
        widen();
        const swipe = async (from: number, to: number) => {
            firePointer(query('.lg-item.lg-current')!, 'pointerdown', {
                x: from,
                y: 100,
            });
            await advance(16);
            firePointer(window, 'pointermove', { x: (from + to) / 2, y: 100 });
            await advance(16);
            firePointer(window, 'pointermove', { x: to, y: 100 });
            firePointer(window, 'pointerup', { x: to, y: 100 });
        };
        await swipe(300, 160);
        await settle();
        expect(counter()).toBe('2');
        await advance(200);
        // A second swipe on: the flight goes beyond, to slide 3.
        await swipe(300, 180);
        await advance(200);
        await settle();
        expect(counter()).toBe('3');
        // A swipe back, caught with slide 3 on screen: the flight turns
        // around toward slide 2.
        await swipe(100, 220);
        await advance(150);
        await settle();
        expect(counter()).toBe('2');
        // Another swipe back while it flies back: not the wall at slide 2
        // but the slide behind it.
        await swipe(100, 220);
        await advance(2500);
        await settle();
        expect(counter()).toBe('1');
        expect(query('.lg-item.lg-current')!.style.transform).toBe('');
        expect(log[log.length - 1]).toBe('afterSlide:0:false');
        wrapper.unmount();
    });

    it('takes the spring over where it is and a throw back lands on the slide the swipe left', async () => {
        const log: string[] = [];
        const wrapper = await openAndLoad(log);
        widen();
        const outgoing = query('.lg-item.lg-current')!;
        firePointer(outgoing, 'pointerdown', { x: 300, y: 100 });
        firePointer(window, 'pointermove', { x: 240, y: 100 });
        firePointer(window, 'pointermove', { x: 160, y: 100 });
        firePointer(window, 'pointerup', { x: 160, y: 100 });
        await settle();
        expect(counter()).toBe('2');
        await advance(40);
        const frame = outgoing.style.transform;
        expect(frame).not.toBe('');

        firePointer(outgoing, 'pointerdown', { x: 200, y: 100 });
        await advance(48);
        expect(outgoing.style.transform).toBe(frame);
        firePointer(window, 'pointermove', { x: 360, y: 100 });
        firePointer(window, 'pointermove', { x: 520, y: 100 });
        firePointer(window, 'pointerup', { x: 520, y: 100 });
        await advance(2000);
        await settle();
        expect(counter()).toBe('1');
        expect(outgoing.classList.contains('lg-current')).toBe(true);
        expect(outgoing.style.transform).toBe('');
        expect(log[log.length - 1]).toBe('afterSlide:0:false');
        wrapper.unmount();
    });
});
