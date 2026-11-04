<script setup lang="ts">
/**
 * One `.lg-item`. Content mounts lazily (2.x parity): the current slide
 * loads immediately; neighbors within `preload` load once the current
 * slide's media completes; once loaded, a slide keeps its content for as
 * long as it stays in the DOM window. The vanilla CSS shows the loading
 * spinner until `lg-complete` lands.
 */
import {
    computed,
    h,
    inject,
    onMounted,
    onUnmounted,
    ref,
    watch,
    type VNodeChild,
} from 'vue';
import {
    SPINNER_DELAY_MS,
    awaitDecode,
    getArrival,
    getPreloadIndexes,
    getSlideType,
    type ImageSize,
    type FractionRect,
} from '@lightgallery/headless';

import { LgCaptionContent } from './caption-content';
import LgIframeSlide from './LgIframeSlide.vue';
import LgImageSlide, { type SlidePlaceholder } from './LgImageSlide.vue';
import { LG_RUNTIME } from './runtime';
import { LG_STORE } from './store';
import type { LgGalleryItem } from './types';

/** Zoom-from-origin animation state (React `OriginAnimation` twin). */
export interface OriginAnimation {
    index: number;
    transform: string;
    /**
     * Fitted image box the flight lands on (capped at the natural size).
     * Absent for a centre close, which has no thumbnail to size against.
     */
    imageSize?: ImageSize;
    stage: 'init' | 'armed' | 'run';
    closing?: boolean;
    /**
     * Closing with no thumbnail to return to (hidden or collapsed trigger,
     * no lgSize): shrink about the stage centre and fade instead.
     */
    toCenter?: boolean;
    /**
     * A swipe-to-close release flies the slide on springs (the gesture
     * composable writes its frames inline): the slide renders no
     * transform of its own and no transition.
     */
    fling?: boolean;
    /**
     * The flight runs on springs written by the gesture composable (the
     * open, the button close, a fling): the slide renders no transform of
     * its own and no transition, and carries the shadow the frames write.
     */
    spring?: boolean;
    /**
     * A plugin's flight (`layout.overrideOriginFlight`, origin crop):
     * transforms for a `slidesWrapper`'s stage boxes, the part of the
     * image the dummy covers, and the dummy's source when the gallery
     * has none.
     */
    boxes?: { outer: string; inner: string };
    region?: FractionRect;
    dummySrc?: string;
}

const props = withDefaults(
    defineProps<{
        index: number;
        item?: LgGalleryItem;
        /** Which slide carries `lg-current` (transition timeline). */
        isShown?: boolean;
        /** `lg-prev-slide` / `lg-next-slide` assignment. */
        position?: 'prev' | 'next';
        /** Slide carrying `lg-slide-progress` (outgoing slide). */
        inProgress?: boolean;
        originAnim?: OriginAnimation | null;
    }>(),
    {
        item: undefined,
        isShown: false,
        position: undefined,
        inProgress: false,
        originAnim: null,
    },
);

const store = inject(LG_STORE)!;
const runtime = inject(LG_RUNTIME)!;

const error = ref(false);
const sticky = ref(false);
let appended = false;

const isCurrent = computed(() => store.currentIndex.value === props.index);
const completed = computed(
    () => store.loadedSlides.value.has(props.index) || error.value,
);
const inPreloadRange = computed(
    () =>
        getPreloadIndexes(
            store.currentIndex.value,
            runtime.settings.value.preload,
            store.slidesCount.value,
        ).indexOf(props.index) !== -1,
);
const shouldLoad = computed(() => {
    // Sticky content survives `isOpen` flipping false at close-START:
    // the close flight animates this slide back to the thumbnail, and an
    // open-gated unmount would fly an EMPTY item (invisible close).
    // Teardown belongs to the item's own unmount once the close settles
    // (the phase-gated v-for) — the moment 2.x empties `$inner`.
    if (sticky.value) {
        return true;
    }
    if (!store.isOpen.value) {
        return false;
    }
    const currentLoaded = store.loadedSlides.value.has(
        store.currentIndex.value,
    );
    return isCurrent.value || (currentLoaded && inPreloadRange.value);
});
// React counterpart: Slide's sticky shouldLoad ref — once content mounts
// it stays for as long as the slide is in the DOM window; and the
// afterAppendSlide mount event (2.x, fired once).
watch(
    shouldLoad,
    (load) => {
        if (!load) {
            return;
        }
        sticky.value = true;
        if (!appended) {
            appended = true;
            runtime.emit('afterAppendSlide', { index: props.index });
            if (runtime.settings.value.captionPosition === 'slide') {
                runtime.emit('afterAppendSubHtml', { index: props.index });
            }
        }
    },
    { immediate: true },
);

