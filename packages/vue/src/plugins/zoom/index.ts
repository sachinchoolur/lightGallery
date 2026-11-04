import {
    computed,
    defineComponent,
    h,
    inject,
    onBeforeUnmount,
    onScopeDispose,
    ref,
    watch,
    watchEffect,
    type PropType,
} from 'vue';
import {
    applyZoom,
    clampPanToStage,
    clampScale,
    getActualSizeButtonClass,
    getActualSizeScale,
    getActualSizeWidth,
    getRotatedVisualSize,
    getPanBounds,
    getZoomStateAt,
    getZoomToggleTracks,
    MOTION_SPRINGS,
    rubberBandPanToStage,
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
    type CoreSettings,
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
    LG_PLUGIN_CONTEXT,
    type LgPluginContext,
    type LgVuePlugin,
} from '../types';
import { LG_ICONS, resolveCustomIcons } from '../../icons';
import type { LgGalleryItem } from '../../types';

/**
 * Zoom plugin (2.x `lg-zoom`): toolbar buttons, double-click/tap point
 * zoom, pinch, pan-when-zoomed — the gesture-consumer template. Same
 * performance contract as the core gestures: pinch/pan write transforms
 * straight to the DOM; every other motion (a toggle, a release, a
 * settle) runs on springs written frame by frame or handed to the
 * compositor; reactivity changes only on discrete commits (a landing,
 * a gesture end).
 *
 * DOM deviation vs 2.x (shared with the siblings, noted for the parity
 * matrix): transforms live on two plugin-owned wrapper divs instead of
 * `.lg-img-wrap`/`.lg-image` + `lg-zoomable` CSS.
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

const ZOOM_IN_EVENT = 'lg-zoom-in';
const ZOOM_OUT_EVENT = 'lg-zoom-out';
const ACTUAL_SIZE_EVENT = 'lg-actual-size';
/** Wrapper → toolbar: the current slide's zoom state changed. */
const ZOOMED_EVENT = 'lg-zoomed';

interface ZoomedDetail {
    zoomed: boolean;
}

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

type ZoomResolved = ZoomSettings &
    Pick<CoreSettings, 'pinchToClose' | 'closable' | 'motion'> &
    Record<string, unknown>;

export const ZoomToolbar = defineComponent({
    name: 'LgZoomToolbar',
    setup() {
        const ctx = inject(LG_PLUGIN_CONTEXT)!;
        const lgIcons = inject(LG_ICONS, undefined);
        const emitBus = (name: string): void =>
            ctx.events.emit(name, undefined);
        const zoomed = ref(false);
        const offZoomed = ctx.events.on(ZOOMED_EVENT, (detail) => {
            zoomed.value = (detail as ZoomedDetail).zoomed;
        });
        onBeforeUnmount(offZoomed);
        return () => {
            const cfg = ctx.settings.value as unknown as ZoomResolved;
            if (!cfg.zoom) {
                return null;
            }
            // Zoom in/out and actual size repeat pinch and double-tap;
            // touch devices leave them out through mobileSettings.
            const gestureButtons =
                ctx.settings.value.showGestureButtons !== false;
            const ciZoomIn = resolveCustomIcons(
                lgIcons?.value,
                ['zoomIn'],
                zoomDefaultIcons,
            );
            const ciZoomOut = resolveCustomIcons(
                lgIcons?.value,
                ['zoomOut'],
                zoomDefaultIcons,
            );
            // The actual-size button carries BOTH zoom icons; its class,
            // which follows the zoom state, picks the one the CSS shows
            // (vanilla swaps the class the same way).
            const ciActual = resolveCustomIcons(
                lgIcons?.value,
                ['zoomIn', 'zoomOut'],
                zoomDefaultIcons,
            );
            return [
                gestureButtons && cfg.showZoomInOutIcons
                    ? h(
                          'button',
                          {
                              type: 'button',
                              class: ['lg-zoom-in lg-icon', ciZoomIn?.cls],
                              'aria-label':
                                  cfg.zoomPluginStrings?.zoomIn ??
                                  ctx.settings.value.strings.zoomIn,
                              onClick: () => emitBus(ZOOM_IN_EVENT),
                          },
                          ciZoomIn?.children,
                      )
                    : null,
                gestureButtons && cfg.showZoomInOutIcons
                    ? h(
                          'button',
                          {
                              type: 'button',
                              class: ['lg-zoom-out lg-icon', ciZoomOut?.cls],
                              'aria-label':
                                  cfg.zoomPluginStrings?.zoomOut ??
                                  ctx.settings.value.strings.zoomOut,
                              onClick: () => emitBus(ZOOM_OUT_EVENT),
                          },
                          ciZoomOut?.children,
                      )
                    : null,
                gestureButtons && cfg.actualSize
                    ? h(
                          'button',
                          {
                              type: 'button',
                              class: [
                                  getActualSizeButtonClass(
                                      cfg.actualSizeIcons,
                                      zoomed.value,
                                  ),
                                  'lg-icon',
                                  ciActual?.cls,
                              ],
                              'aria-label':
                                  cfg.zoomPluginStrings?.viewActualSize ??
                                  ctx.settings.value.strings.viewActualSize,
                              onClick: () => emitBus(ACTUAL_SIZE_EVENT),
                          },
                          ciActual?.children,
                      )
                    : null,
            ];
        };
    },
});

