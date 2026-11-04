import {
    useEffect,
    useRef,
    type PointerEvent as ReactPointerEvent,
    type RefObject,
} from 'react';
import {
    MOTION_SPRINGS,
    createPosition,
    getCloseDragEffects,
    getBoxFlightTracks,
    getCloseFlightTracks,
    getFlightShadowOpacity,
    getRefitPose,
    getRefitTracks,
    isRefitNeeded,
    retargetRefit,
    type FlightBoxState,
    type FlightTrack,
    getEndBumpVelocity,
    getFlightProgress,
    getReleaseSpring,
    getSlideFrame,
    type OriginPose,
    type Position,
    type PositionStep,
    type IndicatorTravel,
    getDragCommitDistance,
    getCaptionFrame,
    getRubberBand,
    project,
    getDragFrame,
    getDragMode,
    hasInnerFrame,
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
    type RefitRect,
    type RefitTracks,
    type SlideDirection,
    type SwipeAxis,
    type VelocitySample,
} from '@lightgallery/headless';

import { runPositionFlight, runSprings } from './springRunner';

import {
    type CloseFling,
    useGalleryActions,
    useGalleryInternal,
    useGallerySettings,
    useGalleryState,
} from './context';

/**
 * Swipe/drag gestures (2.x `enableSwipe`/`enableDrag` via pointer events).
 *
 * PERFORMANCE CONTRACT (load-bearing, do not "simplify" into setState): while
 * a pointer moves, transforms are written directly to the slide elements and
 * the backdrop — React renders exactly twice per gesture (position classes at
 * drag start, navigation commit at release), never per move. The pure math
 * lives in `@lightgallery/headless`; this hook only wires pointer events to
 * it and dispatches its verdicts.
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
    /** UI-chrome classes we toggled mid-drag and must hand back to React. */
    hidUi: boolean;
    /** The finger caught a flight: the engine, not the delta, owns the frame. */
    caught: boolean;
}

