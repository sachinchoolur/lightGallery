<script setup lang="ts">
/**
 * The core gallery: renders uncontrolled triggers via the
 * default slot and opens the lightbox through `<Teleport>`. Settings are
 * same-named camelCase props; events are kebab-case emits; `v-model:open`
 * and `v-model:index` drive controlled state; the template ref exposes the
 * imperative handle. Open/close phases, the slide-transition timeline and
 * the zoom-from-origin animation mirror the React outlet (the shared spec)
 * over the same headless state machine.
 */
import {
    computed,
    nextTick,
    onBeforeUnmount,
    onMounted,
    provide,
    ref,
    shallowRef,
    useAttrs,
    useSlots,
    watch,
} from 'vue';
import {
    getDragMode,
    takeLicenseNotice,
    clampIndex,
    createEmitter,
    MOTION_SPRINGS,
    fitImageSize,
    formatSlideAnnouncement,
    getCenterCloseTransform,
    getCloseFlightDuration,
    getFlightChromeEnterMs,
    getFlightStateAt,
    getOpenFlightDuration,
    getOpenFlightTracks,
    getBoxFlightTracks,
    getOpenBoxStates,
    type FlightBoxState,
    type FlightTrack,
    getChromeTiming,
    getCounterRoll,
    type IndicatorTravel,
    cssEasingTimeAt,
    OPEN_FLIGHT_EASING,
    getOriginPose,
    getPlaceholderBox,
    type OriginPose,
    getOriginTransform,
    getSlidePoolIndexes,
    getSlideType,
    isUsableOriginRect,
    onTransitionSettle,
    parseImageSize,
    resolveSettings,
    type CoreSettings,
    type RectLike,
    type SlideDirection,
    type UserSettings,
    coreDefaultIcons,
    type ImageSize,
    type FractionRect,
    whenImageHasPixels,
} from '@lightgallery/headless';

import { getFocusableElements, useBodyLock, useHideBars } from './composables';
import {
    LG_ICONS,
    LgCi,
    resolveCustomIcons,
    type LgIconName,
    type LgIcons,
} from './icons';
import { useGalleryGestures } from './gestures';
import LgCaption from './LgCaption.vue';
import { getSpringTransition } from './springEasing';
import { createCounterRoll } from './indicatorRunners';
import LgSlide, { type OriginAnimation } from './LgSlide.vue';
import LgStageWrappers from './LgStageWrappers';
import LgToolbarOverflow from './LgToolbarOverflow.vue';
import {
    createGestureSeam,
    createRegistrationList,
    LG_RUNTIME,
    LG_SLOTS,
    type LgGalleryRuntime,
} from './runtime';
import {
    createGalleryStore,
    LG_ACTIONS,
    LG_STORE,
    type LgGalleryActions,
} from './store';
import {
    dedupePlugins,
    LG_PLUGIN_CONTEXT,
    type LgMediaPosition,
    type LgPluginContext,
    type LgVuePlugin,
    type ResolvedPluginSettings,
    type OriginFlightResolver,
} from './plugins/types';
import { LgTimeouts } from './timeouts';
import {
    LG_EVENT_EMIT_NAMES,
    type HasVideoDetail,
    type InitDetail,
    type LgEventMap,
    type LgGalleryItem,
    type LgGalleryProps,
    type SlideEventDetail,
    type SlideItemLoadDetail,
} from './types';

/**
 * Open/close lifecycle phases, mirroring the vanilla class timeline:
 * `pre-open` — teleport mounted (`lg-show`), backdrop still transparent
 * `opening`  — `lg-show-in` + backdrop `in`; `open` — settled/visible;
 * `closing`  — reverse animation; teleport stays until it finishes.
 */
type OpenPhase = 'closed' | 'pre-open' | 'opening' | 'open' | 'closing';

interface SlideTimeline {
    shownIndex: number;
    positions: Record<number, 'prev' | 'next'>;
    noTrans: boolean;
    progressIndex: number | null;
}

const props = withDefaults(
    defineProps<
        LgGalleryProps & { plugins?: LgVuePlugin[]; icons?: LgIcons }
    >(),
    {
        plugins: undefined,
        icons: undefined,
        slides: undefined,
        container: 'body',
        className: undefined,
        originRect: null,
        // Boolean settings MUST default to undefined explicitly: Vue casts
        // absent Boolean props to `false`, which resolveSettings would read as
        // an explicit user value and every boolean default would invert.
        zoomFromOrigin: undefined,
        allowMediaOverlap: undefined,
        loadYouTubePoster: undefined,
        ariaAnnouncements: undefined,
        hideScrollbar: undefined,
        resetScrollPosition: undefined,
        closable: undefined,
        swipeToClose: undefined,
        closeOnTap: undefined,
        showCloseIcon: undefined,
        showMaximizeIcon: undefined,
        loop: undefined,
        escKey: undefined,
        toolbarOverflow: undefined,
        showGestureButtons: undefined,
        keyPress: undefined,
        trapFocus: undefined,
        controls: undefined,
        slideEndAnimation: undefined,
        hideControlOnEnd: undefined,
        mousewheel: undefined,
        download: undefined,
        counter: undefined,
        pinchToClose: undefined,
        enableSwipe: undefined,
        enableDrag: undefined,
    },
);

const open = defineModel<boolean>('open', { default: false });
const index = defineModel<number>('index', { default: 0 });

const emit = defineEmits<{
    init: [InitDetail];
    'before-open': [];
    'after-open': [];
    'slide-item-load': [SlideItemLoadDetail];
    'before-slide': [SlideEventDetail];
    'after-slide': [SlideEventDetail];
    'before-next-slide': [{ index: number }];
    'before-prev-slide': [{ index: number; fromTouch: boolean }];
    'after-append-slide': [{ index: number }];
    'after-append-sub-html': [{ index: number }];
    'container-resize': [{ index: number }];
    'before-close': [];
    'after-close': [];
    'drag-start': [];
    'drag-move': [];
    'drag-end': [];
    'poster-click': [];
    'has-video': [HasVideoDetail];
    'autoplay-start': [{ index: number }];
    autoplay: [{ index: number }];
    'autoplay-stop': [{ index: number }];
    'rotate-left': [{ rotate: number }];
    'rotate-right': [{ rotate: number }];
    'flip-horizontal': [{ flipHorizontal: number }];
    'flip-vertical': [{ flipVertical: number }];
}>();

defineSlots<{
    default?: () => unknown;
    caption?: (props: {
        item: LgGalleryItem | undefined;
        index: number;
    }) => unknown;
    counter?: (props: { current: number; total: number }) => unknown;
    'prev-button'?: () => unknown;
    'next-button'?: () => unknown;
    /** Comment plugin panel body (`#comments="{ item, index }"`). */
    comments?: (props: {
        item: LgGalleryItem | undefined;
        index: number;
    }) => unknown;
}>();

// ── Store + settings ─────────────────────────────────────────────────────

const store = createGalleryStore();
provide(LG_STORE, store);
const slots = useSlots();
provide(LG_SLOTS, slots);
provide(
    LG_ICONS,
    computed(() => props.icons),
);
// Exposed for the template's LgCi defaults.
const iconDefaults = coreDefaultIcons;
const iconCls = (names: LgIconName[]): string | undefined =>
    resolveCustomIcons(props.icons, names, coreDefaultIcons)?.cls;

const SETTING_KEYS = [
    'mode',
    'easing',
    'speed',
    'licenseKey',
    'height',
    'width',
    'startClass',
    'zoomFromOrigin',
    'startAnimationDuration',
    'backdropDuration',
    'hideBarsDelay',
    'showBarsAfter',
    'slideDelay',
    'allowMediaOverlap',
    'videoMaxSize',
    'loadYouTubePoster',
    'defaultCaptionHeight',
    'ariaLabelledby',
    'ariaDescribedby',
    'ariaAnnouncements',
    'hideScrollbar',
    'resetScrollPosition',
    'closable',
    'swipeToClose',
    'closeOnTap',
    'showCloseIcon',
    'showMaximizeIcon',
    'loop',
    'escKey',
    'toolbarOverflow',
    'showGestureButtons',
    'keyPress',
    'trapFocus',
    'controls',
    'slideEndAnimation',
    'hideControlOnEnd',
    'mousewheel',
    'direction',
    'motion',
    'captionPosition',
    'preload',
    'numberOfSlideItemsInDom',
    'virtualization',
    'iframeWidth',
    'iframeHeight',
    'iframeMaxWidth',
    'iframeMaxHeight',
    'download',
    'counter',
    'swipeThreshold',
    'flickVelocity',
    'pinchToClose',
    'enableSwipe',
    'enableDrag',
    'strings',
    'isMobile',
    'mobileSettings',
] as const satisfies readonly (keyof UserSettings)[];

