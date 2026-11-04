import { onScopeDispose, watch, type Ref } from 'vue';
import {
    MOTION_SPRINGS,
    createPosition,
    getCloseDragEffects,
    getBoxFlightTracks,
    getCloseFlightTracks,
    getFlightShadowOpacity,
    type FlightBoxState,
    type FlightTrack,
    getEndBumpVelocity,
    getFlightProgress,
    getReleaseSpring,
    getSlideFrame,
    type OriginPose,
    type Position,
    getDragCommitDistance,
    getCaptionFrame,
    getRubberBand,
    project,
    type PositionStep,
    type IndicatorTravel,
    getDragFrame,
    getDragMode,
    hasInnerFrame,
    getRefitPose,
    getRefitTracks,
    isRefitNeeded,
    retargetRefit,
    getEdgeFrictionedDelta,
    getSwipeAxis,
    getCaughtReleaseVerdict,
    getSwipeReleaseVerdict,
    getWindowedVelocity,
    pushVelocitySample,
    getVerticalDragEffects,
    removePointer,
    resolveSwipeTarget,
    shouldCloseOnVerticalDrag,
    upsertPointer,
    type PointerRecord,
    type RefitRect,
    type RefitTracks,
    type SlideDirection,
    type SwipeAxis,
    type VelocitySample,
} from '@lightgallery/headless';

import { runPositionFlight, runSprings } from './springRunner';

import type { GalleryStore } from './store';
import type { CloseFling, LgGestureSeam } from './runtime';
import type { LgEventMap } from './types';
import type { CoreSettings } from '@lightgallery/headless';

/**
 * Swipe/drag gestures (2.x `enableSwipe`/`enableDrag` via pointer events) —
 * the Vue twin of the sibling tracks' gesture bindings.
 *
 * PERFORMANCE CONTRACT (load-bearing — deliberately "un-Vue" and
 * load-bearing): while a pointer moves, transforms are written
 * DIRECTLY to the slide elements and the backdrop. No ref/reactive is
 * written and no component updates per move — Vue renders exactly twice per
 * gesture (position classes at drag start, navigation commit at release).
 * Everything here is plain fields + native listeners on purpose:
 * - `pointerdown` is a native listener on the outer element (a template
 *   `@pointerdown` would still be fine, but native keeps the whole layer
 *   uniform and testable);
 * - move/up/cancel listeners are window-level so drags that leave the
 *   gallery (or the viewport, for mouse) keep tracking — 2.x parity;
 * - passive move is fine: scrolling is prevented by `touch-action: none`
 *   on `.lg-inner`, not by preventDefault here.
 * The pure math lives in `@lightgallery/headless`; this composable only
 * wires pointer events to it and dispatches its verdicts.
 */

interface DragSession {
    pointerId: number;
    isMouse: boolean;
    startX: number;
    startY: number;
    samples: VelocitySample[];
    lastX: number;
    lastY: number;
    axis: SwipeAxis | undefined;
    moved: boolean;
    /** A second pointer arrived — reserved for the zoom plugin's pinch. */
    suspended: boolean;
    /** The close drag's live pose, for the fling at release. */
    closePose?: { x: number; y: number; scale: number };
    els: {
        current: HTMLElement | null;
        prev: HTMLElement | null;
        next: HTMLElement | null;
        backdrop: HTMLElement | null;
    } | null;
    /** UI-chrome classes toggled mid-drag and handed back to Vue. */
    hidUi: boolean;
    /** The finger caught a flight: the engine, not the delta, owns the frame. */
    caught: boolean;
}

export interface GalleryGesturesOptions {
    outer: Ref<HTMLElement | null>;
    /** Gestures act only while the gallery is open (not closing). */
    active: Ref<boolean>;
    store: GalleryStore;
    settings: () => CoreSettings;
    seam: LgGestureSeam;
    emit: <K extends keyof LgEventMap>(name: K, detail: LgEventMap[K]) => void;
    closeGallery: () => void;
    /** Assign prev/next position classes around the current slide. */
    prepareDrag: () => void;
    /** Position `target` on the side it flies in from. */
    prepareFlight: (target: number, direction: SlideDirection) => void;
    /**
     * Commit a release (or a flight's midpoint) to a slide change: the
     * classes flip under the inline transforms. `flight` marks a
     * navigation the gallery performs itself: fromTouch false, and the
     * transition ends when the gesture layer settles it.
     */
    commitTouchNavigation: (
        target: number,
        direction: SlideDirection,
        flight?: boolean,
    ) => void;
    /** The navigation spring settled (or died) — restore the slide mode. */
    settleTouchNavigation: () => void;
    /**
     * The caption bar shows `index` (null: the current slide). A drag
     * swaps it at the midpoint of its travel, like the index.
     */
    scrubCaption: (index: number | null) => void;
    /**
     * One point of the navigation for everything that says "where am
     * I": the counter, the thumbnail ring, the pager. Called once per
     * frame of a drag or a flight, and once at rest.
     */
    onTravel: (travel: IndicatorTravel) => void;
}

