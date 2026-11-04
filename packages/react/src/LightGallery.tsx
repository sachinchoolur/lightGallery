import {
    forwardRef,
    useCallback,
    useEffect,
    useImperativeHandle,
    useMemo,
    useReducer,
    useRef,
    useState,
} from 'react';
import {
    takeLicenseNotice,
    clampIndex,
    getDragMode,
    createGalleryState,
    galleryReducer,
    isUsableOriginRect,
    resolveSettings,
    type CoreSettings,
    type ImageSize,
    type IndicatorTravel,
    type RectLike,
    type SlideDirection,
    type UserSettings,
    type RotateGesture,
} from '@lightgallery/headless';

import { createEmitter, type LgEventEmitter } from './events';
import { PluginRunners } from './plugins/runtime';
import type {
    LgPlugin,
    MediaPosition,
    PluginLayout,
    PluginRefs,
    OriginFlightResolver,
} from './plugins/types';

import {
    ActionsContext,
    InternalContext,
    SettingsContext,
    SlotContext,
    StateContext,
    type EmitFn,
    type GalleryActions,
    type GalleryInternal,
    type GestureSeam,
    type ItemRegistration,
    type NavigateOptions,
    type PositionListener,
} from './context';
import { createCounterRoll, type CounterRollDriver } from './indicatorRunners';
import { GalleryOutlet } from './GalleryOutlet';
import { useEventCallback, useShallowStable } from './hooks';
import type {
    GalleryItem,
    LightGalleryCallbacks,
    LightGalleryProps,
    LightGalleryRefHandle,
} from './types';

function defaultIsMobile(): boolean {
    return (
        typeof navigator !== 'undefined' &&
        /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
    );
}

const EMPTY_SLOTS = {};
const EMPTY_PLUGINS: LgPlugin[] = [];

export const LightGallery = forwardRef<
    LightGalleryRefHandle,
    LightGalleryProps