function defaultIsMobile(): boolean {
    return (
        typeof navigator !== 'undefined' &&
        /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
    );
}

// The viewer's reduced-motion preference, followed while mounted: with
// `motion: 'auto'` a change re-resolves the settings and the gallery
// switches profile in place.
const reducedMotionQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
const prefersReducedMotion = ref(!!reducedMotionQuery?.matches);
const onReducedMotionChange = () => {
    prefersReducedMotion.value = !!reducedMotionQuery?.matches;
};

let isMobileCache: boolean | null = null;
// Plugin settings arrive as undeclared attributes, read below — nothing
// falls through to the fragment root, and Vue would warn about each one.
defineOptions({ inheritAttrs: false });
const attrs = useAttrs();
// Vue keeps an undeclared attribute's name as written, so a template's
// `:medium-zoom` reaches `attrs` under the kebab-case key.
const hyphenate = (name: string): string =>
    name.replace(/\B([A-Z])/g, '-$1').toLowerCase();
const plugins = computed(() => dedupePlugins(props.plugins ?? []));
const settings = computed<ResolvedPluginSettings>(() => {
    // Settings merge order (identical across the tracks; headless owns the
    // merge): core defaults < plugin presets < plugin defaults < user
    // settings (core props + per-plugin attr objects) < mobile overrides.
    const user: Record<string, unknown> = {};
    for (const key of SETTING_KEYS) {
        user[key] = props[key];
    }
    const registered = plugins.value;
    registered.forEach((plugin) => {
        const own = attrs[plugin.name] ?? attrs[hyphenate(plugin.name)];
        if (own && typeof own === 'object') {
            Object.assign(user, own);
        }
    });
    if (isMobileCache === null) {
        isMobileCache = props.isMobile ? props.isMobile() : defaultIsMobile();
    }
    const resolved = resolveSettings(user as UserSettings, {
        isMobile: isMobileCache,
        prefersReducedMotion: prefersReducedMotion.value,
        pluginDefaults: [
            ...registered.map((plugin) => plugin.presets ?? {}),
            ...registered.map(
                (plugin) => (plugin.defaults ?? {}) as Partial<CoreSettings>,
            ),
        ],
    }) as ResolvedPluginSettings;
    // Resolve direction 'auto' from the page's dir attribute (headless
    // is DOM-free, so 'auto' arrives unresolved — same seam as isMobile;
    // the gallery teleports to body, so the root attribute is the
    // inherited direction).
    if (resolved.direction === 'auto') {
        resolved.direction =
            typeof document !== 'undefined' &&
            (document.documentElement.getAttribute('dir') === 'rtl' ||
                document.body?.getAttribute('dir') === 'rtl')
                ? 'rtl'
                : 'ltr';
    }
    return resolved;
});

// ── Items (slides prop or trigger registry) ──────────────────────────────

const registry = createRegistrationList();
const baseItems = computed<readonly LgGalleryItem[]>(
    () =>
        props.slides ??
        registry.registrations.value.map((entry) => entry.item()),
);
/** Plugin `transformItems` results (vimeoThumbnail-style, abortable). */
const transformedItems = shallowRef<readonly LgGalleryItem[] | null>(null);
let transformAbort: AbortController | null = null;
watch(
    [plugins, baseItems],
    ([registered, base]) => {
        transformAbort?.abort();
        transformAbort = null;
        if (!registered.some((plugin) => plugin.transformItems)) {
            transformedItems.value = null;
            return;
        }
        const controller = new AbortController();
        transformAbort = controller;
        void (async () => {
            let result = [...base];
            for (const plugin of registered) {
                if (plugin.transformItems) {
                    try {
                        result = await plugin.transformItems(
                            result,
                            controller.signal,
                            settings.value,
                        );
                    } catch {
                        // Aborted/failed transforms keep the previous list.
                    }
                }
            }
            if (!controller.signal.aborted) {
                transformedItems.value = result;
            }
        })();
    },
    { immediate: true },
);
const items = computed<readonly LgGalleryItem[]>(
    () => transformedItems.value ?? baseItems.value,
);
watch(
    () => items.value.length,
    (count) => store.setSlidesCount(count),
    // Sync flush: a trigger can be clicked in the same tick its `<LgItem>`
    // registered (before a microtask flush) — the reducer would otherwise
    // clamp the open index against a stale slidesCount of 0.
    { immediate: true, flush: 'sync' },
);
watch(
    () => settings.value.loop,
    (loop) => store.setLoop(loop),
    { immediate: true },
);

// ── Event fan-out: kebab emit + shared bus ───────────────────────────────

const events = createEmitter<LgEventMap>();
function emitEvent<K extends keyof LgEventMap>(
    name: K,
    detail: LgEventMap[K],
): void {
    (emit as (event: string, ...args: unknown[]) => void)(
        LG_EVENT_EMIT_NAMES[name],
        detail,
    );
    events.emit(name, detail);
}

// ── Presentation state (phases, timeline, origin) ────────────────────────

const timers = new LgTimeouts();
// Disposer for the pending flight-landing gate (see runEntrance).
let originSettle: (() => void) | null = null;
function clearOriginSettle(): void {
    originSettle?.();
    originSettle = null;
}
const phase = ref<OpenPhase>('closed');
/**
 * SSR/hydration guard: the overlay is client-only (React portal parity),
 * but `<Teleport>` itself must not render during SSR/hydration — the
 * server puts its content in a teleport buffer the page never injects,
 * so hydrating the anchors mismatches. Rendered only after mount.
 */
const isClientMounted = ref(false);
const visible = ref(false);
const componentsOpen = ref(false);
// A close's chrome exit: the controls leave first, the flight (and the
// backdrop) follow once they have gone.
const exiting = ref(false);
// The chrome choreography's clock, as variables the stylesheet reads
// (see the core stylesheet): the snap spring, how long after the open
// the controls may enter (65% of the way along the origin flight on its
// own curve, or along the backdrop fade without one; the flight's
// transform runs from +110 ms, the chrome's clock from +10) and their
// shared exit before the close flight.
/** Whether the settings ask for a spring flight (zoom from origin, a duration, full motion). */
const springsFly = computed(() => {
    const cfg = settings.value;
    return (
        cfg.zoomFromOrigin &&
        cfg.motion !== 'reduced' &&
        cfg.startAnimationDuration > 0
    );
});
// The open this gallery gets: a spring flight, a plugin's CSS flight,
// or the backdrop fade; the settings' answer until an open decides.
const openKind = ref<'spring' | 'css' | 'fade'>(
    springsFly.value
        ? 'spring'
        : settings.value.zoomFromOrigin
        ? 'css'
        : 'fade',
);
const chromeVars = computed(() => {
    const cfg = settings.value;
    // Entrance at 65% of the way, not of the time: a spring flight from
    // its closed form, a CSS flight from the stylesheet's open curve, the
    // backdrop fade from ease-in.
    let timing;
    let enterDelay;
    if (openKind.value === 'spring') {
        const openMs = getOpenFlightDuration();
        timing = getChromeTiming(
            openMs,
            cfg.motion,
            (progress) => getFlightChromeEnterMs(progress) / openMs,
        );
        // The springs start with the open; the chrome's clock starts 10 ms in.
        enterDelay = timing.enterDelayMs - 10;
    } else {
        const flies = openKind.value === 'css';
        timing = getChromeTiming(
            flies ? cfg.startAnimationDuration : cfg.backdropDuration,
            cfg.motion,
            cssEasingTimeAt(flies ? OPEN_FLIGHT_EASING : 'ease-in'),
        );
        // A CSS flight's transform lands 110 ms after the open starts,
        // the chrome's clock starts 10 ms in.
        enterDelay = timing.enterDelayMs + (flies ? 100 : 0);
    }
    return {
        '--lg-chrome-in': `${Math.max(0, enterDelay)}ms`,
        '--lg-chrome-duration': `${timing.durationMs}ms`,
        '--lg-chrome-easing': timing.travels
            ? getSpringTransition('snap').easing
            : 'ease-out',
        '--lg-chrome-out': `${timing.exitMs}ms`,
    };
});
/** The open flight on springs while it runs; its cancel reports the elapsed time. */
let openFlight: { tracks: FlightTrack[]; cancel: () => number } | null = null;
/** A flight's stage boxes (the origin crop's), outer then inner, from the override's shifts. */
type BoxShifts = {
    outer: { x: number; y: number };
    inner: { x: number; y: number };
};
function boxShiftsOf(origin: { boxShifts?: BoxShifts }) {
    return origin.boxShifts
        ? [origin.boxShifts.outer, origin.boxShifts.inner]
        : [];
}
/**
 * The pose a spring flight starts from or lands on: the trigger's, when
 * the built-in flight has one (a plugin's flight, the origin crop's
 * boxes, keeps the CSS curve), finite, with a duration and not under the
 * calm profile.
 */