export function useGalleryGestures(options: GalleryGesturesOptions): void {
    const {
        outer,
        prepareFlight,
        active,
        store,
        settings,
        seam,
        emit,
        closeGallery,
        prepareDrag,
        commitTouchNavigation,
        settleTouchNavigation,
        scrubCaption,
        onTravel,
    } = options;

    let session: DragSession | null = null;
    let springCancel: (() => void) | null = null;
    let navSpringActive = false;

    // Resolved reading direction ('auto' is resolved at settings time).
    const getDirection = (): 'ltr' | 'rtl' =>
        settings().direction === 'rtl' ? 'rtl' : 'ltr';

    /** A finger delta (px) as slide units: one slide is the commit distance. */
    function slideOffset(deltaX: number, width: number): number {
        const commit = getDragCommitDistance(
            getDragMode(settings().mode),
            width,
        );
        if (!commit) {
            return 0;
        }
        return (-deltaX * (getDirection() === 'rtl' ? -1 : 1)) / commit;
    }

    /** The caption bar outside the slides ('bar' or 'outer' position). */
    function captionEl(): HTMLElement | null {
        const el = outer.value;
        if (!el) {
            return null;
        }
        for (const node of Array.from(
            el.querySelectorAll<HTMLElement>('.lg-sub-html'),
        )) {
            if (!node.closest('.lg-item')) {
                return node;
            }
        }
        return null;
    }
    let captionShown: number | null = null;
    // What the component was told (null: the current slide). Only a real
    // swap is a render; a drag that stays on its slide writes no state.
    let captionScrubbed: number | null = null;

    // The caption bar reads the navigation's travel (slide units from the
    // slide it leaves): the caption on screen fades out to the midpoint,
    // where the arriving slide's caption takes its place and fades in as
    // it rises. Captions inside the slide ride their slide.
    // One point of the navigation for the indicators (the caption's
    // sites publish it: they read the same travel).
    function notifyTravel(
        from: number,
        to: number,
        travel: number,
        phase: IndicatorTravel['phase'],
    ): void {
        onTravel({
            from,
            to,
            travel,
            index: store.state.value.currentIndex,
            phase,
        });
    }
    // The caption's text follows the travel: it swaps at the midpoint.
    function syncCaption(
        from: number,
        to: number,
        travel: number,
        phase: IndicatorTravel['phase'],
    ): void {
        notifyTravel(from, to, travel, phase);
        if (!captionEl()) {
            return;
        }
        const shown = Math.abs(travel) < 0.5 ? from : to;
        if (shown !== captionShown) {
            captionShown = shown;
            const scrub =
                shown === store.state.value.currentIndex ? null : shown;
            if (scrub !== captionScrubbed) {
                captionScrubbed = scrub;
                scrubCaption(scrub);
            }
        }
    }
    // The caption's frame at `travel`: styles only (replayed when a
    // release is sampled for the compositor).
    function applyCaptionStyle(travel: number): void {
        const el = captionEl();
        if (!el) {
            return;
        }
        const frame = getCaptionFrame(travel, settings().motion);
        el.style.transitionProperty = 'none';
        el.style.opacity = String(frame.opacity);
        el.style.transform = frame.y ? `translate3d(0, ${frame.y}px, 0)` : '';
    }
    function applyCaptionFrame(from: number, to: number, travel: number): void {
        syncCaption(from, to, travel, 'drag');
        applyCaptionStyle(travel);
    }
    // The travel a plain drag's caption reads: 0 past an edge with
    // nothing there.
    function dragCaptionTravel(
        base: number,
        offset: number,
    ): { to: number; travel: number } {
        const state = store.state.value;
        const to =
            offset === 0
                ? null
                : resolveSwipeTarget(
                      offset > 0 ? 'next' : 'prev',
                      base,
                      state.slidesCount,
                      state.loop,
                  );
        return { to: to ?? base, travel: to === null ? 0 : offset };
    }
    // The caption of a plain drag: toward the neighbour the finger reveals.
    function dragCaption(base: number, offset: number): void {
        const { to, travel } = dragCaptionTravel(base, offset);
        applyCaptionFrame(base, to, travel);
    }
    function clearCaptionFrame(): void {
        const el = captionEl();
        if (el) {
            el.style.opacity = '';
            el.style.transform = '';
            el.style.transitionProperty = '';
        }
        captionShown = null;
        if (captionScrubbed !== null) {
            captionScrubbed = null;
            scrubCaption(null);
        }
        const index = store.state.value.currentIndex;
        notifyTravel(index, index, 0, 'rest');
    }

    // One gesture frame onto the slide trio: transform and opacity in the
    // mode's drag geometry (getDragFrame). Inline opacity is what keeps a
    // crossfade mode's hidden neighbor hidden while lg-dragging has the
    // transitions off.
    function applyDragFrame(
        els: NonNullable<DragSession['els']>,
        deltaX: number,
        width: number,
    ): void {
        const frame = getDragFrame(
            getDragMode(settings().mode),
            deltaX,
            width,
            getDirection(),
            settings().motion,
        );
        writeFrame(els, frame);
    }

    /**
     * One frame onto the trio: transform and opacity on each slide, the
     * edge shade's strength as the `--lg-shade` custom property for a
     * mode whose top card casts one (lg-stack), and the photo wrap's
     * transform for a mode whose photo moves apart from its frame
     * (lg-parallax). A zoomed photo keeps its own
     * wrappers: it leaves with its frame instead of the parallax (the
     * zoom resets at the landing).
     */
    function writeFrame(
        els: NonNullable<DragSession['els']>,
        frame: ReturnType<typeof getDragFrame>,
    ): void {
        const zoomed = outer.value?.classList.contains('lg-zoomed');
        (['current', 'prev', 'next'] as const).forEach((key) => {
            const slide = els[key];
            if (!slide) {
                return;
            }
            const style = frame[key];
            slide.style.transform = style.transform;
            slide.style.opacity = String(style.opacity);
            if (style.shade !== undefined) {
                slide.style.setProperty('--lg-shade', String(style.shade));
            }
            if (style.inner !== undefined && !(zoomed && key === 'current')) {
                const wrap = slide.querySelector<HTMLElement>('.lg-img-wrap');
                if (wrap) {
                    wrap.style.transform = style.inner;
                }
            }
        });
    }

    /**
     * The trio's photo wraps, for a mode whose frames move them
     * (lg-parallax): they ride the compositor with the slides and are
     * cleared with them at rest. Empty for every other mode.
     */
    function innerWraps(els: NonNullable<DragSession['els']>): HTMLElement[] {
        if (!hasInnerFrame(getDragMode(settings().mode))) {
            return [];
        }
        return (['current', 'prev', 'next'] as const)
            .map((key) => els[key]?.querySelector<HTMLElement>('.lg-img-wrap'))
            .filter((wrap): wrap is HTMLElement => !!wrap);
    }

    /** The photo wraps a parallax frame moved go back to the stylesheet. */
    function clearInnerFrames(): void {
        if (!hasInnerFrame(getDragMode(settings().mode))) {
            return;
        }
        outer.value
            ?.querySelectorAll<HTMLElement>('.lg-item .lg-img-wrap')
            .forEach((wrap) => {
                wrap.style.transform = '';
            });
    }

    /**
     * The spring that follows a swipe's release while it runs: what it
     * counts from, the pair it moves between, their elements and its
     * last value, so a pointer can take it over as a flight.
     */
    let releaseSpring: {
        base: number;
        to: number;
        direction: SlideDirection;
        els: NonNullable<DragSession['els']>;
        width: number;
        lastX: number;
    } | null = null;

    function stopReleaseSpring(): void {
        springCancel?.();
        springCancel = null;
        releaseSpring = null;
        // A cancelled navigation spring still owes the mode restore.
        if (navSpringActive) {
            navSpringActive = false;
            settleTouchNavigation();
        }
    }
    let detachWindow: (() => void) | null = null;
    // The close flight's own handle: closing deactivates the gestures,
    // which cancels a release spring, and the flight must outlive that.
    let flightCancel: (() => number) | null = null;
    // The current photo's box at rest and the refit springing it to a
    // new fit (see `refit` below).
    const refitState: {
        rest?: RefitRect;
        cancel?: () => number;
        tracks?: RefitTracks;
        wrap?: HTMLElement;
    } = {};

    function queryEls(drag: DragSession): NonNullable<DragSession['els']> {
        const el = outer.value!;
        drag.els = {
            current:
                el.querySelector<HTMLElement>('.lg-item.lg-current') ?? null,
            prev:
                el.querySelector<HTMLElement>('.lg-item.lg-prev-slide') ?? null,
            next:
                el.querySelector<HTMLElement>('.lg-item.lg-next-slide') ?? null,
            backdrop:
                el.parentElement?.querySelector<HTMLElement>('.lg-backdrop') ??
                null,
        };
        return drag.els;
    }

    /** Return every mid-drag DOM mutation to what Vue last rendered. */
    /**
     * The end bump: a navigation asked for past the first or last slide
     * (no loop) kicks the current slide with a velocity impulse on the
     * bounce spring and hands it back at rest. Transform only, on the
     * current slide alone; a pointer down interrupts it like any spring.
     */
    function bumpEdge(side: 'next' | 'prev'): void {
        const el = outer.value;
        const current = el?.querySelector<HTMLElement>('.lg-item.lg-current');
        if (!el || !current || session) {
            return;
        }
        stopReleaseSpring();
        el.classList.add('lg-dragging');
        current.style.transitionProperty = 'none';
        springCancel = runSprings(
            [
                {
                    ...MOTION_SPRINGS.bounce,
                    from: 0,
                    velocity: getEndBumpVelocity(side, getDirection()),
                    target: 0,
                },
            ],
            ([x]) => {
                current.style.transform = `translate3d(${x}px, 0px, 0px)`;
            },
            () => {
                springCancel = null;
                current.style.transform = '';
                // Flush the snap before transitions come back.
                void el.offsetHeight;
                current.style.transitionProperty = '';
                el.classList.remove('lg-dragging');
            },
            { elements: [current] },
        );
    }
    seam.bumpEdge = bumpEdge;

    /**
     * Run a flight's springs on the current slide: the first frame lands
     * at once, the runner starts on the next animation frame, once the
     * slide has rendered the shadow the frames write (the slide owns its
     * markup; the composable writes styles). Returns a cancel reporting
     * the elapsed time on the spring's clock (0 before the first frame).
     */
    function runFlight(
        findCurrent: () => HTMLElement | null,
        tracks: FlightTrack[],
        render: (
            current: HTMLElement,
            values: number[],
            shadow: HTMLElement | null,
        ) => void,
        onDone: () => void,
    ): () => number {
        const el = outer.value;
        const backdrop =
            el?.parentElement?.querySelector<HTMLElement>('.lg-backdrop') ??
            null;
        // A plugin's stage boxes (the origin crop's `.lg-origin-crop`, in
        // document order) ride the tracks after the slide's four: they
        // crop with no transition of their own while the flight writes
        // their translation, and are inert again at its end.
        const boxCount = Math.max(0, (tracks.length - 4) / 2);
        const findBoxes = () =>
            boxCount && el
                ? Array.from(
                      el.querySelectorAll<HTMLElement>('.lg-origin-crop'),
                  ).slice(0, boxCount)
                : [];
        const writeBoxes = (boxes: HTMLElement[], values: number[]) => {
            boxes.forEach((box, i) => {
                box.style.overflow = 'hidden';
                box.style.transitionProperty = 'none';
                box.style.transform = `translate3d(${values[4 + 2 * i]}px, ${
                    values[5 + 2 * i]
                }px, 0)`;
            });
        };
        const releaseBoxes = (boxes: HTMLElement[]) => {
            boxes.forEach((box) => {
                box.style.overflow = '';
                box.style.transitionProperty = '';
                box.style.transform = '';
            });
        };
        const firstValues = tracks.map((track) => track.from);
        // The slide may still be a render away (a plugin's wrapped
        // stage): the first frame lands now when it is there, and the
        // runner finds it on the next frame either way.
        const first = findCurrent();
        if (first) {
            render(
                first,
                firstValues,
                first.querySelector<HTMLElement>('.lg-flight-shadow'),
            );
        }
        writeBoxes(findBoxes(), firstValues);
        let cancel: (() => number) | null = null;
        let raf = 0;
        let frames = 0;
        const start = () => {
            const current = findCurrent();
            if (!current) {
                // A slow render: wait a few more frames, then give up.
                frames += 1;
                if (frames < 8) {
                    raf = requestAnimationFrame(start);
                } else {
                    onDone();
                }
                return;
            }
            const shadow =
                current.querySelector<HTMLElement>('.lg-flight-shadow');
            const boxes = findBoxes();
            // The first frame again: a render in between (the slide's own
            // style bindings settling) may have cleared the inline pose.
            render(current, firstValues, shadow);
            writeBoxes(boxes, firstValues);
            cancel = runSprings(
                tracks,
                (values) => {
                    render(current, values, shadow);
                    writeBoxes(boxes, values);
                },
                () => {
                    releaseBoxes(boxes);
                    onDone();
                },
                { elements: [current, backdrop, shadow, ...boxes] },
            );
        };
        raf = requestAnimationFrame(start);
        return () => {
            cancelAnimationFrame(raf);
            return cancel ? cancel() : 0;
        };
    }

    /**
     * The opening flight: x and y on the flight family (y a little
     * slower, so the path bends), the scale critically damped, from the
     * thumbnail's pose to rest. The backdrop reads the flight's progress
     * (one clock), the shadow peaks mid-flight. At rest the inline writes
     * clear and the gallery lands the slide.
     */
    function flyOpen(tracks: FlightTrack[], onDone: () => void): () => number {
        const el = outer.value;
        const findCurrent = () =>
            el?.querySelector<HTMLElement>('.lg-item.lg-current') ?? null;
        const backdrop =
            el?.parentElement?.querySelector<HTMLElement>('.lg-backdrop') ??
            null;
        if (!el) {
            onDone();
            return () => 0;
        }
        const scaleTrack = tracks[2]!;
        let backdropTo = 1;
        if (backdrop) {
            backdrop.style.transitionDuration = '0ms';
            const resting = parseFloat(getComputedStyle(backdrop).opacity);
            backdropTo = Number.isFinite(resting) && resting > 0 ? resting : 1;
        }
        flightCancel?.();
        const cancel = runFlight(
            findCurrent,
            tracks,
            (current, [x, y, scaleX, scaleY], shadow) => {
                const progress = getFlightProgress(
                    scaleX!,
                    scaleTrack.from,
                    scaleTrack.target,
                );
                current.style.transitionProperty = 'none';
                current.style.transform = `translate3d(${x}px, ${y}px, 0) scale3d(${scaleX}, ${scaleY}, 1)`;
                if (backdrop) {
                    backdrop.style.opacity = String(backdropTo * progress);
                }
                if (shadow) {
                    shadow.style.opacity = String(
                        getFlightShadowOpacity(progress),
                    );
                }
            },
            () => {
                flightCancel = null;
                const current = findCurrent();
                if (current) {
                    current.style.transform = '';
                    current.style.transitionProperty = '';
                }
                if (backdrop) {
                    backdrop.style.opacity = '';
                    backdrop.style.transitionDuration = '';
                }
                onDone();
            },
        );
        flightCancel = cancel;
        return cancel;
    }
    seam.flyOpen = flyOpen;

    /** The current slide's photo and its wrap, when the slide shows an image. */
    function refitTarget(): {
        slide: HTMLElement;
        wrap: HTMLElement;
        img: HTMLElement;
    } | null {
        const slide = outer.value?.querySelector<HTMLElement>(
            '.lg-item.lg-current',
        );
        const wrap = slide?.querySelector<HTMLElement>('.lg-img-wrap');
        const img = slide?.querySelector<HTMLElement>('.lg-object');
        return slide && wrap && img instanceof HTMLImageElement
            ? { slide, wrap, img }
            : null;
    }
    function measureRect(el: HTMLElement): RefitRect {
        const { left, top, width, height } = el.getBoundingClientRect();
        return { left, top, width, height };
    }
    /**
     * Whether the zoom plugin holds the photo off its fit: zoomed, or on
     * the way back to fit with the outer's class already gone. Its
     * wrappers' inline transforms are its signature.
     */
    function isZoomed(slide: HTMLElement): boolean {
        const scale =
            slide.querySelector<HTMLElement>('.lg-zoom-scale')?.style
                .transform ?? '';
        const pan =
            slide.querySelector<HTMLElement>('.lg-zoom-pan')?.style.transform ??
            '';
        return (
            (!!scale && scale !== 'scale3d(1, 1, 1)') ||
            (!!pan && pan !== 'translate3d(0px, 0px, 0)')
        );
    }
    /** Whether a plugin has the photo rotated or flipped (it owns the refit then). */
    function isRotated(slide: HTMLElement): boolean {
        const transform =
            slide.querySelector<HTMLElement>('.lg-img-rotate')?.style
                .transform ?? '';
        return (
            /rotate\((?!0deg\))/.test(transform) || /scale3d\(-/.test(transform)
        );
    }
    /** Stop a refit and give the wrap back to the stylesheet. */
    function endRefit(): void {
        const cancel = refitState.cancel;
        refitState.cancel = undefined;
        refitState.tracks = undefined;
        cancel?.();
        if (refitState.wrap) {
            refitState.wrap.style.transform = '';
            refitState.wrap.style.transitionProperty = '';
            refitState.wrap = undefined;
        }
    }
    /**
     * Remember where the current photo rests, at a commit point. A
     * running refit is left alone: its own landing records.
     */
    function recordRest(): void {
        if (refitState.cancel) {
            return;
        }
        const target = refitTarget();
        refitState.rest = target ? measureRect(target.img) : undefined;
    }
    /**
     * The photo has a new fit: spring it there from where it was (a
     * FLIP on `glide`, on the image wrap) instead of jumping. A refit
     * interrupted by another relayout retargets from where the photo
     * is, velocity kept. Instant (the CSS layout alone) when the gallery
     * says so (an open flight, a slide transition), during a drag, a
     * navigation flight or a pinch, when the zoom plugin is zoomed,
     * when a plugin has the photo rotated, and with motion reduced; the
     * rest is recorded in every case.
     */
    function refit(instant: boolean): void {
        const target = refitTarget();
        if (!target) {
            endRefit();
            refitState.rest = undefined;
            return;
        }
        const { slide, wrap, img } = target;
        const previous = refitState.rest;
        const cancel = refitState.cancel;
        refitState.cancel = undefined;
        const running =
            cancel && refitState.tracks && previous
                ? {
                      elapsed: cancel(),
                      tracks: refitState.tracks,
                      rest: previous,
                  }
                : undefined;
        endRefit();
        const next = measureRect(img);
        refitState.rest = next;
        if (
            instant ||
            settings().motion === 'reduced' ||
            flightCancel ||
            session ||
            navSpringActive ||
            seam.flying ||
            seam.lockOwner !== null ||
            outer.value?.classList.contains('lg-zoomed') ||
            isZoomed(slide) ||
            isRotated(slide)
        ) {
            return;
        }
        let tracks: RefitTracks | undefined;
        if (running) {
            const retarget = retargetRefit(
                running.tracks,
                running.elapsed,
                running.rest,
                next,
            );
            if (retarget) {
                tracks = getRefitTracks(retarget.pose, retarget.velocity);
            }
        } else if (previous) {
            const pose = getRefitPose(previous, next);
            if (pose && isRefitNeeded(pose)) {
                tracks = getRefitTracks(pose);
            }
        }
        if (!tracks) {
            return;
        }
        refitState.tracks = tracks;
        refitState.wrap = wrap;
        wrap.style.transitionProperty = 'none';
        const render = ([x, y, scale]: number[]): void => {
            wrap.style.transform = `translate3d(${x}px, ${y}px, 0) scale3d(${scale}, ${scale}, 1)`;
        };
        // The first frame goes out with the relayout: the photo never
        // shows its new fit before it starts moving there.
        render(tracks.map((track) => track.from));
        refitState.cancel = runSprings(
            tracks,
            render,
            () => {
                endRefit();
                refitState.rest = measureRect(img);
            },
            { elements: [wrap] },
        );
    }
    seam.recordRest = recordRest;
    seam.refit = refit;
    seam.endRefit = endRefit;

    /**
     * The swipe-to-close flight: x, y and scale on the exit springs,
     * seeded with the release velocity and aimed at the thumbnail's
     * pose; the backdrop reads the flight's progress, and with no
     * thumbnail the slide keeps going along the throw and fades.
     */
    function flyClose(
        fling: CloseFling,
        target: OriginPose | null,
        onDone: () => void,
        boxes: FlightBoxState[] = [],
    ): void {
        const el = outer.value;
        const current = el?.querySelector<HTMLElement>('.lg-item.lg-current');
        const backdrop =
            el?.parentElement?.querySelector<HTMLElement>('.lg-backdrop') ??
            null;
        if (!el || !current) {
            onDone();
            return;
        }
        stopReleaseSpring();
        el.classList.add('lg-dragging');
        current.style.transitionProperty = 'none';
        const backdropStart = backdrop ? parseFloat(backdrop.style.opacity) : 1;
        const backdropFrom = Number.isFinite(backdropStart) ? backdropStart : 1;
        if (backdrop) {
            backdrop.style.transitionDuration = '0ms';
        }
        const { tracks: slideTracks, fade } = getCloseFlightTracks({
            from: fling.pose,
            velocity: fling.velocity,
            target,
            viewportHeight: window.innerHeight,
        });
        // A plugin's stage boxes fly home with the slide, on the exit family.
        const tracks: FlightTrack[] = [
            ...slideTracks,
            ...getBoxFlightTracks(
                boxes,
                MOTION_SPRINGS.flightOut,
                MOTION_SPRINGS.flightOutY,
            ),
        ];
        const scaleTrack = tracks[2]!;
        flightCancel?.();
        flightCancel = runFlight(
            () => current,
            tracks,
            (slide, [x, y, scaleX, scaleY], shadow) => {
                const progress = getFlightProgress(
                    scaleX!,
                    scaleTrack.from,
                    scaleTrack.target,
                );
                slide.style.transform = `translate3d(${x}px, ${y}px, 0) scale3d(${scaleX}, ${scaleY}, 1)`;
                if (fade) {
                    slide.style.opacity = String(1 - progress);
                }
                if (backdrop) {
                    backdrop.style.opacity = String(
                        backdropFrom * (1 - progress),
                    );
                }
                if (shadow) {
                    // The shadow rides the close too, a little lighter.
                    shadow.style.opacity = String(
                        getFlightShadowOpacity(progress, true),
                    );
                }
            },
            () => {
                flightCancel = null;
                // The flight is over: return the inline writes before the
                // close finishes, so a persistent shell reopens clean.
                current.style.transform = '';
                current.style.opacity = '';
                current.style.transitionProperty = '';
                if (backdrop) {
                    backdrop.style.opacity = '';
                    backdrop.style.transitionDuration = '';
                }
                el.classList.remove('lg-dragging');
                onDone();
            },
        );
    }
    seam.flyClose = flyClose;

    function restoreDragVisuals(drag: DragSession): void {
        const el = outer.value;
        el?.parentElement?.classList.remove('lg-dragging-vertical');
        if (drag.hidUi) {
            el?.classList.remove('lg-hide-items');
            el?.classList.add('lg-components-open');
            drag.hidUi = false;
        }
        // Every slide, not just the session's trio: a navigation spring
        // cancelled mid-flight leaves transforms on slides that are no
        // longer positioned around the new current index. EXCEPT slides
        // the zoom-from-origin flight owns: a backdrop-tap close runs
        // closeOnTap (outer pointerup) BEFORE this release (window
        // pointerup), and real events drain microtasks between the two
        // listeners — the closing transform is already painted and this
        // wipe would kill the exit flight in place.
        // Drop the transforms while the inline `transition-property:
        // none` still holds, so each slide snaps to its resting place in
        // a single frame. Clearing that first animates the snap instead,
        // and the outgoing slide is seen travelling back toward the
        // centre while its fade is still running.
        const settled = Array.from(
            el?.querySelectorAll<HTMLElement>('.lg-item') ?? [],
        ).filter((slide) => !slide.classList.contains('lg-start-end-progress'));
        settled.forEach((slide) => {
            slide.style.transform = '';
        });
        clearInnerFrames();
        // Opacity on every slide: the drag frame writes it inline, and a
        // stale value would hold a flying slide back from its CSS fade.
        el?.querySelectorAll<HTMLElement>('.lg-item').forEach((slide) => {
            slide.style.opacity = '';
            slide.style.removeProperty('--lg-shade');
        });
        // A mode that does not follow the finger had lg-slide geometry
        // forced onto it for the gesture; drop it inside the same
        // suppressed frame. The framework's own state flip lands a
        // render later, once transitions are live, and every slide then
        // animates from the slide-mode resting place to the configured
        // one.
        const mode = settings().mode;
        if (getDragMode(mode) !== mode) {
            el?.classList.remove('lg-slide');
        }
        clearCaptionFrame();
        // Flush the snap before transitions come back.
        void el?.offsetHeight;
        settled.forEach((slide) => {
            slide.style.transitionProperty = '';
        });
        el?.classList.remove('lg-dragging');
        if (drag.els?.backdrop) {
            drag.els.backdrop.style.opacity = '';
        }
    }

    function endSession(drag: DragSession): void {
        detachWindow?.();
        detachWindow = null;
        session = null;
        // The ledger is session-scoped: once the window listeners detach
        // nothing can remove records, so clear them here (a suspended
        // second pointer would otherwise be stranded).
        seam.pointers = [];
        if (drag.isMouse && settings().enableDrag) {
            outer.value?.classList.remove('lg-grabbing');
            outer.value?.classList.add('lg-grab');
        }
    }

    function cancelSession(): void {
        if (session) {
            const drag = session;
            endSession(drag);
            restoreDragVisuals(drag);
        } else {
            detachWindow?.();
            detachWindow = null;
        }
    }

    const onWindowPointerMove = (event: PointerEvent): void => {
        // Update only pointers that registered at pointerdown — hovering
        // mouse moves have no down/up lifecycle and would be stranded.
        if (seam.pointers.some((r) => r.id === event.pointerId)) {
            seam.pointers = upsertPointer(
                seam.pointers,
                seamRecord(seam.pointers, event),
            );
        }
        const drag = session;
        if (
            !drag ||
            event.pointerId !== drag.pointerId ||
            drag.suspended ||
            seam.lockOwner !== null
        ) {
            return;
        }
        drag.lastX = event.clientX;
        drag.lastY = event.clientY;
        drag.samples = pushVelocitySample(drag.samples, {
            x: event.clientX,
            y: event.clientY,
            t: performance.now(),
        });
        const deltaX = event.clientX - drag.startX;
        const deltaY = event.clientY - drag.startY;
        // A caught flight is a horizontal drag by nature.
        drag.axis = drag.caught
            ? 'horizontal'
            : getSwipeAxis(deltaX, deltaY, drag.axis);
        if (!drag.axis) {
            return;
        }
        drag.moved = true;
        if (drag.caught) {
            moveCaughtFlight(deltaX);
            return;
        }
        const el = outer.value;
        const els = drag.els ?? queryEls(drag);

        if (drag.axis === 'horizontal') {
            el?.classList.add('lg-dragging');
            // A refit in flight writes the photo wrap too: the drag's
            // frames own it from here (the rest is recorded again at
            // the next commit point).
            if (hasInnerFrame(getDragMode(settings().mode))) {
                endRefit();
            }
            const width = els.current?.offsetWidth || el?.offsetWidth || 0;
            // Rubber-band past the gallery ends: a missing neighbor in
            // the drag direction means there is nothing there.
            const rendered = getEdgeFrictionedDelta(
                deltaX,
                !!els.prev,
                !!els.next,
                getDirection(),
                width,
            );
            applyDragFrame(els, rendered, width);
            dragCaption(
                store.state.value.currentIndex,
                slideOffset(rendered, width),
            );
        } else if (settings().swipeToClose) {
            el?.parentElement?.classList.add('lg-dragging-vertical');
            // The photo is held, not on a rail: it follows the finger on
            // both axes, shrinking with the distance.
            const effects = getCloseDragEffects(
                deltaX,
                deltaY,
                window.innerWidth,
                window.innerHeight,
            );
            drag.closePose = {
                x: effects.x,
                y: effects.y,
                scale: effects.scale,
            };
            if (els.backdrop) {
                els.backdrop.style.opacity = String(effects.backdropOpacity);
            }
            if (els.current) {
                els.current.style.transform = effects.transform;
            }
            if (effects.hideUi !== drag.hidUi) {
                drag.hidUi = effects.hideUi;
                el?.classList.toggle('lg-hide-items', effects.hideUi);
                el?.classList.toggle('lg-components-open', !effects.hideUi);
            }
        }

        if (drag.isMouse) {
            emit('dragMove', undefined);
        }
    };

    // Snap the dragged slides back to rest on a spring seeded with the
    // release velocity; lg-dragging stays on (transitions down) until it
    // settles, then the visuals are restored to the rendered state.
    function springHorizontalBack(
        drag: DragSession,
        deltaX: number,
        velocityX: number,
    ): void {
        const els = drag.els;
        const width =
            els?.current?.offsetWidth || outer.value?.offsetWidth || 0;
        if (!els || !width || Math.abs(deltaX) < 1) {
            restoreDragVisuals(drag);
            return;
        }
        stopReleaseSpring();
        const base = store.state.value.currentIndex;
        const release = {
            base,
            to: dragCaptionTravel(base, slideOffset(deltaX, width)).to,
            direction: (slideOffset(deltaX, width) > 0
                ? 'next'
                : 'prev') as SlideDirection,
            els,
            width,
            lastX: deltaX,
        };
        releaseSpring = release;
        springCancel = runSprings(
            [
                {
                    ...getReleaseSpring(settings().motion, settings().speed),
                    from: deltaX,
                    velocity: velocityX,
                    target: 0,
                },
            ],
            ([x]) => {
                release.lastX = x!;
                applyDragFrame(els, x!, width);
                applyCaptionStyle(
                    dragCaptionTravel(
                        store.state.value.currentIndex,
                        slideOffset(x!, width),
                    ).travel,
                );
            },
            () => {
                springCancel = null;
                releaseSpring = null;
                restoreDragVisuals(drag);
            },
            {
                elements: [
                    els.current,
                    els.prev,
                    els.next,
                    captionEl(),
                    ...innerWraps(els),
                ],
                onTick: ([x]) => {
                    const base = store.state.value.currentIndex;
                    const { to, travel } = dragCaptionTravel(
                        base,
                        slideOffset(x!, width),
                    );
                    syncCaption(base, to, travel, 'flight');
                },
            },
        );
    }

    // Navigate at release (fromTouch semantics: events, counter and classes
    // flip immediately) while a spring carries the drag geometry to the x
    // where the arriving slide sits at exactly 0. The class flip is purely
    // declarative, so the inline transforms keep ruling the visuals until
    // the spring settles and hands everything back.
    function springHorizontalNavigate(
        drag: DragSession,
        verdict: 'next' | 'prev',
        target: number,
        deltaX: number,
        velocityX: number,
    ): void {
        const els = drag.els;
        const width =
            els?.current?.offsetWidth || outer.value?.offsetWidth || 0;
        stopReleaseSpring();
        // The commit re-render may rewrite the outer className (dropping the
        // classList-added lg-dragging), so the driven slides opt out of
        // transitions inline for the flight.
        if (els && width) {
            [els.current, els.prev, els.next].forEach((slide) => {
                if (slide) {
                    slide.style.transitionProperty = 'none';
                }
            });
        }
        const from = store.state.value.currentIndex;
        commitTouchNavigation(target, verdict);
        if (!els || !width) {
            restoreDragVisuals(drag);
            settleTouchNavigation();
            return;
        }
        // The x where the arriving slide lands centred in the mode's drag
        // geometry (one width, plus the gutter for lg-slide).
        const springTarget =
            (verdict === 'next' ? -1 : 1) *
            (getDirection() === 'rtl' ? -1 : 1) *
            getDragCommitDistance(settings().mode, width);
        navSpringActive = true;
        const release = {
            base: from,
            to: target,
            direction: verdict as SlideDirection,
            els,
            width,
            lastX: deltaX,
        };
        releaseSpring = release;
        springCancel = runSprings(
            [
                {
                    ...getReleaseSpring(settings().motion, settings().speed),
                    from: deltaX,
                    velocity: velocityX,
                    target: springTarget,
                },
            ],
            ([x]) => {
                release.lastX = x!;
                applyDragFrame(els, x!, width);
                applyCaptionStyle(
                    dragCaptionTravel(from, slideOffset(x!, width)).travel,
                );
            },
            () => {
                springCancel = null;
                releaseSpring = null;
                navSpringActive = false;
                restoreDragVisuals(drag);
                settleTouchNavigation();
            },
            {
                elements: [
                    els.current,
                    els.prev,
                    els.next,
                    captionEl(),
                    ...innerWraps(els),
                ],
                onTick: ([x]) => {
                    const { to, travel } = dragCaptionTravel(
                        from,
                        slideOffset(x!, width),
                    );
                    syncCaption(from, to, travel, 'flight');
                },
            },
        );
    }

    // Same for a non-closing vertical drag: slide transform and backdrop
    // opacity spring home together.
    /** One frame of the trio at `offset` slide units (see `getSlideFrame`). */
    function applySlideFrame(
        els: NonNullable<DragSession['els']>,
        offset: number,
        width: number,
    ): void {
        const frame = getSlideFrame(
            getDragMode(settings().mode),
            offset,
            width,
            getDirection(),
            settings().motion,
        );
        writeFrame(els, frame);
    }

    // Navigation as one number: a press flies the slides on the position
    // engine, a drag the gallery performs itself. The index commits at
    // the midpoint through the touch commit path, the classes land under
    // the inline transforms, and the transition ends when the engine
    // rests.
    let position: Position | null = null;
    const engine = (index: number): Position => {
        if (!position) {
            position = createPosition({
                index,
                speed: settings().speed,
                motion: settings().motion,
            });
        }
        return position;
    };
    let flight: {
        base: number;
        from: number;
        to: number;
        direction: SlideDirection;
        els: NonNullable<DragSession['els']> | null;
        width: number;
        committed: number | null;
        /** The finger holds the flight; `heldAt` is where it caught it. */
        held: boolean;
        heldAt: number;
        /** Where the flight was heading when the finger caught it. */
        heading: 'from' | 'to';
    } | null = null;
    let navFlightCancel: (() => void) | null = null;

    function settleFlight(): void {
        const done = flight;
        if (done && position) {
            // A swipe's commit ran ahead of the midpoint rule and the
            // caught flight came back: the landing is the commit.
            commitFlightIndex(Math.round(position.state.position));
        }
        flight = null;
        navFlightCancel = null;
        seam.flying = false;
        if (!done) {
            return;
        }
        const el = outer.value;
        el?.querySelectorAll<HTMLElement>('.lg-item').forEach((item) => {
            item.style.transform = '';
            item.style.opacity = '';
            item.style.removeProperty('--lg-shade');
        });
        clearInnerFrames();
        clearCaptionFrame();
        void el?.offsetHeight;
        el?.querySelectorAll<HTMLElement>('.lg-item').forEach((item) => {
            item.style.transitionProperty = '';
        });
        el?.classList.remove('lg-dragging');
        settleTouchNavigation();
    }

    function flyToSlide(target: number, direction: SlideDirection): void {
        if (session || flight) {
            return;
        }
        const from = store.state.value.currentIndex;
        if (target === from) {
            return;
        }
        startFlight(from, target, direction);
    }

    /**
     * A flight from `from` to `target`: the target positioned on its
     * side, the engine flown (from rest on the navigation spring, or,
     * seeded by a finger's release, from its offset with its velocity)
     * and the frame writer run.
     */
    function startFlight(
        from: number,
        target: number,
        direction: SlideDirection,
        seed?: { offset: number; velocity: number },
    ): void {
        const el = outer.value;
        if (!el) {
            return;
        }
        endRefit();
        stopReleaseSpring();
        prepareFlight(target, direction);
        const toward = direction === 'next' ? 1 : -1;
        const pos = engine(from);
        pos.jump(from);
        if (seed) {
            pos.grab();
            pos.move(from + seed.offset);
            pos.release(from + toward, seed.velocity);
        } else {
            pos.navigate(from + toward);
        }
        flight = {
            base: from,
            from,
            to: target,
            direction,
            els: null,
            width: 0,
            committed: null,
            held: false,
            heldAt: 0,
            heading: 'to',
        };
        seam.flying = true;
        el.classList.add('lg-dragging');
        navFlightCancel = startFlightRunner();
    }

    /** The flight's trio, queried once the positioning render has landed. */
    function ensureFlightEls(): NonNullable<DragSession['els']> | null {
        const current = flight;
        const el = outer.value;
        if (!current || !el) {
            return null;
        }
        if (!current.els) {
            current.els = queryEls({ els: null } as unknown as DragSession);
            current.width =
                current.els.current?.offsetWidth || el.offsetWidth || 0;
            [current.els.current, current.els.prev, current.els.next].forEach(
                (item) => {
                    if (item) {
                        item.style.transitionProperty = 'none';
                    }
                },
            );
        }
        return current.els;
    }

    /** One frame of the flight's trio and caption: styles only. */
    function renderFlight(at: number): void {
        const current = flight;
        const els = ensureFlightEls();
        if (!current || !els) {
            return;
        }
        applySlideFrame(els, at - current.base, current.width);
        applyCaptionStyle(at - current.base);
    }

    /** What a flight step changes besides styles: the caption, the index. */
    function onFlightStep(step: PositionStep): void {
        const current = flight;
        if (!current) {
            return;
        }
        syncCaption(
            current.from,
            current.to,
            step.state.position - current.base,
            'flight',
        );
        if (step.committed !== null) {
            commitFlightIndex(step.committed);
        }
    }

    /**
     * Run the flight from the engine's state: the pure frame goes to the
     * compositor (see the spring runner), the engine's steps carry the
     * midpoint commit and the caption swap. A press starts on the next
     * frame, once the positioning render has landed; a caught release
     * starts at once.
     */
    function startFlightRunner(): () => void {
        const start = (): (() => void) => {
            const els = ensureFlightEls();
            if (!flight || !position || !els) {
                return () => undefined;
            }
            return runPositionFlight(position, onFlightStep, settleFlight, {
                elements: [
                    els.current,
                    els.prev,
                    els.next,
                    captionEl(),
                    ...innerWraps(els),
                ],
                render: renderFlight,
            });
        };
        if (flight?.els) {
            return start();
        }
        let cancel: (() => void) | null = null;
        const raf = requestAnimationFrame(() => {
            cancel = start();
        });
        return () => {
            cancelAnimationFrame(raf);
            cancel?.();
        };
    }

    /** The engine crossed a midpoint: the real slide it means commits. */
    function commitFlightIndex(virtual: number): void {
        const current = flight;
        if (!current) {
            return;
        }
        const real = virtual === current.base ? current.from : current.to;
        if (
            real === current.committed ||
            real === store.state.value.currentIndex
        ) {
            return;
        }
        if (current.committed !== null) {
            // Sent back after a commit: the store must be free to commit
            // again.
            store.dispatch({ type: 'TRANSITION_END' });
        }
        current.committed = real;
        commitTouchNavigation(real, current.direction, true);
    }

    /**
     * The finger lands on a flight: the spring stops where it is, the
     * trio keeps its frame and its classes, and the drag goes on from
     * the fractional position. Nothing jumps, nothing is handed back.
     */
    function catchFlight(): void {
        if (!flight || !position) {
            return;
        }
        navFlightCancel?.();
        navFlightCancel = null;
        flight.heading = position.state.target === flight.base ? 'from' : 'to';
        position.grab();
        flight.held = true;
        flight.heldAt = position.state.position;
    }

    /**
     * The pointer lands on the spring that follows a swipe (the slides
     * still settling after its release, or snapping back): the spring
     * stops where it is and becomes a held flight, so the drag goes on
     * from the fractional position with the flight's own rules. The
     * swipe's commit stands until the flight lands elsewhere.
     */
    function catchReleaseSpring(): void {
        const spring = releaseSpring;
        if (!spring) {
            return;
        }
        // The runner's cancel leaves the slides on their current frame
        // and reports it through the frame writer (`lastX`).
        springCancel?.();
        springCancel = null;
        releaseSpring = null;
        // A navigation spring heads for the far slide, a snap-back for
        // the slide it left.
        const heading = navSpringActive ? 'to' : 'from';
        if (navSpringActive) {
            navSpringActive = false;
            settleTouchNavigation();
        }
        const pos = engine(spring.base);
        pos.jump(spring.base);
        pos.grab();
        pos.move(spring.base + slideOffset(spring.lastX, spring.width));
        flight = {
            base: spring.base,
            from: spring.base,
            to: spring.to,
            direction: spring.direction,
            els: spring.els,
            width: spring.width,
            committed:
                store.state.value.currentIndex === spring.to ? spring.to : null,
            held: true,
            heldAt: pos.state.position,
            heading,
        };
        seam.flying = true;
        outer.value?.classList.add('lg-dragging');
    }

    /**
     * A held flight follows the finger from where it was caught. Only
     * the pair is on screen, so past either of them the drag meets the
     * wall. The index commits by the midpoint rule as it would in
     * flight: a drag back across it after a commit navigates back.
     */
    function moveCaughtFlight(deltaX: number): void {
        const current = flight;
        if (!current || !position) {
            return;
        }
        if (!current.els) {
            renderFlight(current.heldAt);
        }
        const toward = current.direction === 'next' ? 1 : -1;
        const lo = Math.min(current.base, current.base + toward);
        const hi = Math.max(current.base, current.base + toward);
        let next = current.heldAt + slideOffset(deltaX, current.width);
        if (next < lo) {
            next = lo - getRubberBand(lo - next, 1);
        } else if (next > hi) {
            next = hi + getRubberBand(next - hi, 1);
        }
        const before = position.state.index;
        position.move(next);
        if (position.state.index !== before) {
            commitFlightIndex(position.state.index);
        }
        renderFlight(next);
        syncCaption(current.from, current.to, next - current.base, 'drag');
    }

    /**
     * The finger lets go of a held flight: momentum decides as a swipe
     * does (a throw that would carry the position past the midpoint
     * lands on the far slide), and the release spring flies it there.
     */
    function releaseCaughtFlight(velocityX: number, deltaX: number): void {
        const current = flight;
        if (!current || !position) {
            return;
        }
        const cfg = settings();
        const toward = current.direction === 'next' ? 1 : -1;
        const velocity = slideOffset(velocityX, current.width);
        const travel = (position.state.position - current.base) * toward;
        const verdict = getCaughtReleaseVerdict({
            heading: current.heading,
            projectedTravel: travel + project(velocity) * toward,
            swipe: getSwipeReleaseVerdict({
                deltaX,
                velocityX,
                threshold: cfg.swipeThreshold,
                flickVelocity: cfg.flickVelocity,
                viewportWidth: outer.value?.offsetWidth,
                direction: getDirection(),
            }),
            direction: current.direction,
        });
        current.held = false;
        if (verdict === 'beyond' && flyOnward(velocity, 'to')) {
            return;
        }
        if (verdict === 'behind' && flyOnward(velocity, 'from')) {
            return;
        }
        position.release(
            verdict === 'back' || verdict === 'behind'
                ? current.base
                : current.base + toward,
            velocity,
        );
        navFlightCancel = startFlightRunner();
    }

    /**
     * The finger swiped on past one end of a held flight's pair: the
     * flight lands on that slide, now, and a new one leaves at once for
     * the slide past it, from the finger's offset with its velocity, so a
     * second swipe during the first's spring reaches the next slide
     * instead of the wall at the end of the pair, and a swipe back during
     * a flight sent back goes behind the slide it left. False at the
     * gallery's end, where the flight lands as usual.
     */
    function flyOnward(velocity: number, end: 'to' | 'from'): boolean {
        const current = flight;
        const state = store.state.value;
        if (!current || !position) {
            return false;
        }
        const toward = current.direction === 'next' ? 1 : -1;
        const direction =
            end === 'to'
                ? current.direction
                : current.direction === 'next'
                ? 'prev'
                : 'next';
        const landed = end === 'to' ? current.to : current.from;
        const target = resolveSwipeTarget(
            direction,
            landed,
            state.slidesCount,
            state.loop,
        );
        if (target === null) {
            return false;
        }
        const virtual = end === 'to' ? current.base + toward : current.base;
        const offset = position.state.position - virtual;
        const { els, width } = current;
        position.jump(virtual);
        settleFlight();
        // The swipe's own transition may still be on its timer: the store
        // must be free for the new flight's commit.
        store.dispatch({ type: 'TRANSITION_END' });
        startFlight(landed, target, direction, { offset, velocity });
        // The new flight's trio is queried once its target is positioned
        // (a render away): until then the landed slide and the other one
        // of the pair stay where the finger holds them.
        const farEl = toward === 1 ? els?.next : els?.prev;
        const landedEl = end === 'to' ? farEl : els?.current;
        const otherEl = end === 'to' ? els?.current : farEl;
        const otherOnNextSide = end === 'to' ? toward === -1 : toward === 1;
        if (els && landedEl && width) {
            const gap = {
                current: landedEl,
                prev: otherOnNextSide ? null : otherEl ?? null,
                next: otherOnNextSide ? otherEl ?? null : null,
                backdrop: els.backdrop,
            };
            [gap.current, gap.prev, gap.next].forEach((el) => {
                if (el) {
                    el.style.transitionProperty = 'none';
                }
            });
            applySlideFrame(gap, offset, width);
        }
        return true;
    }

    function retargetFlight(target: number): void {
        if (!flight || !position) {
            return;
        }
        if (target === flight.from) {
            position.navigate(flight.base);
        } else if (target === flight.to) {
            position.navigate(
                flight.base + (flight.direction === 'next' ? 1 : -1),
            );
        }
    }
    seam.flyToSlide = flyToSlide;
    seam.retargetFlight = retargetFlight;

    function springVerticalBack(
        drag: DragSession,
        deltaY: number,
        velocityY: number,
    ): void {
        const els = drag.els;
        if (!els?.current || Math.abs(deltaY) < 1) {
            restoreDragVisuals(drag);
            return;
        }
        stopReleaseSpring();
        springCancel = runSprings(
            [
                {
                    ...getReleaseSpring(settings().motion, settings().speed),
                    from: deltaY,
                    velocity: velocityY,
                    target: 0,
                },
            ],
            ([y]) => {
                const effects = getVerticalDragEffects(
                    y!,
                    window.innerWidth,
                    window.innerHeight,
                );
                els.current!.style.transform = effects.transform;
                if (els.backdrop) {
                    els.backdrop.style.opacity = String(
                        effects.backdropOpacity,
                    );
                }
            },
            () => {
                springCancel = null;
                restoreDragVisuals(drag);
            },
            { elements: [els.current, els.backdrop] },
        );
    }

    const onWindowPointerUp = (event: PointerEvent): void => {
        seam.pointers = removePointer(seam.pointers, event.pointerId);
        const drag = session;
        if (!drag || event.pointerId !== drag.pointerId) {
            return;
        }
        endSession(drag);
        if (drag.isMouse && drag.moved) {
            emit('dragEnd', undefined);
        }
        if (drag.caught) {
            releaseCaughtFlight(
                drag.moved
                    ? getWindowedVelocity(drag.samples, performance.now()).x
                    : 0,
                drag.lastX - drag.startX,
            );
            return;
        }
        const state = store.state.value;
        const cfg = settings();

        if (drag.suspended || !drag.moved || !drag.axis) {
            restoreDragVisuals(drag);
            return;
        }

        const deltaX = drag.lastX - drag.startX;
        const deltaY = drag.lastY - drag.startY;
        const releaseVelocity = getWindowedVelocity(
            drag.samples,
            performance.now(),
        );

        if (drag.axis === 'horizontal') {
            const verdict = getSwipeReleaseVerdict({
                deltaX,
                velocityX: releaseVelocity.x,
                viewportWidth: outer.value?.offsetWidth || window.innerWidth,
                threshold: cfg.swipeThreshold,
                flickVelocity: cfg.flickVelocity,
                direction: getDirection(),
            });
            const target = resolveSwipeTarget(
                verdict,
                state.currentIndex,
                state.slidesCount,
                state.loop,
            );
            // Springs start from the RENDERED delta — rubber-banded at
            // the gallery ends, identical to raw elsewhere.
            const renderedDeltaX = getEdgeFrictionedDelta(
                deltaX,
                !!drag.els?.prev,
                !!drag.els?.next,
                getDirection(),
                drag.els?.current?.offsetWidth ?? 0,
            );
            if (target !== null) {
                springHorizontalNavigate(
                    drag,
                    verdict === 'next' ? 'next' : 'prev',
                    target,
                    renderedDeltaX,
                    releaseVelocity.x,
                );
            } else {
                springHorizontalBack(drag, renderedDeltaX, releaseVelocity.x);
            }
            return;
        }

        if (
            shouldCloseOnVerticalDrag(
                deltaY,
                releaseVelocity.y,
                window.innerHeight,
                {
                    closable: cfg.closable,
                    swipeToClose: cfg.swipeToClose,
                },
            )
        ) {
            // The release velocity flies the photo home: the close that
            // follows reads the pose and velocity from the seam. The drag
            // visuals stay in place for the flight to continue from.
            seam.closeFling = {
                pose: drag.closePose ?? { x: deltaX, y: deltaY, scale: 1 },
                velocity: releaseVelocity,
            };
            outer.value?.parentElement?.classList.remove(
                'lg-dragging-vertical',
            );
            closeGallery();
        } else {
            // Only spring back what actually moved: with swipeToClose
            // off (a non-closable gallery, inline being the common case)
            // the drag applied nothing, so springing here would jump the
            // slide to the drag offset and animate it back.
            if (cfg.swipeToClose) {
                springVerticalBack(drag, deltaY, releaseVelocity.y);
            }
        }
    };

    const onWindowPointerCancel = (event: PointerEvent): void => {
        seam.pointers = removePointer(seam.pointers, event.pointerId);
        const drag = session;
        if (!drag || event.pointerId !== drag.pointerId) {
            return;
        }
        endSession(drag);
        if (drag.caught) {
            releaseCaughtFlight(0, 0);
            return;
        }
        restoreDragVisuals(drag);
    };

    const onPointerDown = (event: PointerEvent): void => {
        if (!active.value) {
            return;
        }
        const registerPointer = (): void => {
            seam.pointers = upsertPointer(seam.pointers, {
                id: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                x: event.clientX,
                y: event.clientY,
            });
        };

        if (session) {
            // Second pointer: core swipe stands down (pinch belongs to zoom).
            registerPointer();
            if (session.suspended) {
                return;
            }
            session.suspended = true;
            if (session.caught) {
                // The flight goes on from where the finger left it.
                releaseCaughtFlight(0, 0);
                return;
            }
            restoreDragVisuals(session);
            return;
        }
        if (seam.lockOwner !== null) {
            return;
        }
        const state = store.state.value;
        const cfg = settings();
        // Transitioning means "in flight, catchable" once the engine
        // flies; the class path's transition still refuses the finger.
        if (state.transitioning && !flight && !releaseSpring) {
            return;
        }
        const isMouse = event.pointerType === 'mouse';
        if (isMouse ? !cfg.enableDrag : !cfg.enableSwipe) {
            return;
        }
        const target = event.target as Element | null;
        // Any slide, not only the current one; and while a flight or a
        // release spring runs, anywhere on the stage: the gutter between
        // two moving slides passes under the finger for a few frames, and
        // a touch there means the slides as much as one on a photo.
        if (!target?.closest?.('.lg-item') && !flight && !releaseSpring) {
            return;
        }

        if (isMouse) {
            // Stop text selection / native image drag (2.x mousedown).
            event.preventDefault();
            outer.value?.classList.remove('lg-grab');
            outer.value?.classList.add('lg-grabbing');
            emit('dragStart', undefined);
        }

        // A navigation in flight is caught where it is; otherwise the new
        // session claims the visuals from a settling spring — only here: a
        // blocked tap (transitioning, chrome) must not freeze an in-flight
        // spring mid-glide.
        const caught = !!flight || !!releaseSpring;
        if (flight) {
            catchFlight();
        } else if (releaseSpring) {
            catchReleaseSpring();
        } else {
            stopReleaseSpring();
        }
        // Register only once a session actually starts — early-return paths
        // must not leave stale records behind.
        registerPointer();
        if (!caught) {
            prepareDrag();
        }

        endRefit();
        session = {
            pointerId: event.pointerId,
            isMouse,
            startX: event.clientX,
            startY: event.clientY,
            samples: [
                {
                    x: event.clientX,
                    y: event.clientY,
                    t: performance.now(),
                },
            ],
            lastX: event.clientX,
            lastY: event.clientY,
            axis: undefined,
            moved: false,
            suspended: false,
            els: null,
            hidUi: false,
            caught,
        };

        window.addEventListener('pointermove', onWindowPointerMove, {
            passive: true,
        });
        window.addEventListener('pointerup', onWindowPointerUp);
        window.addEventListener('pointercancel', onWindowPointerCancel);
        detachWindow = () => {
            window.removeEventListener('pointermove', onWindowPointerMove);
            window.removeEventListener('pointerup', onWindowPointerUp);
            window.removeEventListener('pointercancel', onWindowPointerCancel);
        };
    };

    // Bind/unbind pointerdown as the outer element mounts/unmounts with the
    // open phase; deactivating (close) mid-drag leaves nothing behind.
    watch(
        [outer, active],
        ([el, isActive], _prev, onCleanup) => {
            if (!isActive) {
                stopReleaseSpring();
                endRefit();
                refitState.rest = undefined;
                cancelSession();
            }
            if (el) {
                el.addEventListener('pointerdown', onPointerDown);
                onCleanup(() =>
                    el.removeEventListener('pointerdown', onPointerDown),
                );
            }
        },
        { flush: 'post' },
    );
    onScopeDispose(() => {
        navFlightCancel?.();
        navFlightCancel = null;
        flightCancel?.();
        flightCancel = null;
        endRefit();
        stopReleaseSpring();
        cancelSession();
    });
}

function seamRecord(
    pointers: readonly PointerRecord[],
    event: PointerEvent,
): PointerRecord {
    const existing = pointers.find((p) => p.id === event.pointerId);
    return {
        id: event.pointerId,
        startX: existing?.startX ?? event.clientX,
        startY: existing?.startY ?? event.clientY,
        x: event.clientX,
        y: event.clientY,
    };
}
