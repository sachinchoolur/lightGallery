import {
    useEffect,
    useRef,
    useState,
    type MouseEvent as ReactMouseEvent,
    type PointerEvent as ReactPointerEvent,
    type ReactElement,
} from 'react';
import {
    applyZoom,
    clampPanToStage,
    clampScale,
    getActualSizeButtonClass,
    getActualSizeScale,
    getActualSizeWidth,
    getPanBounds,
    rubberBandPanToStage,
    getRotatedVisualSize,
    getZoomStateAt,
    getZoomToggleTracks,
    MOTION_SPRINGS,
    SCALE_REST,
    SPRING_BOUNCE_DAMPING,
    getPinchScale,
    getPointerAngle,
    getPointerDistance,
    getPointZoomPan,
    getRotatedVisualSizeFor,
    getTwistDelta,
    getTwoFingerPan,
    moveTwist,
    startTwist,
    project,
    getWindowedVelocity,
    pushVelocitySample,
    completesDoubleTap,
    isDoubleTap,
    tapHasMoved,
    type TapRecord,
    getSlideType,
    initialZoomSlice,
    shouldCloseOnPinch,
    type FlightTrack,
    type RotateGesture,
    type TwistState,
    type VelocitySample,
    type ZoomPan,
    type ZoomPose,
    type ZoomSlice,
    type ZoomVelocity,
    zoomDefaultIcons,
} from '@lightgallery/headless';

import { runSprings } from '../../springRunner';
import {
    useGalleryActions,
    useGalleryInternal,
    useGalleryState,
} from '../../context';
import { cx } from '../../cx';
import { useIsoLayoutEffect } from '../../hooks';
import { useCustomIcons } from '../../icons';
import { usePluginSettings } from '../runtime';
import type { LgPlugin, PluginContext, SlideWrapperProps } from '../types';

/**
 * Zoom plugin (2.x `lg-zoom`): toolbar buttons, double-click/tap point
 * zoom, pinch, pan-when-zoomed. Same performance contract as the core
 * gestures: pinch/pan write transforms straight to the DOM; every
 * other motion (a toggle, a release, a settle) runs on springs written
 * frame by frame or handed to the compositor; React state changes only
 * on discrete commits (a landing, a gesture end).
 *
 * DOM deviation vs 2.x (noted in the parity matrix): transforms live
 * on two plugin-owned wrapper divs instead of `.lg-img-wrap`/`.lg-image`
 * + `lg-zoomable` CSS.
 */

export interface ZoomStrings {
    zoomIn: string;
    zoomOut: string;
    viewActualSize: string;
}

export interface ZoomSettings {
    /** Zoom increment per zoom-in/out step. */
    scale: number;
    /** Enable/disable the plugin. */
    zoom: boolean;
    /** Allow zooming beyond the image's actual size. */
    infiniteZoom: boolean;
    /** Show the actual-size button. */
    actualSize: boolean;
    /** Show zoom in/out buttons. */
    showZoomInOutIcons: boolean;
    /**
     * Actual size icons classnames.
     * Specify classnames for both ZoomIn and ZoomOut states
     * You can use `actualSizeIcons: { zoomIn: 'lg-actual-size', zoomOut: 'lg-zoom-out' }`
     * to show actual size icons instead of zoom in and zoom out icons.
     */
    actualSizeIcons: {
        zoomIn: 'lg-zoom-in' | 'lg-actual-size';
        zoomOut: 'lg-zoom-out' | 'lg-actual-size';
    };
    /**
     * Kept for the shared settings surface: this package arms the zoom
     * gestures as soon as the slide's photo is in place (the first
     * slide's at the landing of its opening flight, loaded or not, the
     * thumbnail flying in its place standing in), so the delay has no
     * effect here.
     */
    enableZoomAfter: number;
    /**
     * @deprecated Set these labels on the core `strings` object instead —
     * an explicitly set key here still wins (alias).
     */
    zoomPluginStrings?: Partial<ZoomStrings>;
}

export const zoomSettings: ZoomSettings = {
    scale: 1,
    zoom: true,
    infiniteZoom: true,
    actualSize: true,
    showZoomInOutIcons: false,
    actualSizeIcons: {
        zoomIn: 'lg-zoom-in',
        zoomOut: 'lg-zoom-out',
    },
    enableZoomAfter: 300,
};

/**
 * How far a finger travels on a zoomed photo before it is a pan, px.
 * The origin is re-based by this much when it locks, so the photo never
 * jumps the slop in one frame. A mouse drag has none.
 */
const ZOOM_SWIPE_SLOP = 15;

/**
 * How far two fingers' spread changes before it is a pinch, px. The
 * start spread and midpoint are re-based when it locks.
 */
const PINCH_SLOP = 5;

const clampSlop = (delta: number, slop: number): number =>
    Math.sign(delta) * Math.min(Math.abs(delta), slop);

/** A toggle's destination: where it lands. */
interface ZoomToggle {
    target: ZoomPose;
}

function isImageTarget(target: unknown): boolean {
    return (
        target instanceof HTMLElement && target.classList.contains('lg-image')
    );
}

const ZOOM_IN_EVENT = 'lg-zoom-in';
const ZOOM_OUT_EVENT = 'lg-zoom-out';
const ACTUAL_SIZE_EVENT = 'lg-actual-size';
/** Wrapper → toolbar: the current slide's zoom state changed. */
const ZOOMED_EVENT = 'lg-zoomed';

interface ZoomedDetail {
    zoomed: boolean;
}