function springFlightPose(origin: {
    pose?: OriginPose;
    boxShifts?: BoxShifts;
}): OriginPose | null {
    const pose = origin.pose;
    if (!pose || !springsFly.value) {
        return null;
    }
    const numbers = [pose.x, pose.y, pose.scaleX, pose.scaleY];
    boxShiftsOf(origin).forEach((shift) => numbers.push(shift.x, shift.y));
    return numbers.every(Number.isFinite) ? pose : null;
}
const useStartClass = ref(false);
const zoomFromImage = ref(false);
const maximized = ref(false);
// Bumped by every window resize: the refit watcher runs on it.
const refitTick = ref(0);
/** Once true, the teleported tree persists across close/reopen (v2). */
const everOpened = ref(false);
const originAnim = shallowRef<OriginAnimation | null>(null);
const contentOffsets = shallowRef<{ top: number; bottom: number } | null>(null);
const timeline = shallowRef<SlideTimeline>({
    shownIndex: 0,
    positions: {},
    noTrans: false,
    progressIndex: null,
});
let usedZoom = false;
let prevShown: number | null = null;
/** fromTouch commit path (gestures): drags animate as lg-slide. */
const touchSlideMode = ref(false);
let fromTouch = false;
const gestureSeam = createGestureSeam();
// The open photo's rest, at the commit point the gesture composable
// does not see: the open landed (the slide transitions and loads record
// where they settle).
watch(
    [phase, visible],
    ([currentPhase, isVisible]) => {
        if (currentPhase === 'open' && isVisible) {
            gestureSeam.recordRest?.();
        }
    },
    { flush: 'post' },
);
// A relayout of the open photo (a resize, the fullscreen toggle, which
// resizes too, the inline maximize): once the DOM has the new layout
// and before it paints, the gesture composable springs the photo to its
// new fit from where it was. Instant while the open flight or a slide
// transition runs.
watch(
    [refitTick, maximized],
    () => {
        if (phase.value !== 'open') {
            return;
        }
        gestureSeam.refit?.(
            !visible.value ||
                !!openFlight ||
                timeline.value.progressIndex !== null,
        );
    },
    { flush: 'post' },
);
let returnFocus: HTMLElement | null = null;
let mouseDownOnSlide = false;

const containerEl = ref<HTMLDivElement | null>(null);
const outerEl = ref<HTMLDivElement | null>(null);
const innerEl = ref<HTMLDivElement | null>(null);
const toolbarEl = ref<HTMLDivElement | null>(null);

/** Classes plugins toggled onto `.lg-outer` via `layout.setOuterClass`. */
const pluginOuterClasses = ref<Record<string, boolean>>({});
/** mediumZoom's media-position override, read by measureOffsets. */
let mediaPositionOverride: (() => LgMediaPosition) | null = null;
/** originCrop's flight override, read by computeOrigin. */
let originFlightOverride: OriginFlightResolver | null = null;
/** Plugin `slidesWrapper` chain around .lg-inner, plugins order = outermost-first. */
const stageWrappers = computed(() =>
    runtime.plugins.value
        .map((plugin) => plugin.slots?.slidesWrapper)
        .filter((cmp): cmp is NonNullable<typeof cmp> => !!cmp),
);

const isBodyContainer = computed(
    () =>
        props.container === 'body' ||
        (typeof document !== 'undefined' && props.container === document.body),
);
const bodyLockActive = computed(
    () =>
        phase.value === 'pre-open' ||
        phase.value === 'opening' ||
        phase.value === 'open',
);
useBodyLock(
    bodyLockActive,
    isBodyContainer,
    computed(() => settings.value.hideScrollbar),
    computed(() => settings.value.resetScrollPosition),
);
const barsHidden = useHideBars(
    bodyLockActive,
    computed(() => settings.value.hideBarsDelay),
    computed(() => settings.value.showBarsAfter),
    outerEl,
);

const currentItem = computed<LgGalleryItem | undefined>(
    () => items.value[store.currentIndex.value],
);
const currentSlideType = computed(() =>
    currentItem.value ? getSlideType(currentItem.value) : undefined,
);
// Slide-change announcement for the polite live region. Cleared while
// closed so reopening at the same slide is a fresh mutation (identical
// text would not re-announce).
const announcement = computed(() => {
    if (
        !settings.value.ariaAnnouncements ||
        phase.value === 'closed' ||
        !currentItem.value
    ) {
        return '';
    }
    return formatSlideAnnouncement({
        template: settings.value.strings.slideAnnouncement,
        index: store.currentIndex.value + 1,
        total: items.value.length,
        caption:
            typeof currentItem.value.caption === 'string'
                ? currentItem.value.caption
                : undefined,
    });
});
// Pool size: virtualization.slides overrides the classic
// numberOfSlideItemsInDom. The current slide is always in the window, and
// zoom resets when a slide stops being current, so the pool never
// recycles live zoom state.
const slideIndexes = computed(() =>
    getSlidePoolIndexes({
        index: store.currentIndex.value,
        prevIndex: store.previousIndex.value,
        slidesCount: store.slidesCount.value,
        poolSize:
            settings.value.virtualization?.slides ??
            settings.value.numberOfSlideItemsInDom,
        loop: store.loop.value,
    }).sort((a, b) => a - b),
);
// A slide that leaves the pool unmounts its media. Its loaded flag must go
// with it: a remount would otherwise land as `lg-complete` (no loader)
// while the image downloads again.
watch(slideIndexes, (next, previous) => {
    previous.forEach((idx) => {
        if (next.indexOf(idx) === -1) {
            store.dispatch({ type: 'SLIDE_UNLOADED', index: idx });
        }
    });
});
const disablePrev = computed(
    () =>
        !store.loop.value &&
        settings.value.hideControlOnEnd &&
        store.currentIndex.value === 0,
);
const disableNext = computed(
    () =>
        !store.loop.value &&
        settings.value.hideControlOnEnd &&
        store.currentIndex.value === store.slidesCount.value - 1,
);
const showDownload = computed(() => {
    const item = currentItem.value;
    return settings.value.download && !!item && item.downloadUrl !== false;
});
const downloadHref = computed(() => {
    const item = currentItem.value;
    if (!item) {
        return undefined;
    }
    return typeof item.downloadUrl === 'string' ? item.downloadUrl : item.src;
});
const downloadName = computed(() => {
    const item = currentItem.value;
    return typeof item?.download === 'string' ? item.download : '';
});

const showIn = computed(
    () => phase.value === 'opening' || phase.value === 'open',
);
const zoomClosing = computed(
    () => phase.value === 'closing' && originAnim.value?.closing === true,
);
const containerClasses = computed(() => [
    'lg-container',
    props.className,
    // v2 parity: after the first open the container STAYS in the DOM
    // across close/reopen — CSS hides it (`.lg-container` is
    // display:none without `lg-show`). Unmounting the whole teleport per
    // open makes iOS Safari re-composite a fresh layer tree while the
    // entrance transitions run, which paints as visible flicker on
    // reopen; class toggles on a persistent tree (what vanilla does)
    // don't.
    { 'lg-show': phase.value !== 'closed' },
    { 'lg-show-in': showIn.value },
    { 'lg-inline': !isBodyContainer.value && !maximized.value },
]);
const outerClasses = computed(() => [
    'lg-outer',
    'lg-use-css3',
    'lg-css3',
    settings.value.mode,
    {
        'lg-motion-reduced': settings.value.motion === 'reduced',
        'lg-grab': settings.value.enableDrag,
        'lg-single-item': items.value.length < 2,
        'lg-media-overlap': settings.value.allowMediaOverlap,
        [settings.value.startClass]:
            useStartClass.value && !!settings.value.startClass,
        'lg-zoom-from-image': zoomFromImage.value,
        // A spring close owns the slide's transform: the drag class turns
        // the mode transitions off, rendered here so a re-render of this
        // class list cannot drop it mid-flight.
        'lg-dragging': !!originAnim.value?.spring && !!originAnim.value.closing,
        'lg-visible': visible.value,
        'lg-components-open': componentsOpen.value,
        'lg-first-slide-loading': firstSlideLoading.value,
        'lg-hide-items':
            barsHidden.value ||
            (phase.value === 'closing' && !zoomClosing.value && !exiting.value),
        'lg-closing': zoomClosing.value || exiting.value,
        'lg-close-to-center': zoomClosing.value && !!originAnim.value?.toCenter,
        'lg-no-trans': timeline.value.noTrans,
        'lg-slide': touchSlideMode.value && settings.value.mode !== 'lg-slide',
        ...pluginOuterClasses.value,
        'lg-hide-download':
            settings.value.download && currentItem.value?.downloadUrl === false,
    },
]);
const contentStyle = computed(() => {
    const offsets = contentOffsets.value;
    if (settings.value.allowMediaOverlap || !offsets) {
        return undefined;
    }
    return { top: `${offsets.top}px`, bottom: `${offsets.bottom}px` };
});