const slideType = computed(() =>
    props.item ? getSlideType(props.item) : 'image',
);

// Sharpen on load (vanilla `getPlaceholderContent` / `startLoadClock` /
// `arrive`): a loading image slide shows its thumbnail, blurred, in the
// photo's box; the spinner waits; a photo that took longer than a frame
// fades in over the placeholder, which leaves after the fade.
const placeholder = ref<SlidePlaceholder | null>(null);
const loading = ref(false);
const arriving = ref(false);
const rootEl = ref<HTMLElement | null>(null);
let appendedAt = 0;
let placeholderArmed = false;
let spinnerTimer: ReturnType<typeof setTimeout> | null = null;
let arriveTimer: ReturnType<typeof setTimeout> | null = null;
// Armed with the content, after the render and before the paint, so the
// placeholder is in the slide's first painted frame. A slide opened with
// an origin flight flies its dummy instead; without a thumbnail or a
// size there is nothing to show (a square thumb stretched into a 3:2 box
// would pop).
function armPlaceholder(): void {
    if (!shouldLoad.value || placeholderArmed) {
        return;
    }
    placeholderArmed = true;
    appendedAt = Date.now();
    if (
        props.originAnim ||
        completed.value ||
        slideType.value !== 'image' ||
        !props.item
    ) {
        return;
    }
    const src = runtime.getDummySrc(props.index);
    // A slide that mounts with the outer hands it over: the outer's
    // template ref is set after its children have mounted.
    const box = src
        ? runtime.getPlaceholderBox(
              props.index,
              rootEl.value?.closest<HTMLElement>('.lg-outer'),
          )
        : null;
    if (src && box) {
        placeholder.value = { src, box };
    }
}
onMounted(armPlaceholder);
watch(shouldLoad, armPlaceholder, { flush: 'post' });
// The spinner shows only once a load has taken a while.
watch(
    [shouldLoad, completed],
    ([load, isComplete]) => {
        if (spinnerTimer !== null) {
            clearTimeout(spinnerTimer);
            spinnerTimer = null;
        }
        if (!load || isComplete) {
            loading.value = false;
            return;
        }
        spinnerTimer = setTimeout(() => {
            spinnerTimer = null;
            loading.value = true;
        }, SPINNER_DELAY_MS);
    },
    { immediate: true },
);
// The box follows the stage, like the dummy image.
function onStageResize(): void {
    const box = runtime.getPlaceholderBox(props.index);
    if (box && placeholder.value) {
        placeholder.value = { ...placeholder.value, box };
    }
}
let resizeBound = false;
function bindStageResize(bind: boolean): void {
    if (bind === resizeBound) {
        return;
    }
    resizeBound = bind;
    if (bind) {
        window.addEventListener('resize', onStageResize);
    } else {
        window.removeEventListener('resize', onStageResize);
    }
}
watch(
    () => placeholder.value !== null,
    (has) => bindStageResize(has),
    { immediate: true },
);
// The photo has landed: a cached one (within a frame of the append) shows
// at once; a slow one fades in on the snap spring and the placeholder
// leaves once the fade is over.
function arrive(): void {
    if (!placeholder.value) {
        return;
    }
    const arrival = getArrival(
        appendedAt,
        Date.now(),
        runtime.settings.value.motion,
    );
    if (!arrival.fade) {
        placeholder.value = null;
        return;
    }
    arriving.value = true;
    if (arriveTimer !== null) {
        clearTimeout(arriveTimer);
    }
    arriveTimer = setTimeout(() => {
        arriveTimer = null;
        placeholder.value = null;
        arriving.value = false;
    }, arrival.durationMs + 50);
}