export interface GalleryGesturesOptions {
    outerRef: RefObject<HTMLDivElement>;
    /** Gestures act only while the gallery is open (not closing). */
    active: boolean;
    /** Assign prev/next position classes around the current slide (1 render). */
    prepareDrag: () => void;
    /** Position `target` on the side it flies in from (1 render). */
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

export function useGalleryGestures({
    outerRef,
    active,
    prepareDrag,
    prepareFlight,
    commitTouchNavigation,
    settleTouchNavigation,
    scrubCaption,
    onTravel,
}: GalleryGesturesOptions): {
    onPointerDown: (event: ReactPointerEvent) => void;
} {
    const state = useGalleryState();
    const settings = useGallerySettings();
    const actions = useGalleryActions();
    const internal = useGalleryInternal();

    // Latest-value refs: the window listeners live across renders.
    const stateRef = useRef(state);
    stateRef.current = state;
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const actionsRef = useRef(actions);
    actionsRef.current = actions;
    const internalRef = useRef(internal);
    internalRef.current = internal;

    const sessionRef = useRef<DragSession | null>(null);
    const detachRef = useRef<(() => void) | null>(null);
    const springCancelRef = useRef<(() => void) | null>(null);
    const navSpringActiveRef = useRef(false);
    // The close flight's own handle: closing deactivates the gestures,
    // which cancels a release spring, and the flight must outlive that.
    const flightCancelRef = useRef<(() => number) | null>(null);
    // The current photo's box at rest and the refit springing it to a
    // new fit (see `refit` below).
    const refitRef = useRef<{
        rest?: RefitRect;
        cancel?: () => number;
        tracks?: RefitTracks;
        wrap?: HTMLElement;
    }>({});
    useEffect(
        () => () => {
            flightCancelRef.current?.();
            refitRef.current.cancel?.();
        },
        [],
    );

    const queryEls = (session: DragSession) => {
        const outer = outerRef.current;
        session.els = {
            current:
                outer?.querySelector<HTMLElement>('.lg-item.lg-current') ??
                null,
            prev:
                outer?.querySelector<HTMLElement>('.lg-item.lg-prev-slide') ??
                null,
            next:
                outer?.querySelector<HTMLElement>('.lg-item.lg-next-slide') ??
                null,
            backdrop:
                outer?.parentElement?.querySelector<HTMLElement>(
                    '.lg-backdrop',
                ) ?? null,
        };
        return session.els;
    };

    /** Return every mid-drag DOM mutation to what React last rendered. */
    /** The photo wraps a parallax frame moved go back to the stylesheet. */
    const clearInnerFrames = () => {
        if (!hasInnerFrame(getDragMode(settingsRef.current.mode))) {
            return;
        }
        outerRef.current
            ?.querySelectorAll<HTMLElement>('.lg-item .lg-img-wrap')
            .forEach((wrap) => {
                wrap.style.transform = '';
            });
    };

    const restoreDragVisuals = (session: DragSession) => {
        const outer = outerRef.current;
        outer?.parentElement?.classList.remove('lg-dragging-vertical');
        if (session.hidUi) {
            outer?.classList.remove('lg-hide-items');
            outer?.classList.add('lg-components-open');
            session.hidUi = false;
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
            outer?.querySelectorAll<HTMLElement>('.lg-item') ?? [],
        ).filter((el) => !el.classList.contains('lg-start-end-progress'));
        settled.forEach((el) => {
            el.style.transform = '';
        });
        clearInnerFrames();
        // Opacity on every slide: the drag frame writes it inline, and a
        // stale value would hold a flying slide back from its CSS fade.
        outer?.querySelectorAll<HTMLElement>('.lg-item').forEach((el) => {
            el.style.opacity = '';
            el.style.removeProperty('--lg-shade');
        });
        // A mode that does not follow the finger had lg-slide geometry
        // forced onto it for the gesture; drop it inside the same
        // suppressed frame. The framework's own state flip lands a
        // render later, once transitions are live, and every slide then
        // animates from the slide-mode resting place to the configured
        // one.
        const mode = settingsRef.current.mode;
        if (getDragMode(mode) !== mode) {
            outer?.classList.remove('lg-slide');
        }
        clearCaptionFrame();
        // Flush the snap before transitions come back.
        void outer?.offsetHeight;
        settled.forEach((el) => {
            el.style.transitionProperty = '';
        });
        outer?.classList.remove('lg-dragging');
        if (session.els?.backdrop) {
            session.els.backdrop.style.opacity = '';
        }
    };

    /**
     * The spring that follows a swipe's release while it runs: what it
     * counts from, the pair it moves between, their elements and its
     * last value, so a pointer can take it over as a flight.
     */
    const releaseSpringRef = useRef<{
        base: number;
        to: number;
        direction: SlideDirection;
        els: NonNullable<DragSession['els']>;
        width: number;
        lastX: number;
    } | null>(null);

    const stopReleaseSpring = () => {
        springCancelRef.current?.();
        springCancelRef.current = null;
        releaseSpringRef.current = null;
        // A cancelled navigation spring still owes the mode restore.
        if (navSpringActiveRef.current) {
            navSpringActiveRef.current = false;
            settleTouchNavigation();
        }
    };

    // Resolved reading direction ('auto' is resolved at settings time).
    const getDirection = (): 'ltr' | 'rtl' =>
        settingsRef.current.direction === 'rtl' ? 'rtl' : 'ltr';

    /** A finger delta (px) as slide units: one slide is the commit distance. */
    const slideOffset = (deltaX: number, width: number): number => {
        const commit = getDragCommitDistance(
            getDragMode(settingsRef.current.mode),
            width,
        );
        if (!commit) {
            return 0;
        }
        return (-deltaX * (getDirection() === 'rtl' ? -1 : 1)) / commit;
    };

    /** The caption bar outside the slides ('bar' or 'outer' position). */
    const captionEl = (): HTMLElement | null => {
        const outer = outerRef.current;
        if (!outer) {
            return null;
        }
        for (const el of Array.from(
            outer.querySelectorAll<HTMLElement>('.lg-sub-html'),
        )) {
            if (!el.closest('.lg-item')) {
                return el;
            }
        }
        return null;
    };
    const captionShownRef = useRef<number | null>(null);
    // What the outlet was told (null: the current slide). Only a real
    // swap is a render; a drag that stays on its slide writes no state.
    const captionScrubbedRef = useRef<number | null>(null);

    // The caption bar reads the navigation's travel (slide units from the
    // slide it leaves): the caption on screen fades out to the midpoint,
    // where the arriving slide's caption takes its place and fades in as
    // it rises. Captions inside the slide ride their slide.
    // One point of the navigation for the indicators (the caption's
    // sites publish it: they read the same travel).
    const notifyTravel = (
        from: number,
        to: number,
        travel: number,
        phase: IndicatorTravel['phase'],
    ) => {
        onTravel({
            from,
            to,
            travel,
            index: stateRef.current.currentIndex,
            phase,
        });
    };
    // The caption's text follows the travel: it swaps at the midpoint.
    const syncCaption = (
        from: number,
        to: number,
        travel: number,
        phase: IndicatorTravel['phase'],
    ) => {
        notifyTravel(from, to, travel, phase);
        if (!captionEl()) {
            return;
        }
        const shown = Math.abs(travel) < 0.5 ? from : to;
        if (shown !== captionShownRef.current) {
            captionShownRef.current = shown;
            const scrub =
                shown === stateRef.current.currentIndex ? null : shown;
            if (scrub !== captionScrubbedRef.current) {
                captionScrubbedRef.current = scrub;
                scrubCaption(scrub);
            }
        }
    };
    // The caption's frame at `travel`: styles only (replayed when a
    // release is sampled for the compositor).
    const applyCaptionStyle = (travel: number) => {
        const el = captionEl();
        if (!el) {
            return;
        }
        const frame = getCaptionFrame(travel, settingsRef.current.motion);
        el.style.transitionProperty = 'none';
        el.style.opacity = String(frame.opacity);
        el.style.transform = frame.y ? `translate3d(0, ${frame.y}px, 0)` : '';
    };
    const applyCaptionFrame = (from: number, to: number, travel: number) => {
        syncCaption(from, to, travel, 'drag');
        applyCaptionStyle(travel);
    };
    // The travel a plain drag's caption reads: 0 past an edge with
    // nothing there.
    const dragCaptionTravel = (
        base: number,
        offset: number,
    ): { to: number; travel: number } => {
        const current = stateRef.current;
        const to =
            offset === 0
                ? null
                : resolveSwipeTarget(
                      offset > 0 ? 'next' : 'prev',
                      base,
                      current.slidesCount,
                      current.loop,
                  );
        return { to: to ?? base, travel: to === null ? 0 : offset };
    };
    // The caption of a plain drag: toward the neighbour the finger reveals.
    const dragCaption = (base: number, offset: number) => {
        const { to, travel } = dragCaptionTravel(base, offset);
        applyCaptionFrame(base, to, travel);
    };
    const clearCaptionFrame = () => {
        const el = captionEl();
        if (el) {
            el.style.opacity = '';
            el.style.transform = '';
            el.style.transitionProperty = '';
        }
        captionShownRef.current = null;
        if (captionScrubbedRef.current !== null) {
            captionScrubbedRef.current = null;
            scrubCaption(null);
        }
        const index = stateRef.current.currentIndex;
        notifyTravel(index, index, 0, 'rest');
    };

    // One gesture frame onto the slide trio: transform and opacity in the
    // mode's drag geometry (getDragFrame). Inline opacity is what keeps a
    // crossfade mode's hidden neighbor hidden while lg-dragging has the
    // transitions off.
    const applyDragFrame = (
        els: NonNullable<DragSession['els']>,
        deltaX: number,
        width: number,
    ) => {
        const frame = getDragFrame(
            getDragMode(settingsRef.current.mode),
            deltaX,
            width,
            getDirection(),
            settingsRef.current.motion,
        );
        writeFrame(els, frame);
    };

    /**
     * One frame onto the trio: transform and opacity on each slide, the
     * edge shade's strength as the `--lg-shade` custom property for a
     * mode whose top card casts one (lg-stack), and the photo wrap's
     * transform for a mode whose photo moves apart from its frame
     * (lg-parallax). A zoomed photo keeps its own
     * wrappers: it leaves with its frame instead of the parallax (the
     * zoom resets at the landing).
     */
    const writeFrame = (
        els: NonNullable<DragSession['els']>,
        frame: ReturnType<typeof getDragFrame>,
    ) => {
        const zoomed = outerRef.current?.classList.contains('lg-zoomed');
        (['current', 'prev', 'next'] as const).forEach((key) => {
            const el = els[key];
            if (!el) {
                return;
            }
            const style = frame[key];
            el.style.transform = style.transform;
            el.style.opacity = String(style.opacity);
            if (style.shade !== undefined) {
                el.style.setProperty('--lg-shade', String(style.shade));
            }
            if (style.inner !== undefined && !(zoomed && key === 'current')) {
                const wrap = el.querySelector<HTMLElement>('.lg-img-wrap');
                if (wrap) {
                    wrap.style.transform = style.inner;
                }
            }
        });
    };

    /**
     * The trio's photo wraps, for a mode whose frames move them
     * (lg-parallax): they ride the compositor with the slides and are
     * cleared with them at rest. Empty for every other mode.
     */
    const innerWraps = (
        els: NonNullable<DragSession['els']>,
    ): HTMLElement[] => {
        if (!hasInnerFrame(getDragMode(settingsRef.current.mode))) {
            return [];
        }
        return (['current', 'prev', 'next'] as const)
            .map((key) => els[key]?.querySelector<HTMLElement>('.lg-img-wrap'))
            .filter((wrap): wrap is HTMLElement => !!wrap);
    };

    // Snap the dragged slides back to rest on a spring seeded with the
    // release velocity; lg-dragging stays on (transitions down) until it
    // settles, then the visuals are restored to the rendered state.
    const springHorizontalBack = (
        session: DragSession,
        deltaX: number,
        velocityX: number,
    ) => {
        const els = session.els;
        const width =
            els?.current?.offsetWidth || outerRef.current?.offsetWidth || 0;
        if (!els || !width || Math.abs(deltaX) < 1) {
            restoreDragVisuals(session);
            return;
        }
        stopReleaseSpring();
        const base = stateRef.current.currentIndex;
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
        releaseSpringRef.current = release;
        springCancelRef.current = runSprings(
            [
                {
                    ...getReleaseSpring(
                        settingsRef.current.motion,
                        settingsRef.current.speed,
                    ),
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
                        stateRef.current.currentIndex,
                        slideOffset(x!, width),
                    ).travel,
                );
            },
            () => {
                springCancelRef.current = null;
                releaseSpringRef.current = null;
                restoreDragVisuals(session);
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
                    const base = stateRef.current.currentIndex;
                    const { to, travel } = dragCaptionTravel(
                        base,
                        slideOffset(x!, width),
                    );
                    syncCaption(base, to, travel, 'flight');
                },
            },
        );
    };

    // Navigate at release (fromTouch semantics: events, counter and classes
    // flip immediately) while a spring carries the drag geometry to the x
    // where the arriving slide sits at exactly 0. The class flip is purely
    // declarative, so the inline transforms keep ruling the visuals until
    // the spring settles and hands everything back.
    const springHorizontalNavigate = (
        session: DragSession,
        verdict: 'next' | 'prev',
        target: number,
        deltaX: number,
        velocityX: number,
    ) => {
        const els = session.els;
        const width =
            els?.current?.offsetWidth || outerRef.current?.offsetWidth || 0;
        stopReleaseSpring();
        // The commit re-render may rewrite the outer className (dropping the
        // classList-added lg-dragging), so the driven slides opt out of
        // transitions inline for the flight.
        if (els && width) {
            [els.current, els.prev, els.next].forEach((el) => {
                if (el) {
                    el.style.transitionProperty = 'none';
                }
            });
        }
        const from = stateRef.current.currentIndex;
        commitTouchNavigation(target, verdict);
        if (!els || !width) {
            restoreDragVisuals(session);
            settleTouchNavigation();
            return;
        }
        // The x where the arriving slide lands centred in the mode's drag
        // geometry (one width, plus the gutter for lg-slide).
        const springTarget =
            (verdict === 'next' ? -1 : 1) *
            (getDirection() === 'rtl' ? -1 : 1) *
            getDragCommitDistance(settingsRef.current.mode, width);
        navSpringActiveRef.current = true;
        const release = {
            base: from,
            to: target,
            direction: verdict as SlideDirection,
            els,
            width,
            lastX: deltaX,
        };
        releaseSpringRef.current = release;
        springCancelRef.current = runSprings(
            [
                {
                    ...getReleaseSpring(
                        settingsRef.current.motion,
                        settingsRef.current.speed,
                    ),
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
                springCancelRef.current = null;
                releaseSpringRef.current = null;
                navSpringActiveRef.current = false;
                restoreDragVisuals(session);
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
    };

    /**
     * The end bump: a navigation asked for past the first or last slide
     * (no loop) kicks the current slide with a velocity impulse on the
     * bounce spring and hands it back at rest. Transform only, on the
     * current slide alone; a pointer down interrupts it like any spring.
     */
    const bumpEdge = (side: 'next' | 'prev') => {
        const outer = outerRef.current;
        const current = outer?.querySelector<HTMLElement>(
            '.lg-item.lg-current',
        );
        if (!outer || !current || sessionRef.current) {
            return;
        }
        stopReleaseSpring();
        outer.classList.add('lg-dragging');
        current.style.transitionProperty = 'none';
        springCancelRef.current = runSprings(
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
                springCancelRef.current = null;
                current.style.transform = '';
                // Flush the snap before transitions come back.
                void outer.offsetHeight;
                current.style.transitionProperty = '';
                outer.classList.remove('lg-dragging');
            },
            { elements: [current] },
        );
    };
    internalRef.current.gestureSeam.bumpEdge = bumpEdge;

    /**
     * The swipe-to-close flight: x, y and scale on the exit springs,
     * seeded with the release velocity and aimed at the thumbnail's
     * pose; the backdrop reads the flight's progress, and with no
     * thumbnail the slide keeps going along the throw and fades.
     */
    /**
     * Run a flight's springs on the current slide: the first frame lands
     * at once, the runner starts on the next animation frame, once the
     * slide has rendered the shadow the frames write (the slide owns its
     * markup; the hook writes styles). Returns a cancel reporting the
     * elapsed time on the spring's clock (0 before the first frame).
     */
    const runFlight = (
        findCurrent: () => HTMLElement | null,
        tracks: FlightTrack[],
        render: (
            current: HTMLElement,
            values: number[],
            shadow: HTMLElement | null,
        ) => void,
        onDone: () => void,
    ): (() => number) => {
        const outer = outerRef.current;
        const backdrop =
            outer?.parentElement?.querySelector<HTMLElement>('.lg-backdrop') ??
            null;
        // A plugin's stage boxes (the origin crop's `.lg-origin-crop`, in
        // document order) ride the tracks after the slide's four: they
        // crop with no transition of their own while the flight writes
        // their translation, and are inert again at its end.
        const boxCount = Math.max(0, (tracks.length - 4) / 2);
        const findBoxes = () =>
            boxCount && outer
                ? Array.from(
                      outer.querySelectorAll<HTMLElement>('.lg-origin-crop'),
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
        // The slide may still be a render away (a feature's wrapped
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
    };

    /**
     * The opening flight: x and y on the flight family (y a little
     * slower, so the path bends), the scale critically damped, from the
     * thumbnail's pose to rest. The backdrop reads the flight's progress
     * (one clock), the shadow peaks mid-flight. At rest the inline writes
     * clear and the outlet lands the slide.
     */
    const flyOpen = (tracks: FlightTrack[], onDone: () => void) => {
        const outer = outerRef.current;
        const findCurrent = () =>
            outer?.querySelector<HTMLElement>('.lg-item.lg-current') ?? null;
        const backdrop =
            outer?.parentElement?.querySelector<HTMLElement>('.lg-backdrop') ??
            null;
        if (!outer) {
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
        flightCancelRef.current?.();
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
                flightCancelRef.current = null;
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
        flightCancelRef.current = cancel;
        return cancel;
    };
    internalRef.current.gestureSeam.flyOpen = flyOpen;

    /** The current slide's photo and its wrap, when the slide shows an image. */
    const refitTarget = () => {
        const slide = outerRef.current?.querySelector<HTMLElement>(
            '.lg-item.lg-current',
        );
        const wrap = slide?.querySelector<HTMLElement>('.lg-img-wrap');
        const img = slide?.querySelector<HTMLElement>('.lg-object');
        return slide && wrap && img instanceof HTMLImageElement
            ? { slide, wrap, img }
            : null;
    };
    const measureRect = (el: HTMLElement): RefitRect => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return { left, top, width, height };
    };
    /**
     * Whether the zoom plugin holds the photo off its fit: zoomed, or on
     * the way back to fit with the outer's class already gone. Its
     * wrappers' inline transforms are its signature.
     */
    const isZoomed = (slide: HTMLElement) => {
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
    };
    /** Whether a plugin has the photo rotated or flipped (it owns the refit then). */
    const isRotated = (slide: HTMLElement) => {
        const transform =
            slide.querySelector<HTMLElement>('.lg-img-rotate')?.style
                .transform ?? '';
        return (
            /rotate\((?!0deg\))/.test(transform) || /scale3d\(-/.test(transform)
        );
    };
    /** Stop a refit and give the wrap back to the stylesheet. */
    const endRefit = () => {
        const refit = refitRef.current;
        const cancel = refit.cancel;
        refit.cancel = undefined;
        refit.tracks = undefined;
        cancel?.();
        if (refit.wrap) {
            refit.wrap.style.transform = '';
            refit.wrap.style.transitionProperty = '';
            refit.wrap = undefined;
        }
    };
    /**
     * Remember where the current photo rests, at a commit point. A
     * running refit is left alone: its own landing records.
     */
    const recordRest = () => {
        if (refitRef.current.cancel) {
            return;
        }
        const target = refitTarget();
        refitRef.current.rest = target ? measureRect(target.img) : undefined;
    };
    /**
     * The photo has a new fit: spring it there from where it was (a
     * FLIP on `glide`, on the image wrap) instead of jumping. A refit
     * interrupted by another relayout retargets from where the photo
     * is, velocity kept. Instant (the CSS layout alone) when the outlet
     * says so (an open flight, a slide transition), during a drag, a
     * navigation flight or a pinch, when the zoom plugin is zoomed,
     * when a plugin has the photo rotated, and with motion reduced; the
     * rest is recorded in every case.
     */
    const refit = (instant: boolean) => {
        const target = refitTarget();
        const refit = refitRef.current;
        if (!target) {
            endRefit();
            refit.rest = undefined;
            return;
        }
        const { slide, wrap, img } = target;
        const previous = refit.rest;
        const cancel = refit.cancel;
        refit.cancel = undefined;
        const running =
            cancel && refit.tracks && previous
                ? { elapsed: cancel(), tracks: refit.tracks, rest: previous }
                : undefined;
        endRefit();
        const next = measureRect(img);
        refit.rest = next;
        const seam = internalRef.current.gestureSeam;
        if (
            instant ||
            settingsRef.current.motion === 'reduced' ||
            flightCancelRef.current ||
            sessionRef.current ||
            navSpringActiveRef.current ||
            seam.flying ||
            seam.lockOwner !== null ||
            outerRef.current?.classList.contains('lg-zoomed') ||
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
        refit.tracks = tracks;
        refit.wrap = wrap;
        wrap.style.transitionProperty = 'none';
        const render = ([x, y, scale]: number[]) => {
            wrap.style.transform = `translate3d(${x}px, ${y}px, 0) scale3d(${scale}, ${scale}, 1)`;
        };
        // The first frame goes out with the relayout: the photo never
        // shows its new fit before it starts moving there.
        render(tracks.map((track) => track.from));
        refit.cancel = runSprings(
            tracks,
            render,
            () => {
                endRefit();
                refit.rest = measureRect(img);
            },
            { elements: [wrap] },
        );
    };
    internalRef.current.gestureSeam.recordRest = recordRest;
    internalRef.current.gestureSeam.refit = refit;
    internalRef.current.gestureSeam.endRefit = endRefit;

    const flyClose = (
        fling: CloseFling,
        target: OriginPose | null,
        onDone: () => void,
        boxes: FlightBoxState[] = [],
    ) => {
        const outer = outerRef.current;
        const current = outer?.querySelector<HTMLElement>(
            '.lg-item.lg-current',
        );
        const backdrop =
            outer?.parentElement?.querySelector<HTMLElement>('.lg-backdrop') ??
            null;
        if (!outer || !current) {
            onDone();
            return;
        }
        stopReleaseSpring();
        outer.classList.add('lg-dragging');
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
        flightCancelRef.current?.();
        flightCancelRef.current = runFlight(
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
                flightCancelRef.current = null;
                // The flight is over: return the inline writes before the
                // close finishes, so a persistent shell reopens clean.
                current.style.transform = '';
                current.style.opacity = '';
                current.style.transitionProperty = '';
                if (backdrop) {
                    backdrop.style.opacity = '';
                    backdrop.style.transitionDuration = '';
                }
                outer.classList.remove('lg-dragging');
                onDone();
            },
        );
    };
    internalRef.current.gestureSeam.flyClose = flyClose;

    /** One frame of the trio at `offset` slide units (see `getSlideFrame`). */
    const applySlideFrame = (
        els: NonNullable<DragSession['els']>,
        offset: number,
        width: number,
    ) => {
        const frame = getSlideFrame(
            getDragMode(settingsRef.current.mode),
            offset,
            width,
            getDirection(),
            settingsRef.current.motion,
        );
        writeFrame(els, frame);
    };

    // Navigation as one number: a press flies the slides on the position
    // engine, a drag the gallery performs itself. The index commits at
    // the midpoint through the touch commit path, the classes land under
    // the inline transforms, and the transition ends when the engine
    // rests.
    const positionRef = useRef<Position | null>(null);
    const engine = (index: number): Position => {
        if (!positionRef.current) {
            positionRef.current = createPosition({
                index,
                speed: settingsRef.current.speed,
                motion: settingsRef.current.motion,
            });
        }
        return positionRef.current;
    };
    const flightRef = useRef<{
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
    } | null>(null);
    const navFlightCancelRef = useRef<(() => void) | null>(null);

    const settleFlight = () => {
        const flight = flightRef.current;
        if (flight && positionRef.current) {
            // A swipe's commit ran ahead of the midpoint rule and the
            // caught flight came back: the landing is the commit.
            const virtual = Math.round(positionRef.current.state.position);
            commitFlightIndex(virtual);
        }
        flightRef.current = null;
        navFlightCancelRef.current = null;
        internalRef.current.gestureSeam.flying = false;
        if (!flight) {
            return;
        }
        const outer = outerRef.current;
        clearInnerFrames();
        outer?.querySelectorAll<HTMLElement>('.lg-item').forEach((el) => {
            el.style.transform = '';
            el.style.opacity = '';
            el.style.removeProperty('--lg-shade');
        });
        clearCaptionFrame();
        void outer?.offsetHeight;
        outer?.querySelectorAll<HTMLElement>('.lg-item').forEach((el) => {
            el.style.transitionProperty = '';
        });
        outer?.classList.remove('lg-dragging');
        settleTouchNavigation();
    };

    const flyToSlide = (target: number, direction: SlideDirection) => {
        if (sessionRef.current || flightRef.current) {
            return;
        }
        const from = stateRef.current.currentIndex;
        if (target === from) {
            return;
        }
        startFlight(from, target, direction);
    };

    /**
     * A flight from `from` to `target`: the target positioned on its
     * side, the engine flown (from rest on the navigation spring, or,
     * seeded by a finger's release, from its offset with its velocity)
     * and the frame writer run.
     */
    const startFlight = (
        from: number,
        target: number,
        direction: SlideDirection,
        seed?: { offset: number; velocity: number },
    ) => {
        endRefit();
        const outer = outerRef.current;
        if (!outer) {
            return;
        }
        stopReleaseSpring();
        prepareFlight(target, direction);
        const toward = direction === 'next' ? 1 : -1;
        const position = engine(from);
        position.jump(from);
        if (seed) {
            position.grab();
            position.move(from + seed.offset);
            position.release(from + toward, seed.velocity);
        } else {
            position.navigate(from + toward);
        }
        flightRef.current = {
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
        internalRef.current.gestureSeam.flying = true;
        outer.classList.add('lg-dragging');
        navFlightCancelRef.current = startFlightRunner();
    };

    /** The flight's trio, queried once the positioning render has landed. */
    const ensureFlightEls = () => {
        const flight = flightRef.current;
        const outer = outerRef.current;
        if (!flight || !outer) {
            return null;
        }
        if (!flight.els) {
            const session = { els: null } as unknown as DragSession;
            flight.els = queryEls(session);
            flight.width =
                flight.els.current?.offsetWidth || outer.offsetWidth || 0;
            [flight.els.current, flight.els.prev, flight.els.next].forEach(
                (el) => {
                    if (el) {
                        el.style.transitionProperty = 'none';
                    }
                },
            );
        }
        return flight.els;
    };

    /** One frame of the flight's trio and caption: styles only. */
    const renderFlight = (position: number) => {
        const flight = flightRef.current;
        const els = ensureFlightEls();
        if (!flight || !els) {
            return;
        }
        applySlideFrame(els, position - flight.base, flight.width);
        applyCaptionStyle(position - flight.base);
    };

    /** What a flight step changes besides styles: the caption, the index. */
    const onFlightStep = (step: PositionStep) => {
        const flight = flightRef.current;
        if (!flight) {
            return;
        }
        syncCaption(
            flight.from,
            flight.to,
            step.state.position - flight.base,
            'flight',
        );
        if (step.committed !== null) {
            commitFlightIndex(step.committed);
        }
    };

    /**
     * Run the flight from the engine's state: the pure frame goes to the
     * compositor (see the spring runner), the engine's steps carry the
     * midpoint commit and the caption swap. A press starts on the next
     * frame, once the positioning render has landed; a caught release
     * starts at once.
     */
    const startFlightRunner = (): (() => void) => {
        const start = () => {
            const flight = flightRef.current;
            const position = positionRef.current;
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
        if (flightRef.current?.els) {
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
    };

    /** The engine crossed a midpoint: the real slide it means commits. */
    const commitFlightIndex = (virtual: number) => {
        const flight = flightRef.current;
        if (!flight) {
            return;
        }
        const real = virtual === flight.base ? flight.from : flight.to;
        if (
            real === flight.committed ||
            real === stateRef.current.currentIndex
        ) {
            return;
        }
        if (flight.committed !== null) {
            // Sent back after a commit: the store must be free to commit
            // again.
            actionsRef.current.dispatch({ type: 'TRANSITION_END' });
        }
        flight.committed = real;
        commitTouchNavigation(real, flight.direction, true);
    };

    /**
     * The finger lands on a flight: the spring stops where it is, the
     * trio keeps its frame and its classes, and the drag goes on from
     * the fractional position. Nothing jumps, nothing is handed back.
     */
    const catchFlight = () => {
        const flight = flightRef.current;
        const position = positionRef.current;
        if (!flight || !position) {
            return;
        }
        navFlightCancelRef.current?.();
        navFlightCancelRef.current = null;
        flight.heading = position.state.target === flight.base ? 'from' : 'to';
        position.grab();
        flight.held = true;
        flight.heldAt = position.state.position;
    };

    /**
     * The pointer lands on the spring that follows a swipe (the slides
     * still settling after its release, or snapping back): the spring
     * stops where it is and becomes a held flight, so the drag goes on
     * from the fractional position with the flight's own rules. The
     * swipe's commit stands until the flight lands elsewhere.
     */
    const catchReleaseSpring = () => {
        const spring = releaseSpringRef.current;
        if (!spring) {
            return;
        }
        // The runner's cancel leaves the slides on their current frame
        // and reports it through the frame writer (`lastX`).
        springCancelRef.current?.();
        springCancelRef.current = null;
        releaseSpringRef.current = null;
        // A navigation spring heads for the far slide, a snap-back for
        // the slide it left.
        const heading = navSpringActiveRef.current ? 'to' : 'from';
        if (navSpringActiveRef.current) {
            navSpringActiveRef.current = false;
            settleTouchNavigation();
        }
        const position = engine(spring.base);
        position.jump(spring.base);
        position.grab();
        position.move(spring.base + slideOffset(spring.lastX, spring.width));
        flightRef.current = {
            base: spring.base,
            from: spring.base,
            to: spring.to,
            direction: spring.direction,
            els: spring.els,
            width: spring.width,
            committed:
                stateRef.current.currentIndex === spring.to ? spring.to : null,
            held: true,
            heldAt: position.state.position,
            heading,
        };
        internalRef.current.gestureSeam.flying = true;
        outerRef.current?.classList.add('lg-dragging');
    };

    /**
     * A held flight follows the finger from where it was caught. Only
     * the pair is on screen, so past either of them the drag meets the
     * wall. The index commits by the midpoint rule as it would in
     * flight: a drag back across it after a commit navigates back.
     */
    const moveCaughtFlight = (deltaX: number) => {
        const flight = flightRef.current;
        const position = positionRef.current;
        if (!flight || !position) {
            return;
        }
        if (!flight.els) {
            renderFlight(flight.heldAt);
        }
        const toward = flight.direction === 'next' ? 1 : -1;
        const lo = Math.min(flight.base, flight.base + toward);
        const hi = Math.max(flight.base, flight.base + toward);
        let next = flight.heldAt + slideOffset(deltaX, flight.width);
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
        syncCaption(flight.from, flight.to, next - flight.base, 'drag');
    };

    /**
     * The finger lets go of a held flight: momentum decides between the
     * pair as a swipe does (a throw that would carry the position past
     * the midpoint lands on the far slide), and the release spring flies
     * it there. Caught with the far slide already on screen, a swipe of
     * the finger's own in the flight's direction goes on to the slide
     * beyond (see getCaughtReleaseVerdict and flyOnward).
     */
    const releaseCaughtFlight = (velocityX: number, deltaX: number) => {
        const flight = flightRef.current;
        const position = positionRef.current;
        if (!flight || !position) {
            return;
        }
        const settings = settingsRef.current;
        const toward = flight.direction === 'next' ? 1 : -1;
        const velocity = slideOffset(velocityX, flight.width);
        const travel = (position.state.position - flight.base) * toward;
        const verdict = getCaughtReleaseVerdict({
            heading: flight.heading,
            projectedTravel: travel + project(velocity) * toward,
            swipe: getSwipeReleaseVerdict({
                deltaX,
                velocityX,
                threshold: settings.swipeThreshold,
                flickVelocity: settings.flickVelocity,
                viewportWidth: outerRef.current?.offsetWidth,
                direction: getDirection(),
            }),
            direction: flight.direction,
        });
        flight.held = false;
        if (verdict === 'beyond' && flyOnward(velocity, 'to')) {
            return;
        }
        if (verdict === 'behind' && flyOnward(velocity, 'from')) {
            return;
        }
        position.release(
            verdict === 'back' || verdict === 'behind'
                ? flight.base
                : flight.base + toward,
            velocity,
        );
        navFlightCancelRef.current = startFlightRunner();
    };

    /**
     * The finger swiped on past one end of a held flight's pair: the
     * flight lands on that slide, now, and a new one leaves at once for
     * the slide past it, from the finger's offset with its velocity, so a
     * second swipe during the first's spring reaches the next slide
     * instead of the wall at the end of the pair, and a swipe back during
     * a flight sent back goes behind the slide it left. False at the
     * gallery's end, where the flight lands as usual.
     */
    const flyOnward = (velocity: number, end: 'to' | 'from'): boolean => {
        const flight = flightRef.current;
        const position = positionRef.current;
        const state = stateRef.current;
        if (!flight || !position) {
            return false;
        }
        const toward = flight.direction === 'next' ? 1 : -1;
        const direction =
            end === 'to'
                ? flight.direction
                : flight.direction === 'next'
                ? 'prev'
                : 'next';
        const landed = end === 'to' ? flight.to : flight.from;
        const target = resolveSwipeTarget(
            direction,
            landed,
            state.slidesCount,
            state.loop,
        );
        if (target === null) {
            return false;
        }
        const virtual = end === 'to' ? flight.base + toward : flight.base;
        const offset = position.state.position - virtual;
        const { els, width } = flight;
        position.jump(virtual);
        settleFlight();
        // The swipe's own transition may still be on its timer: the store
        // must be free for the new flight's commit.
        actionsRef.current.dispatch({ type: 'TRANSITION_END' });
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
    };

    const retargetFlight = (target: number) => {
        const flight = flightRef.current;
        if (!flight || !positionRef.current) {
            return;
        }
        if (target === flight.from) {
            positionRef.current.navigate(flight.base);
        } else if (target === flight.to) {
            positionRef.current.navigate(
                flight.base + (flight.direction === 'next' ? 1 : -1),
            );
        }
    };
    internalRef.current.gestureSeam.flyToSlide = flyToSlide;
    internalRef.current.gestureSeam.retargetFlight = retargetFlight;
    useEffect(
        () => () => {
            navFlightCancelRef.current?.();
            navFlightCancelRef.current = null;
        },
        [],
    );

    // Same for a non-closing vertical drag: slide transform and backdrop
    // opacity spring home together.
    const springVerticalBack = (
        session: DragSession,
        deltaY: number,
        velocityY: number,
    ) => {
        const els = session.els;
        if (!els?.current || Math.abs(deltaY) < 1) {
            restoreDragVisuals(session);
            return;
        }
        stopReleaseSpring();
        springCancelRef.current = runSprings(
            [
                {
                    ...getReleaseSpring(
                        settingsRef.current.motion,
                        settingsRef.current.speed,
                    ),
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
                springCancelRef.current = null;
                restoreDragVisuals(session);
            },
            { elements: [els.current, els.backdrop] },
        );
    };

    const endSession = (session: DragSession) => {
        detachRef.current?.();
        detachRef.current = null;
        sessionRef.current = null;
        // The ledger is session-scoped: once the window listeners detach
        // nothing can remove records, so clear them here (a suspended
        // second pointer would otherwise be stranded).
        internalRef.current.gestureSeam.pointers = [];
        const outer = outerRef.current;
        if (session.isMouse && settingsRef.current.enableDrag) {
            outer?.classList.remove('lg-grabbing');
            outer?.classList.add('lg-grab');
        }
    };

    const onWindowPointerMove = (event: PointerEvent) => {
        const seam = internalRef.current.gestureSeam;
        // Update only pointers that registered at pointerdown — hovering
        // mouse moves have no down/up lifecycle and would be stranded.
        if (seam.pointers.some((r) => r.id === event.pointerId)) {
            seam.pointers = upsertPointer(
                seam.pointers,
                seamRecord(seam.pointers, event),
            );
        }
        const session = sessionRef.current;
        if (
            !session ||
            event.pointerId !== session.pointerId ||
            session.suspended ||
            seam.lockOwner !== null
        ) {
            return;
        }
        session.lastX = event.clientX;
        session.lastY = event.clientY;
        session.samples = pushVelocitySample(session.samples, {
            x: event.clientX,
            y: event.clientY,
            t: performance.now(),
        });
        const deltaX = event.clientX - session.startX;
        const deltaY = event.clientY - session.startY;
        session.axis = session.caught
            ? 'horizontal'
            : getSwipeAxis(deltaX, deltaY, session.axis);
        if (!session.axis) {
            return;
        }
        session.moved = true;
        if (session.caught) {
            // A caught flight is a horizontal drag by nature.
            session.axis = 'horizontal';
            moveCaughtFlight(deltaX);
            return;
        }
        const outer = outerRef.current;
        const els = session.els ?? queryEls(session);

        if (session.axis === 'horizontal') {
            outer?.classList.add('lg-dragging');
            // A refit in flight writes the photo wrap too: the drag's
            // frames own it from here (the rest is recorded again at
            // the next commit point).
            if (hasInnerFrame(getDragMode(settingsRef.current.mode))) {
                endRefit();
            }
            const width = els.current?.offsetWidth || outer?.offsetWidth || 0;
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
                stateRef.current.currentIndex,
                slideOffset(rendered, width),
            );
        } else if (settingsRef.current.swipeToClose) {
            outer?.parentElement?.classList.add('lg-dragging-vertical');
            // The photo is held, not on a rail: it follows the finger on
            // both axes, shrinking with the distance.
            const effects = getCloseDragEffects(
                deltaX,
                deltaY,
                window.innerWidth,
                window.innerHeight,
            );
            session.closePose = {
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
            if (effects.hideUi !== session.hidUi) {
                session.hidUi = effects.hideUi;
                outer?.classList.toggle('lg-hide-items', effects.hideUi);
                outer?.classList.toggle('lg-components-open', !effects.hideUi);
            }
        }

        if (session.isMouse) {
            internalRef.current.emit('onDragMove');
        }
    };

    const onWindowPointerUp = (event: PointerEvent) => {
        const seam = internalRef.current.gestureSeam;
        seam.pointers = removePointer(seam.pointers, event.pointerId);
        const session = sessionRef.current;
        if (!session || event.pointerId !== session.pointerId) {
            return;
        }
        endSession(session);
        if (session.isMouse && session.moved) {
            internalRef.current.emit('onDragEnd');
        }
        if (session.caught) {
            releaseCaughtFlight(
                session.moved
                    ? getWindowedVelocity(session.samples, performance.now()).x
                    : 0,
                session.lastX - session.startX,
            );
            return;
        }
        const currentState = stateRef.current;
        const currentSettings = settingsRef.current;

        if (session.suspended || !session.moved || !session.axis) {
            restoreDragVisuals(session);
            return;
        }

        const deltaX = session.lastX - session.startX;
        const deltaY = session.lastY - session.startY;
        const releaseVelocity = getWindowedVelocity(
            session.samples,
            performance.now(),
        );

        if (session.axis === 'horizontal') {
            const verdict = getSwipeReleaseVerdict({
                deltaX,
                velocityX: releaseVelocity.x,
                viewportWidth:
                    outerRef.current?.offsetWidth || window.innerWidth,
                threshold: currentSettings.swipeThreshold,
                flickVelocity: currentSettings.flickVelocity,
                direction: getDirection(),
            });
            const target = resolveSwipeTarget(
                verdict,
                currentState.currentIndex,
                currentState.slidesCount,
                currentState.loop,
            );
            // Springs start from the RENDERED delta — rubber-banded at
            // the gallery ends, identical to raw elsewhere.
            const renderedDeltaX = getEdgeFrictionedDelta(
                deltaX,
                !!session.els?.prev,
                !!session.els?.next,
                getDirection(),
                session.els?.current?.offsetWidth ?? 0,
            );
            if (target !== null) {
                springHorizontalNavigate(
                    session,
                    verdict === 'next' ? 'next' : 'prev',
                    target,
                    renderedDeltaX,
                    releaseVelocity.x,
                );
            } else {
                springHorizontalBack(
                    session,
                    renderedDeltaX,
                    releaseVelocity.x,
                );
            }
            return;
        }

        if (
            shouldCloseOnVerticalDrag(
                deltaY,
                releaseVelocity.y,
                window.innerHeight,
                {
                    closable: currentSettings.closable,
                    swipeToClose: currentSettings.swipeToClose,
                },
            )
        ) {
            // The release velocity flies the photo home: the close that
            // follows reads the pose and velocity from the seam. The drag
            // visuals stay in place for the flight to continue from.
            internalRef.current.gestureSeam.closeFling = {
                pose: session.closePose ?? { x: deltaX, y: deltaY, scale: 1 },
                velocity: releaseVelocity,
            };
            outerRef.current?.parentElement?.classList.remove(
                'lg-dragging-vertical',
            );
            actionsRef.current.closeGallery();
        } else if (currentSettings.swipeToClose) {
            // Only spring back what actually moved: with swipeToClose off
            // (a non-closable gallery, inline being the common case) the
            // drag applied nothing, so springing here would jump the
            // slide to the drag offset and animate it back.
            springVerticalBack(session, deltaY, releaseVelocity.y);
        }
    };

    const onWindowPointerCancel = (event: PointerEvent) => {
        const seam = internalRef.current.gestureSeam;
        seam.pointers = removePointer(seam.pointers, event.pointerId);
        const session = sessionRef.current;
        if (!session || event.pointerId !== session.pointerId) {
            return;
        }
        endSession(session);
        if (session.caught) {
            releaseCaughtFlight(0, 0);
            return;
        }
        restoreDragVisuals(session);
    };

    const onPointerDown = (event: ReactPointerEvent) => {
        if (!active) {
            return;
        }
        const seam = internalRef.current.gestureSeam;
        const registerPointer = () => {
            seam.pointers = upsertPointer(seam.pointers, {
                id: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                x: event.clientX,
                y: event.clientY,
            });
        };

        const session = sessionRef.current;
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
        const currentState = stateRef.current;
        const currentSettings = settingsRef.current;
        // Transitioning means "in flight, catchable" once the engine
        // flies; the class path's transition still refuses the finger.
        if (
            currentState.transitioning &&
            !flightRef.current &&
            !releaseSpringRef.current
        ) {
            return;
        }
        const isMouse = event.pointerType === 'mouse';
        if (
            isMouse ? !currentSettings.enableDrag : !currentSettings.enableSwipe
        ) {
            return;
        }
        const target = event.target as Element | null;
        // Any slide, not only the current one; and while a flight or a
        // release spring runs, anywhere on the stage: the gutter between
        // two moving slides passes under the finger for a few frames, and
        // a touch there means the slides as much as one on a photo.
        if (
            !target?.closest?.('.lg-item') &&
            !flightRef.current &&
            !releaseSpringRef.current
        ) {
            return;
        }

        if (isMouse) {
            // Stop text selection / native image drag (2.x mousedown).
            event.preventDefault();
            const outer = outerRef.current;
            outer?.classList.remove('lg-grab');
            outer?.classList.add('lg-grabbing');
            internalRef.current.emit('onDragStart');
        }

        // A navigation in flight is caught where it is; otherwise the new
        // session claims the visuals from a settling spring — only here: a
        // blocked tap (transitioning, chrome) must not freeze an in-flight
        // spring mid-glide.
        const caught = !!flightRef.current || !!releaseSpringRef.current;
        if (flightRef.current) {
            catchFlight();
        } else if (releaseSpringRef.current) {
            catchReleaseSpring();
        } else {
            stopReleaseSpring();
        }
        // Register only once a session actually starts — early-return paths
        // must not leave stale records behind (nothing would remove them).
        registerPointer();
        if (!caught) {
            prepareDrag();
        }

        endRefit();
        sessionRef.current = {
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

        // Window-level listeners so drags that leave the gallery (or even the
        // viewport, for mouse) keep tracking — 2.x used window mousemove/up.
        // Passive is fine: scrolling is prevented by touch-action on
        // `.lg-inner`, not by preventDefault here.
        window.addEventListener('pointermove', onWindowPointerMove, {
            passive: true,
        });
        window.addEventListener('pointerup', onWindowPointerUp);
        window.addEventListener('pointercancel', onWindowPointerCancel);
        detachRef.current = () => {
            window.removeEventListener('pointermove', onWindowPointerMove);
            window.removeEventListener('pointerup', onWindowPointerUp);
            window.removeEventListener('pointercancel', onWindowPointerCancel);
        };
    };

    // Unmount (or close) mid-drag must leave nothing behind.
    useEffect(() => {
        if (active) {
            return;
        }
        stopReleaseSpring();
        endRefit();
        refitRef.current.rest = undefined;
        const session = sessionRef.current;
        if (session) {
            endSession(session);
            restoreDragVisuals(session);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active]);
    useEffect(
        () => () => {
            springCancelRef.current?.();
            springCancelRef.current = null;
            navSpringActiveRef.current = false;
            detachRef.current?.();
            detachRef.current = null;
            sessionRef.current = null;
        },
        [],
    );

    return { onPointerDown };
}

function seamRecord(
    pointers: ReadonlyArray<{ id: number; startX: number; startY: number }>,
    event: PointerEvent,
) {
    const existing = pointers.find((p) => p.id === event.pointerId);
    return {
        id: event.pointerId,
        startX: existing?.startX ?? event.clientX,
        startY: existing?.startY ?? event.clientY,
        x: event.clientX,
        y: event.clientY,
    };
}