// ── Measurements (zoom-from-origin + media position) ─────────────────────

function measureOffsets(outer: HTMLElement | null = outerEl.value): {
    top: number;
    bottom: number;
} {
    // mediumZoom overrides the measurement entirely via the layout seam.
    if (mediaPositionOverride) {
        return mediaPositionOverride();
    }
    if (settings.value.allowMediaOverlap) {
        return { top: 0, bottom: 0 };
    }
    const top = toolbarEl.value?.clientHeight ?? 0;
    const caption = outer?.querySelector<HTMLElement>(
        '.lg-components .lg-sub-html',
    );
    const captionHeight =
        settings.value.defaultCaptionHeight || caption?.clientHeight || 0;
    // 2.x reserves the thumbnail strip as well as the caption, so the
    // media centers in the space left between the bars.
    const thumbs = outer?.querySelector<HTMLElement>('.lg-thumb-outer');
    const bottom = (thumbs?.clientHeight ?? 0) + captionHeight;
    return { top, bottom };
}

// The element a flight is measured from: the trigger's img, else the
// trigger itself (a background thumbnail); null for an explicit
// `originRect`.
function getOriginTrigger(slideIndex: number): HTMLElement | null {
    if (props.originRect) {
        return null;
    }
    const element = registry.registrations.value[slideIndex]?.element;
    return element ? element.querySelector('img') ?? element : null;
}

function getOriginRect(slideIndex: number): RectLike | null {
    if (props.originRect) {
        return isUsableOriginRect(props.originRect) ? props.originRect : null;
    }
    const target = getOriginTrigger(slideIndex);
    if (!target) {
        return null;
    }
    const rect = target.getBoundingClientRect();
    // A hidden or collapsed trigger (a collage's overflow items behind a
    // "+N photos" tile) measures 0×0 at the viewport origin: no flight,
    // the caller falls back to the centred animation.
    if (!isUsableOriginRect(rect)) {
        return null;
    }
    return {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
    };
}

// 2.x getDummyImageContent src: the item's own thumb, else the
// trigger's rendered img (`$currentItem.find('img').first()`).
function getDummySrc(slideIndex: number): string | null {
    const thumb = items.value[slideIndex]?.thumb;
    if (thumb) {
        return thumb;
    }
    const element = registry.registrations.value[slideIndex]?.element;
    const img = element?.querySelector('img');
    return img?.currentSrc || img?.src || null;
}

// Sharpen on load: the box a loading slide's placeholder fills is the
// photo's fitted size between the bars, the box the dummy flies at.
function placeholderBoxFor(
    slideIndex: number,
    outerFromSlide?: HTMLElement | null,
): ImageSize | null {
    const item = items.value[slideIndex];
    const outer = outerEl.value ?? outerFromSlide ?? null;
    if (!item?.lgSize || !outer) {
        return null;
    }
    const rect = outer.getBoundingClientRect();
    const { top, bottom } = measureOffsets(outer);
    return getPlaceholderBox(
        parseImageSize(item.lgSize, window.innerWidth),
        rect.width,
        rect.height - (top + bottom),
    );
}

const firstSlideLoading = shallowRef(false);
/** Reactive twin of React's `zoomOriginOpenRef` (plugins consume it). */
const zoomOriginOpen = shallowRef(false);

function computeOrigin(slideIndex: number): {
    transform: string;
    imageSize: ImageSize;
    /** The flight's numbers, for a spring flight; a plugin's flight carries its own, or none. */
    pose?: OriginPose;
    boxes?: { outer: string; inner: string };
    boxShifts?: BoxShifts;
    region?: FractionRect;
    dummySrc?: string;
} | null {
    const cfg = settings.value;
    if (!cfg.zoomFromOrigin) {
        return null;
    }
    const item = items.value[slideIndex];
    const outer = outerEl.value;
    if (!item?.lgSize || !outer) {
        return null;
    }
    const triggerRect = getOriginRect(slideIndex);
    if (!triggerRect) {
        return null;
    }
    const natural = parseImageSize(item.lgSize, window.innerWidth);
    if (!natural) {
        return null;
    }
    const rect = outer.getBoundingClientRect();
    const containerRect = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
    };
    const { top, bottom } = measureOffsets();
    const imageSize = fitImageSize(
        natural,
        containerRect.width,
        containerRect.height - (top + bottom),
    );
    // Degenerate measurement (zero-sized/hidden viewport, offsets taller
    // than the stage): the shared math would emit a mirrored flight —
    // fall back to the startClass fade instead.
    if (imageSize.width <= 0 || imageSize.height <= 0) {
        return null;
    }
    // A plugin's flight (origin crop) in place of the built-in one.
    const override = originFlightOverride?.({
        index: slideIndex,
        trigger: getOriginTrigger(slideIndex),
        triggerRect,
        containerRect,
        top,
        bottom,
        imageSize,
    });
    if (override) {
        return { ...override, imageSize };
    }
    const originInput = { triggerRect, containerRect, top, bottom, imageSize };
    return {
        transform: getOriginTransform(originInput),
        pose: getOriginPose(originInput),
        // The dummy flies at this box: capped at the natural size, so an
        // image smaller than the stage never flies stage-sized.
        imageSize,
    };
}

// ── Open/close machinery (React GalleryOutlet phase machine twin) ────────

watch(store.isOpen, (isOpen) => {
    if (isOpen) {
        if (phase.value === 'closed' || phase.value === 'closing') {
            timers.clearAll();
            clearOriginSettle();
            originAnim.value = null;
            phase.value = 'pre-open';
            everOpened.value = true;
            // Entrance measurements need the teleported DOM.
            void nextTick(() => runEntrance());
        }
    } else if (phase.value !== 'closed' && phase.value !== 'closing') {
        beginClose();
    }
});