>(function LightGallery(props, ref) {
    const {
        slides,
        open,
        onClose,
        index,
        onIndexChange,
        defaultIndex = 0,
        className,
        container = null,
        originRect,
        render,
        plugins = EMPTY_PLUGINS,
        children,
        onInit,
        onBeforeOpen,
        onAfterOpen,
        onSlideItemLoad,
        onBeforeSlide,
        onAfterSlide,
        onBeforeClose,
        onAfterClose,
        onDragStart,
        onDragMove,
        onDragEnd,
        onPosterClick,
        onHasVideo,
        onAutoplayStart,
        onAutoplay,
        onAutoplayStop,
        onRotateLeft,
        onRotateRight,
        onFlipHorizontal,
        onFlipVertical,
        onBeforeNextSlide,
        onBeforePrevSlide,
        onAfterAppendSlide,
        onAfterAppendSubHtml,
        onContainerResize,
        ...userSettings
    } = props;

    const stableUserSettings = useShallowStable(userSettings);
    const [isMobile] = useState(() =>
        stableUserSettings.isMobile
            ? stableUserSettings.isMobile()
            : defaultIsMobile(),
    );
    // The viewer's reduced-motion preference, followed while mounted:
    // with `motion: 'auto'` a change re-resolves the settings and the
    // gallery switches profile in place.
    const [prefersReducedMotion, setPrefersReducedMotion] = useState(
        () =>
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    useEffect(() => {
        if (
            typeof window === 'undefined' ||
            typeof window.matchMedia !== 'function'
        ) {
            return undefined;
        }
        const query = window.matchMedia('(prefers-reduced-motion: reduce)');
        if (typeof query.addEventListener !== 'function') {
            return undefined;
        }
        const onChange = () => setPrefersReducedMotion(query.matches);
        setPrefersReducedMotion(query.matches);
        query.addEventListener('change', onChange);
        return () => query.removeEventListener('change', onChange);
    }, []);
    // Settings merge order: core defaults < plugin presets < plugin defaults <
    // user settings (core + per-plugin props, flattened) < mobile overrides.
    // Non-mutating throughout — every input object is left untouched.
    const settings = useMemo(() => {
        const userBag = stableUserSettings as Record<string, unknown>;
        const pluginNames = new Set(plugins.map((plugin) => plugin.name));
        const flatUser: Record<string, unknown> = {};
        Object.keys(userBag).forEach((key) => {
            if (!pluginNames.has(key)) {
                flatUser[key] = userBag[key];
            }
        });
        plugins.forEach((plugin) => {
            const own = userBag[plugin.name];
            if (own && typeof own === 'object') {
                Object.assign(flatUser, own);
            }
        });
        const pluginDefaults = [
            ...plugins.map((plugin) => plugin.presets ?? {}),
            ...plugins.map(
                (plugin) => (plugin.defaults ?? {}) as Partial<CoreSettings>,
            ),
        ];
        const resolved = resolveSettings(flatUser as UserSettings, {
            isMobile,
            pluginDefaults,
            prefersReducedMotion,
        });
        // Resolve direction 'auto' from the page's dir attribute
        // (headless is DOM-free, so 'auto' arrives unresolved — same
        // seam as isMobile; the gallery teleports to body, so the root
        // attribute is the inherited direction).
        if (resolved.direction === 'auto') {
            resolved.direction =
                typeof document !== 'undefined' &&
                (document.documentElement.getAttribute('dir') === 'rtl' ||
                    document.body?.getAttribute('dir') === 'rtl')
                    ? 'rtl'
                    : 'ltr';
        }
        return resolved;
    }, [stableUserSettings, isMobile, plugins, prefersReducedMotion]);

    // Uncontrolled `<LightGalleryItem>` registry — mount order defines slide
    // order. Item data is read at registration time; galleries with changing
    // data should use the `slides` prop.
    const [registrations, setRegistrations] = useState<ItemRegistration[]>([]);
    const registerItem = useCallback((registration: ItemRegistration) => {
        setRegistrations((prev) => [...prev, registration]);
        return () => {
            setRegistrations((prev) =>
                prev.filter((entry) => entry !== registration),
            );
        };
    }, []);

    const baseItems = useMemo(
        () => slides ?? registrations.map((registration) => registration.item),
        [slides, registrations],
    );

    // Plugin item transforms (`transformItems`, possibly async).
    const [transformedItems, setTransformedItems] = useState<
        GalleryItem[] | null
    >(null);
    useEffect(() => {
        if (!plugins.some((plugin) => plugin.transformItems)) {
            setTransformedItems(null);
            return;
        }
        const controller = new AbortController();
        void (async () => {
            let result = baseItems;
            for (const plugin of plugins) {
                if (plugin.transformItems) {
                    try {
                        result = await plugin.transformItems(
                            result,
                            controller.signal,
                            settingsRef.current as Parameters<
                                NonNullable<LgPlugin['transformItems']>
                            >[2],
                        );
                    } catch {
                        // Aborted or failed transforms keep the previous list.
                    }
                }
            }
            if (!controller.signal.aborted) {
                setTransformedItems(result);
            }
        })();
        return () => controller.abort();
    }, [baseItems, plugins]);
    const items = transformedItems ?? baseItems;

    const [state, dispatch] = useReducer(
        galleryReducer,
        {
            slidesCount: items.length,
            loop: settings.loop,
            index: index ?? defaultIndex,
        },
        createGalleryState,
    );

    useEffect(() => {
        dispatch({ type: 'SET_SLIDES_COUNT', count: items.length });
    }, [items.length]);
    useEffect(() => {
        dispatch({ type: 'SET_LOOP', loop: settings.loop });
    }, [settings.loop]);

    // Latest-value refs so the action callbacks can stay referentially stable.
    const stateRef = useRef(state);
    stateRef.current = state;
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const callbacksRef = useRef<LightGalleryCallbacks>({});
    callbacksRef.current = {
        onInit,
        onBeforeOpen,
        onAfterOpen,
        onSlideItemLoad,
        onBeforeSlide,
        onAfterSlide,
        onBeforeClose,
        onAfterClose,
        onDragStart,
        onDragMove,
        onDragEnd,
        onPosterClick,
        onHasVideo,
        onAutoplayStart,
        onAutoplay,
        onAutoplayStop,
        onRotateLeft,
        onRotateRight,
        onFlipHorizontal,
        onFlipVertical,
        onBeforeNextSlide,
        onBeforePrevSlide,
        onAfterAppendSlide,
        onAfterAppendSubHtml,
        onContainerResize,
    };
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const onIndexChangeRef = useRef(onIndexChange);
    onIndexChangeRef.current = onIndexChange;
    const openControlled = open !== undefined;
    const openControlledRef = useRef(openControlled);
    openControlledRef.current = openControlled;
    const indexControlledRef = useRef(index !== undefined);
    indexControlledRef.current = index !== undefined;
    const registrationsRef = useRef(registrations);
    registrationsRef.current = registrations;
    const originRectRef = useRef(originRect);
    originRectRef.current = originRect;

    // Controlled/uncontrolled mode switching warns, like React inputs.
    const prevOpenControlledRef = useRef(openControlled);
    useEffect(() => {
        if (prevOpenControlledRef.current !== openControlled) {
            console.error(
                'lightGallery: <LightGallery> is changing between controlled ' +
                    'and uncontrolled `open`. Decide between controlled and ' +
                    'uncontrolled for the lifetime of the component. See https://www.lightgalleryjs.com/docs/react/',
            );
        }
        prevOpenControlledRef.current = openControlled;
    }, [openControlled]);

    // The plugin event bus; core lifecycle callbacks fan out to it too
    // (`onBeforeSlide` → `beforeSlide`), backing plugin↔plugin events.
    const eventsRef = useRef<LgEventEmitter | null>(null);
    if (eventsRef.current === null) {
        eventsRef.current = createEmitter();
    }
    const events = eventsRef.current;

    const emit = useMemo<EmitFn>(
        () =>
            (name, ...args) => {
                const callback = callbacksRef.current[name] as
                    | ((...callbackArgs: unknown[]) => void)
                    | undefined;
                callback?.(...args);
                const eventName =
                    (name as string).charAt(2).toLowerCase() +
                    (name as string).slice(3);
                events.emit(eventName, args[0]);
            },
        [events],
    );

    // Plugin layout capabilities: declarative outer classes and the
    // components-open toggle (React owns className; plugins must not
    // mutate it directly the way vanilla plugins did).
    const [pluginOuterClasses, setPluginOuterClasses] = useState<
        Record<string, boolean>
    >({});
    const componentsToggleRef = useRef<() => void>(() => undefined);
    const placeholderBoxRef = useRef<
        (index: number, outer?: HTMLElement | null) => ImageSize | null
    >(() => null);
    const zoomOriginOpenRef = useRef(false);
    const mediaPositionOverrideRef = useRef<(() => MediaPosition) | null>(null);
    const originFlightOverrideRef = useRef<OriginFlightResolver | null>(null);
    const rotateGestureRef = useRef<RotateGesture | null>(null);
    const layout = useMemo<PluginLayout>(
        () => ({
            setOuterClass(cls, active) {
                setPluginOuterClasses((prev) =>
                    !!prev[cls] === active ? prev : { ...prev, [cls]: active },
                );
            },
            toggleComponents() {
                componentsToggleRef.current();
            },
            overrideMediaPosition(fn) {
                mediaPositionOverrideRef.current = fn;
            },
            overrideOriginFlight(fn) {
                originFlightOverrideRef.current = fn;
            },
        }),
        [],
    );
    const pluginOuterClassNames = useMemo(
        () =>
            Object.keys(pluginOuterClasses)
                .filter((cls) => pluginOuterClasses[cls])
                .join(' '),
        [pluginOuterClasses],
    );

    // Plugin-emitted bus events surface as public onXxx callbacks (the
    // reverse of `emit`, which fans callbacks out to the bus).
    useEffect(() => {
        const bridged: Array<[string, keyof LightGalleryCallbacks]> = [
            ['autoplayStart', 'onAutoplayStart'],
            ['autoplay', 'onAutoplay'],
            ['autoplayStop', 'onAutoplayStop'],
            ['rotateLeft', 'onRotateLeft'],
            ['rotateRight', 'onRotateRight'],
            ['flipHorizontal', 'onFlipHorizontal'],
            ['flipVertical', 'onFlipVertical'],
        ];
        const offs = bridged.map(([eventName, callbackName]) =>
            events.on(eventName, (detail: unknown) => {
                const callback = callbacksRef.current[callbackName] as
                    | ((d: unknown) => void)
                    | undefined;
                callback?.(detail);
            }),
        );
        return () => offs.forEach((off) => off());
    }, [events]);

    // Read-only element refs for plugin effects (the plugin context's `refs`).
    const elementStoreRef = useRef<{
        outer: HTMLElement | null;
        inner: HTMLElement | null;
    }>({ outer: null, inner: null });
    const pluginRefs = useMemo<PluginRefs>(
        () => ({
            getOuter: () => elementStoreRef.current.outer,
            getInner: () => elementStoreRef.current.inner,
            getCurrentSlide: () =>
                elementStoreRef.current.outer?.querySelector<HTMLElement>(
                    '.lg-item.lg-current',
                ) ?? null,
        }),
        [],
    );
    const registerElements = useCallback(
        (elements: {
            outer?: HTMLElement | null;
            inner?: HTMLElement | null;
        }) => {
            if (elements.outer !== undefined) {
                elementStoreRef.current.outer = elements.outer;
            }
            if (elements.inner !== undefined) {
                elementStoreRef.current.inner = elements.inner;
            }
        },
        [],
    );

    // Mutable on purpose (never triggers renders) — see GestureSeam docs.
    const gestureSeamRef = useRef<GestureSeam | null>(null);
    if (gestureSeamRef.current === null) {
        const seam: GestureSeam = {
            lockOwner: null,
            claim(owner) {
                seam.lockOwner = owner;
            },
            pointers: [],
        };
        gestureSeamRef.current = seam;
    }
    const gestureSeam = gestureSeamRef.current;

    // Slide-end bump: a spring impulse on the current slide, run by the
    // gesture hook (same frame writer as a drag) through the seam.
    const bounce = useCallback(
        (side: 'left' | 'right') => {
            gestureSeam.bumpEdge?.(side === 'right' ? 'next' : 'prev');
        },
        [gestureSeam],
    );

    // The element a flight is measured from: the trigger's img, else the
    // trigger itself (a background thumbnail); null for an explicit
    // `originRect`.
    const getOriginTrigger = useCallback(
        (slideIndex: number): HTMLElement | null => {
            if (originRectRef.current) {
                return null;
            }
            const element = registrationsRef.current[slideIndex]?.element;
            return element ? element.querySelector('img') ?? element : null;
        },
        [],
    );

    const getOriginRect = useCallback(
        (slideIndex: number): RectLike | null => {
            const explicit = originRectRef.current;
            if (explicit) {
                return isUsableOriginRect(explicit) ? explicit : null;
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
        },
        [getOriginTrigger],
    );

    // 2.x getDummyImageContent src: the item's own thumb, else the
    // trigger's rendered img (`$currentItem.find('img').first()`).
    const getDummySrc = useCallback(
        (slideIndex: number): string | null => {
            const thumb = items[slideIndex]?.thumb;
            if (thumb) {
                return thumb;
            }
            const element = registrationsRef.current[slideIndex]?.element;
            const img = element?.querySelector('img');
            return img?.currentSrc || img?.src || null;
        },
        [items],
    );

    const doOpen = useCallback(
        (slideIndex?: number) => {
            emit('onBeforeOpen');
            dispatch({ type: 'OPEN', index: slideIndex });
        },
        [emit],
    );

    const openGallery = useCallback(
        (slideIndex?: number) => {
            if (stateRef.current.open || openControlledRef.current) {
                return;
            }
            doOpen(slideIndex);
        },
        [doOpen],
    );

    const closeGallery = useCallback(() => {
        if (!settingsRef.current.closable || !stateRef.current.open) {
            return;
        }
        onCloseRef.current?.();
        if (!openControlledRef.current) {
            dispatch({ type: 'CLOSE' });
        }
    }, []);

    const goTo = useCallback(
        (
            slideIndex: number,
            direction?: SlideDirection,
            options?: NavigateOptions,
        ) => {
            const current = stateRef.current;
            // A flight's own commit is never refused by its busy lock: the
            // render that drops `transitioning` may still be batched.
            if (
                !current.open ||
                (current.transitioning && !options?.inFlight)
            ) {
                return;
            }
            const target = clampIndex(
                slideIndex,
                current.slidesCount,
                current.loop,
            );
            if (target === current.currentIndex) {
                return;
            }
            if (indexControlledRef.current) {
                // Controlled index wins: request the change and let the prop
                // flow back through the sync effect.
                onIndexChangeRef.current?.(target);
                return;
            }
            dispatch({ type: 'GO_TO', index: slideIndex, direction });
            onIndexChangeRef.current?.(target);
        },
        [],
    );

    /**
     * A press flies the slides on the position engine when the mode's
     * geometry is in the table (and speed is not 0): the index commits
     * at the midpoint, the classes land at rest. A press during a flight
     * retargets it. Otherwise the class timeline runs as before.
     */
    const fly = useCallback(
        (target: number, direction: SlideDirection) => {
            const current = stateRef.current;
            const seam = gestureSeam;
            if (seam.flying) {
                seam.retargetFlight?.(target);
                return;
            }
            const mode = settingsRef.current.mode;
            const canFly =
                settingsRef.current.speed > 0 &&
                current.galleryOn &&
                !current.transitioning &&
                (mode === 'lg-slide' || getDragMode(mode) === mode) &&
                !!seam.flyToSlide;
            if (canFly) {
                seam.flyToSlide!(target, direction);
                return;
            }
            goTo(target, direction);
        },
        [goTo, gestureSeam],
    );

    const nextSlide = useCallback(() => {
        const current = stateRef.current;
        if (!current.open || current.transitioning || gestureSeam.flying) {
            return;
        }
        const target =
            current.currentIndex + 1 < current.slidesCount
                ? current.currentIndex + 1
                : current.loop
                ? 0
                : null;
        if (target !== null) {
            emit('onBeforeNextSlide', { index: target });
            fly(target, 'next');
        } else if (settingsRef.current.slideEndAnimation) {
            bounce('right');
        }
    }, [fly, bounce, emit]);

    const prevSlide = useCallback(() => {
        const current = stateRef.current;
        if (!current.open || current.transitioning || gestureSeam.flying) {
            return;
        }
        const target =
            current.currentIndex > 0
                ? current.currentIndex - 1
                : current.loop
                ? current.slidesCount - 1
                : null;
        if (target !== null) {
            emit('onBeforePrevSlide', { index: target, fromTouch: false });
            fly(target, 'prev');
        } else if (settingsRef.current.slideEndAnimation) {
            bounce('left');
        }
    }, [fly, bounce, emit]);

    const goToSlide = useCallback(
        (slideIndex: number) => {
            const current = stateRef.current;
            const target = clampIndex(
                slideIndex,
                current.slidesCount,
                current.loop,
            );
            fly(target, target > current.currentIndex ? 'next' : 'prev');
        },
        [fly],
    );
    const refresh = useCallback(() => {
        // Vanilla API parity only — in React, changing `slides` is the update.
    }, []);

    const actions = useMemo<GalleryActions>(
        () => ({
            openGallery,
            closeGallery,
            goToSlide,
            nextSlide,
            prevSlide,
            refresh,
            navigate: goTo,
            fly,
            dispatch,
        }),
        [
            openGallery,
            closeGallery,
            goToSlide,
            nextSlide,
            prevSlide,
            refresh,
            goTo,
            fly,
        ],
    );

    const handle = useMemo<LightGalleryRefHandle>(
        () => ({
            openGallery,
            closeGallery,
            goToSlide,
            nextSlide,
            prevSlide,
            refresh,
        }),
        [openGallery, closeGallery, goToSlide, nextSlide, prevSlide, refresh],
    );
    useImperativeHandle(ref, () => handle, [handle]);

    const emitInit = useEventCallback(() => {
        // The same license notice as the vanilla gallery, once per page.
        const notice = takeLicenseNotice(settings.licenseKey);
        if (notice) console[notice.level](notice.message);
        emit('onInit', { instance: handle });
    });
    // Declared before the controlled-`open` effect: effects run in order,
    // so `init` is the first event even for a gallery mounted open, as in
    // vanilla, where it fires in the constructor.
    useEffect(() => {
        emitInit();
    }, [emitInit]);

    // Controlled `open` → reducer.
    useEffect(() => {
        if (open === undefined) {
            return;
        }
        if (open && !state.open) {
            doOpen(index);
        } else if (!open && state.open) {
            dispatch({ type: 'CLOSE' });
        }
        // `index` is only read at the moment of opening.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, state.open, doOpen]);

    // Controlled `index` → reducer (waits out a running transition).
    useEffect(() => {
        if (index === undefined || !state.open) {
            return;
        }
        if (!state.transitioning && index !== state.currentIndex) {
            dispatch({ type: 'GO_TO', index });
        }
    }, [index, state.open, state.currentIndex, state.transitioning]);

    const getItemIndex = useCallback(
        (registration: ItemRegistration) =>
            registrationsRef.current.indexOf(registration),
        [],
    );

    // The indicators' feed: the gesture layer publishes the travel, the
    // thumbnail ring and the pager read it; the counter's column is the
    // outlet's own.
    const positionListenersRef = useRef<Set<PositionListener>>(new Set());
    const travelRef = useRef<IndicatorTravel | null>(null);
    const counterRollRef = useRef<CounterRollDriver | null>(null);
    if (!counterRollRef.current) {
        counterRollRef.current = createCounterRoll();
    }
    const subscribePosition = useCallback((listener: PositionListener) => {
        positionListenersRef.current.add(listener);
        return () => {
            positionListenersRef.current.delete(listener);
        };
    }, []);

    const internal = useMemo<GalleryInternal>(
        () => ({
            items,
            emit,
            registerItem,
            getItemIndex,
            getOriginRect,
            getOriginTrigger,
            getDummySrc,
            gestureSeam,
            plugins,
            events,
            layout,
            refs: pluginRefs,
            registerElements,
            pluginOuterClassNames,
            componentsToggleRef,
            placeholderBoxRef,
            zoomOriginOpenRef,
            mediaPositionOverrideRef,
            originFlightOverrideRef,
            rotateGesture: rotateGestureRef,
            subscribePosition,
            positionListeners: positionListenersRef.current,
            travelRef,
            counterRoll: counterRollRef.current!,
        }),
        [
            items,
            emit,
            registerItem,
            getItemIndex,
            getOriginRect,
            getOriginTrigger,
            getDummySrc,
            gestureSeam,
            plugins,
            events,
            layout,
            pluginRefs,
            registerElements,
            pluginOuterClassNames,
            subscribePosition,
        ],
    );

    return (
        <InternalContext.Provider value={internal}>
            <SettingsContext.Provider value={settings}>
                <SlotContext.Provider value={render ?? EMPTY_SLOTS}>
                    <ActionsContext.Provider value={actions}>
                        <StateContext.Provider value={state}>
                            {children}
                            {/* Runners live outside the portal so plugins
                                like hash can act while the gallery is
                                closed (open-from-URL). */}
                            <PluginRunners />
                            <GalleryOutlet
                                className={className}
                                container={container}
                            />
                        </StateContext.Provider>
                    </ActionsContext.Provider>
                </SlotContext.Provider>
            </SettingsContext.Provider>
        </InternalContext.Provider>
    );
});