function ZoomToolbar(): ReactElement | null {
    const zoomInIcon = useCustomIcons(['zoomIn'], zoomDefaultIcons);
    const zoomOutIcon = useCustomIcons(['zoomOut'], zoomDefaultIcons);
    // The actual-size button carries BOTH zoom icons; its class, which
    // follows the zoom state, picks the one the CSS shows (vanilla
    // swaps the class the same way).
    const actualIcons = useCustomIcons(['zoomIn', 'zoomOut'], zoomDefaultIcons);
    const internal = useGalleryInternal();
    const settings = usePluginSettings<ZoomSettings>();
    const [zoomed, setZoomed] = useState(false);
    useEffect(
        () =>
            internal.events.on(ZOOMED_EVENT, (detail) =>
                setZoomed((detail as ZoomedDetail).zoomed),
            ),
        [internal.events],
    );
    if (!settings.zoom) {
        return null;
    }
    // Zoom in/out and actual size repeat pinch and double-tap; touch
    // devices leave them out through mobileSettings.
    const gestureButtons = settings.showGestureButtons !== false;
    const emit = (name: string) => internal.events.emit(name, undefined);
    return (
        <>
            {gestureButtons && settings.showZoomInOutIcons && (
                <button
                    type="button"
                    aria-label={
                        settings.zoomPluginStrings?.zoomIn ??
                        settings.strings.zoomIn
                    }
                    className={cx('lg-zoom-in lg-icon', zoomInIcon.className)}
                    onClick={() => emit(ZOOM_IN_EVENT)}
                >
                    {zoomInIcon.content}
                </button>
            )}
            {gestureButtons && settings.showZoomInOutIcons && (
                <button
                    type="button"
                    aria-label={
                        settings.zoomPluginStrings?.zoomOut ??
                        settings.strings.zoomOut
                    }
                    className={cx('lg-zoom-out lg-icon', zoomOutIcon.className)}
                    onClick={() => emit(ZOOM_OUT_EVENT)}
                >
                    {zoomOutIcon.content}
                </button>
            )}
            {gestureButtons && settings.actualSize && (
                <button
                    type="button"
                    aria-label={
                        settings.zoomPluginStrings?.viewActualSize ??
                        settings.strings.viewActualSize
                    }
                    className={cx(
                        getActualSizeButtonClass(
                            settings.actualSizeIcons,
                            zoomed,
                        ),
                        'lg-icon',
                        actualIcons.className,
                    )}
                    onClick={() => emit(ACTUAL_SIZE_EVENT)}
                >
                    {actualIcons.content}
                </button>
            )}
        </>
    );
}