function runEntrance(): void {
    const cfg = settings.value;
    contentOffsets.value = measureOffsets();

    // Belt for unmount-mid-gesture leaks: no gesture can be live at
    // open, so a lingering seam claim or pointer record is stale.
    gestureSeam.claim(null);
    gestureSeam.pointers = [];

    const current = store.currentIndex.value;
    const origin = computeOrigin(current);
    const start = (): void => {
        const transform = origin?.transform ?? null;
        usedZoom = transform !== null;
        zoomOriginOpen.value = usedZoom;
        useStartClass.value = transform === null;
        const springPose = origin ? springFlightPose(origin) : null;
        openKind.value = springPose ? 'spring' : origin ? 'css' : 'fade';
        if (origin && springPose) {
            // Flight 2.0: springs on x, y and scale from the thumbnail's
            // pose, starting now; the slide renders no transform of its own
            // while the gesture composable writes the frames.
            originAnim.value = {
                index: current,
                transform: origin.transform,
                imageSize: origin.imageSize,
                boxes: origin.boxes,
                region: origin.region,
                dummySrc: origin.dummySrc,
                stage: 'run',
                spring: true,
            };
            zoomFromImage.value = true;
            // A plugin's stage boxes fly with the slide, on the same springs,
            // from their crop to rest.
            const tracks: FlightTrack[] = [
                ...getOpenFlightTracks(springPose),
                ...getBoxFlightTracks(
                    getOpenBoxStates(boxShiftsOf(origin)),
                    MOTION_SPRINGS.flight,
                    MOTION_SPRINGS.flightY,
                ),
            ];
            const land = () => {
                openFlight = null;
                originAnim.value = null;
                zoomOriginOpen.value = false;
                // The open is over: the outer is visible, as after a fade.
                visible.value = true;
            };
            if (gestureSeam.flyOpen) {
                openFlight = {
                    tracks,
                    cancel: gestureSeam.flyOpen(tracks, land),
                };
            } else {
                timers.set(land, getOpenFlightDuration());
            }
        } else if (origin) {
            originAnim.value = {
                index: current,
                transform: origin.transform,
                imageSize: origin.imageSize,
                boxes: origin.boxes,
                region: origin.region,
                dummySrc: origin.dummySrc,
                stage: 'init',
            };
            timers.set(() => {
                zoomFromImage.value = true;
                originAnim.value = originAnim.value && {
                    ...originAnim.value,
                    stage: 'armed',
                };
            }, 10);
            timers.set(() => {
                originAnim.value = originAnim.value && {
                    ...originAnim.value,
                    stage: 'run',
                };
                const land = () => {
                    originSettle = null;
                    originAnim.value = null;
                    zoomOriginOpen.value = false;
                    // 2.x adds lg-visible once the start animation lands — the
                    // zoom-from-origin path was missing it entirely.
                    visible.value = true;
                };
                // Land on the flight's own transitionend (fixed offset as the
                // no-transition fallback): the transition starts at the first
                // style recalc after the transform reset, which the gallery's
                // first layout can push past the offset — a cached image
                // mounted on the offset swaps in over the still-scaling thumb.
                const flying = outerEl.value?.querySelector(
                    '.lg-item.lg-current',
                );
                if (flying) {
                    originSettle = onTransitionSettle(
                        flying,
                        'transform',
                        cfg.startAnimationDuration + 100,
                        land,
                    );
                } else {
                    timers.set(land, cfg.startAnimationDuration);
                }
            }, 110);
        }

        // One clock for the chrome: every piece flips now and enters on its
        // own offset from `--lg-chrome-in`, after the photo.
        timers.set(() => {
            phase.value = 'opening';
            componentsOpen.value = true;
        }, 10);
        timers.set(() => {
            phase.value = 'open';
            if (!usedZoom) {
                visible.value = true;
            }
        }, 10 + cfg.backdropDuration);

        bindOpenListeners();
        if (cfg.trapFocus && isBodyContainer.value) {
            // Focus in on open; returned on close. The Tab-cycling trap below
            // is hand-rolled (no focus-trap dependency).
            returnFocus =
                document.activeElement instanceof HTMLElement
                    ? document.activeElement
                    : null;
            containerEl.value?.focus({ preventScroll: true });
        }
        emitEvent('afterOpen', undefined);
    };
    // The thumbnail the first slide flies with, loaded ahead of the
    // flight: a thumbnail the memory cache no longer holds (a first
    // open on a phone) would be fetched again by the flying element and
    // have nothing to paint for its first frames, the slide flying
    // empty over the backdrop until the photo lands. The wait is
    // invisible (the page still shows the grid) and capped.
    // The slide's own lookup, as the dummy it renders uses.
    const thumbSrc = origin
        ? origin.dummySrc ?? getDummySrc(current) ?? undefined
        : undefined;
    if (thumbSrc) {
        const thumb = new Image();
        thumb.src = thumbSrc;
        whenImageHasPixels(thumb, () => {
            if (phase.value === 'pre-open') {
                start();
            }
        });
    } else {
        start();
    }
}

function beginClose(): void {
    const cfg = settings.value;
    clearOriginSettle();
    emitEvent('beforeClose', undefined);
    unbindOpenListeners();
    phase.value = 'closing';
    componentsOpen.value = false;

    const origin = usedZoom ? computeOrigin(store.currentIndex.value) : null;
    // A swipe-to-close release: the gesture composable flies the slide on
    // springs seeded with the release velocity, aimed at the thumbnail's
    // pose or along the throw; the close finishes when they rest.
    let fling = gestureSeam.closeFling;
    gestureSeam.closeFling = undefined;
    // A close during the open: the flight turns where it is, with the
    // velocity it has, and starts at once like a fling.
    // A plugin's stage boxes on the close: from rest (or from where an
    // interrupted open left them) to their crop; boxes an open moved that
    // the close has no crop for return to rest.
    const closeBoxes: FlightBoxState[] = (
        origin ? boxShiftsOf(origin) : []
    ).map((shift) => ({
        from: { x: 0, y: 0 },
        velocity: { x: 0, y: 0 },
        target: { x: shift.x, y: shift.y },
    }));
    if (openFlight) {
        const elapsed = openFlight.cancel();
        const { values, velocities } = getFlightStateAt(
            openFlight.tracks,
            elapsed,
        );
        const moved = (openFlight.tracks.length - 4) / 2;
        openFlight = null;
        fling = fling ?? {
            pose: { x: values[0]!, y: values[1]!, scale: values[2]! },
            velocity: { x: velocities[0]!, y: velocities[1]! },
        };
        for (let i = 0; i < moved; i++) {
            const from = { x: values[4 + 2 * i]!, y: values[5 + 2 * i]! };
            const velocity = {
                x: velocities[4 + 2 * i]!,
                y: velocities[5 + 2 * i]!,
            };
            if (closeBoxes[i]) {
                closeBoxes[i]!.from = from;
                closeBoxes[i]!.velocity = velocity;
            } else {
                closeBoxes.push({ from, velocity, target: { x: 0, y: 0 } });
            }
        }
    }
    // A button, key or backdrop close with a thumbnail to land on flies
    // on the exit springs too, from rest, after the chrome.
    const springClose = !fling && !!origin && !!springFlightPose(origin);
    const flight =
        fling ??
        (springClose
            ? { pose: { x: 0, y: 0, scale: 1 }, velocity: { x: 0, y: 0 } }
            : undefined);
    // Fly back to the thumbnail, or shrink about the stage centre when
    // there is nothing to fly to (hidden or collapsed trigger, no lgSize,
    // no trigger elements, zoomFromOrigin off).
    const startFlight = () => {
        exiting.value = false;
        visible.value = false;
        originAnim.value = {
            index: store.currentIndex.value,
            transform: origin?.transform ?? getCenterCloseTransform(),
            imageSize: origin?.imageSize,
            boxes: origin?.boxes,
            stage: 'run',
            closing: true,
            toCenter: !origin && !flight,
            fling: !!fling,
            spring: !!flight,
        };
        zoomFromImage.value = true;
    };
    const closeDuration = Math.max(
        cfg.startAnimationDuration,
        cfg.backdropDuration,
    );
    // The chrome leaves first, together and faster than it came (see the
    // stylesheet); the flight starts once it has gone.
    const exitMs = getChromeTiming(
        cfg.startAnimationDuration,
        cfg.motion,
    ).exitMs;
    if (flight && gestureSeam.flyClose) {
        let finished = false;
        const finish = () => {
            if (!finished) {
                finished = true;
                finishClose();
            }
        };
        const go = () => {
            startFlight();
            gestureSeam.flyClose!(
                flight,
                origin?.pose ?? null,
                finish,
                closeBoxes,
            );
            // Safety behind the springs' own rest.
            timers.set(finish, (getCloseFlightDuration() + 100) * 4);
        };
        if (fling) {
            // A fling's chrome is already hidden by the drag: the flight
            // starts now.
            go();
        } else {
            exiting.value = true;
            timers.set(go, exitMs);
        }
        return;
    }
    exiting.value = true;
    timers.set(startFlight, exitMs);
    timers.set(() => finishClose(), exitMs + closeDuration + 100);
}

function finishClose(): void {
    phase.value = 'closed';
    exiting.value = false;
    originAnim.value = null;
    zoomFromImage.value = false;
    useStartClass.value = false;
    contentOffsets.value = null;
    usedZoom = false;
    zoomOriginOpen.value = false;
    if (returnFocus?.isConnected) {
        returnFocus.focus({ preventScroll: true });
    }
    returnFocus = null;
    emitEvent('afterClose', undefined);
}

// ── Document/window listeners while open ─────────────────────────────────