// 2.x first-slide dummy (`getDummyImageContent`): while the
// zoom-from-origin flight runs, the trigger's already-decoded thumbnail
// flies enlarged in place of the still-loading image; the real image
// mounts only once the flight lands and the dummy drops shortly after
// the load settles (`loadContentOnFirstSlideLoad`). The arming watch is
// pre-flush so the dummy is in the flight's first painted frame.
const dummySrc = ref<string | null>(null);
const dummySize = ref<ImageSize | null>(null);
const dummyOffset = ref<{ x: number; y: number } | null>(null);
let dummyDone = false;
let dummyDropTimer: ReturnType<typeof setTimeout> | null = null;
watch(
    () => props.originAnim,
    (anim) => {
        if (
            dummyDone ||
            dummySrc.value ||
            !anim ||
            anim.closing ||
            completed.value ||
            slideType.value !== 'image'
        ) {
            return;
        }
        const src = anim.dummySrc ?? runtime.getDummySrc(props.index);
        if (src) {
            dummySrc.value = src;
            // The flight's dummy is the thumbnail on screen (2.x): the
            // placeholder underneath would be the same pixels twice.
            placeholder.value = null;
            // A plugin's flight may cover only a region of the image with
            // the dummy (origin crop's pre-cropped thumbnail files).
            const { imageSize, region } = anim;
            if (imageSize && region) {
                dummySize.value = {
                    width: imageSize.width * region.width,
                    height: imageSize.height * region.height,
                };
                dummyOffset.value = {
                    x: imageSize.width * (region.x + region.width / 2 - 0.5),
                    y: imageSize.height * (region.y + region.height / 2 - 0.5),
                };
            } else {
                dummySize.value = imageSize ?? null;
                dummyOffset.value = null;
            }
            runtime.firstSlideLoading.value = true;
        } else {
            dummyDone = true;
        }
    },
    { flush: 'pre' },
);
watch([dummySrc, completed], ([src, isComplete]) => {
    if (!src || !isComplete) {
        return;
    }
    dummyDropTimer = setTimeout(() => {
        dummyDone = true;
        dummySrc.value = null;
        runtime.firstSlideLoading.value = false;
    }, 300);
});
let unmounted = false;
onUnmounted(() => {
    unmounted = true;
    if (dummyDropTimer !== null) {
        clearTimeout(dummyDropTimer);
    }
    if (spinnerTimer !== null) {
        clearTimeout(spinnerTimer);
    }
    if (arriveTimer !== null) {
        clearTimeout(arriveTimer);
    }
    bindStageResize(false);
    if (dummySrc.value) {
        runtime.firstSlideLoading.value = false;
    }
});
// v2 mounts the real image only once the flight lands
// (startAnimationDuration + 100): its fetch and decode must never jank
// the flight's frames.
const deferSrc = computed(
    () => !!dummySrc.value && !!props.originAnim && !props.originAnim.closing,
);

/**
 * Slide content resolved through the plugin runtime: the first
 * plugin slide renderer that owns the item wins (video); otherwise the
 * built-in image or iframe renderer; then every plugin `slideWrapper`
 * wraps the result, first plugin outermost (2.x DOM order) — the direct
 * Vue expression of the React runtime's reduceRight.
 */
const SlideContent = (): VNodeChild => {
    const item = props.item;
    if (!item) {
        return null;
    }
    let content: VNodeChild = null;
    const registered = runtime.plugins.value;
    const renderer = registered.find((plugin) =>
        plugin.slideRenderer?.canRender(item),
    )?.slideRenderer;
    if (renderer) {
        content = h(renderer.component, {
            item,
            index: props.index,
        });
    } else if (slideType.value === 'image') {
        content = h(LgImageSlide, {
            item,
            index: props.index,
            dummySrc: dummySrc.value,
            dummySize: dummySize.value,
            dummyOffset: dummyOffset.value,
            deferSrc: deferSrc.value,
            placeholder: dummySrc.value ? null : placeholder.value,
            onMediaLoad: onLoad,
            onMediaError: onError,
        });
    } else if (slideType.value === 'iframe') {
        content = h(LgIframeSlide, {
            item,
            index: props.index,
            onMediaLoad: () => onLoad(),
        });
    }
    // Video items render nothing without the video plugin.
    return registered.reduceRight((acc, plugin) => {
        const Wrapper = plugin.slots?.slideWrapper;
        return Wrapper
            ? h(
                  Wrapper,
                  {
                      item,
                      index: props.index,
                      isCurrent: isCurrent.value,
                  },
                  { default: () => acc },
              )
            : acc;
    }, content);
};
const renderContent = computed(
    () => shouldLoad.value && !!props.item && !error.value,
);
const captionInSlide = computed(
    () =>
        runtime.settings.value.captionPosition === 'slide' &&
        shouldLoad.value &&
        !!props.item,
);