export const ZoomWrapper = defineComponent({
    name: 'LgZoomWrapper',
    props: {
        item: {
            type: Object as PropType<LgGalleryItem>,
            required: true,
        },
        index: { type: Number, required: true },
        isCurrent: { type: Boolean, default: false },
    },
    setup(props, { slots }) {
        const ctx = inject(LG_PLUGIN_CONTEXT)!;
        const settings = computed(
            () => ctx.settings.value as unknown as ZoomResolved,
        );
        const enabled = computed(
            () => settings.value.zoom && getSlideType(props.item) === 'image',
        );

        const panEl = ref<HTMLElement | null>(null);
        const scaleEl = ref<HTMLElement | null>(null);

        /**
         * The pose shown. The wrappers' transforms are written here
         * only, never through the render: Vue's style patch rewrites
         * every bound key on a re-render, and a committed transform
         * would land over a spring's frame mid-flight.
         */
        let live: ZoomSlice = initialZoomSlice;
        const pointers = new Map<number, ZoomPan>();
        let pinch: {
            /** The two pointer ids the pinch is made of — extra resting
             * fingers must never silently re-pair the gesture. */
            ids: [number, number];
            /** The spread has changed by the slop: the fingers drive the image. */
            locked: boolean;
            startDistance: number;
            startScale: number;
            startPan: ZoomPan;
            startMid: ZoomPan;
            /** Largest scale the gesture reached — pinch-to-close guard. */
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
        } | null = null;
        let panDrag: {
            pointerId: number;
            startX: number;
            startY: number;
            /** The finger has travelled the slop: it drives the image. */
            moved: boolean;
            slop: number;
            samples: VelocitySample[];
            startPan: ZoomPan;
        } | null = null;
        let detachWindow: (() => void) | null = null;
        /**
         * The spring in flight (a toggle, a release, a settle): its
         * tracks, so whatever interrupts it reads the pose and velocity
         * from the closed form and continues from there; its cancel; and
         * the toggle it serves, if any.
         */
        let run: {
            tracks: FlightTrack[];
            cancel: () => number;
            toggle?: ZoomToggle;
        } | null = null;
        /**
         * A toggle a touch caught mid-flight: the finger holds the image
         * where it is; a tap resumes the toggle, a drag or a pinch keeps
         * the catch.
         */
        let caught: ZoomToggle | null = null;
        /** The landing state: what `lg-zoomed` and the actual-size icon show. */
        let zoomedLanding = false;
        /** The touch that may be the first of a double tap (see `isDoubleTap`). */
        let tap: (TapRecord & { pointerId: number }) | null = null;
        /** The second touch of a double tap, the toggle waiting on its lift. */
        let secondTap: (TapRecord & { pointerId: number }) | null = null;
        let lastTouchToggle = 0;
        /** The pinch frame waiting for the next animation frame, if any. */
        let pinchFrame: number | null = null;

        /**
         * The photo is in the slide: at once for most slides, at the
         * landing of the opening flight for its first slide (the
         * thumbnail flies alone until then). Loaded or not: the
         * thumbnail stands in for the measure.
         */
        const hasImage = (): boolean =>
            !!scaleEl.value?.querySelector('img.lg-image');

        function measure(): {
            imageWidth: number;
            imageHeight: number;
            layoutImageWidth: number;
            layoutImageHeight: number;
            naturalWidth: number;
            containerWidth: number;
            containerHeight: number;
            stageBottomExtra: number;
        } {
            const img =
                scaleEl.value?.querySelector<HTMLImageElement>('img.lg-image');
            // Before the photo loads it has no box; the thumbnail flying
            // in its place (the first slide of an origin open) is the
            // fitted size the photo takes on load, so a gesture before
            // the load measures the photo the user sees.
            const dummy = img?.offsetWidth
                ? null
                : scaleEl.value?.querySelector<HTMLElement>('.lg-dummy-img');
            const box = dummy ?? img;
            const slide = panEl.value?.closest<HTMLElement>('.lg-item');
            // The components strip (thumbnails+caption) below the content
            // box vacates when zoomed — the stage-aware clamps let the
            // image ride up until its bottom edge meets the SCREEN bottom.
            const stage = panEl.value?.closest<HTMLElement>('.lg-inner');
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
            // plugin's wrapper transform swaps the axes at 90°/270°
            // (and shrinks by its fit scale), which layout offsets
            // don't see.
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
        }

        const maxScale = (): number => {
            const { naturalWidth, layoutImageWidth } = measure();
            // `naturalWidth` lies under srcset/sizes (density-corrected
            // to roughly the slot width — actual-size zoom collapses to
            // ~1 on phones); the ladder's largest candidate is the true
            // reference.
            return getActualSizeScale(
                getActualSizeWidth(
                    props.item,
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
         * The pan clamped into the stage at `scale`, the image's visual
         * box measured, or `visual` (the box a twist's turn settles on,
         * before the wrapper shows it).
         */
        function clampedPan(
            pan: ZoomPan,
            scale: number,
            visual?: { width: number; height: number },
        ): ZoomPan {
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
        }

        /** Live transforms — direct DOM writes, zero reactivity. */
        function applyLive(slice: ZoomSlice): void {
            live = slice;
            if (panEl.value) {
                panEl.value.style.transform = `translate3d(${slice.pan.x}px, ${slice.pan.y}px, 0)`;
            }
            if (scaleEl.value) {
                scaleEl.value.style.transform = `scale3d(${slice.scale}, ${slice.scale}, 1)`;
            }
        }

        const applyPose = (pose: ZoomPose): void =>
            applyLive({
                scale: pose.scale,
                pan: { x: pose.x, y: pose.y },
                zoomed: pose.scale > 1,
            });

        const getPose = (): ZoomPose => ({
            scale: live.scale,
            x: live.pan.x,
            y: live.pan.y,
        });

        // The outer's lg-zoomed class and the toolbar's actual-size button
        // follow the same state (vanilla toggles both in beginZoom/resetZoom).
        function publishZoomed(zoomed: boolean): void {
            ctx.layout.setOuterClass('lg-zoomed', zoomed);
            ctx.events.emit(ZOOMED_EVENT, { zoomed } as ZoomedDetail);
        }

        /**
         * The landing state, set when a motion starts (vanilla's
         * beginZoom): the outer's class, the icon, and the core's swipe
         * standing down while zoomed (2.x `touchAction`).
         */
        function setLanding(zoomed: boolean): void {
            zoomedLanding = zoomed;
            publishZoomed(zoomed);
            ctx.gestureLock.claim(zoomed ? 'zoomSwipe' : null);
        }

        /**
         * Stop a running spring; the image and the live state hold the
         * pose it had reached. Returns the velocity there (nothing
         * without a run), so a toggle that interrupts the spring
         * continues the motion. A toggle stopped this way is kept as
         * caught: a tap resumes it.
         */
        function stopSpring(): ZoomVelocity | undefined {
            const running = run;
            if (!running) {
                return undefined;
            }
            run = null;
            const elapsed = running.cancel();
            // The cancel wrote the sampled frame; the closed form is exact.
            const state = getZoomStateAt(running.tracks, elapsed);
            applyPose(state.pose);
            caught = running.toggle ?? null;
            return state.velocity;
        }

        /**
         * Run springs on scale, x and y (in that order), the two wrappers
         * handed to the compositor, the first frame written at once. One
         * run at a time: a new one stops the one in flight. The commit
         * at completion is visually a no-op that lands the committed
         * state.
         */
        function runZoom(
            tracks: FlightTrack[],
            onDone: () => void,
            toggle?: ZoomToggle,
        ): void {
            stopSpring();
            caught = null;
            applyPose({
                scale: tracks[0]!.from,
                x: tracks[1]!.from,
                y: tracks[2]!.from,
            });
            const started = { tracks, cancel: () => 0, toggle };
            started.cancel = runSprings(
                tracks,
                ([scale, x, y]) => applyPose({ scale: scale!, x: x!, y: y! }),
                () => {
                    if (run === started) {
                        run = null;
                    }
                    onDone();
                },
                {
                    elements: [panEl.value, scaleEl.value],
                    // The compositor plays the frames; the live state
                    // follows them so a reader mid-run (a tap's settle,
                    // a gesture start) sees where the image is, not
                    // where the run began.
                    onTick: ([scale, x, y]) => {
                        live = {
                            scale: scale!,
                            pan: { x: x!, y: y! },
                            zoomed: scale! > 1,
                        };
                    },
                },
            );
            run = started;
        }

        function commit(scale: number, pan: ZoomPan): void {
            const cfg = settings.value;
            const max = maxScale();
            const clamped = clampScale(scale, max, cfg.infiniteZoom);
            const next = applyZoom(
                live,
                clamped,
                clampedPan(pan, clamped),
                max,
                cfg.infiniteZoom,
            );
            applyLive(next);
            setLanding(next.zoomed);
        }

        /**
         * Take the image to `target` on springs from the pose it shows
         * (a toggle: a double tap, a double click, the zoom buttons,
         * actual size), continuing with `velocity` when the toggle
         * interrupted a running spring. The landing state shows at
         * once; the committed state lands at rest. With motion reduced
         * the target is written at once.
         */
        function zoomTo(target: ZoomPose, velocity?: ZoomVelocity): void {
            const pan = { x: target.x, y: target.y };
            setLanding(target.scale > 1);
            if (settings.value.motion === 'reduced') {
                stopSpring();
                caught = null;
                commit(target.scale, pan);
                return;
            }
            runZoom(
                getZoomToggleTracks(getPose(), target, velocity),
                () => commit(target.scale, pan),
                { target },
            );
        }

        /**
         * Spring from the pose shown into the bounds at `scale` (a tap
         * that held a release mid-glide, a cancelled pointer, a
         * relayout), `velocity` seeding the pan and a soft bounce where
         * the clamp cut its glide.
         */
        function settleTo(
            scale: number,
            glide: ZoomPan,
            velocity: ZoomPan = { x: 0, y: 0 },
            visual?: { width: number; height: number },
        ): void {
            const pan = clampedPan(glide, scale, visual);
            setLanding(scale > 1);
            runZoom(
                [
                    {
                        ...MOTION_SPRINGS.glide,
                        ...SCALE_REST,
                        from: live.scale,
                        velocity: 0,
                        target: scale,
                    },
                    {
                        ...MOTION_SPRINGS.glide,
                        from: live.pan.x,
                        velocity: velocity.x,
                        target: pan.x,
                        dampingRatio:
                            pan.x !== glide.x ? SPRING_BOUNCE_DAMPING : 1,
                    },
                    {
                        ...MOTION_SPRINGS.glide,
                        from: live.pan.y,
                        velocity: velocity.y,
                        target: pan.y,
                        dampingRatio:
                            pan.y !== glide.y ? SPRING_BOUNCE_DAMPING : 1,
                    },
                ],
                () => commit(scale, pan),
            );
        }

        function reset(): void {
            stopSpring();
            caught = null;
            pointers.clear();
            pinch?.gesture?.cancel();
            pinch = null;
            cancelPinchFrame();
            panDrag = null;
            detachWindow?.();
            detachWindow = null;
            applyLive(initialZoomSlice);
            setLanding(false);
        }

        function stepZoom(delta: number): void {
            // A spring in flight (a settle, a release, another toggle)
            // hands its pose and velocity on: the toggle continues the
            // motion.
            const velocity = stopSpring();
            caught = null;
            const previous = live;
            const target = clampScale(
                previous.scale + delta,
                maxScale(),
                settings.value.infiniteZoom,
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
        }

        function toggleActualSize(point: ZoomPan): void {
            const velocity = stopSpring();
            caught = null;
            // The second tap of a double tap opened a pan session; the
            // double tap is the gesture, so that session ends here: its
            // move and release must not write over the toggle.
            panDrag = null;
            const previous = live;
            if (zoomedLanding) {
                zoomTo({ scale: 1, x: 0, y: 0 }, velocity);
                return;
            }
            const target = clampScale(maxScale(), maxScale(), true);
            const pan = clampedPan(
                getPointZoomPan(point, previous.pan, previous.scale, target),
                target,
            );
            zoomTo({ scale: target, x: pan.x, y: pan.y }, velocity);
        }

        function eventPoint(event: {
            clientX: number;
            clientY: number;
        }): ZoomPan {
            // Anchor to the gesture-STABLE inner box, not the slide:
            // the slide's rect equals it at rest, but the slide itself
            // transforms during core drags/nav springs — measuring
            // against it would leak the drag displacement 1:1 into the
            // fused pinch pan when a pinch starts mid-drag.
            const stage = panEl.value?.closest<HTMLElement>('.lg-inner');
            const rect = stage?.getBoundingClientRect();
            if (!rect) {
                return { x: 0, y: 0 };
            }
            return {
                x: event.clientX - (rect.left + rect.width / 2),
                y: event.clientY - (rect.top + rect.height / 2),
            };
        }

        /**
         * The pinch, applied once per animation frame from both fingers'
         * latest positions. Each finger's pointermove arrives on its
         * own, so a frame computed on every event sees one finger moved
         * and the other not yet: the midpoint zigzags by half a step,
         * the lock re-bases on the zigzag, the image wobbles with it,
         * and the release reads it as momentum. Pointer events are
         * frame-aligned, so the frame costs no latency. Only the tracked
         * pair drives the pinch; a member that just lifted is handled
         * by onUp's re-baseline.
         */
        function applyPinchFrame(): void {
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
                settings.value.pinchToClose &&
                settings.value.closable &&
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
                pinch.startPan = live.pan;
                pinch.startScale = live.scale;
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
                caught = null;
                // Re-base at the lock: the scale leaves the start
                // scale from this spread and the pan from this
                // midpoint, instead of jumping the slop's worth
                // of ratio and travel in one frame.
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
                settings.value.infiniteZoom,
                twisted ? pinch.freeUnderFit : closeArmed,
            );
            pinch.maxGestureScale = Math.max(pinch.maxGestureScale, scale);
            // Anchor the zoom to the pinch's focal point and
            // follow the fingers: the midpoint's travel pans the
            // image 1:1 (fused zoom-and-pan).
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
            // Zoomed, the pan meets the edge wall live, the bounds at
            // this frame's scale from the start box: the fingers feel
            // the stage's edge and the release has little left to
            // settle, instead of the photo jumping into the bounds once
            // they lift. Under fit the pan stays free: the shrink
            // follows the fingers (the close affordance). A stage
            // without a size (hidden) has no wall. Nor has a twist: it
            // turns the photo about the fingers, and a wall built for
            // the unrotated box would pull it off them and jump at fit;
            // the release clamps into the settled pose.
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
            applyLive({ ...live, scale, pan: shown, zoomed: scale > 1 });
        }
        function schedulePinchFrame(): void {
            if (pinchFrame !== null) {
                return;
            }
            pinchFrame = requestAnimationFrame(() => {
                pinchFrame = null;
                applyPinchFrame();
            });
        }
        function cancelPinchFrame(): void {
            if (pinchFrame === null) {
                return;
            }
            cancelAnimationFrame(pinchFrame);
            pinchFrame = null;
        }
        /** A release reads the fingers' final positions: a pending frame applies first. */
        function flushPinchFrame(): void {
            if (pinchFrame === null) {
                return;
            }
            cancelPinchFrame();
            applyPinchFrame();
        }

        function attachWindowListeners(): void {
            if (detachWindow) {
                return;
            }
            const onMove = (event: PointerEvent): void => {
                if (!pointers.has(event.pointerId)) {
                    return;
                }
                pointers.set(event.pointerId, {
                    x: event.clientX,
                    y: event.clientY,
                });
                if (
                    tap &&
                    !tap.moved &&
                    tap.pointerId === event.pointerId &&
                    tapHasMoved(tap, event.clientX, event.clientY)
                ) {
                    tap.moved = true;
                }
                if (
                    secondTap &&
                    secondTap.pointerId === event.pointerId &&
                    tapHasMoved(secondTap, event.clientX, event.clientY)
                ) {
                    // A pan, not a tap.
                    secondTap = null;
                }
                if (pinch && pointers.size >= 2) {
                    schedulePinchFrame();
                    return;
                }
                if (panDrag && event.pointerId === panDrag.pointerId) {
                    panDrag.samples = pushVelocitySample(panDrag.samples, {
                        x: event.clientX,
                        y: event.clientY,
                        t: Date.now(),
                    });
                    if (!panDrag.moved) {
                        const dx = event.clientX - panDrag.startX;
                        const dy = event.clientY - panDrag.startY;
                        if (
                            Math.abs(dx) <= panDrag.slop &&
                            Math.abs(dy) <= panDrag.slop
                        ) {
                            return;
                        }
                        panDrag.moved = true;
                        // Re-base the origin by the slop: the image
                        // starts moving from where it is and trails the
                        // finger by the slop, instead of jumping it in
                        // one frame.
                        panDrag.startX += clampSlop(dx, panDrag.slop);
                        panDrag.startY += clampSlop(dy, panDrag.slop);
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
                        live.scale,
                    );
                    applyLive({
                        ...live,
                        // Past the bounds the finger meets the edge wall;
                        // the release clamps back inside.
                        pan: rubberBandPanToStage(
                            {
                                x:
                                    panDrag.startPan.x +
                                    (event.clientX - panDrag.startX),
                                y:
                                    panDrag.startPan.y +
                                    (event.clientY - panDrag.startY),
                            },
                            bounds,
                            stageBottomExtra,
                            containerWidth,
                            containerHeight,
                        ),
                    });
                }
            };
            const onUp = (event: PointerEvent): void => {
                if (!pointers.has(event.pointerId)) {
                    return;
                }
                flushPinchFrame();
                pointers.delete(event.pointerId);
                if (tap?.pointerId === event.pointerId) {
                    tap.lifted = true;
                }
                const second = secondTap;
                if (second?.pointerId === event.pointerId) {
                    secondTap = null;
                    if (
                        event.type === 'pointerup' &&
                        completesDoubleTap(second, Date.now())
                    ) {
                        // The double tap: the toggle, anchored at the
                        // tap. The pan session this finger opened ends
                        // with it.
                        lastTouchToggle = Date.now();
                        toggleActualSize(
                            eventPoint({
                                clientX: second.x,
                                clientY: second.y,
                            }),
                        );
                    }
                }
                const endedPinch = pinch;
                if (
                    endedPinch &&
                    endedPinch.ids.includes(event.pointerId) &&
                    pointers.size >= 2
                ) {
                    // A pair finger lifted while another finger rests:
                    // re-baseline onto the surviving pair — silently
                    // re-pairing to map order would leap the midpoint
                    // 1:1 and poison the release velocity.
                    const survivor =
                        endedPinch.ids[0] === event.pointerId
                            ? endedPinch.ids[1]
                            : endedPinch.ids[0];
                    const otherId = [...pointers.keys()].find(
                        (id) => id !== survivor,
                    )!;
                    const a = pointers.get(survivor)!;
                    const b = pointers.get(otherId)!;
                    const mid = eventPoint({
                        clientX: (a.x + b.x) / 2,
                        clientY: (a.y + b.y) / 2,
                    });
                    endedPinch.ids = [survivor, otherId];
                    endedPinch.startDistance = getPointerDistance(a, b);
                    endedPinch.startScale = live.scale;
                    endedPinch.startPan = live.pan;
                    endedPinch.startMid = mid;
                    endedPinch.lastMid = mid;
                    endedPinch.midSamples = [
                        { x: mid.x, y: mid.y, t: Date.now() },
                    ];
                    // The twist carries on from the new line, its turn kept.
                    const angle = getPointerAngle(a, b);
                    endedPinch.twist = {
                        base: angle - getTwistDelta(endedPinch.twist),
                        last: angle,
                        locked: endedPinch.twist.locked,
                        offset: 0,
                    };
                    endedPinch.angleSamples = [
                        { x: angle, y: 0, t: Date.now() },
                    ];
                    return;
                }
                if (endedPinch && !endedPinch.ids.includes(event.pointerId)) {
                    // A resting extra finger lifted — the pinch continues.
                    return;
                }
                if (endedPinch && pointers.size < 2) {
                    pinch = null;
                    cancelPinchFrame();
                    // The twist settles first: the release math below
                    // projects the pan through the pose its turn lands
                    // on, with the quarter turn and the refit it brings.
                    const cancelled = event.type !== 'pointerup';
                    const twisted =
                        !!endedPinch.gesture && endedPinch.twist.locked;
                    let settled: { angle: number; fit: number } | undefined;
                    if (endedPinch.gesture) {
                        if (cancelled || !endedPinch.locked) {
                            endedPinch.gesture.cancel();
                        } else {
                            // A pinch that never twisted hands no
                            // angular momentum over: its drift would
                            // wobble the photo.
                            settled = endedPinch.gesture.end(
                                twisted ? getTwistDelta(endedPinch.twist) : 0,
                                twisted
                                    ? getWindowedVelocity(
                                          endedPinch.angleSamples,
                                          Date.now(),
                                      ).x
                                    : 0,
                            );
                        }
                    }
                    const turn = settled
                        ? settled.angle - endedPinch.gestureStart.angle
                        : 0;
                    const fitRatio = settled
                        ? settled.fit / (endedPinch.gestureStart.fit || 1)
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
                    const held = caught;
                    if (!endedPinch.locked && held) {
                        // Two fingers that never pinched: the toggle
                        // they caught goes on, as after a tap.
                        caught = null;
                        zoomTo(held.target);
                    } else {
                        const midVelocity = getWindowedVelocity(
                            endedPinch.midSamples,
                            Date.now(),
                        );
                        if (
                            shouldCloseOnPinch({
                                scale: live.scale,
                                maxGestureScale: endedPinch.maxGestureScale,
                                pinchToClose: settings.value.pinchToClose,
                                closable: settings.value.closable,
                                twisted,
                            })
                        ) {
                            // The close flight continues from the pinched
                            // pose with the midpoint's velocity: the image
                            // is centred in the slide, so the zoom's scale
                            // and pan are the slide's. The close strips the
                            // zoom styles in the patch the slide takes the
                            // pose over, so nothing snaps back to fit first.
                            ctx.gestureLock.claim(null);
                            ctx.gestureLock.closeFling = {
                                pose: getPose(),
                                velocity: midVelocity,
                            };
                            ctx.actions.closeGallery();
                            return;
                        }
                        // Pinch release snaps into [1, actual size] regardless
                        // of infiniteZoom (2.x pinch touchend rule — the
                        // setting governs button zoom only). The pan is
                        // recomputed through the same focal anchor — carried
                        // to the midpoint's last position and projected along
                        // its momentum — clamped into the landed scale's
                        // bounds. Velocity-seeded springs animate the snap
                        // (bounce only where the clamp cut the glide).
                        const target = clampScale(
                            live.scale,
                            maxScale(),
                            false,
                        );
                        const basePan = getTwoFingerPan(
                            endedPinch.lastMid,
                            endedPinch.startMid,
                            endedPinch.startPan,
                            endedPinch.startScale,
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
                const drag = panDrag;
                if (drag && event.pointerId === drag.pointerId) {
                    panDrag = null;
                    const held = caught;
                    caught = null;
                    if (held && !drag.moved) {
                        // The touch caught a toggle and never dragged: a
                        // tap lets it finish, toward the target it had.
                        zoomTo(held.target);
                    } else if (held) {
                        // The finger had the toggle's pan; its scale
                        // finishes now, to the target the toggle had,
                        // the pan carried along (the image point under
                        // the stage centre kept) and clamped at that
                        // scale.
                        const velocity =
                            event.type === 'pointerup'
                                ? getWindowedVelocity(drag.samples, Date.now())
                                : { x: 0, y: 0 };
                        const current = live.pan;
                        const scale = held.target.scale;
                        const pan = clampedPan(
                            getPointZoomPan(
                                { x: 0, y: 0 },
                                {
                                    x: current.x + project(velocity.x),
                                    y: current.y + project(velocity.y),
                                },
                                live.scale,
                                scale,
                            ),
                            scale,
                        );
                        zoomTo(
                            { scale, x: pan.x, y: pan.y },
                            { scale: 0, x: velocity.x, y: velocity.y },
                        );
                    } else {
                        // Project the release momentum, clamp into the
                        // pan bounds, then spring there seeded with the
                        // live velocity — bouncing only against a
                        // clamped bound. A cancelled pointer settles
                        // where it is. The scale settles too (2.x
                        // settleIntoBounds): a plain tap lands here
                        // after killing a release spring mid-glide, and
                        // the stranded scale — above the cap unless
                        // infiniteZoom lifts it — would otherwise
                        // survive the commit.
                        const velocity =
                            drag.moved && event.type === 'pointerup'
                                ? getWindowedVelocity(drag.samples, Date.now())
                                : { x: 0, y: 0 };
                        const current = live.pan;
                        settleTo(
                            clampScale(
                                live.scale,
                                maxScale(),
                                settings.value.infiniteZoom,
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
                    detachWindow?.();
                    detachWindow = null;
                }
            };
            window.addEventListener('pointermove', onMove, {
                passive: true,
            });
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
            detachWindow = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                window.removeEventListener('pointercancel', onUp);
            };
        }

        function onPointerDown(event: PointerEvent): void {
            if (!enabled.value || !props.isCurrent || !hasImage()) {
                return;
            }
            pointers.set(event.pointerId, {
                x: event.clientX,
                y: event.clientY,
            });
            // Every insert gets its removal path: onUp/onCancel must be
            // live for this pointer or the ledger leaks a phantom that
            // corrupts the next gesture.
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
                // The rotate plugin's twist, when offered: its begin
                // lands a turn in flight, so the box below measures the
                // resting pose.
                const gesture = ctx.rotateGesture.current;
                const resting = gesture?.begin(props.index);
                const angle = getPointerAngle(a!, b!);
                pinch = {
                    ids,
                    locked: false,
                    startDistance: getPointerDistance(a!, b!),
                    startScale: live.scale,
                    startPan: live.pan,
                    startMid,
                    maxGestureScale: live.scale,
                    lastMid: startMid,
                    midSamples: [
                        { x: startMid.x, y: startMid.y, t: Date.now() },
                    ],
                    box: measure(),
                    gesture: resting ? gesture : null,
                    gestureStart: resting ?? { angle: 0, fit: 1 },
                    twist: startTwist(angle),
                    angleSamples: [{ x: angle, y: 0, t: Date.now() }],
                    freeUnderFit: false,
                };
                panDrag = null;
                tap = null;
                secondTap = null;
                ctx.gestureLock.claim('pinch');
                return;
            }

            // The double tap for touch (mouse uses dblclick), gated to
            // the image itself (2.x `hasClass('lg-image')`), as the
            // platform's own: the touch before was a tap (it lifted
            // without travelling), this one lands near it soon after,
            // and the toggle fires when it lifts still (onUp). A second
            // touch that travels is a pan from its first move: the pan
            // session below opens as usual. So a quick second pan, a
            // tap that stops a glide and the pan after it, or two
            // flicks in a row never toggle the zoom.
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
                if (isDoubleTap(tap, point)) {
                    tap = null;
                    secondTap = point;
                    // 2.x prevents the second touchstart's default:
                    // without this the browser synthesizes click +
                    // dblclick after the double tap, and onDoubleClick
                    // toggles straight back to fit.
                    event.preventDefault();
                } else {
                    secondTap = null;
                    tap = point;
                }
            } else {
                tap = null;
                secondTap = null;
            }

            // Grab-in-flight: a touch or a press on a zoomed photo holds
            // a running spring where it is; a toggle it caught resumes
            // on a tap, a drag keeps the catch. A tap on an un-zoomed
            // image must not kill the under-fit reset spring — nothing
            // would restore the stranded position.
            if (live.zoomed && pointers.size === 1) {
                stopSpring();
                event.stopPropagation();
                panDrag = {
                    pointerId: event.pointerId,
                    startX: event.clientX,
                    startY: event.clientY,
                    moved: false,
                    slop: event.pointerType === 'touch' ? ZOOM_SWIPE_SLOP : 0,
                    samples: [
                        { x: event.clientX, y: event.clientY, t: Date.now() },
                    ],
                    startPan: live.pan,
                };
            }
        }

        function onDoubleClick(event: MouseEvent): void {
            if (!enabled.value || !props.isCurrent || !hasImage()) {
                return;
            }
            if (!isImageTarget(event.target)) {
                return;
            }
            // Synthesized dblclick trailing a touch double-tap (belt for
            // browsers that fire it despite the canceled pointerdown).
            if (Date.now() - lastTouchToggle < 700) {
                return;
            }
            toggleActualSize(eventPoint(event));
        }

        // The wrappers carry the pose from their first frame (the
        // identity at rest), written when they mount.
        watch([panEl, scaleEl], () => applyLive(live), { flush: 'post' });

        // Toolbar buttons drive the current slide's wrapper via the bus.
        watch(
            [computed(() => props.isCurrent), enabled],
            ([current, isEnabled], _prev, onCleanup) => {
                if (!current || !isEnabled) {
                    return;
                }
                const offs = [
                    ctx.events.on(ZOOM_IN_EVENT, () =>
                        stepZoom(settings.value.scale),
                    ),
                    ctx.events.on(ZOOM_OUT_EVENT, () =>
                        stepZoom(-settings.value.scale),
                    ),
                    ctx.events.on(ACTUAL_SIZE_EVENT, () =>
                        toggleActualSize({ x: 0, y: 0 }),
                    ),
                ];
                onCleanup(() => offs.forEach((off) => off()));
            },
            { immediate: true },
        );

        // Reset when the slide stops being current (2.x parity).
        watch(
            () => props.isCurrent,
            (current) => {
                if (!current) {
                    reset();
                }
            },
        );
        // Close while zoomed: vanilla strips the zoom styles in the same
        // frame the zoom-from-origin shrink starts (closeGallery →
        // resetZoom), so the image flies back to the trigger at fit
        // scale, or from the pose a pinch handed to the close. Sync
        // flush: it must land in the same patch as the outlet's close
        // flight.
        watch(
            () => ctx.store.isOpen.value,
            (open) => {
                if (!open) {
                    reset();
                }
            },
            { flush: 'sync' },
        );
        // A relayout (a resize, an orientation change) under a zoom: a
        // release spring left running would finish at the OLD layout's
        // clamp target, so it stops and the image springs into the
        // fresh bounds from where it is. A caught toggle aimed at the
        // old layout and is dropped; a toggle in flight goes on to its
        // scale from the centre, the pan it aimed at being stale too.
        function onWindowResize(): void {
            const toggle = run?.toggle;
            if (!props.isCurrent || (!run && !live.zoomed)) {
                return;
            }
            stopSpring();
            caught = null;
            if (toggle) {
                zoomTo({ scale: toggle.target.scale, x: 0, y: 0 });
                return;
            }
            settleTo(
                clampScale(live.scale, maxScale(), settings.value.infiniteZoom),
                live.pan,
            );
        }
        if (typeof window !== 'undefined') {
            window.addEventListener('resize', onWindowResize);
        }

        onBeforeUnmount(() => {
            window.removeEventListener('resize', onWindowResize);
            run?.cancel();
            run = null;
            detachWindow?.();
            cancelPinchFrame();
            // The lock is claimed at pinch FORMATION — before `zoomed`
            // is true, and a toggle's first frames sit at fit with the
            // landing claimed. Unmounting mid-gesture (close with fingers down)
            // must release it, or core swipe stays stood down after
            // reopen. Guarded to this wrapper's own gesture so an
            // off-window slide unmounting cannot free another slide's
            // live claim.
            if (zoomedLanding || live.zoomed || pinch || panDrag) {
                publishZoomed(false);
                ctx.gestureLock.claim(null);
            }
        });

        return () => {
            if (!enabled.value) {
                return slots.default?.();
            }
            return h(
                'div',
                {
                    ref: panEl,
                    class: 'lg-zoom-pan',
                    style: {
                        position: 'absolute',
                        inset: '0',
                    },
                    onPointerdown: onPointerDown,
                    onDblclick: onDoubleClick,
                },
                h(
                    'div',
                    {
                        ref: scaleEl,
                        class: 'lg-zoom-scale',
                        style: {
                            position: 'absolute',
                            inset: '0',
                            transformOrigin: 'center center',
                        },
                    },
                    slots.default?.(),
                ),
            );
        };
    },
});

function setupZoom(ctx: LgPluginContext): void {
    watchEffect(() => {
        // Decorative in v3 (the zoom wrappers animate on springs; 2.x
        // CSS targeted .lg-img-wrap/.lg-image) — kept as a public CSS
        // hook so consumer stylesheets can target zoom-enabled
        // galleries.
        ctx.layout.setOuterClass(
            'lg-use-transition-for-zoom',
            !!(ctx.settings.value as { zoom?: boolean }).zoom,
        );
    });
    onScopeDispose(() =>
        ctx.layout.setOuterClass('lg-use-transition-for-zoom', false),
    );
}

const Zoom: LgVuePlugin<ZoomSettings> = {
    name: 'zoom',
    defaults: zoomSettings,
    slots: {
        toolbar: ZoomToolbar,
        slideWrapper: ZoomWrapper,
    },
    setup: setupZoom,
};

export default Zoom;