function onKeydown(event: KeyboardEvent): void {
    // ESC close (2.x escKey) + arrow navigation (2.x keyPress).
    if (settings.value.escKey && event.key === 'Escape') {
        event.preventDefault();
        closeGallery();
    }
    if (settings.value.keyPress && store.slidesCount.value > 1) {
        // Physical arrows follow the reading direction.
        const rtl = settings.value.direction === 'rtl';
        if (event.key === 'ArrowLeft') {
            event.preventDefault();
            (rtl ? nextSlide : prevSlide)();
        } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            (rtl ? prevSlide : nextSlide)();
        }
    }
    // Hand-rolled focus trap (2.x trapFocus): Tab cycles inside the
    // dialog while it is open over the page.
    if (
        settings.value.trapFocus &&
        isBodyContainer.value &&
        event.key === 'Tab'
    ) {
        const container = containerEl.value;
        if (!container) {
            return;
        }
        const focusable = getFocusableElements(container);
        if (focusable.length === 0) {
            event.preventDefault();
            return;
        }
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        const active = document.activeElement;
        const inside = active instanceof Node && container.contains(active);
        if (event.shiftKey) {
            if (!inside || active === first) {
                event.preventDefault();
                last.focus();
            }
        } else if (!inside || active === last) {
            event.preventDefault();
            first.focus();
        }
    }
}
function onResize(): void {
    contentOffsets.value = measureOffsets();
    refitTick.value += 1;
    emitEvent('containerResize', { index: store.currentIndex.value });
}
let listenersBound = false;
let lastWheelAt = 0;
let wheelTarget: HTMLElement | null = null;
// Mousewheel navigation, throttled to one slide per second (2.x parity).
// Non-passive on purpose: the gallery owns the wheel while open; the page
// behind must not scroll.
function onWheel(event: WheelEvent): void {
    if (
        !settings.value.mousewheel ||
        store.slidesCount.value < 2 ||
        !event.deltaY
    ) {
        return;
    }
    event.preventDefault();
    const now = Date.now();
    if (now - lastWheelAt < 1000) {
        return;
    }
    lastWheelAt = now;
    if (event.deltaY > 0) {
        nextSlide();
    } else {
        prevSlide();
    }
}
function bindOpenListeners(): void {
    if (listenersBound || typeof document === 'undefined') {
        return;
    }
    listenersBound = true;
    document.addEventListener('keydown', onKeydown);
    window.addEventListener('resize', onResize);
    wheelTarget = outerEl.value;
    wheelTarget?.addEventListener('wheel', onWheel, { passive: false });
}
function unbindOpenListeners(): void {
    if (!listenersBound) {
        return;
    }
    listenersBound = false;
    document.removeEventListener('keydown', onKeydown);
    window.removeEventListener('resize', onResize);
    wheelTarget?.removeEventListener('wheel', onWheel);
    wheelTarget = null;
}

// Close on tap of the black area around the slide (2.x closeOnTap).
function isSlideElement(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) {
        return false;
    }
    return ['lg-outer', 'lg-item', 'lg-img-wrap', 'lg-img-rotate'].some(
        (name) => target.classList.contains(name),
    );
}
// closeOnTap rides POINTER events, never the synthesized mouse burst
// iOS fires ~300ms after a tap: that burst can land on the freshly
// opened overlay (same screen point as the trigger) and close the
// gallery right after it opened — the reopen bounce.
function onOuterPointerDown(event: PointerEvent): void {
    mouseDownOnSlide = isSlideElement(event.target);
}
function onOuterPointerMove(): void {
    mouseDownOnSlide = false;
}
function onOuterPointerUp(event: PointerEvent): void {
    if (
        settings.value.closeOnTap &&
        mouseDownOnSlide &&
        isSlideElement(event.target)
    ) {
        closeGallery();
    }
}

// ── Slide transition timeline (2.x makeSlideAnimation) ───────────────────

watch([store.isOpen, store.currentIndex], ([isOpen, current]) => {
    const wasFromTouch = fromTouch;
    fromTouch = false;
    if (!isOpen) {
        prevShown = null;
        timeline.value = {
            shownIndex: current,
            positions: {},
            noTrans: false,
            progressIndex: null,
        };
        return;
    }
    const previous = prevShown;
    prevShown = current;
    if (previous === null || previous === current) {
        timeline.value = { ...timeline.value, shownIndex: current };
        return;
    }
    // The slide changes, animated or not: a refit of the photo that was
    // current ends (the new slide's rest records at the settle).
    gestureSeam.endRefit?.();
    if (!store.transitioning.value) {
        // Index changed without animation (e.g. slides prop shrank).
        timeline.value = {
            shownIndex: current,
            positions: {},
            noTrans: false,
            progressIndex: null,
        };
        return;
    }
    const direction =
        store.slideDirection.value ?? (current > previous ? 'next' : 'prev');
    const flight = flightCommit;
    flightCommit = false;
    if (wasFromTouch || flight) {
        runTouchTransition(previous, current, direction, flight);
        return;
    }
    runTransition(previous, current, direction);
});

/**
 * 2.x fromTouch path (sibling `runTouchTransition` twin): slides are
 * already positioned by the drag — switch lg-current immediately (no
 * lg-no-trans / 50ms phase) and keep only the incoming-side neighbor
 * positioned.
 */
function runTouchTransition(
    from: number,
    to: number,
    direction: SlideDirection,
    flight = false,
): void {
    // A flight emitted beforeSlide at its commit (see
    // commitTouchNavigation), independent of when this render lands.
    if (!flight) {
        emitEvent('beforeSlide', {
            index: to,
            prevIndex: from,
            fromTouch: true,
            fromThumb: false,
        });
    }
    const count = store.slidesCount.value;
    const loop = store.loop.value;
    const positions: Record<number, 'prev' | 'next'> = {};
    if (direction === 'prev') {
        let neighbor = to + 1;
        if (neighbor >= count) {
            neighbor = loop && count > 2 ? 0 : -1;
        }
        if (neighbor >= 0 && neighbor !== to) {
            positions[neighbor] = 'next';
        }
    } else {
        let neighbor = to - 1;
        if (neighbor < 0) {
            neighbor = loop && count > 2 ? count - 1 : -1;
        }
        if (neighbor >= 0 && neighbor !== to) {
            positions[neighbor] = 'prev';
        }
    }
    timeline.value = {
        shownIndex: to,
        positions,
        noTrans: false,
        progressIndex: null,
    };
    if (flight) {
        // Bookkept at the commit (see commitTouchNavigation): the
        // engine may rest before this render lands.
        return;
    }
    timers.set(() => {
        store.dispatch({ type: 'TRANSITION_END' });
        gestureSeam.recordRest?.();
        emitEvent('afterSlide', {
            index: to,
            prevIndex: from,
            fromTouch: true,
            fromThumb: false,
        });
    }, settings.value.speed + 100);
}

/** React counterpart: GalleryOutlet's prepareDrag (one render at start). */
function prepareDrag(): void {
    const count = store.slidesCount.value;
    const current = store.currentIndex.value;
    let prevN = current - 1;
    let nextN = current + 1;
    if (store.loop.value && count > 2) {
        if (current === 0) {
            prevN = count - 1;
        } else if (current === count - 1) {
            nextN = 0;
        }
    }
    const positions: Record<number, 'prev' | 'next'> = {};
    if (prevN >= 0 && prevN < count && prevN !== current) {
        positions[prevN] = 'prev';
    }
    if (nextN >= 0 && nextN < count && nextN !== current && nextN !== prevN) {
        positions[nextN] = 'next';
    }
    timeline.value = { ...timeline.value, positions };
}

/** Sibling `commitTouchNavigation` twin. */
// A flight (a navigation the gallery performs itself on the position
// engine) commits through the touch path with fromTouch false, and its
// transition ends when the gesture layer settles it, not on a timer.
let flightCommit = false;
let pendingSettle: { from: number; to: number } | null = null;

/** Position `target` on the side it flies in from, for a flight. */
function prepareFlight(target: number, direction: SlideDirection): void {
    timeline.value = {
        ...timeline.value,
        positions: { [target]: direction === 'next' ? 'next' : 'prev' },
        noTrans: false,
    };
}

function commitTouchNavigation(
    target: number,
    direction: SlideDirection,
    flight = false,
): void {
    fromTouch = !flight;
    flightCommit = flight;
    if (flight) {
        // The flight's transition ends when the gesture layer settles it;
        // record the pair now, not in the render that follows.
        pendingSettle = { from: store.state.value.currentIndex, to: target };
    }
    // A mode that does not follow the finger animates as slide (2.x adds
    // lg-slide for the release animation); the gesture layer restores it
    // via settleTouchNavigation once its spring settles — a fixed timer
    // here could revert mid-flight.
    if (getDragMode(settings.value.mode) !== settings.value.mode) {
        touchSlideMode.value = true;
    }
    const from = store.state.value.currentIndex;
    navigate(target, direction);
    if (flight) {
        emitEvent('beforeSlide', {
            index: target,
            prevIndex: from,
            fromTouch: false,
            fromThumb: false,
        });
    }
}

/** Sibling `settleTouchNavigation` twin. */
// The caption bar follows a drag's travel: the gesture layer swaps it
// at the midpoint, like the index (null: the current slide).
const captionIndex = ref<number | null>(null);
function scrubCaption(index: number | null): void {
    captionIndex.value = index;
}
// The indicators' feed: the counter's column rolls here, the plugins
// that watch the position (thumbnail ring, pager) paint their own.
// Styles only, once per frame; no reactive state.
const positionListeners = new Set<(travel: IndicatorTravel) => void>();
let travelInProgress: IndicatorTravel | null = null;
const counterRoll = createCounterRoll();
const counterRollEl = ref<HTMLElement | null>(null);
watch(counterRollEl, (el) => {
    counterRoll.attach(el);
    if (el && !travelInProgress) {
        counterRoll.render({
            numbers: [store.state.value.currentIndex],
            offset: 0,
        });
    }
});
// The column lands on the slide outside a travel (a jump to a far
// slide, the open); a travel's commit leaves it to the travel.
watch(
    () => store.state.value.currentIndex,
    (index) => {
        if (!travelInProgress) {
            counterRoll.render({ numbers: [index], offset: 0 });
        }
    },
);
function onTravel(travel: IndicatorTravel): void {
    travelInProgress = travel.phase === 'rest' ? null : travel;
    if (settings.value.counter) {
        counterRoll.render(getCounterRoll(travel, settings.value.motion));
    }
    positionListeners.forEach((listener) => listener(travel));
}
const captionShownIndex = computed(
    () => captionIndex.value ?? store.state.value.currentIndex,
);
const captionItem = computed<LgGalleryItem | undefined>(
    () => items.value[captionShownIndex.value],
);