function onLoad(event?: Event): void {
    if (store.loadedSlides.value.has(props.index)) {
        return;
    }
    // A load from an <img> the template has already dropped must not
    // complete the slide: the listener stays on the detached element,
    // and the first slide's real image is dropped for the dummy the
    // moment the origin flight arms — a cached load would otherwise
    // drop the dummy and mount the real image mid-flight.
    const source = event?.currentTarget ?? event?.target;
    if (source instanceof Element && !source.isConnected) {
        return;
    }
    const isFirstSlide = !store.galleryOn.value;
    const complete = (): void => {
        arrive();
        store.dispatch({ type: 'SLIDE_LOADED', index: props.index });
        runtime.emit('slideItemLoad', {
            index: props.index,
            delay: loadDelay(isFirstSlide),
            isFirstSlide,
        });
        if (isCurrent.value) {
            // The photo has its size now: where it rests.
            runtime.gestureSeam.recordRest?.();
        }
    };
    // Decode gate: `lg-complete` flips only once the browser can paint
    // the FULL image — a loaded-but-undecoded flip paints partially on
    // slow devices. Synchronous when `decode()` is unavailable (the
    // load event already fired); the timeout fallback keeps a stalling
    // decode from stranding the spinner.
    const target = event?.currentTarget ?? event?.target;
    if (
        target instanceof HTMLImageElement &&
        typeof target.decode === 'function'
    ) {
        void awaitDecode(target).then(() => {
            if (!unmounted) {
                complete();
            }
        });
        return;
    }
    complete();
}

function loadDelay(isFirstSlide: boolean): number {
    const settings = runtime.settings.value;
    return isFirstSlide
        ? (settings.zoomFromOrigin
              ? settings.startAnimationDuration
              : settings.backdropDuration) + 10
        : 0;
}

function onError(): void {
    if (store.loadedSlides.value.has(props.index)) {
        return;
    }
    error.value = true;
    placeholder.value = null;
    arriving.value = false;
    const isFirstSlide = !store.galleryOn.value;
    store.dispatch({ type: 'SLIDE_ERROR', index: props.index });
    // A failed load settles the slide too (2.x fires slideItemLoad on
    // error): the error message is on screen, neighbours may preload and
    // the slideshow moves on instead of waiting forever.
    runtime.emit('slideItemLoad', {
        index: props.index,
        delay: loadDelay(isFirstSlide),
        isFirstSlide,
    });
}

const classes = computed(() => ({
    'lg-item': true,
    'lg-current': props.isShown,
    'lg-prev-slide': props.position === 'prev',
    'lg-next-slide': props.position === 'next',
    'lg-slide-progress': props.inProgress,
    'lg-loaded': shouldLoad.value,
    'lg-complete': completed.value,
    'lg-complete_': completed.value,
    'lg-first-slide': !!dummySrc.value,
    'lg-has-placeholder': !!placeholder.value && !dummySrc.value,
    'lg-arrive': arriving.value,
    'lg-loading': loading.value,
    'lg-start-progress':
        !!props.originAnim &&
        props.originAnim.stage !== 'init' &&
        !props.originAnim.closing &&
        !props.originAnim.spring,
    'lg-start-end-progress':
        !!props.originAnim && props.originAnim.stage !== 'init',
}));

const shadowStyle = computed(() => {
    const box = props.originAnim?.imageSize;
    return box
        ? {
              width: `${box.width}px`,
              height: `${box.height}px`,
              marginLeft: `-${box.width / 2}px`,
              marginTop: `-${box.height / 2}px`,
          }
        : undefined;
});

const style = computed(() => {
    const anim = props.originAnim;
    if (!anim) {
        return undefined;
    }
    if (anim.stage === 'init') {
        return {
            transform: anim.transform,
            // The origin transform must LAND, never animate: measuring
            // (computeOrigin) forces a recalc that baselines the item at
            // identity, and the `:not(.lg-start-end-progress)` inherit
            // rule would transition identity → origin — a visible
            // fullscreen→thumbnail shrink before the flight.
            transitionProperty: 'none',
        };
    }
    if (anim.fling || anim.spring) {
        // The gesture composable writes the flight's transform inline each
        // frame: render no transform of our own and no transition.
        return { transitionProperty: 'none' };
    }
    return {
        transform:
            anim.stage === 'run' && !anim.closing
                ? 'translate3d(0, 0, 0)'
                : anim.transform,
        transitionDuration: `${runtime.settings.value.startAnimationDuration}ms`,
    };
});
</script>

<template>
    <div ref="rootEl" :class="classes" :style="style">
        <SlideContent v-if="renderContent" />
        <!-- The shadow under a flying photo, sized like the photo's box;
             the gesture composable writes its opacity per frame. -->
        <span
            v-if="props.originAnim?.spring && props.originAnim.imageSize"
            class="lg-flight-shadow"
            aria-hidden="true"
            :style="shadowStyle"
        ></span>
        <span v-if="error" class="lg-error-msg">{{
            runtime.settings.value.strings.mediaLoadingFailed
        }}</span>
        <div v-if="captionInSlide" class="lg-sub-html">
            <LgCaptionContent :item="props.item" :index="props.index" />
        </div>
    </div>
</template>
