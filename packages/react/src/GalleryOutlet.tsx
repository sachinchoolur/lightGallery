import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type CSSProperties,
    useMemo,
    type PointerEvent as ReactPointerEvent,
    type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
import {
    getDragMode,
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
    cssEasingTimeAt,
    OPEN_FLIGHT_EASING,
    getOriginPose,
    getOriginTransform,
    getPlaceholderBox,
    type OriginPose,
    getSlideType,
    onTransitionSettle,
    parseImageSize,
    type SlideDirection,
    type ImageSize,
    type FractionRect,
    type IndicatorTravel,
    getCounterRoll,
    whenImageHasPixels,
} from '@lightgallery/headless';

import { Caption } from './Caption';
import { Controls } from './Controls';
import { cx } from './cx';
import {
    useGalleryActions,
    useGalleryInternal,
    useGallerySettings,
    useGalleryState,
} from './context';
import {
    getFocusableElements,
    useBodyLock,
    useEventCallback,
    useHideBars,
    useIsoLayoutEffect,
    useTimeouts,
} from './hooks';
import { PluginSlots, wrapSlides } from './plugins/runtime';
import { Slides } from './Slides';
import { Toolbar } from './Toolbar';
import { useGalleryGestures } from './useGalleryGestures';
import { getSpringTransition } from './springEasing';

/**
 * Open/close lifecycle phases, mirroring the vanilla class timeline:
 * `pre-open`  — portal mounted (`lg-show`), backdrop still transparent
 * `opening`   — `lg-show-in` + backdrop `in` (fading in)
 * `open`      — backdrop settled, outer `lg-visible`
 * `closing`   — reverse animation; portal stays mounted until it finishes
 */
type OpenPhase = 'closed' | 'pre-open' | 'opening' | 'open' | 'closing';

/** How a gallery opens: a spring flight, a plugin's CSS flight, or the backdrop fade. */
type OpenKind = 'spring' | 'css' | 'fade';

export interface OriginAnimation {
    index: number;
    transform: string;
    /**
     * Fitted image box the flight lands on (capped at the natural size).
     * Absent for a centre close, which has no thumbnail to size against.
     */
    imageSize?: ImageSize;
    /**
     * `init`  — slide parked on the trigger rect, no transition classes yet
     * `armed` — transition classes + duration applied, still on the rect
     * `run`   — animating to identity (or back to the rect when closing)
     */
    stage: 'init' | 'armed' | 'run';
    closing?: boolean;
    /**
     * A plugin's flight (`layout.overrideOriginFlight`, origin crop):
     * transforms for a `slidesWrapper`'s stage boxes, the part of the
     * image the dummy covers, and the dummy's source when the gallery
     * has none.
     */
    boxes?: { outer: string; inner: string };
    region?: FractionRect;
    dummySrc?: string;
    /**
     * Closing with no thumbnail to return to (hidden or collapsed trigger,
     * no lgSize): shrink about the stage centre and fade instead.
     */
    toCenter?: boolean;
    /**
     * A swipe-to-close release flies the slide on springs (the gesture
     * hook writes its frames inline): the slide renders no transform of
     * its own and no transition.
     */
    fling?: boolean;
    /**
     * The flight runs on springs written by the gesture hook (the open,
     * the button close, a fling): the slide renders no transform of its
     * own and no transition, and carries the shadow the frames write.
     */
    spring?: boolean;
}

export interface SlideTimeline {
    /** Which slide carries `lg-current` right now. */
    shownIndex: number;
    /** `lg-prev-slide` / `lg-next-slide` assignments. */
    positions: Record<number, 'prev' | 'next'>;
    /** Outer `lg-no-trans` while slides are re-positioned. */
    noTrans: boolean;
    /** Slide carrying `lg-slide-progress` (outgoing slide). */
    progressIndex: number | null;
}

export interface GalleryOutletProps {
    className?: string;
    container?: HTMLElement | null;
}