function settleTouchNavigation(): void {
    touchSlideMode.value = false;
    const pending = pendingSettle;
    if (pending) {
        pendingSettle = null;
        store.dispatch({ type: 'TRANSITION_END' });
        gestureSeam.recordRest?.();
        emitEvent('afterSlide', {
            index: pending.to,
            prevIndex: pending.from,
            fromTouch: false,
            fromThumb: false,
        });
    }
}

function runTransition(
    from: number,
    to: number,
    direction: SlideDirection,
): void {
    const cfg = settings.value;
    const start = (): void => {
        timeline.value = {
            shownIndex: from,
            positions: {
                [to]: direction === 'next' ? 'next' : 'prev',
                [from]: direction === 'next' ? 'prev' : 'next',
            },
            noTrans: true,
            progressIndex: from,
        };
        timers.set(() => {
            timeline.value = {
                ...timeline.value,
                shownIndex: to,
                noTrans: false,
            };
        }, 50);
        timers.set(() => {
            timeline.value = { ...timeline.value, progressIndex: null };
            store.dispatch({ type: 'TRANSITION_END' });
            gestureSeam.recordRest?.();
            emitEvent('afterSlide', {
                index: to,
                prevIndex: from,
                fromTouch: false,
                fromThumb: false,
            });
        }, cfg.speed + 100 + cfg.slideDelay);
    };
    emitEvent('beforeSlide', {
        index: to,
        prevIndex: from,
        fromTouch: false,
        fromThumb: false,
    });
    if (cfg.slideDelay > 0) {
        timeline.value = { ...timeline.value, progressIndex: from };
        timers.set(start, cfg.slideDelay);
    } else {
        start();
    }
}

// ── Actions (v-model sync; gating identical to the siblings) ─────────────

function doOpen(at?: number): void {
    emitEvent('beforeOpen', undefined);
    store.open(at);
    index.value = store.currentIndex.value;
    open.value = true;
}

function openGallery(at?: number): void {
    if (store.isOpen.value) {
        return;
    }
    doOpen(at ?? index.value);
}

function closeGallery(): void {
    if (!settings.value.closable || !store.isOpen.value) {
        return;
    }
    store.close();
    open.value = false;
}

function navigate(rawIndex: number, direction?: SlideDirection): void {
    const state = store.state.value;
    if (!state.open || state.transitioning) {
        return;
    }
    const target = clampIndex(rawIndex, state.slidesCount, state.loop);
    if (target === state.currentIndex) {
        return;
    }
    store.goTo(rawIndex, direction);
    index.value = store.currentIndex.value;
}

/**
 * A press flies the slides on the position engine when the mode's
 * geometry is in the table (and speed is not 0): the index commits at
 * the midpoint, the classes land at rest. A press during a flight
 * retargets it. Otherwise the class timeline runs as before.
 */
function fly(target: number, direction: SlideDirection): void {
    const state = store.state.value;
    if (gestureSeam.flying) {
        gestureSeam.retargetFlight?.(target);
        return;
    }
    const mode = settings.value.mode;
    const canFly =
        settings.value.speed > 0 &&
        state.galleryOn &&
        !state.transitioning &&
        (mode === 'lg-slide' || getDragMode(mode) === mode) &&
        !!gestureSeam.flyToSlide;
    if (canFly) {
        gestureSeam.flyToSlide!(target, direction);
        return;
    }
    navigate(target, direction);
}

function goToSlide(at: number): void {
    const state = store.state.value;
    const target = clampIndex(at, state.slidesCount, state.loop);
    fly(target, target > state.currentIndex ? 'next' : 'prev');
}

function bounce(side: 'left' | 'right'): void {
    // The spring end bump lives with the gestures (same frame writer).
    gestureSeam.bumpEdge?.(side === 'right' ? 'next' : 'prev');
}

function nextSlide(): void {
    const state = store.state.value;
    if (!state.open || state.transitioning || gestureSeam.flying) {
        return;
    }
    const target =
        state.currentIndex + 1 < state.slidesCount
            ? state.currentIndex + 1
            : state.loop
            ? 0
            : null;
    if (target !== null) {
        emitEvent('beforeNextSlide', { index: target });
        fly(target, 'next');
    } else if (settings.value.slideEndAnimation) {
        bounce('right');
    }
}

function prevSlide(): void {
    const state = store.state.value;
    if (!state.open || state.transitioning || gestureSeam.flying) {
        return;
    }
    const target =
        state.currentIndex > 0
            ? state.currentIndex - 1
            : state.loop
            ? state.slidesCount - 1
            : null;
    if (target !== null) {
        emitEvent('beforePrevSlide', { index: target, fromTouch: false });
        fly(target, 'prev');
    } else if (settings.value.slideEndAnimation) {
        bounce('left');
    }
}

function refresh(): void {}

// v-model:open → store (controlled open; index read at open time).
watch(open, (value) => {
    if (value && !store.isOpen.value) {
        doOpen(index.value);
    } else if (!value && store.isOpen.value) {
        store.close();
    }
});
// v-model:index → store (waits out a running transition).
watch([index, store.transitioning], ([value]) => {
    if (!store.isOpen.value || store.transitioning.value) {
        return;
    }
    if (value !== store.currentIndex.value) {
        store.goTo(value);
        index.value = store.currentIndex.value;
    }
});

const actions: LgGalleryActions = {
    openGallery,
    closeGallery,
    goToSlide,
    nextSlide,
    prevSlide,
    refresh,
};
provide(LG_ACTIONS, actions);
defineExpose(actions);

const pluginContext: LgPluginContext = {
    store,
    actions: {
        ...actions,
        navigate,
        fly,
        dispatch: (action) => store.dispatch(action),
    } as LgPluginContext['actions'],
    settings,
    items,
    events,
    gestureLock: gestureSeam,
    rotateGesture: { current: null },
    layout: {
        setOuterClass(className, active) {
            const current = !!pluginOuterClasses.value[className];
            if (current !== active) {
                pluginOuterClasses.value = {
                    ...pluginOuterClasses.value,
                    [className]: active,
                };
            }
        },
        toggleComponents() {
            componentsOpen.value = !componentsOpen.value;
        },
        overrideMediaPosition(fn) {
            mediaPositionOverride = fn;
        },
        overrideOriginFlight(fn) {
            originFlightOverride = fn;
        },
    },
    refs: {
        getOuter: () => outerEl.value,
        getInner: () => innerEl.value,
        getCurrentSlide: () =>
            outerEl.value?.querySelector<HTMLElement>('.lg-item.lg-current') ??
            null,
    },
    emit: emitEvent,
    subscribePosition(listener) {
        positionListeners.add(listener);
        return () => {
            positionListeners.delete(listener);
        };
    },
    travelInProgress: () => travelInProgress !== null,
};
provide(LG_PLUGIN_CONTEXT, pluginContext);

const runtime: LgGalleryRuntime = {
    items,
    settings,
    events,
    emit: emitEvent,
    registrations: registry.registrations,
    registerItem: registry.register,
    getItemIndex: registry.indexOf,
    getOriginRect,
    getDummySrc,
    getPlaceholderBox: placeholderBoxFor,
    firstSlideLoading,
    zoomOriginOpen,
    gestureSeam,
    plugins,
    pluginContext,
};
provide(LG_RUNTIME, runtime);

// Run every plugin's setup inside this component's effect scope — their
// watchers/listeners/timers are torn down with the gallery automatically.
plugins.value.forEach((plugin) => plugin.setup?.(pluginContext));

// Gesture bindings: swipe/drag over the shared headless math.
useGalleryGestures({
    outer: outerEl,
    active: bodyLockActive,
    store,
    settings: () => settings.value,
    seam: gestureSeam,
    emit: emitEvent,
    closeGallery,
    prepareDrag,
    prepareFlight,
    commitTouchNavigation,
    settleTouchNavigation,
    scrubCaption,
    onTravel,
});