function ZoomWrapper({
    item,
    index,
    isCurrent,
    children,
}: SlideWrapperProps): ReactElement {
    const state = useGalleryState();
    const internal = useGalleryInternal();
    const actions = useGalleryActions();
    const settings = usePluginSettings<ZoomSettings>();
    const enabled = settings.zoom && getSlideType(item) === 'image';

    const [zoom, setZoom] = useState<ZoomSlice>(initialZoomSlice);
    const panRef = useRef<HTMLDivElement>(null);
    const scaleElRef = useRef<HTMLDivElement>(null);
    const liveRef = useRef<ZoomSlice>(initialZoomSlice);
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const pointersRef = useRef(new Map<number, ZoomPan>());
    const pinchRef = useRef<{
        /** The two pointer ids the pinch is made of — extra resting
         * fingers must never silently re-pair the gesture. */
        ids: [number, number];
        /** The spread has changed by the slop: the fingers drive the image. */
        locked: boolean;
        startDistance: number;
        startScale: number;
        startPan: ZoomPan;
        startMid: ZoomPan;
        /** Largest scale the gesture reached — the pinch-to-close guard. */
        maxGestureScale: number;
        /** Midpoint's live position — its travel pans the image 1:1. */
        lastMid: ZoomPan;
        /** Midpoint velocity samples — seed the release springs. */
        midSamples: VelocitySample[];
        /** The photo's box at the start: the edge wall the live pan meets, without a layout read per frame. */
        box: {
            imageWidth: number;
            imageHeight: number;
            containerWidth: number;
            containerHeight: number;
            stageBottomExtra: number;
        };
        /**
         * The twist, when the rotate plugin offers one: the finger
         * line's angle through its lock, the resting pose it began
         * from, and the line's angle samples (degrees on x) for the
         * release's angular velocity.
         */
        gesture: RotateGesture | null;
        gestureStart: { angle: number; fit: number };
        twist: TwistState;
        angleSamples: VelocitySample[];
        /** Whether the shrink under fit was free when the twist locked. */
        freeUnderFit: boolean;
    } | null>(null);
    const panDragRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        /** The finger has travelled the slop: it drives the image. */
        moved: boolean;
        slop: number;
        samples: VelocitySample[];
        startPan: ZoomPan;
    } | null>(null);
    const detachRef = useRef<(() => void) | null>(null);
    /**
     * The spring in flight (a toggle, a release, a settle): its tracks,
     * so whatever interrupts it reads the pose and velocity from the
     * closed form and continues from there; its cancel; and the toggle
     * it serves, if any.
     */
    const runRef = useRef<{
        tracks: FlightTrack[];
        cancel: () => number;
        toggle?: ZoomToggle;
    } | null>(null);
    /**
     * A toggle a touch caught mid-flight: the finger holds the image
     * where it is; a tap resumes the toggle, a drag or a pinch keeps
     * the catch.
     */
    const caughtRef = useRef<ZoomToggle | null>(null);
    /** The landing state: what `lg-zoomed` and the actual-size icon show. */
    const zoomedRef = useRef(false);
    /** The touch that may be the first of a double tap (see `isDoubleTap`). */
    const tapRef = useRef<(TapRecord & { pointerId: number }) | null>(null);
    /** The second touch of a double tap, the toggle waiting on its lift. */
    const secondTapRef = useRef<(TapRecord & { pointerId: number }) | null>(
        null,
    );
    const lastTouchToggleRef = useRef(0);
    /** The pinch frame waiting for the next animation frame, if any. */
    const pinchFrameRef = useRef<number | null>(null);

    /**
     * The photo is in the slide: at once for most slides, at the landing
     * of the opening flight for its first slide (the thumbnail flies
     * alone until then). Loaded or not: the thumbnail stands in for the
     * measure.
     */
    const hasImage = () => !!scaleElRef.current?.querySelector('img.lg-image');

    const measure = () => {
        const img =
            scaleElRef.current?.querySelector<HTMLImageElement>('img.lg-image');
        // Before the photo loads it has no box; the thumbnail flying in
        // its place (the first slide of an origin open) is the fitted
        // size the photo takes on load, so a gesture before the load
        // measures the photo the user sees.
        const dummy = img?.offsetWidth
            ? null
            : scaleElRef.current?.querySelector<HTMLElement>('.lg-dummy-img');
        const box = dummy ?? img;
        const slide = panRef.current?.closest<HTMLElement>('.lg-item');
        // The components strip (thumbnails+caption) below the content
        // box vacates when zoomed — the stage-aware clamps let the
        // image ride up until its bottom edge meets the SCREEN bottom.
        const stage = panRef.current?.closest<HTMLElement>('.lg-content');
        const outer = stage?.closest<HTMLElement>('.lg-outer');
        const stageBottomExtra =
            outer && stage
                ? Math.max(
                      0,
                      outer.getBoundingClientRect().bottom -
                          stage.getBoundingClientRect().bottom,
                  )
                : 0;
        // Bounds math runs on the image's VISUAL box: the rotate
        // plugin's wrapper transform swaps the axes at 90°/270° (and
        // shrinks by its fit scale), which layout offsets don't see.
        const rotateWrap = img?.closest<HTMLElement>('.lg-img-rotate');
        const visual = getRotatedVisualSize(
            box?.offsetWidth ?? 0,
            box?.offsetHeight ?? 0,
            rotateWrap?.style.transform,
        );
        return {
            imageWidth: visual.width,
            imageHeight: visual.height,
            // Unrotated layout size — actual-size scale relates
            // natural pixels to the image's own axis.
            layoutImageWidth: box?.offsetWidth ?? 0,
            layoutImageHeight: box?.offsetHeight ?? 0,
            naturalWidth: img?.naturalWidth ?? 0,
            containerWidth: slide?.offsetWidth ?? 0,
            containerHeight: slide?.offsetHeight ?? 0,
            stageBottomExtra,
        };
    };

    const maxScale = () => {
        const { naturalWidth, layoutImageWidth } = measure();
        // `naturalWidth` lies under srcset/sizes (density-corrected to
        // roughly the slot width — actual-size zoom collapses to ~1 on
        // phones); the ladder's largest candidate is the true reference.
        return getActualSizeScale(
            getActualSizeWidth(
                item,
                {
                    width: window.innerWidth,
                    height: window.innerHeight,
                    dpr: window.devicePixelRatio,
                },
                naturalWidth,
            ),
            layoutImageWidth,
        );
    };

    /**
     * The pan clamped into the stage at `scale`, the image's visual box
     * measured, or `visual` (the box a twist's turn settles on, before
     * the wrapper shows it).
     */
    const clampedPan = (
        pan: ZoomPan,
        scale: number,
        visual?: { width: number; height: number },
    ): ZoomPan => {
        const {
            imageWidth,
            imageHeight,
            containerWidth,
            containerHeight,
            stageBottomExtra,
        } = measure();
        return clampPanToStage(
            pan,
            getPanBounds(
                visual?.width ?? imageWidth,
                visual?.height ?? imageHeight,
                containerWidth,
                containerHeight,
                scale,
            ),
            stageBottomExtra,
        );
    };

    const applyLive = (slice: ZoomSlice) => {
        liveRef.current = slice;
        if (panRef.current) {
            panRef.current.style.transform = `translate3d(${slice.pan.x}px, ${slice.pan.y}px, 0)`;
        }
        if (scaleElRef.current) {
            scaleElRef.current.style.transform = `scale3d(${slice.scale}, ${slice.scale}, 1)`;
        }
    };

    const applyPose = (pose: ZoomPose) =>
        applyLive({
            scale: pose.scale,
            pan: { x: pose.x, y: pose.y },
            zoomed: pose.scale > 1,
        });

    const getPose = (): ZoomPose => ({
        scale: liveRef.current.scale,
        x: liveRef.current.pan.x,
        y: liveRef.current.pan.y,
    });

    // The outer's lg-zoomed class and the toolbar's actual-size button
    // follow the same state (vanilla toggles both in beginZoom/resetZoom).
    const publishZoomed = (zoomed: boolean) => {
        internal.layout.setOuterClass('lg-zoomed', zoomed);
        internal.events.emit(ZOOMED_EVENT, { zoomed } as ZoomedDetail);
    };

    /**
     * The landing state, set when a motion starts (vanilla's
     * beginZoom): the outer's class, the icon, and the core's swipe
     * standing down while zoomed (2.x `touchAction`).
     */
    const setLanding = (zoomed: boolean) => {
        zoomedRef.current = zoomed;
        publishZoomed(zoomed);
        internal.gestureSeam.claim(zoomed ? 'zoomSwipe' : null);
    };

    /**
     * Stop a running spring; the image and the live state hold the pose
     * it had reached. Returns the velocity there (nothing without a
     * run), so a toggle that interrupts the spring continues the motion.
     * A toggle stopped this way is kept as caught: a tap resumes it.
     */
    const stopSpring = (): ZoomVelocity | undefined => {
        const run = runRef.current;
        if (!run) {
            return undefined;
        }
        runRef.current = null;
        const elapsed = run.cancel();
        // The cancel wrote the sampled frame; the closed form is exact.
        const state = getZoomStateAt(run.tracks, elapsed);
        applyPose(state.pose);
        caughtRef.current = run.toggle ?? null;
        return state.velocity;
    };

    /**
     * Run springs on scale, x and y (in that order), the two wrappers
     * handed to the compositor, the first frame written at once. One
     * run at a time: a new one stops the one in flight. The commit at
     * completion is visually a no-op that lands the React state.
     */
    const runZoom = (
        tracks: FlightTrack[],
        onDone: () => void,
        toggle?: ZoomToggle,
    ) => {
        stopSpring();
        caughtRef.current = null;
        applyPose({
            scale: tracks[0]!.from,
            x: tracks[1]!.from,
            y: tracks[2]!.from,
        });
        const run = { tracks, cancel: () => 0, toggle };
        run.cancel = runSprings(
            tracks,
            ([scale, x, y]) => applyPose({ scale: scale!, x: x!, y: y! }),
            () => {
                if (runRef.current === run) {
                    runRef.current = null;
                }
                onDone();
            },
            {
                elements: [panRef.current, scaleElRef.current],
                // The compositor plays the frames; the live state follows
                // them so a reader mid-run (a tap's settle, a gesture
                // start) sees where the image is, not where the run began.
                onTick: ([scale, x, y]) => {
                    liveRef.current = {
                        scale: scale!,
                        pan: { x: x!, y: y! },
                        zoomed: scale! > 1,
                    };
                },
            },
        );
        runRef.current = run;
    };

    const commit = (scale: number, pan: ZoomPan) => {
        const cfg = settingsRef.current;
        const max = maxScale();
        const clamped = clampScale(scale, max, cfg.infiniteZoom);
        const next = applyZoom(
            liveRef.current,
            clamped,
            clampedPan(pan, clamped),
            max,
            cfg.infiniteZoom,
        );
        // Inline styles first — React's style diffing compares against
        // its own last render, not the live writes, so a commit that
        // matches the previous committed state would otherwise skip the
        // DOM write and strand the gesture's last live transform.
        applyLive(next);
        setZoom(next);
        setLanding(next.zoomed);
    };

    /**
     * Take the image to `target` on springs from the pose it shows (a
     * toggle: a double tap, a double click, the zoom buttons, actual
     * size), continuing with `velocity` when the toggle interrupted a
     * running spring. The landing state shows at once; the React state
     * lands at rest. With motion reduced the target is written at once.
     */
    const zoomTo = (target: ZoomPose, velocity?: ZoomVelocity) => {
        const pan = { x: target.x, y: target.y };
        setLanding(target.scale > 1);
        if (settingsRef.current.motion === 'reduced') {
            stopSpring();
            caughtRef.current = null;
            commit(target.scale, pan);
            return;
        }
        runZoom(
            getZoomToggleTracks(getPose(), target, velocity),
            () => commit(target.scale, pan),
            { target },
        );
    };

    /**
     * Spring from the pose shown into the bounds at `scale` (a tap
     * that held a release mid-glide, a cancelled pointer, a relayout),
     * `velocity` seeding the pan and a soft bounce where the clamp cut
     * its glide.
     */
    const settleTo = (
        scale: number,
        glide: ZoomPan,
        velocity: ZoomPan = { x: 0, y: 0 },
        visual?: { width: number; height: number },
    ) => {
        const pan = clampedPan(glide, scale, visual);
        setLanding(scale > 1);
        runZoom(
            [
                {
                    ...MOTION_SPRINGS.glide,
                    ...SCALE_REST,
                    from: liveRef.current.scale,
                    velocity: 0,
                    target: scale,
                },
                {
                    ...MOTION_SPRINGS.glide,
                    from: liveRef.current.pan.x,
                    velocity: velocity.x,
                    target: pan.x,
                    dampingRatio: pan.x !== glide.x ? SPRING_BOUNCE_DAMPING : 1,
                },
                {
                    ...MOTION_SPRINGS.glide,
                    from: liveRef.current.pan.y,
                    velocity: velocity.y,
                    target: pan.y,
                    dampingRatio: pan.y !== glide.y ? SPRING_BOUNCE_DAMPING : 1,
                },
            ],
            () => commit(scale, pan),
        );
    };

    const reset = () => {
        stopSpring();
        caughtRef.current = null;
        pointersRef.current.clear();
        pinchRef.current?.gesture?.cancel();
        pinchRef.current = null;
        cancelPinchFrame();
        panDragRef.current = null;
        detachRef.current?.();
        detachRef.current = null;
        // Inline write first — React's style diffing skips a commit that
        // matches its last render even when a gesture or spring left a
        // different live transform in the DOM.
        applyLive(initialZoomSlice);
        setZoom(initialZoomSlice);
        setLanding(false);
    };

    const stepZoom = (delta: number) => {
        // A spring in flight (a settle, a release, another toggle) hands
        // its pose and velocity on: the toggle continues the motion.
        const velocity = stopSpring();
        caughtRef.current = null;
        const previous = liveRef.current;
        const target = clampScale(
            previous.scale + delta,
            maxScale(),
            settingsRef.current.infiniteZoom,
        );
        // Zoom about the center: the pan scales with the ratio.
        const pan = clampedPan(
            getPointZoomPan(
                { x: 0, y: 0 },
                previous.pan,
                previous.scale,
                target,
            ),
            target,
        );
        zoomTo({ scale: target, x: pan.x, y: pan.y }, velocity);
    };

    const toggleActualSize = (point: ZoomPan) => {
        const velocity = stopSpring();
        caughtRef.current = null;
        // The second tap of a double tap opened a pan session; the
        // double tap is the gesture, so that session ends here: its
        // move and release must not write over the toggle.
        panDragRef.current = null;
        const previous = liveRef.current;
        if (zoomedRef.current) {
            zoomTo({ scale: 1, x: 0, y: 0 }, velocity);
            return;
        }
        const target = clampScale(maxScale(), maxScale(), true);
        const pan = clampedPan(
            getPointZoomPan(point, previous.pan, previous.scale, target),
            target,
        );
        zoomTo({ scale: target, x: pan.x, y: pan.y }, velocity);
    };

    // Toolbar buttons drive the current slide's wrapper via the event bus.
    useEffect(() => {
        if (!isCurrent || !enabled) {
            return;
        }
        const offs = [
            internal.events.on(ZOOM_IN_EVENT, () =>
                stepZoom(settingsRef.current.scale),
            ),
            internal.events.on(ZOOM_OUT_EVENT, () =>
                stepZoom(-settingsRef.current.scale),
            ),
            internal.events.on(ACTUAL_SIZE_EVENT, () =>
                toggleActualSize({ x: 0, y: 0 }),
            ),
        ];
        return () => offs.forEach((off) => off());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isCurrent, enabled]);

    // Reset when the slide stops being current (2.x resets on slide change).
    useEffect(() => {
        if (!isCurrent) {
            reset();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isCurrent]);
    // Close while zoomed: vanilla strips the zoom styles in the same
    // frame the zoom-from-origin shrink starts (closeGallery →
    // resetZoom), so the image flies back to the trigger at fit scale,
    // or from the pose a pinch handed to the close. Layout effect: it
    // must land before the outlet's close flight paints its first frame.
    useIsoLayoutEffect(() => {
        if (!state.open) {
            reset();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state.open]);
    // A relayout (a resize, an orientation change) under a zoom: a
    // release spring left running would finish at the OLD layout's
    // clamp target, so it stops and the image springs into the fresh
    // bounds from where it is. A caught toggle aimed at the old layout
    // and is dropped; a toggle in flight goes on to its scale from the
    // centre, the pan it aimed at being stale too.
    useEffect(() => {
        if (!enabled || !isCurrent) {
            return;
        }
        const onResize = () => {
            const toggle = runRef.current?.toggle;
            if (!runRef.current && !liveRef.current.zoomed) {
                return;
            }
            stopSpring();
            caughtRef.current = null;
            if (toggle) {
                zoomTo({ scale: toggle.target.scale, x: 0, y: 0 });
                return;
            }
            const live = liveRef.current;
            settleTo(
                clampScale(
                    live.scale,
                    maxScale(),
                    settingsRef.current.infiniteZoom,
                ),
                live.pan,
            );
        };
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [enabled, isCurrent]);
    useEffect(
        () => () => {
            runRef.current?.cancel();
            detachRef.current?.();
            cancelPinchFrame();
            // The seam claim is taken at pinch FORMATION — before
            // `zoomed` is true, and a toggle's first frames sit at fit
            // with the landing claimed. Unmounting mid-gesture (close with
            // fingers down) must release it, or core swipe stays stood
            // down after reopen. Guarded to this wrapper's own gesture
            // so an off-window slide unmounting cannot free another
            // slide's live claim.
            if (
                zoomedRef.current ||
                liveRef.current.zoomed ||
                pinchRef.current ||
                panDragRef.current
            ) {
                publishZoomed(false);
                internal.gestureSeam.claim(null);
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [],
    );

    const eventPoint = (event: {
        clientX: number;
        clientY: number;
    }): ZoomPan => {
        // Anchor to the gesture-STABLE content box, not the slide: the
        // slide's rect equals the content rect at rest, but the slide
        // itself transforms during core drags/nav springs — measuring
        // against it would leak the drag displacement 1:1 into the
        // fused pinch pan when a pinch starts mid-drag.
        const stage = panRef.current?.closest<HTMLElement>('.lg-content');
        const rect = stage?.getBoundingClientRect();
        if (!rect) {
            return { x: 0, y: 0 };
        }
        return {
            x: event.clientX - (rect.left + rect.width / 2),
            y: event.clientY - (rect.top + rect.height / 2),
        };
    };

    /**
     * The pinch, applied once per animation frame from both fingers'
     * latest positions. Each finger's pointermove arrives on its own, so
     * a frame computed on every event sees one finger moved and the
     * other not yet: the midpoint zigzags by half a step, the lock
     * re-bases on the zigzag, the image wobbles with it, and the release
     * reads it as momentum. Pointer events are frame-aligned, so the
     * frame costs no latency. Only the tracked pair drives the pinch; a
     * member that just lifted is handled by onUp's re-baseline.
     */
    const applyPinchFrame = () => {
        const pinch = pinchRef.current;
        const pointers = pointersRef.current;
        if (!pinch) {
            return;
        }
        const a = pointers.get(pinch.ids[0]);
        const b = pointers.get(pinch.ids[1]);
        if (!a || !b) {
            return;
        }
        const distance = getPointerDistance(a, b);
        const currentMid = eventPoint({
            clientX: (a.x + b.x) / 2,
            clientY: (a.y + b.y) / 2,
        });
        const wasTwisted = !!pinch.gesture && pinch.twist.locked;
        pinch.twist = moveTwist(pinch.twist, getPointerAngle(a, b));
        pinch.angleSamples = pushVelocitySample(pinch.angleSamples, {
            x: pinch.twist.last,
            y: 0,
            t: Date.now(),
        });
        // A twist past its lock is a gesture too, with or without a
        // change of spread.
        const twisted = !!pinch.gesture && pinch.twist.locked;
        // With pinch-to-close armed (setting on, closable, gesture
        // never over fit) the under-fit squeeze is free, the shrink
        // is the close affordance; otherwise it resists with the
        // rubber band.
        const closeArmed =
            settingsRef.current.pinchToClose &&
            settingsRef.current.closable &&
            pinch.maxGestureScale <= 1;
        if (twisted && !wasTwisted) {
            // The twist locks: the projection re-bases on the pose
            // shown, so the pan the twist frees continues from the
            // walled one instead of jumping to where the free
            // projection would have put it; and the band under fit
            // stays what it was.
            pinch.freeUnderFit = closeArmed;
            pinch.startDistance = distance;
            pinch.startMid = currentMid;
            pinch.startPan = liveRef.current.pan;
            pinch.startScale = liveRef.current.scale;
        }
        if (!pinch.locked) {
            if (
                Math.abs(distance - pinch.startDistance) <= PINCH_SLOP &&
                !twisted
            ) {
                return;
            }
            pinch.locked = true;
            // The pinch takes over from a caught toggle.
            caughtRef.current = null;
            // Re-base at the lock: the scale leaves the start
            // scale from this spread and the pan from this
            // midpoint, instead of jumping the slop's worth of
            // ratio and travel in one frame.
            pinch.startDistance = distance;
            pinch.startMid = currentMid;
            pinch.midSamples = [];
        }
        // A twist disarms the close (the release verdict), but keeps
        // the band under fit as it was at the lock.
        const scale = getPinchScale(
            pinch.startDistance,
            distance,
            pinch.startScale,
            maxScale(),
            settingsRef.current.infiniteZoom,
            twisted ? pinch.freeUnderFit : closeArmed,
        );
        pinch.maxGestureScale = Math.max(pinch.maxGestureScale, scale);
        // Anchor the zoom to the pinch's focal point and follow
        // the fingers: the midpoint's travel pans the image 1:1
        // (fused zoom-and-pan).
        pinch.lastMid = currentMid;
        pinch.midSamples = pushVelocitySample(pinch.midSamples, {
            x: currentMid.x,
            y: currentMid.y,
            t: Date.now(),
        });
        // The twist turns the photo about the fingers: the rotate
        // plugin's wrapper takes the angle, the pan keeps the image
        // point between them.
        const delta = twisted ? getTwistDelta(pinch.twist) : 0;
        if (twisted) {
            pinch.gesture!.move(delta);
        }
        const pan = getTwoFingerPan(
            currentMid,
            pinch.startMid,
            pinch.startPan,
            pinch.startScale,
            scale,
            delta,
        );
        // Zoomed, the pan meets the edge wall live, the bounds at this
        // frame's scale from the start box: the fingers feel the stage's
        // edge and the release has little left to settle, instead of the
        // photo jumping into the bounds once they lift. Under fit the
        // pan stays free: the shrink follows the fingers (the close
        // affordance). A stage without a size (hidden) has no wall. Nor
        // has a twist: it turns the photo about the fingers, and a wall
        // built for the unrotated box would pull it off them and jump at
        // fit; the release clamps into the settled pose.
        const { box } = pinch;
        const shown =
            scale > 1 &&
            !twisted &&
            box.containerWidth > 0 &&
            box.containerHeight > 0
                ? rubberBandPanToStage(
                      pan,
                      getPanBounds(
                          box.imageWidth,
                          box.imageHeight,
                          box.containerWidth,
                          box.containerHeight,
                          scale,
                      ),
                      box.stageBottomExtra,
                      box.containerWidth,
                      box.containerHeight,
                  )
                : pan;
        applyLive({
            ...liveRef.current,
            scale,
            pan: shown,
            zoomed: scale > 1,
        });
    };
    const schedulePinchFrame = () => {
        if (pinchFrameRef.current !== null) {
            return;
        }
        pinchFrameRef.current = requestAnimationFrame(() => {
            pinchFrameRef.current = null;
            applyPinchFrame();
        });
    };
    const cancelPinchFrame = () => {
        if (pinchFrameRef.current === null) {
            return;
        }
        cancelAnimationFrame(pinchFrameRef.current);
        pinchFrameRef.current = null;
    };
    /** A release reads the fingers' final positions: a pending frame applies first. */
    const flushPinchFrame = () => {
        if (pinchFrameRef.current === null) {
            return;
        }
        cancelPinchFrame();
        applyPinchFrame();
    };

    const attachWindowListeners = () => {
        if (detachRef.current) {
            return;
        }
        const onMove = (event: PointerEvent) => {
            const pointers = pointersRef.current;
            if (!pointers.has(event.pointerId)) {
                return;
            }
            pointers.set(event.pointerId, {
                x: event.clientX,
                y: event.clientY,
            });
            const tap = tapRef.current;
            if (
                tap &&
                !tap.moved &&
                tap.pointerId === event.pointerId &&
                tapHasMoved(tap, event.clientX, event.clientY)
            ) {
                tap.moved = true;
            }
            const second = secondTapRef.current;
            if (
                second &&
                second.pointerId === event.pointerId &&
                tapHasMoved(second, event.clientX, event.clientY)
            ) {
                // A pan, not a tap.
                secondTapRef.current = null;
            }
            const pinch = pinchRef.current;
            if (pinch && pointers.size >= 2) {
                schedulePinchFrame();
                return;
            }
            const drag = panDragRef.current;
            if (drag && event.pointerId === drag.pointerId) {
                drag.samples = pushVelocitySample(drag.samples, {
                    x: event.clientX,
                    y: event.clientY,
                    t: Date.now(),
                });
                if (!drag.moved) {
                    const dx = event.clientX - drag.startX;
                    const dy = event.clientY - drag.startY;
                    if (
                        Math.abs(dx) <= drag.slop &&
                        Math.abs(dy) <= drag.slop
                    ) {
                        return;
                    }
                    drag.moved = true;
                    // Re-base the origin by the slop: the image starts
                    // moving from where it is and trails the finger by
                    // the slop, instead of jumping it in one frame.
                    drag.startX += clampSlop(dx, drag.slop);
                    drag.startY += clampSlop(dy, drag.slop);
                }
                const {
                    imageWidth,
                    imageHeight,
                    containerWidth,
                    containerHeight,
                    stageBottomExtra,
                } = measure();
                const bounds = getPanBounds(
                    imageWidth,
                    imageHeight,
                    containerWidth,
                    containerHeight,
                    liveRef.current.scale,
                );
                // Past the bounds the finger meets the edge wall; the
                // release clamps back inside.
                const pan = rubberBandPanToStage(
                    {
                        x: drag.startPan.x + (event.clientX - drag.startX),
                        y: drag.startPan.y + (event.clientY - drag.startY),
                    },
                    bounds,
                    stageBottomExtra,
                    containerWidth,
                    containerHeight,
                );
                applyLive({ ...liveRef.current, pan });
            }
        };
        const onUp = (event: PointerEvent) => {
            const pointers = pointersRef.current;
            if (!pointers.has(event.pointerId)) {
                return;
            }
            flushPinchFrame();
            pointers.delete(event.pointerId);
            if (tapRef.current?.pointerId === event.pointerId) {
                tapRef.current.lifted = true;
            }
            const second = secondTapRef.current;
            if (second?.pointerId === event.pointerId) {
                secondTapRef.current = null;
                if (
                    event.type === 'pointerup' &&
                    completesDoubleTap(second, Date.now())
                ) {
                    // The double tap: the toggle, anchored at the tap.
                    // The pan session this finger opened ends with it.
                    lastTouchToggleRef.current = Date.now();
                    toggleActualSize(
                        eventPoint({ clientX: second.x, clientY: second.y }),
                    );
                }
            }
            const pinch = pinchRef.current;
            if (
                pinch &&
                pinch.ids.includes(event.pointerId) &&
                pointers.size >= 2
            ) {
                // A pair finger lifted while another finger rests:
                // re-baseline onto the surviving pair — silently
                // re-pairing to map order would leap the midpoint 1:1
                // and poison the release velocity.
                const survivor =
                    pinch.ids[0] === event.pointerId
                        ? pinch.ids[1]
                        : pinch.ids[0];
                const otherId = [...pointers.keys()].find(
                    (id) => id !== survivor,
                )!;
                const a = pointers.get(survivor)!;
                const b = pointers.get(otherId)!;
                const mid = eventPoint({
                    clientX: (a.x + b.x) / 2,
                    clientY: (a.y + b.y) / 2,
                });
                pinch.ids = [survivor, otherId];
                pinch.startDistance = getPointerDistance(a, b);
                pinch.startScale = liveRef.current.scale;
                pinch.startPan = liveRef.current.pan;
                pinch.startMid = mid;
                pinch.lastMid = mid;
                pinch.midSamples = [{ x: mid.x, y: mid.y, t: Date.now() }];
                // The twist carries on from the new line, its turn kept.
                const angle = getPointerAngle(a, b);
                pinch.twist = {
                    base: angle - getTwistDelta(pinch.twist),
                    last: angle,
                    locked: pinch.twist.locked,
                    offset: 0,
                };
                pinch.angleSamples = [{ x: angle, y: 0, t: Date.now() }];
                return;
            }
            if (pinch && !pinch.ids.includes(event.pointerId)) {
                // A resting extra finger lifted — the pinch continues.
                return;
            }
            if (pinch && pointers.size < 2) {
                pinchRef.current = null;
                cancelPinchFrame();
                // The twist settles first: the release math below
                // projects the pan through the pose its turn lands on,
                // with the quarter turn and the refit it brings.
                const cancelled = event.type !== 'pointerup';
                const twisted = !!pinch.gesture && pinch.twist.locked;
                let settled: { angle: number; fit: number } | undefined;
                if (pinch.gesture) {
                    if (cancelled || !pinch.locked) {
                        pinch.gesture.cancel();
                    } else {
                        // A pinch that never twisted hands no angular
                        // momentum over: its drift would wobble the photo.
                        settled = pinch.gesture.end(
                            twisted ? getTwistDelta(pinch.twist) : 0,
                            twisted
                                ? getWindowedVelocity(
                                      pinch.angleSamples,
                                      Date.now(),
                                  ).x
                                : 0,
                        );
                    }
                }
                const turn = settled
                    ? settled.angle - pinch.gestureStart.angle
                    : 0;
                const fitRatio = settled
                    ? settled.fit / (pinch.gestureStart.fit || 1)
                    : 1;
                const settledVisual = settled
                    ? (() => {
                          const layout = measure();
                          return getRotatedVisualSizeFor(
                              layout.layoutImageWidth,
                              layout.layoutImageHeight,
                              settled.angle,
                              settled.fit,
                          );
                      })()
                    : undefined;
                const held = caughtRef.current;
                if (!pinch.locked && held) {
                    // Two fingers that never pinched: the toggle they
                    // caught goes on, as after a tap.
                    caughtRef.current = null;
                    zoomTo(held.target);
                } else {
                    const midVelocity = getWindowedVelocity(
                        pinch.midSamples,
                        Date.now(),
                    );
                    if (
                        shouldCloseOnPinch({
                            scale: liveRef.current.scale,
                            maxGestureScale: pinch.maxGestureScale,
                            pinchToClose: settingsRef.current.pinchToClose,
                            closable: settingsRef.current.closable,
                            twisted,
                        })
                    ) {
                        // The close flight continues from the pinched pose
                        // with the midpoint's velocity: the image is centred
                        // in the slide, so the zoom's scale and pan are the
                        // slide's. The close strips the zoom styles in the
                        // frame the slide takes the pose over, so nothing
                        // snaps back to fit first.
                        internal.gestureSeam.claim(null);
                        internal.gestureSeam.closeFling = {
                            pose: getPose(),
                            velocity: midVelocity,
                        };
                        actions.closeGallery();
                        return;
                    }
                    // Pinch release snaps into [1, actual size] regardless of
                    // infiniteZoom (2.x pinch touchend rule — the setting
                    // governs button zoom only). The pan is recomputed through
                    // the same focal anchor — carried to the midpoint's last
                    // position and projected along its momentum — clamped
                    // into the landed scale's bounds. Velocity-seeded springs
                    // animate the snap (bounce only where the clamp cut the
                    // glide).
                    const target = clampScale(
                        liveRef.current.scale,
                        maxScale(),
                        false,
                    );
                    const basePan = getTwoFingerPan(
                        pinch.lastMid,
                        pinch.startMid,
                        pinch.startPan,
                        pinch.startScale,
                        target * fitRatio,
                        turn,
                    );
                    settleTo(
                        target,
                        {
                            x: basePan.x + project(midVelocity.x),
                            y: basePan.y + project(midVelocity.y),
                        },
                        midVelocity,
                        settledVisual,
                    );
                }
            }
            const drag = panDragRef.current;
            if (drag && event.pointerId === drag.pointerId) {
                panDragRef.current = null;
                const caught = caughtRef.current;
                caughtRef.current = null;
                if (caught && !drag.moved) {
                    // The touch caught a toggle and never dragged: a tap
                    // lets it finish, toward the target it had.
                    zoomTo(caught.target);
                } else if (caught) {
                    // The finger had the toggle's pan; its scale finishes
                    // now, to the target the toggle had, the pan carried
                    // along (the image point under the stage centre kept)
                    // and clamped at that scale.
                    const velocity =
                        event.type === 'pointerup'
                            ? getWindowedVelocity(drag.samples, Date.now())
                            : { x: 0, y: 0 };
                    const current = liveRef.current.pan;
                    const scale = caught.target.scale;
                    const pan = clampedPan(
                        getPointZoomPan(
                            { x: 0, y: 0 },
                            {
                                x: current.x + project(velocity.x),
                                y: current.y + project(velocity.y),
                            },
                            liveRef.current.scale,
                            scale,
                        ),
                        scale,
                    );
                    zoomTo(
                        { scale, x: pan.x, y: pan.y },
                        { scale: 0, x: velocity.x, y: velocity.y },
                    );
                } else {
                    // Project the release momentum, clamp into the pan
                    // bounds, then spring there seeded with the live
                    // velocity — bouncing only against a clamped bound.
                    // A cancelled pointer settles where it is. The scale
                    // settles too (2.x settleIntoBounds): a plain tap
                    // lands here after killing a release spring
                    // mid-glide, and the stranded scale — above the cap
                    // unless infiniteZoom lifts it — would otherwise
                    // survive the commit.
                    const velocity =
                        drag.moved && event.type === 'pointerup'
                            ? getWindowedVelocity(drag.samples, Date.now())
                            : { x: 0, y: 0 };
                    const current = liveRef.current.pan;
                    settleTo(
                        clampScale(
                            liveRef.current.scale,
                            maxScale(),
                            settingsRef.current.infiniteZoom,
                        ),
                        {
                            x: current.x + project(velocity.x),
                            y: current.y + project(velocity.y),
                        },
                        velocity,
                    );
                }
            }
            if (pointers.size === 0) {
                detachRef.current?.();
                detachRef.current = null;
            }
        };
        window.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        detachRef.current = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
    };

    const onPointerDown = (event: ReactPointerEvent) => {
        if (!enabled || !isCurrent || !hasImage()) {
            return;
        }
        const pointers = pointersRef.current;
        pointers.set(event.pointerId, {
            x: event.clientX,
            y: event.clientY,
        });
        // Every insert gets its removal path: onUp/onCancel must be live
        // for this pointer or the ledger leaks a phantom that corrupts
        // the next gesture.
        attachWindowListeners();

        if (pointers.size === 2 && event.pointerType === 'touch') {
            // The forming pinch takes over whatever was settling; a
            // caught toggle stays caught until the pinch locks (two
            // fingers that never pinch let it go on).
            stopSpring();
            const ids = [...pointers.keys()] as [number, number];
            const [a, b] = [...pointers.values()];
            const startMid = eventPoint({
                clientX: (a!.x + b!.x) / 2,
                clientY: (a!.y + b!.y) / 2,
            });
            // The rotate plugin's twist, when offered: its begin lands
            // a turn in flight, so the box below measures the resting
            // pose.
            const gesture = internal.rotateGesture.current;
            const resting = gesture?.begin(index);
            const angle = getPointerAngle(a!, b!);
            pinchRef.current = {
                ids,
                locked: false,
                startDistance: getPointerDistance(a!, b!),
                startScale: liveRef.current.scale,
                startPan: liveRef.current.pan,
                startMid,
                maxGestureScale: liveRef.current.scale,
                lastMid: startMid,
                midSamples: [{ x: startMid.x, y: startMid.y, t: Date.now() }],
                box: measure(),
                gesture: resting ? gesture : null,
                gestureStart: resting ?? { angle: 0, fit: 1 },
                twist: startTwist(angle),
                angleSamples: [{ x: angle, y: 0, t: Date.now() }],
                freeUnderFit: false,
            };
            panDragRef.current = null;
            tapRef.current = null;
            secondTapRef.current = null;
            internal.gestureSeam.claim('pinch');
            return;
        }

        // The double tap for touch (mouse uses onDoubleClick), gated to
        // the image itself (2.x `hasClass('lg-image')`), as the
        // platform's own: the touch before was a tap (it lifted without
        // travelling), this one lands near it soon after, and the toggle
        // fires when it lifts still (onUp). A second touch that travels
        // is a pan from its first move: the pan session below opens as
        // usual. So a quick second pan, a tap that stops a glide and the
        // pan after it, or two flicks in a row never toggle the zoom.
        if (
            event.pointerType === 'touch' &&
            pointers.size === 1 &&
            isImageTarget(event.target)
        ) {
            const point = {
                x: event.clientX,
                y: event.clientY,
                t: Date.now(),
                pointerId: event.pointerId,
                moved: false,
                lifted: false,
            };
            if (isDoubleTap(tapRef.current, point)) {
                tapRef.current = null;
                secondTapRef.current = point;
                // 2.x prevents the second touchstart's default: without
                // this the browser synthesizes click + dblclick after the
                // double tap, and onDoubleClick toggles straight back to
                // fit.
                event.preventDefault();
            } else {
                secondTapRef.current = null;
                tapRef.current = point;
            }
        } else {
            tapRef.current = null;
            secondTapRef.current = null;
        }

        // Grab-in-flight: a touch or a press on a zoomed photo holds a
        // running spring where it is; a toggle it caught resumes on a
        // tap, a drag keeps the catch. A tap on an un-zoomed image must
        // not kill the under-fit reset spring — nothing would restore
        // the stranded position.
        if (liveRef.current.zoomed && pointers.size === 1) {
            stopSpring();
            event.stopPropagation();
            panDragRef.current = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                moved: false,
                slop: event.pointerType === 'touch' ? ZOOM_SWIPE_SLOP : 0,
                samples: [
                    { x: event.clientX, y: event.clientY, t: Date.now() },
                ],
                startPan: liveRef.current.pan,
            };
        }
    };

    const onDoubleClick = (event: ReactMouseEvent) => {
        if (!enabled || !isCurrent || !hasImage()) {
            return;
        }
        if (!isImageTarget(event.target)) {
            return;
        }
        // Synthesized dblclick trailing a touch double-tap (belt for
        // browsers that fire it despite the canceled pointerdown).
        if (Date.now() - lastTouchToggleRef.current < 700) {
            return;
        }
        toggleActualSize(eventPoint(event));
    };

    if (!enabled) {
        return <>{children}</>;
    }

    return (
        <div
            ref={panRef}
            className="lg-zoom-pan"
            style={{
                position: 'absolute',
                inset: 0,
                transform: `translate3d(${zoom.pan.x}px, ${zoom.pan.y}px, 0)`,
            }}
            onPointerDown={onPointerDown}
            onDoubleClick={onDoubleClick}
        >
            <div
                ref={scaleElRef}
                className="lg-zoom-scale"
                style={{
                    position: 'absolute',
                    inset: 0,
                    transform: `scale3d(${zoom.scale}, ${zoom.scale}, 1)`,
                    transformOrigin: 'center center',
                }}
            >
                {children}
            </div>
        </div>
    );
}

function useZoomPlugin(ctx: PluginContext): void {
    const enabled = !!(ctx.settings as { zoom?: boolean }).zoom;
    const { layout } = ctx;
    useEffect(() => {
        // Decorative in v3 (the zoom wrappers animate on springs; 2.x
        // CSS targeted .lg-img-wrap/.lg-image) — kept as a public CSS
        // hook so consumer stylesheets can target zoom-enabled
        // galleries.
        layout.setOuterClass('lg-use-transition-for-zoom', enabled);
        return () => layout.setOuterClass('lg-use-transition-for-zoom', false);
    }, [enabled, layout]);
}

const Zoom: LgPlugin<ZoomSettings> = {
    name: 'zoom',
    defaults: zoomSettings,
    slots: {
        toolbar: ZoomToolbar,
        slideWrapper: ZoomWrapper,
    },
    usePlugin: useZoomPlugin,
};

declare module '../../types' {
    interface LightGalleryPluginSettings {
        zoom: Partial<ZoomSettings>;
    }
}

export default Zoom;