export function GalleryOutlet({
    className,
    container = null,
}: GalleryOutletProps): ReactElement | null {
    const state = useGalleryState();
    const settings = useGallerySettings();
    const actions = useGalleryActions();
    const internal = useGalleryInternal();

    // Portal targets exist only in the browser; render nothing during SSR.
    const [mounted, setMounted] = useState(false);
    useEffect(() => {
        setMounted(true);
    }, []);

    const timers = useTimeouts();
    const containerElRef = useRef<HTMLDivElement>(null);
    const outerRef = useRef<HTMLDivElement>(null);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const setOuterElement = (element: HTMLDivElement | null) => {
        (outerRef as { current: HTMLDivElement | null }).current = element;
        internal.registerElements({ outer: element });
    };

    const [phase, setPhase] = useState<OpenPhase>('closed');
    const phaseRef = useRef(phase);
    phaseRef.current = phase;
    const [visible, setVisible] = useState(false);
    const [componentsOpen, setComponentsOpen] = useState(false);
    // A close's chrome exit: the controls leave first, the flight (and
    // the backdrop) follow once they have gone.
    const [exiting, setExiting] = useState(false);
    // The chrome choreography's clock, as variables the stylesheet reads
    // (see the core stylesheet): the snap spring, how long after the open
    // the controls may enter (65% of the way along the origin flight on
    // its own curve, or along the backdrop fade without one; the flight's
    // transform runs from +110 ms, the chrome's clock from +10) and their
    // shared exit before the close flight.
    // The open this gallery gets: a spring flight, a plugin's CSS flight,
    // or the backdrop fade; the settings' answer until an open decides.
    const springsFly =
        settings.zoomFromOrigin &&
        settings.motion !== 'reduced' &&
        settings.startAnimationDuration > 0;
    const [openKind, setOpenKind] = useState<OpenKind>(
        springsFly ? 'spring' : settings.zoomFromOrigin ? 'css' : 'fade',
    );
    const chromeVars = useMemo(() => {
        // Entrance at 65% of the way, not of the time: a spring flight
        // from its closed form, a CSS flight from the stylesheet's open
        // curve, the backdrop fade from ease-in.
        let timing;
        let enterDelay;
        if (openKind === 'spring') {
            const openMs = getOpenFlightDuration();
            timing = getChromeTiming(
                openMs,
                settings.motion,
                (progress) => getFlightChromeEnterMs(progress) / openMs,
            );
            // The springs start with the open; the chrome's clock starts
            // 10 ms in.
            enterDelay = timing.enterDelayMs - 10;
        } else {
            const flies = openKind === 'css';
            timing = getChromeTiming(
                flies
                    ? settings.startAnimationDuration
                    : settings.backdropDuration,
                settings.motion,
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
        } as CSSProperties;
    }, [
        openKind,
        settings.startAnimationDuration,
        settings.backdropDuration,
        settings.motion,
    ]);
    /** The open flight on springs while it runs; its cancel reports the elapsed time. */
    const openFlightRef = useRef<{
        tracks: FlightTrack[];
        cancel: () => number;
    } | null>(null);
    /** A flight's stage boxes (the origin crop's), outer then inner, from the override's shifts. */
    const boxShiftsOf = (origin: {
        boxShifts?: {
            outer: { x: number; y: number };
            inner: { x: number; y: number };
        };
    }) =>
        origin.boxShifts
            ? [origin.boxShifts.outer, origin.boxShifts.inner]
            : [];
    /**
     * The pose a spring flight starts from or lands on: the trigger's,
     * when the built-in flight has one (a plugin's flight, the origin
     * crop's boxes, keeps the CSS curve), finite, with a duration and
     * not under the calm profile.
     */
    const springFlightPose = (origin: {
        pose?: OriginPose;
        boxShifts?: {
            outer: { x: number; y: number };
            inner: { x: number; y: number };
        };
    }): OriginPose | null => {
        const pose = origin.pose;
        if (!pose || !springsFly) {
            return null;
        }
        const numbers = [pose.x, pose.y, pose.scaleX, pose.scaleY];
        boxShiftsOf(origin).forEach((shift) => numbers.push(shift.x, shift.y));
        return numbers.every(Number.isFinite) ? pose : null;
    };
    // Register the components-open toggle for plugins (thumbnail toggle).
    useEffect(() => {
        internal.componentsToggleRef.current = () =>
            setComponentsOpen((value) => !value);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const [useStartClass, setUseStartClass] = useState(false);
    const [zoomFromImage, setZoomFromImage] = useState(false);
    const [maximized, setMaximized] = useState(false);
    // Bumped by every window resize: the refit effect runs on it.
    const [refitTick, setRefitTick] = useState(0);
    const [originAnim, setOriginAnim] = useState<OriginAnimation | null>(null);
    const [contentOffsets, setContentOffsets] = useState<{
        top: number;
        bottom: number;
    } | null>(null);
    // Shared with Slide: load-completion defers while the origin
    // flight is running (attribute churn on a transitioning element
    // restarts the transition in Safari — visible reopen flicker when
    // a cached image loads instantly).
    const usedZoomRef = internal.zoomOriginOpenRef;
    // Disposer for the pending flight-landing gate (see runEntrance).
    const originSettleRef = useRef<(() => void) | null>(null);
    const clearOriginSettle = () => {
        originSettleRef.current?.();
        originSettleRef.current = null;
    };
    useEffect(() => clearOriginSettle, []);
    const returnFocusRef = useRef<HTMLElement | null>(null);
    /** Latched at first open — the portal persists afterwards (v2). */
    const everOpenedRef = useRef(false);

    const isBodyContainer =
        typeof document !== 'undefined' &&
        (container ?? document.body) === document.body;

    /** Toolbar, caption and thumbnail-strip offsets for media (2.x parity). */
    const measureOffsets = useEventCallback((outer?: HTMLElement | null) => {
        // mediumZoom overrides the measurement entirely via the layout seam.
        const override = internal.mediaPositionOverrideRef.current;
        if (override) {
            return override();
        }
        if (settings.allowMediaOverlap) {
            return { top: 0, bottom: 0 };
        }
        const outerEl = outerRef.current ?? outer ?? null;
        const top = toolbarRef.current?.clientHeight ?? 0;
        const caption = outerEl?.querySelector<HTMLElement>(
            '.lg-components .lg-sub-html',
        );
        const captionHeight =
            settings.defaultCaptionHeight || caption?.clientHeight || 0;
        // 2.x reserves the thumbnail strip as well as the caption, so the
        // media centers in the space left between the bars.
        const thumbs = outerEl?.querySelector<HTMLElement>('.lg-thumb-outer');
        const bottom = (thumbs?.clientHeight ?? 0) + captionHeight;
        return { top, bottom };
    });

    // Sharpen on load: the box a loading slide's placeholder fills is the
    // photo's fitted size between the bars, the box the dummy flies at.
    // A slide that mounts with the outer passes it in: on a mount commit
    // the slide's layout effect runs before the outer's ref is attached.
    const placeholderBoxFor = useEventCallback(
        (index: number, outer?: HTMLElement | null): ImageSize | null => {
            const item = internal.items[index];
            const outerEl = outerRef.current ?? outer ?? null;
            if (!item?.lgSize || !outerEl) {
                return null;
            }
            const rect = outerEl.getBoundingClientRect();
            const { top, bottom } = measureOffsets(outerEl);
            return getPlaceholderBox(
                parseImageSize(item.lgSize, window.innerWidth),
                rect.width,
                rect.height - (top + bottom),
            );
        },
    );
    useIsoLayoutEffect(() => {
        internal.placeholderBoxRef.current = placeholderBoxFor;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const computeOrigin = useEventCallback(
        (
            index: number,
        ): {
            transform: string;
            imageSize: ImageSize;
            /** The flight's numbers, for a spring flight; a plugin's flight carries its own, or none. */
            pose?: OriginPose;
            boxes?: { outer: string; inner: string };
            boxShifts?: {
                outer: { x: number; y: number };
                inner: { x: number; y: number };
            };
            region?: FractionRect;
            dummySrc?: string;
        } | null => {
            if (!settings.zoomFromOrigin) {
                return null;
            }
            const item = internal.items[index];
            const outerEl = outerRef.current;
            if (!item?.lgSize || !outerEl) {
                return null;
            }
            const triggerRect = internal.getOriginRect(index);
            if (!triggerRect) {
                return null;
            }
            const natural = parseImageSize(item.lgSize, window.innerWidth);
            if (!natural) {
                return null;
            }
            const rect = outerEl.getBoundingClientRect();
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
            // Degenerate measurement (zero-sized/hidden viewport, offsets
            // taller than the stage): the shared math would emit a
            // mirrored flight — fall back to the startClass fade instead.
            if (imageSize.width <= 0 || imageSize.height <= 0) {
                return null;
            }
            // A plugin's flight (origin crop) in place of the built-in one.
            const override = internal.originFlightOverrideRef.current?.({
                index,
                trigger: internal.getOriginTrigger(index),
                triggerRect,
                containerRect,
                top,
                bottom,
                imageSize,
            });
            if (override) {
                return { ...override, imageSize };
            }
            const originInput = {
                triggerRect,
                containerRect,
                top,
                bottom,
                imageSize,
            };
            return {
                transform: getOriginTransform(originInput),
                pose: getOriginPose(originInput),
                // The dummy flies at this box: capped at the natural size, so
                // an image smaller than the stage never flies stage-sized.
                imageSize,
            };
        },
    );

    const beginClose = useEventCallback(() => {
        clearOriginSettle();
        internal.emit('onBeforeClose');
        setPhase('closing');
        setComponentsOpen(false);

        const origin = usedZoomRef.current
            ? computeOrigin(state.currentIndex)
            : null;
        // A swipe-to-close release: the gesture hook flies the slide on
        // springs seeded with the release velocity, aimed at the
        // thumbnail's pose or along the throw; the close finishes when
        // they rest.
        const seam = internal.gestureSeam;
        let fling = seam.closeFling;
        seam.closeFling = undefined;
        // A close during the open: the flight turns where it is, with the
        // velocity it has, and starts at once like a fling.
        // A plugin's stage boxes on the close: from rest (or from where an
        // interrupted open left them) to their crop; boxes an open moved
        // that the close has no crop for return to rest.
        const closeBoxes: FlightBoxState[] = (
            origin ? boxShiftsOf(origin) : []
        ).map((shift) => ({
            from: { x: 0, y: 0 },
            velocity: { x: 0, y: 0 },
            target: { x: shift.x, y: shift.y },
        }));
        const running = openFlightRef.current;
        if (running) {
            const elapsed = running.cancel();
            const { values, velocities } = getFlightStateAt(
                running.tracks,
                elapsed,
            );
            openFlightRef.current = null;
            fling = fling ?? {
                pose: { x: values[0]!, y: values[1]!, scale: values[2]! },
                velocity: { x: velocities[0]!, y: velocities[1]! },
            };
            const moved = (running.tracks.length - 4) / 2;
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
        // A button, key or backdrop close with a thumbnail to land on
        // flies on the exit springs too, from rest, after the chrome.
        const springClose = !fling && !!origin && !!springFlightPose(origin);
        const flight =
            fling ??
            (springClose
                ? { pose: { x: 0, y: 0, scale: 1 }, velocity: { x: 0, y: 0 } }
                : undefined);
        // Fly back to the thumbnail, or shrink about the stage centre when
        // there is nothing to fly to (hidden or collapsed trigger, no
        // lgSize, no trigger elements, zoomFromOrigin off).
        const startFlight = () => {
            setExiting(false);
            setVisible(false);
            setOriginAnim({
                index: state.currentIndex,
                transform: origin?.transform ?? getCenterCloseTransform(),
                imageSize: origin?.imageSize,
                boxes: origin?.boxes,
                stage: 'run',
                closing: true,
                toCenter: !origin && !flight,
                fling: !!fling,
                spring: !!flight,
            });
            setZoomFromImage(true);
        };
        const closeDuration = Math.max(
            settings.startAnimationDuration,
            settings.backdropDuration,
        );
        // The chrome leaves first, together and faster than it came (see
        // the stylesheet); the flight starts once it has gone.
        const exitMs = getChromeTiming(
            settings.startAnimationDuration,
            settings.motion,
        ).exitMs;

        if (flight && seam.flyClose) {
            let finished = false;
            const finish = () => {
                if (!finished) {
                    finished = true;
                    finishClose();
                }
            };
            const go = () => {
                startFlight();
                seam.flyClose!(
                    flight,
                    origin?.pose ?? null,
                    finish,
                    closeBoxes,
                );
                // Safety behind the springs' own rest.
                timers.set(finish, (getCloseFlightDuration() + 100) * 4);
            };
            if (fling) {
                // A fling's chrome is already hidden by the drag: the
                // flight starts now.
                go();
            } else {
                setExiting(true);
                timers.set(go, exitMs);
            }
            return;
        }
        setExiting(true);
        timers.set(startFlight, exitMs);
        timers.set(finishClose, exitMs + closeDuration + 100);
    });

    const finishClose = useEventCallback(() => {
        {
            setPhase('closed');
            setExiting(false);
            setOriginAnim(null);
            setZoomFromImage(false);
            setUseStartClass(false);
            setContentOffsets(null);
            usedZoomRef.current = false;
            // Return focus to the element that opened the gallery.
            if (returnFocusRef.current?.isConnected) {
                returnFocusRef.current.focus({ preventScroll: true });
            }
            returnFocusRef.current = null;
            internal.emit('onAfterClose');
        }
    });

    // state.open → phase machine.
    useIsoLayoutEffect(() => {
        if (state.open) {
            if (phase === 'closed' || phase === 'closing') {
                timers.clearAll();
                clearOriginSettle();
                setOriginAnim(null);
                setPhase('pre-open');
            }
        } else if (phase !== 'closed' && phase !== 'closing') {
            beginClose();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state.open]);

    // Entrance timeline, once the portal is in the DOM.
    useIsoLayoutEffect(() => {
        if (phase !== 'pre-open') {
            return;
        }
        setContentOffsets(measureOffsets());

        // Belt for unmount-mid-gesture leaks: no gesture can be live at
        // open, so a lingering seam claim or pointer record is stale.
        internal.gestureSeam.claim(null);
        internal.gestureSeam.pointers = [];

        const origin = computeOrigin(state.currentIndex);
        const start = () => {
            const transform = origin?.transform ?? null;
            usedZoomRef.current = transform !== null;
            setUseStartClass(transform === null);
            const springPose = origin ? springFlightPose(origin) : null;
            setOpenKind(springPose ? 'spring' : origin ? 'css' : 'fade');
            if (origin && springPose) {
                // Flight 2.0: springs on x, y and scale from the thumbnail's
                // pose, starting now; the slide renders no transform of its
                // own while the gesture hook writes the frames.
                const index = state.currentIndex;
                setOriginAnim({
                    index,
                    transform: origin.transform,
                    imageSize: origin.imageSize,
                    boxes: origin.boxes,
                    region: origin.region,
                    dummySrc: origin.dummySrc,
                    stage: 'run',
                    spring: true,
                });
                setZoomFromImage(true);
                // A plugin's stage boxes fly with the slide, on the same
                // springs, from their crop to rest.
                const tracks: FlightTrack[] = [
                    ...getOpenFlightTracks(springPose),
                    ...getBoxFlightTracks(
                        getOpenBoxStates(boxShiftsOf(origin)),
                        MOTION_SPRINGS.flight,
                        MOTION_SPRINGS.flightY,
                    ),
                ];
                const land = () => {
                    openFlightRef.current = null;
                    setOriginAnim(null);
                    // The open is over: the outer is visible, as after a fade.
                    setVisible(true);
                };
                const flyOpen = internal.gestureSeam.flyOpen;
                if (flyOpen) {
                    openFlightRef.current = {
                        tracks,
                        cancel: flyOpen(tracks, land),
                    };
                } else {
                    timers.set(land, getOpenFlightDuration());
                }
            } else if (origin) {
                const index = state.currentIndex;
                setOriginAnim({
                    index,
                    transform: origin.transform,
                    imageSize: origin.imageSize,
                    boxes: origin.boxes,
                    region: origin.region,
                    dummySrc: origin.dummySrc,
                    stage: 'init',
                });
                timers.set(() => {
                    setZoomFromImage(true);
                    setOriginAnim(
                        (anim) => anim && { ...anim, stage: 'armed' },
                    );
                }, 10);
                timers.set(() => {
                    setOriginAnim((anim) => anim && { ...anim, stage: 'run' });
                    const land = () => {
                        originSettleRef.current = null;
                        setOriginAnim(null);
                        // 2.x adds lg-visible once the start animation lands —
                        // the zoom-from-origin path was missing it entirely.
                        setVisible(true);
                    };
                    // Land on the flight's own transitionend (fixed offset as
                    // the no-transition fallback): the transition starts at
                    // the first style recalc after the transform reset, which
                    // the gallery's first layout can push past the offset — a
                    // cached image mounted on the offset swaps in over the
                    // still-scaling thumb.
                    const flying = outerRef.current?.querySelector(
                        '.lg-item.lg-current',
                    );
                    if (flying) {
                        originSettleRef.current = onTransitionSettle(
                            flying,
                            'transform',
                            settings.startAnimationDuration + 100,
                            land,
                        );
                    } else {
                        timers.set(land, settings.startAnimationDuration);
                    }
                }, 110);
            }

            // One clock for the chrome: every piece flips now and enters on
            // its own offset from `--lg-chrome-in`, after the photo.
            timers.set(() => {
                setPhase('opening');
                setComponentsOpen(true);
            }, 10);
            timers.set(() => {
                setPhase('open');
                if (!usedZoomRef.current) {
                    setVisible(true);
                }
            }, 10 + settings.backdropDuration);

            if (settings.trapFocus && isBodyContainer) {
                // Remember where focus came from; restored when the portal
                // unmounts (dialog pattern).
                returnFocusRef.current =
                    document.activeElement instanceof HTMLElement
                        ? document.activeElement
                        : null;
                containerElRef.current?.focus({ preventScroll: true });
            }
            internal.emit('onAfterOpen');
        };
        // The thumbnail the first slide flies with, loaded ahead of the
        // flight: a thumbnail the memory cache no longer holds (a first
        // open on a phone) would be fetched again by the flying element and
        // have nothing to paint for its first frames, the slide flying
        // empty over the backdrop until the photo lands. The wait is
        // invisible (the page still shows the grid) and capped.
        // The slide's own lookup, as the dummy it renders uses.
        const thumbSrc = origin
            ? origin.dummySrc ??
              internal.getDummySrc(state.currentIndex) ??
              undefined
            : undefined;
        if (thumbSrc) {
            const thumb = new Image();
            thumb.src = thumbSrc;
            whenImageHasPixels(thumb, () => {
                if (phaseRef.current === 'pre-open') {
                    start();
                }
            });
        } else {
            start();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase]);

    const bodyLockActive =
        phase === 'pre-open' || phase === 'opening' || phase === 'open';

    useBodyLock(
        bodyLockActive,
        isBodyContainer,
        settings.hideScrollbar,
        settings.resetScrollPosition,
    );

    // Keyboard: ESC close (escKey) and arrow navigation (keyPress) —
    // listener removed on close/unmount.
    const slidesCount = internal.items.length;
    useEffect(() => {
        if (!bodyLockActive || (!settings.escKey && !settings.keyPress)) {
            return;
        }
        const onKeyDown = (event: KeyboardEvent) => {
            if (settings.escKey && event.key === 'Escape') {
                event.preventDefault();
                actions.closeGallery();
            }
            if (settings.keyPress && slidesCount > 1) {
                // Physical arrows follow the reading direction.
                const rtl = settings.direction === 'rtl';
                if (event.key === 'ArrowLeft') {
                    event.preventDefault();
                    (rtl ? actions.nextSlide : actions.prevSlide)();
                } else if (event.key === 'ArrowRight') {
                    event.preventDefault();
                    (rtl ? actions.prevSlide : actions.nextSlide)();
                }
            }
            // Focus trap: Tab cycles within the dialog (2.x trapFocus).
            if (settings.trapFocus && event.key === 'Tab') {
                const containerEl = containerElRef.current;
                if (!containerEl) {
                    return;
                }
                const focusable = getFocusableElements(containerEl);
                if (focusable.length === 0) {
                    event.preventDefault();
                    return;
                }
                const first = focusable[0]!;
                const last = focusable[focusable.length - 1]!;
                const active = document.activeElement;
                const inside =
                    active instanceof Node && containerEl.contains(active);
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
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [
        bodyLockActive,
        settings.escKey,
        settings.keyPress,
        settings.trapFocus,
        slidesCount,
        actions,
    ]);

    // Mousewheel navigation, throttled to one slide per second (2.x parity).
    useEffect(() => {
        if (!bodyLockActive || !settings.mousewheel || slidesCount < 2) {
            return;
        }
        const outerEl = outerRef.current;
        if (!outerEl) {
            return;
        }
        let lastCall = 0;
        // Non-passive on purpose: the gallery owns the wheel while open; the
        // page behind must not scroll.
        const onWheel = (event: WheelEvent) => {
            if (!event.deltaY) {
                return;
            }
            event.preventDefault();
            const now = Date.now();
            if (now - lastCall < 1000) {
                return;
            }
            lastCall = now;
            if (event.deltaY > 0) {
                actions.nextSlide();
            } else {
                actions.prevSlide();
            }
        };
        outerEl.addEventListener('wheel', onWheel, { passive: false });
        return () => outerEl.removeEventListener('wheel', onWheel);
    }, [bodyLockActive, settings.mousewheel, slidesCount, actions]);

    const barsHidden = useHideBars(
        bodyLockActive,
        settings.hideBarsDelay,
        settings.showBarsAfter,
        outerRef,
    );

    // 2.x containerResize: window resizes while open re-measure the media
    // position and notify listeners.
    const onResize = useEventCallback(() => {
        setContentOffsets(measureOffsets());
        setRefitTick((tick) => tick + 1);
        internal.emit('onContainerResize', { index: state.currentIndex });
    });
    useEffect(() => {
        if (!bodyLockActive) {
            return;
        }
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [bodyLockActive, onResize]);

    // Slide transition timeline (2.x makeSlideAnimation).
    const [timeline, setTimeline] = useState<SlideTimeline>({
        shownIndex: state.currentIndex,
        positions: {},
        noTrans: false,
        progressIndex: null,
    });
    const prevShownRef = useRef<number | null>(null);
    const runTransition = useEventCallback(
        (from: number, to: number, direction: SlideDirection) => {
            const start = () => {
                setTimeline({
                    shownIndex: from,
                    positions: {
                        [to]: direction === 'next' ? 'next' : 'prev',
                        [from]: direction === 'next' ? 'prev' : 'next',
                    },
                    noTrans: true,
                    progressIndex: from,
                });
                timers.set(() => {
                    setTimeline((tl) => ({
                        ...tl,
                        shownIndex: to,
                        noTrans: false,
                    }));
                }, 50);
                timers.set(() => {
                    setTimeline((tl) => ({ ...tl, progressIndex: null }));
                    actions.dispatch({ type: 'TRANSITION_END' });
                    internal.gestureSeam.recordRest?.();
                    internal.emit('onAfterSlide', {
                        index: to,
                        prevIndex: from,
                        fromTouch: false,
                        fromThumb: false,
                    });
                }, settings.speed + 100 + settings.slideDelay);
            };
            internal.emit('onBeforeSlide', {
                index: to,
                prevIndex: from,
                fromTouch: false,
                fromThumb: false,
            });
            if (settings.slideDelay > 0) {
                setTimeline((tl) => ({ ...tl, progressIndex: from }));
                timers.set(start, settings.slideDelay);
            } else {
                start();
            }
        },
    );
    const fromTouchRef = useRef(false);
    const [touchSlideMode, setTouchSlideMode] = useState(false);
    // A flight (a navigation the gallery performs itself on the position
    // engine) commits through the touch path with fromTouch false, and
    // its transition ends when the gesture layer settles it, not on a
    // timer.
    const flightCommitRef = useRef(false);
    const pendingSettleRef = useRef<{ from: number; to: number } | null>(null);
    const runTouchTransition = useEventCallback(
        (
            from: number,
            to: number,
            direction: SlideDirection,
            flight: boolean = false,
        ) => {
            // A flight emitted beforeSlide at its commit (see
            // commitTouchNavigation), independent of when this render lands.
            if (!flight) {
                internal.emit('onBeforeSlide', {
                    index: to,
                    prevIndex: from,
                    fromTouch: true,
                    fromThumb: false,
                });
            }
            // 2.x fromTouch path: slides are already positioned by the drag —
            // switch lg-current immediately (no lg-no-trans / 50ms phase) and
            // keep only the incoming-side neighbor positioned.
            const count = state.slidesCount;
            const positions: Record<number, 'prev' | 'next'> = {};
            if (direction === 'prev') {
                let neighbor = to + 1;
                if (neighbor >= count) {
                    neighbor = state.loop && count > 2 ? 0 : -1;
                }
                if (neighbor >= 0 && neighbor !== to) {
                    positions[neighbor] = 'next';
                }
            } else {
                let neighbor = to - 1;
                if (neighbor < 0) {
                    neighbor = state.loop && count > 2 ? count - 1 : -1;
                }
                if (neighbor >= 0 && neighbor !== to) {
                    positions[neighbor] = 'prev';
                }
            }
            setTimeline({
                shownIndex: to,
                positions,
                noTrans: false,
                progressIndex: null,
            });
            if (flight) {
                // Bookkept at the commit itself (see commitTouchNavigation):
                // the engine may rest before this render lands.
                return;
            }
            timers.set(() => {
                actions.dispatch({ type: 'TRANSITION_END' });
                internal.gestureSeam.recordRest?.();
                internal.emit('onAfterSlide', {
                    index: to,
                    prevIndex: from,
                    fromTouch: true,
                    fromThumb: false,
                });
            }, settings.speed + 100);
        },
    );
    // Layout effect, not effect: reopening at another index must correct
    // `timeline.shownIndex` BEFORE the browser paints, or the previous
    // slide flashes as lg-current for a frame on every cross-index reopen.
    useIsoLayoutEffect(() => {
        const fromTouch = fromTouchRef.current;
        fromTouchRef.current = false;
        const flight = flightCommitRef.current;
        flightCommitRef.current = false;
        if (!state.open) {
            prevShownRef.current = null;
            setTimeline({
                shownIndex: state.currentIndex,
                positions: {},
                noTrans: false,
                progressIndex: null,
            });
            return;
        }
        const current = state.currentIndex;
        const previous = prevShownRef.current;
        prevShownRef.current = current;
        if (previous === null || previous === current) {
            setTimeline((tl) => ({ ...tl, shownIndex: current }));
            return;
        }
        // The slide changes, animated or not: a refit of the photo that
        // was current ends (the new slide's rest records at the settle).
        internal.gestureSeam.endRefit?.();
        if (!state.transitioning) {
            // Index changed without animation (e.g. slides prop shrank).
            setTimeline({
                shownIndex: current,
                positions: {},
                noTrans: false,
                progressIndex: null,
            });
            return;
        }
        const direction =
            state.slideDirection ?? (current > previous ? 'next' : 'prev');
        if (fromTouch || flight) {
            runTouchTransition(previous, current, direction, flight);
            return;
        }
        runTransition(previous, current, direction);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state.open, state.currentIndex]);

    // Gesture wiring: position classes at drag start, commit at release.
    const prepareDrag = useEventCallback(() => {
        const count = state.slidesCount;
        const index = state.currentIndex;
        let prevN = index - 1;
        let nextN = index + 1;
        if (state.loop && count > 2) {
            if (index === 0) {
                prevN = count - 1;
            } else if (index === count - 1) {
                nextN = 0;
            }
        }
        const positions: Record<number, 'prev' | 'next'> = {};
        if (prevN >= 0 && prevN < count && prevN !== index) {
            positions[prevN] = 'prev';
        }
        if (nextN >= 0 && nextN < count && nextN !== index && nextN !== prevN) {
            positions[nextN] = 'next';
        }
        setTimeline((tl) => ({ ...tl, positions }));
    });
    /** Position `target` on the side it flies in from, for a flight. */
    const prepareFlight = useEventCallback(
        (target: number, direction: SlideDirection) => {
            setTimeline((tl) => ({
                ...tl,
                positions: { [target]: direction === 'next' ? 'next' : 'prev' },
                noTrans: false,
            }));
        },
    );
    const commitTouchNavigation = useEventCallback(
        (
            target: number,
            direction: SlideDirection,
            flight: boolean = false,
        ) => {
            fromTouchRef.current = !flight;
            flightCommitRef.current = flight;
            if (flight) {
                // The flight's transition ends when the gesture layer settles
                // it; record the pair now, not in the render that follows,
                // which can land after the engine has already rested.
                pendingSettleRef.current = {
                    from: state.currentIndex,
                    to: target,
                };
            }
            // A mode that does not follow the finger animates as slide
            // (2.x adds lg-slide for the release animation); the gesture
            // layer restores it via settleTouchNavigation once its spring
            // settles — a fixed timer here could revert mid-flight.
            if (getDragMode(settings.mode) !== settings.mode) {
                setTouchSlideMode(true);
            }
            const from = state.currentIndex;
            actions.navigate(target, direction, { inFlight: flight });
            if (flight) {
                internal.emit('onBeforeSlide', {
                    index: target,
                    prevIndex: from,
                    fromTouch: false,
                    fromThumb: false,
                });
            }
        },
    );
    // The caption bar follows a drag's travel: the gesture layer swaps it
    // at the midpoint, like the index (null: the current slide).
    const [captionIndex, setCaptionIndex] = useState<number | null>(null);
    const scrubCaption = useEventCallback((index: number | null) => {
        setCaptionIndex(index);
    });
    // The indicators' feed: the counter's column rolls here, the plugins
    // that watch the position (thumbnail ring, pager) paint their own.
    // Styles only, once per frame.
    const onTravel = useEventCallback((travel: IndicatorTravel) => {
        internal.travelRef.current = travel.phase === 'rest' ? null : travel;
        if (settings.counter) {
            internal.counterRoll.render(
                getCounterRoll(travel, settings.motion),
            );
        }
        internal.positionListeners.forEach((listener) => listener(travel));
    });
    // The open photo's rest, at the commit points the gesture hook does
    // not see: the open landed (the slide transitions and loads record
    // where they settle).
    useEffect(() => {
        if (phase === 'open' && visible) {
            internal.gestureSeam.recordRest?.();
        }
    }, [internal, phase, visible]);
    // A relayout of the open photo (a resize, the fullscreen toggle,
    // which resizes too, the inline maximize): once the DOM has the new
    // layout and before it paints, the gesture hook springs the photo
    // to its new fit from where it was. Instant while the open flight
    // or a slide transition runs.
    const refitArmedRef = useRef(false);
    useLayoutEffect(() => {
        if (!refitArmedRef.current) {
            refitArmedRef.current = true;
            return;
        }
        if (phase !== 'open') {
            return;
        }
        internal.gestureSeam.refit?.(
            !visible ||
                !!openFlightRef.current ||
                timeline.progressIndex !== null,
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refitTick, maximized]);

    const settleTouchNavigation = useEventCallback(() => {
        setTouchSlideMode(false);
        const pending = pendingSettleRef.current;
        if (pending) {
            pendingSettleRef.current = null;
            actions.dispatch({ type: 'TRANSITION_END' });
            internal.gestureSeam.recordRest?.();
            internal.emit('onAfterSlide', {
                index: pending.to,
                prevIndex: pending.from,
                fromTouch: false,
                fromThumb: false,
            });
        }
    });
    const gestures = useGalleryGestures({
        outerRef,
        active: bodyLockActive,
        prepareDrag,
        prepareFlight,
        commitTouchNavigation,
        settleTouchNavigation,
        scrubCaption,
        onTravel,
    });

    // Close on tap of the black area around the slide (2.x closeOnTap).
    const mouseDownOnSlideRef = useRef(false);
    const isSlideElement = (target: EventTarget | null): boolean => {
        if (!(target instanceof Element)) {
            return false;
        }
        return ['lg-outer', 'lg-item', 'lg-img-wrap', 'lg-img-rotate'].some(
            (name) => target.classList.contains(name),
        );
    };
    // closeOnTap rides POINTER events, never the synthesized mouse
    // burst iOS fires ~300ms after a tap: that burst can land on the
    // freshly opened overlay (same screen point as the trigger) and
    // close the gallery right after it opened — the reopen bounce.
    const onOuterPointerDown = (event: ReactPointerEvent) => {
        mouseDownOnSlideRef.current = isSlideElement(event.target);
        gestures.onPointerDown(event);
    };
    const onOuterPointerMove = () => {
        mouseDownOnSlideRef.current = false;
    };
    const onOuterPointerUp = (event: ReactPointerEvent) => {
        if (
            settings.closeOnTap &&
            mouseDownOnSlideRef.current &&
            isSlideElement(event.target)
        ) {
            actions.closeGallery();
        }
    };

    // v2 parity: after the first open the container STAYS in the DOM
    // across close/reopen (CSS hides it — `.lg-container` is
    // display:none without `lg-show`). Unmounting the whole portal per
    // open makes iOS Safari re-composite a fresh layer tree while the
    // entrance transitions run, which paints as visible flicker on
    // reopen; class toggles on a persistent tree (what vanilla does)
    // don't.
    if (phase !== 'closed') {
        everOpenedRef.current = true;
    }
    if (!mounted || (phase === 'closed' && !everOpenedRef.current)) {
        return null;
    }

    const portalTarget = container ?? document.body;
    const currentItem = internal.items[state.currentIndex];
    const showIn = phase === 'opening' || phase === 'open';
    const zoomClosing = phase === 'closing' && originAnim?.closing === true;

    const containerClasses = cx(
        'lg-container',
        phase !== 'closed' && 'lg-show',
        className,
        showIn && 'lg-show-in',
        !isBodyContainer && !maximized && 'lg-inline',
    );

    const outerClasses = cx(
        'lg-outer',
        'lg-use-css3',
        'lg-css3',
        settings.mode,
        settings.motion === 'reduced' && 'lg-motion-reduced',
        settings.enableDrag && 'lg-grab',
        internal.items.length < 2 && 'lg-single-item',
        settings.allowMediaOverlap && 'lg-media-overlap',
        useStartClass && settings.startClass,
        zoomFromImage && 'lg-zoom-from-image',
        // A spring close owns the slide's transform: the drag class turns
        // the mode transitions off, rendered here so a re-render of this
        // class list cannot drop it mid-flight.
        originAnim?.spring && originAnim.closing && 'lg-dragging',
        visible && 'lg-visible',
        componentsOpen && 'lg-components-open',
        (barsHidden || (phase === 'closing' && !zoomClosing && !exiting)) &&
            'lg-hide-items',
        (zoomClosing || exiting) && 'lg-closing',
        zoomClosing && originAnim?.toCenter && 'lg-close-to-center',
        timeline.noTrans && 'lg-no-trans',
        touchSlideMode && settings.mode !== 'lg-slide' && 'lg-slide',
        internal.pluginOuterClassNames,
        settings.download &&
            currentItem?.downloadUrl === false &&
            'lg-hide-download',
    );

    const contentStyle: CSSProperties | undefined =
        !settings.allowMediaOverlap && contentOffsets
            ? {
                  top: `${contentOffsets.top}px`,
                  bottom: `${contentOffsets.bottom}px`,
              }
            : undefined;

    // Slide-change announcement for the polite live region. Cleared while
    // closed so reopening at the same slide is a fresh mutation (identical
    // text would not re-announce). Non-string captions (ReactNode) are
    // omitted — only plain text can be voiced.
    const announcement =
        settings.ariaAnnouncements && phase !== 'closed' && currentItem
            ? formatSlideAnnouncement({
                  template: settings.strings.slideAnnouncement,
                  index: state.currentIndex + 1,
                  total: internal.items.length,
                  caption:
                      typeof currentItem.caption === 'string'
                          ? currentItem.caption
                          : undefined,
              })
            : '';

    return createPortal(
        <div
            ref={containerElRef}
            className={containerClasses}
            tabIndex={-1}
            dir={settings.direction === 'rtl' ? 'rtl' : 'ltr'}
            role="dialog"
            aria-modal="true"
            aria-label={
                settings.ariaLabelledby
                    ? undefined
                    : settings.strings.galleryLabel
            }
            aria-labelledby={settings.ariaLabelledby || undefined}
            aria-describedby={settings.ariaDescribedby || undefined}
        >
            <div
                className={cx('lg-backdrop', (showIn || exiting) && 'in')}
                // A spring flight writes the backdrop's opacity per frame:
                // no transition of its own meanwhile.
                style={{
                    transitionDuration: originAnim?.spring
                        ? '0ms'
                        : `${settings.backdropDuration}ms`,
                }}
            />
            {settings.ariaAnnouncements && (
                <div className="lg-announcer" role="status" aria-live="polite">
                    {announcement}
                </div>
            )}
            <div
                ref={setOuterElement}
                className={outerClasses}
                style={chromeVars}
                data-lg-slide-type={
                    currentItem ? getSlideType(currentItem) : undefined
                }
                onPointerDown={onOuterPointerDown}
                onPointerMove={onOuterPointerMove}
                onPointerUp={onOuterPointerUp}
            >
                <div className="lg-content" style={contentStyle}>
                    {wrapSlides(
                        internal.plugins,
                        <Slides
                            timeline={timeline}
                            originAnim={originAnim}
                            cleared={phase === 'closed'}
                        />,
                        originAnim,
                    )}
                    <Controls />
                </div>
                <Toolbar
                    toolbarRef={toolbarRef}
                    onToggleMaximize={() => setMaximized((value) => !value)}
                />
                {settings.captionPosition === 'outer' && (
                    <Caption index={captionIndex ?? state.currentIndex} />
                )}
                <PluginSlots kind="outer" />
                <div className="lg-components">
                    {settings.captionPosition === 'bar' && (
                        <Caption index={captionIndex ?? state.currentIndex} />
                    )}
                    <PluginSlots kind="components" />
                </div>
            </div>
        </div>,
        portalTarget,
    );
}