onMounted(() => {
    isClientMounted.value = true;
    if (typeof reducedMotionQuery?.addEventListener === 'function') {
        onReducedMotionChange();
        reducedMotionQuery.addEventListener('change', onReducedMotionChange);
    }
    // The same license notice as the vanilla gallery, once per page.
    const notice = takeLicenseNotice(settings.value.licenseKey);
    if (notice) console[notice.level](notice.message);
    // Before any open: `init` is the first event, as in vanilla, where it
    // fires in the constructor.
    emitEvent('init', { instance: actions });
    // `open` already true at mount: the watcher above only sees changes.
    // Opening here rather than in an immediate watcher keeps it off the
    // server — the gallery opens once the client has mounted or hydrated.
    if (open.value && !store.isOpen.value) {
        doOpen(index.value);
    }
});
onBeforeUnmount(() => {
    if (typeof reducedMotionQuery?.removeEventListener === 'function') {
        reducedMotionQuery.removeEventListener('change', onReducedMotionChange);
    }
    timers.clearAll();
    clearOriginSettle();
    unbindOpenListeners();
    transformAbort?.abort();
});
</script>

<template>
    <slot />
    <Teleport v-if="isClientMounted" :to="props.container">
        <div
            v-if="everOpened || phase !== 'closed'"
            ref="containerEl"
            :class="containerClasses"
            tabindex="-1"
            :dir="settings.direction === 'rtl' ? 'rtl' : 'ltr'"
            role="dialog"
            aria-modal="true"
            :aria-label="
                settings.ariaLabelledby
                    ? undefined
                    : settings.strings.galleryLabel
            "
            :aria-labelledby="settings.ariaLabelledby || undefined"
            :aria-describedby="settings.ariaDescribedby || undefined"
        >
            <div
                class="lg-backdrop"
                :class="{ in: showIn || exiting }"
                :style="{
                    transitionDuration: originAnim?.spring
                        ? '0ms'
                        : `${settings.backdropDuration}ms`,
                }"
            ></div>
            <div
                v-if="settings.ariaAnnouncements"
                class="lg-announcer"
                role="status"
                aria-live="polite"
            >
                {{ announcement }}
            </div>
            <div
                ref="outerEl"
                :class="outerClasses"
                :style="chromeVars"
                :data-lg-slide-type="currentSlideType"
                @pointerdown="onOuterPointerDown"
                @pointermove="onOuterPointerMove"
                @pointerup="onOuterPointerUp"
            >
                <div class="lg-content" :style="contentStyle">
                    <LgStageWrappers
                        :wrappers="stageWrappers"
                        :origin-anim="originAnim"
                    >
                        <div
                            ref="innerEl"
                            class="lg-inner"
                            :style="{
                                transitionTimingFunction: settings.easing,
                                transitionDuration: `${settings.speed}ms`,
                                // Per-property durations: the transform runs
                                // for the full speed while the crossfade stays
                                // short (see the mode transitions).
                                '--lg-speed': `${settings.speed}ms`,
                                touchAction: 'none',
                            }"
                        >
                            <!-- 2.x `$inner.empty()`: the persistent shell
                             keeps .lg-inner, but the items (and their
                             lg-current) unmount once the close settles —
                             stale items would flash into the next
                             entrance. Mid-close they survive for the
                             exit flight. -->
                            <template v-if="phase !== 'closed'">
                                <LgSlide
                                    v-for="idx of slideIndexes"
                                    :key="idx"
                                    :index="idx"
                                    :item="items[idx]"
                                    :is-shown="timeline.shownIndex === idx"
                                    :position="timeline.positions[idx]"
                                    :in-progress="
                                        timeline.progressIndex === idx
                                    "
                                    :origin-anim="
                                        originAnim?.index === idx
                                            ? originAnim
                                            : null
                                    "
                                />
                            </template>
                        </div>
                    </LgStageWrappers>
                    <template v-if="settings.controls">
                        <button
                            type="button"
                            class="lg-prev lg-icon"
                            :class="[
                                { disabled: disablePrev },
                                !slots['prev-button'] && iconCls(['prev']),
                            ]"
                            :disabled="disablePrev"
                            :aria-label="settings.strings.previousSlide"
                            @click="prevSlide"
                        >
                            <slot name="prev-button" />
                            <LgCi
                                v-if="!slots['prev-button']"
                                :names="['prev']"
                                :defaults="iconDefaults"
                            />
                        </button>
                        <button
                            type="button"
                            class="lg-next lg-icon"
                            :class="[
                                { disabled: disableNext },
                                !slots['next-button'] && iconCls(['next']),
                            ]"
                            :disabled="disableNext"
                            :aria-label="settings.strings.nextSlide"
                            @click="nextSlide"
                        >
                            <slot name="next-button" />
                            <LgCi
                                v-if="!slots['next-button']"
                                :names="['next']"
                                :defaults="iconDefaults"
                            />
                        </button>
                    </template>
                </div>
                <div ref="toolbarEl" class="lg-toolbar lg-group">
                    <button
                        v-if="settings.showMaximizeIcon"
                        type="button"
                        class="lg-maximize lg-icon"
                        :class="iconCls(['maximize', 'minimize'])"
                        :aria-label="settings.strings.toggleMaximize"
                        @click="maximized = !maximized"
                    >
                        <LgCi
                            :names="['maximize', 'minimize']"
                            :defaults="iconDefaults"
                        />
                    </button>
                    <button
                        v-if="settings.closable && settings.showCloseIcon"
                        type="button"
                        class="lg-close lg-icon"
                        :class="iconCls(['close'])"
                        :aria-label="settings.strings.closeGallery"
                        @click="closeGallery"
                    >
                        <LgCi :names="['close']" :defaults="iconDefaults" />
                    </button>
                    <LgToolbarOverflow v-if="settings.toolbarOverflow" />
                    <a
                        v-if="showDownload"
                        target="_blank"
                        rel="noopener"
                        class="lg-download lg-icon"
                        :class="iconCls(['download'])"
                        :aria-label="settings.strings.download"
                        :href="downloadHref"
                        :download="downloadName || true"
                    >
                        <LgCi :names="['download']" :defaults="iconDefaults" />
                    </a>
                    <template v-for="plugin of plugins" :key="plugin.name">
                        <component
                            :is="plugin.slots!.toolbar!"
                            v-if="plugin.slots?.toolbar"
                        />
                    </template>
                    <!-- With the announcer active the counter is
                         decorative — the announcer already conveys the
                         position in a friendlier form. -->
                    <div
                        v-if="settings.counter"
                        class="lg-counter"
                        :role="
                            settings.ariaAnnouncements ? undefined : 'status'
                        "
                        :aria-live="
                            settings.ariaAnnouncements ? undefined : 'polite'
                        "
                        :aria-hidden="
                            settings.ariaAnnouncements ? 'true' : undefined
                        "
                    >
                        <slot
                            name="counter"
                            :current="store.currentIndex.value + 1"
                            :total="store.slidesCount.value"
                        >
                            <!-- The current number: a column of digits
                                 that rolls with the navigation (hidden
                                 from assistive tech, drawn by the
                                 stylesheet from data attributes) beside
                                 the stable text a screen reader, and a
                                 test, reads. The window is as wide as
                                 the total, so nothing shifts. -->
                            <span
                                class="lg-counter-current"
                                :style="{
                                    minWidth: `${
                                        String(store.slidesCount.value).length
                                    }ch`,
                                }"
                                ><span
                                    ref="counterRollEl"
                                    class="lg-counter-roll"
                                    aria-hidden="true"
                                ></span
                                ><span class="lg-counter-text">{{
                                    store.currentIndex.value + 1
                                }}</span></span
                            >{{ ' / '
                            }}<span class="lg-counter-all">{{
                                store.slidesCount.value
                            }}</span>
                        </slot>
                    </div>
                </div>
                <LgCaption
                    v-if="settings.captionPosition === 'outer'"
                    :item="captionItem"
                    :index="captionShownIndex"
                />
                <template v-for="plugin of plugins" :key="plugin.name">
                    <component
                        :is="plugin.slots!.outer!"
                        v-if="plugin.slots?.outer"
                    />
                </template>
                <div class="lg-components">
                    <LgCaption
                        v-if="settings.captionPosition === 'bar'"
                        :item="captionItem"
                        :index="captionShownIndex"
                    />
                    <template v-for="plugin of plugins" :key="plugin.name">
                        <component
                            :is="plugin.slots!.components!"
                            v-if="plugin.slots?.components"
                        />
                    </template>
                </div>
            </div>
        </div>
    </Teleport>
</template>
