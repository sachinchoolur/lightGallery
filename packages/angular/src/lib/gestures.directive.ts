import {
    Directive,
    effect,
    ElementRef,
    inject,
    input,
    OnDestroy,
    untracked,
} from '@angular/core';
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
    getEdgeFrictionedDelta,
    getSwipeAxis,
    getCaughtReleaseVerdict,
    getSwipeReleaseVerdict,
    getWindowedVelocity,
    pushVelocitySample,
    getVerticalDragEffects,
    removePointer,
    getRefitPose,
    getRefitTracks,
    isRefitNeeded,
    resolveSwipeTarget,
    retargetRefit,
    shouldCloseOnVerticalDrag,
    upsertPointer,
    type PointerRecord,
    type RefitRect,
    type RefitTracks,
    type SwipeAxis,
    type VelocitySample,
    type SlideDirection,
} from '@lightgallery/headless';

import { runPositionFlight, runSprings } from './spring-runner';

import { LgGalleryRuntime, type CloseFling } from './runtime';
import { LightGalleryStore } from './store';

/**
 * Swipe/drag gestures (2.x `enableSwipe`/`enableDrag` via pointer events) —
 * the Angular twin of the React track's `useGalleryGestures`.
 *
 * PERFORMANCE CONTRACT (load-bearing — deliberately "un-Angular" and
 * load-bearing): while a pointer moves, transforms are written
 * DIRECTLY to the slide elements and the backdrop. No signal is written and
 * no change detection runs per move — Angular renders exactly twice per
 * gesture (position classes at drag start, navigation commit at release).
 * Everything here is plain fields + native listeners on purpose:
 * - `pointerdown` is a native listener (a template `(pointerdown)` binding
 *   would notify the zoneless scheduler on every press);
 * - move/up/cancel listeners are window-level so drags that leave the
 *   gallery (or the viewport, for mouse) keep tracking — 2.x parity;
 * - signal reads inside the handlers are untracked plain reads.
 * The pure math lives in `@lightgallery/headless`; this directive only wires
 * pointer events to it and dispatches its verdicts. Angular's `[class]` /
 * `[style.*]` bindings reconcile against their own previous values, so the
 * classes and inline styles written here survive unrelated CD passes and are
 * handed back explicitly in `restoreDragVisuals`.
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
    /** A second pointer arrived — reserved for the zoom feature's pinch. */
    suspended: boolean;
    /** The close drag's live pose, for the fling at release. */
    closePose?: { x: number; y: number; scale: number };
    els: {
        current: HTMLElement | null;
        prev: HTMLElement | null;
        next: HTMLElement | null;
        backdrop: HTMLElement | null;
    } | null;
    /** UI-chrome classes we toggled mid-drag and must hand back to Angular. */
    hidUi: boolean;
    /** The finger caught a flight: the engine, not the delta, owns the frame. */
    caught: boolean;
}

@Directive({
    selector: '[lgGestures]',
})
export class LgGesturesDirective implements OnDestroy {
    /** Gestures act only while the gallery is open (not closing). */
    readonly lgGestures = input.required<boolean>();

    private readonly host = inject(ElementRef).nativeElement as HTMLElement;
    private readonly store = inject(LightGalleryStore);
    private readonly runtime = inject(LgGalleryRuntime);

    private session: DragSession | null = null;
    private detachWindow: (() => void) | null = null;
    private springCancel: (() => void) | null = null;
    private navSpringActive = false;
    // The close flight's own handle: closing deactivates the gestures,
    // which cancels a release spring, and the flight must outlive that.
    private flightCancel: (() => number) | null = null;
    // The current photo's box at rest and the refit springing it to a
    // new fit (see `refit` below).
    private readonly refitState: {
        rest?: RefitRect;
        cancel?: () => number;
        tracks?: RefitTracks;
        wrap?: HTMLElement;
    } = {};

    // Navigation as one number: a press flies the slides on the position
    // engine, a drag the gallery performs itself. The index commits at
    // the midpoint through the touch commit path, the classes land under
    // the inline transforms, and the transition ends when the engine
    // rests.
    private position: Position | null = null;
    private flight: {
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
    private navFlightCancel: (() => void) | null = null;

    constructor() {
        // The overlay view only ever attaches in the browser, so a
        // constructor-time native listener is SSR-safe here.
        this.host.addEventListener('pointerdown', this.onPointerDown);
        this.runtime.gestureSeam.bumpEdge = (side) => this.bumpEdge(side);
        this.runtime.gestureSeam.flyClose = (fling, target, onDone, boxes) =>
            this.flyClose(fling, target, onDone, boxes);
        this.runtime.gestureSeam.flyOpen = (tracks, onDone) =>
            this.flyOpen(tracks, onDone);
        this.runtime.gestureSeam.recordRest = () => this.recordRest();
        this.runtime.gestureSeam.refit = (instant) => this.refit(instant);
        this.runtime.gestureSeam.endRefit = () => this.endRefit();
        this.runtime.gestureSeam.flyToSlide = (target, direction) =>
            this.flyToSlide(target, direction);
        this.runtime.gestureSeam.retargetFlight = (target) =>
            this.retargetFlight(target);
        // React counterpart: useGalleryGestures' `active` cleanup effect —
        // close/deactivate mid-drag must leave nothing behind.
        effect(() => {
            if (!this.lgGestures()) {
                untracked(() => {
                    this.endRefit();
                    this.refitState.rest = undefined;
                    this.cancelSession();
                });
            }
        });
    }

    ngOnDestroy(): void {
        this.stopReleaseSpring();
        this.flightCancel?.();
        this.flightCancel = null;
        this.host.removeEventListener('pointerdown', this.onPointerDown);
        this.runtime.gestureSeam.bumpEdge = undefined;
        this.runtime.gestureSeam.flyClose = undefined;
        this.runtime.gestureSeam.flyOpen = undefined;
        this.runtime.gestureSeam.recordRest = undefined;
        this.runtime.gestureSeam.refit = undefined;
        this.runtime.gestureSeam.endRefit = undefined;
        this.endRefit();
        this.runtime.gestureSeam.flyToSlide = undefined;
        this.runtime.gestureSeam.retargetFlight = undefined;
        this.navFlightCancel?.();
        this.navFlightCancel = null;
        this.cancelSession();
    }

    private cancelSession(): void {
        this.stopReleaseSpring();
        const session = this.session;
        if (session) {
            this.endSession(session);
            this.restoreDragVisuals(session);
        } else {
            this.detachWindow?.();
            this.detachWindow = null;
        }
    }

    /**
     * The end bump: a navigation asked for past the first or last slide
     * (no loop) kicks the current slide with a velocity impulse on the
     * bounce spring and hands it back at rest. Transform only, on the
     * current slide alone; a pointer down interrupts it like any spring.
     */
    bumpEdge(side: 'next' | 'prev'): void {
        const outer = this.host;
        const current = outer.querySelector<HTMLElement>('.lg-item.lg-current');
        if (!current || this.session) {
            return;
        }
        this.stopReleaseSpring();
        outer.classList.add('lg-dragging');
        current.style.transitionProperty = 'none';
        this.springCancel = runSprings(
            [
                {
                    ...MOTION_SPRINGS.bounce,
                    from: 0,
                    velocity: getEndBumpVelocity(side, this.getDirection()),
                    target: 0,
                },
            ],
            ([x]) => {
                current.style.transform = `translate3d(${x}px, 0px, 0px)`;
            },
            () => {
                this.springCancel = null;
                current.style.transform = '';
                // Flush the snap before transitions come back.
                void outer.offsetHeight;
                current.style.transitionProperty = '';
                outer.classList.remove('lg-dragging');
            },
            { elements: [current] },
        );
    }

    /**
     * Run a flight's springs on the current slide: the first frame lands
     * at once, the runner starts on the next animation frame, once the
     * slide has rendered the shadow the frames write (the slide owns its
     * markup; the directive writes styles). Returns a cancel reporting
     * the elapsed time on the spring's clock (0 before the first frame).
     */
    private runFlight(
        findCurrent: () => HTMLElement | null,
        tracks: FlightTrack[],
        render: (
            current: HTMLElement,
            values: number[],
            shadow: HTMLElement | null,
        ) => void,
        onDone: () => void,
    ): () => number {
        const outer = this.host;
        const backdrop =
            outer.parentElement?.querySelector<HTMLElement>('.lg-backdrop') ??
            null;
        // A feature's stage boxes (the origin crop's `.lg-origin-crop`, in
        // document order) ride the tracks after the slide's four: they
        // crop with no transition of their own while the flight writes
        // their translation, and are inert again at its end.
        const boxCount = Math.max(0, (tracks.length - 4) / 2);
        const findBoxes = () =>
            boxCount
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
    }

    /**
     * The opening flight: x and y on the flight family (y a little
     * slower, so the path bends), the scale critically damped, from the
     * thumbnail's pose to rest. The backdrop reads the flight's progress
     * (one clock), the shadow peaks mid-flight. At rest the inline writes
     * clear and the gallery lands the slide.
     */
    flyOpen(tracks: FlightTrack[], onDone: () => void): () => number {
        const outer = this.host;
        const findCurrent = () =>
            outer.querySelector<HTMLElement>('.lg-item.lg-current');
        const backdrop =
            outer.parentElement?.querySelector<HTMLElement>('.lg-backdrop') ??
            null;
        const scaleTrack = tracks[2]!;
        let backdropTo = 1;
        if (backdrop) {
            backdrop.style.transitionDuration = '0ms';
            const resting = parseFloat(getComputedStyle(backdrop).opacity);
            backdropTo = Number.isFinite(resting) && resting > 0 ? resting : 1;
        }
        this.flightCancel?.();
        const cancel = this.runFlight(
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
                this.flightCancel = null;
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
        this.flightCancel = cancel;
        return cancel;
    }

    /** The current slide's photo and its wrap, when the slide shows an image. */
    private refitTarget(): {
        slide: HTMLElement;
        wrap: HTMLElement;
        img: HTMLElement;
    } | null {
        const slide = this.host.querySelector<HTMLElement>(
            '.lg-item.lg-current',
        );
        const wrap = slide?.querySelector<HTMLElement>('.lg-img-wrap');
        const img = slide?.querySelector<HTMLElement>('.lg-object');
        return slide && wrap && img instanceof HTMLImageElement
            ? { slide, wrap, img }
            : null;
    }

    private measureRect(el: HTMLElement): RefitRect {
        const { left, top, width, height } = el.getBoundingClientRect();
        return { left, top, width, height };
    }

    /**
     * Whether the zoom feature holds the photo off its fit: zoomed, or on
     * the way back to fit with the outer's class already gone. Its
     * wrappers' inline transforms are its signature.
     */
    private isZoomed(slide: HTMLElement): boolean {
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
    /** Whether a feature has the photo rotated or flipped (it owns the refit then). */
    private isRotated(slide: HTMLElement): boolean {
        const transform =
            slide.querySelector<HTMLElement>('.lg-img-rotate')?.style
                .transform ?? '';
        return (
            /rotate\((?!0deg\))/.test(transform) || /scale3d\(-/.test(transform)
        );
    }

    /** Stop a refit and give the wrap back to the stylesheet. */
    endRefit(): void {
        const cancel = this.refitState.cancel;
        this.refitState.cancel = undefined;
        this.refitState.tracks = undefined;
        cancel?.();
        if (this.refitState.wrap) {
            this.refitState.wrap.style.transform = '';
            this.refitState.wrap.style.transitionProperty = '';
            this.refitState.wrap = undefined;
        }
    }

    /**
     * Remember where the current photo rests, at a commit point. A
     * running refit is left alone: its own landing records.
     */
    recordRest(): void {
        if (this.refitState.cancel) {
            return;
        }
        const target = this.refitTarget();
        this.refitState.rest = target
            ? this.measureRect(target.img)
            : undefined;
    }

    /**
     * The photo has a new fit: spring it there from where it was (a
     * FLIP on `glide`, on the image wrap) instead of jumping. A refit
     * interrupted by another relayout retargets from where the photo
     * is, velocity kept. Instant (the CSS layout alone) when the gallery
     * says so (an open flight, a slide transition), during a drag, a
     * navigation flight or a pinch, when the zoom feature is zoomed,
     * when a feature has the photo rotated, and with motion reduced; the
     * rest is recorded in every case.
     */
    refit(instant: boolean): void {
        const target = this.refitTarget();
        const refit = this.refitState;
        if (!target) {
            this.endRefit();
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
        this.endRefit();
        const next = this.measureRect(img);
        refit.rest = next;
        const seam = this.runtime.gestureSeam;
        if (
            instant ||
            this.runtime.settings().motion === 'reduced' ||
            this.flightCancel ||
            this.session ||
            this.navSpringActive ||
            seam.flying ||
            seam.lockOwner !== null ||
            this.host.classList.contains('lg-zoomed') ||
            this.isZoomed(slide) ||
            this.isRotated(slide)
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
        const render = ([x, y, scale]: number[]): void => {
            wrap.style.transform = `translate3d(${x}px, ${y}px, 0) scale3d(${scale}, ${scale}, 1)`;
        };
        // The first frame goes out with the relayout: the photo never
        // shows its new fit before it starts moving there.
        render(tracks.map((track) => track.from));
        refit.cancel = runSprings(
            tracks,
            render,
            () => {
                this.endRefit();
                refit.rest = this.measureRect(img);
            },
            { elements: [wrap] },
        );
    }

    /**
     * The swipe-to-close flight: x, y and scale on the exit springs,
     * seeded with the release velocity and aimed at the thumbnail's
     * pose; the backdrop reads the flight's progress, and with no
     * thumbnail the slide keeps going along the throw and fades.
     */
    flyClose(
        fling: CloseFling,
        target: OriginPose | null,
        onDone: () => void,
        boxes: FlightBoxState[] = [],
    ): void {
        const outer = this.host;
        const current = outer.querySelector<HTMLElement>('.lg-item.lg-current');
        const backdrop =
            outer.parentElement?.querySelector<HTMLElement>('.lg-backdrop') ??
            null;
        if (!current) {
            onDone();
            return;
        }
        this.stopReleaseSpring();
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
        // A feature's stage boxes fly home with the slide, on the exit family.
        const tracks: FlightTrack[] = [
            ...slideTracks,
            ...getBoxFlightTracks(
                boxes,
                MOTION_SPRINGS.flightOut,
                MOTION_SPRINGS.flightOutY,
            ),
        ];
        const scaleTrack = tracks[2]!;
        this.flightCancel?.();
        this.flightCancel = this.runFlight(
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
                this.flightCancel = null;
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
    }

    private engine(index: number): Position {
        if (!this.position) {
            this.position = createPosition({
                index,
                speed: this.runtime.settings().speed,
                motion: this.runtime.settings().motion,
            });
        }
        return this.position;
    }

    /** One frame of the trio at `offset` slide units (see `getSlideFrame`). */
    private applySlideFrame(
        els: NonNullable<DragSession['els']>,
        offset: number,
        width: number,
    ): void {
        const frame = getSlideFrame(
            getDragMode(this.runtime.settings().mode),
            offset,
            width,
            this.getDirection(),
            this.runtime.settings().motion,
        );
        this.writeFrame(els, frame);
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
    private writeFrame(
        els: NonNullable<DragSession['els']>,
        frame: ReturnType<typeof getDragFrame>,
    ): void {
        const zoomed = this.host.classList.contains('lg-zoomed');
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
    }

    /**
     * The trio's photo wraps, for a mode whose frames move them
     * (lg-parallax): they ride the compositor with the slides and are
     * cleared with them at rest. Empty for every other mode.
     */
    private innerWraps(els: NonNullable<DragSession['els']>): HTMLElement[] {
        if (!hasInnerFrame(getDragMode(this.runtime.settings().mode))) {
            return [];
        }
        return (['current', 'prev', 'next'] as const)
            .map((key) => els[key]?.querySelector<HTMLElement>('.lg-img-wrap'))
            .filter((wrap): wrap is HTMLElement => !!wrap);
    }

    /** The photo wraps a parallax frame moved go back to the stylesheet. */
    private clearInnerFrames(): void {
        if (!hasInnerFrame(getDragMode(this.runtime.settings().mode))) {
            return;
        }
        this.host
            .querySelectorAll<HTMLElement>('.lg-item .lg-img-wrap')
            .forEach((wrap) => {
                wrap.style.transform = '';
            });
    }

    private settleFlight(): void {
        const done = this.flight;
        if (done && this.position) {
            // A swipe's commit ran ahead of the midpoint rule and the
            // caught flight came back: the landing is the commit.
            this.commitFlightIndex(Math.round(this.position.state.position));
        }
        this.flight = null;
        this.navFlightCancel = null;
        this.runtime.gestureSeam.flying = false;
        if (!done) {
            return;
        }
        const outer = this.host;
        outer.querySelectorAll<HTMLElement>('.lg-item').forEach((item) => {
            item.style.transform = '';
            item.style.opacity = '';
            item.style.removeProperty('--lg-shade');
        });
        this.clearInnerFrames();
        this.clearCaptionFrame();
        void outer.offsetHeight;
        outer.querySelectorAll<HTMLElement>('.lg-item').forEach((item) => {
            item.style.transitionProperty = '';
        });
        outer.classList.remove('lg-dragging');
        this.runtime.gestureHooks.settleTouchNavigation();
    }

    flyToSlide(target: number, direction: SlideDirection): void {
        if (this.session || this.flight) {
            return;
        }
        const from = this.store.state().currentIndex;
        if (target === from) {
            return;
        }
        this.startFlight(from, target, direction);
    }

    /**
     * A flight from `from` to `target`: the target positioned on its
     * side, the engine flown (from rest on the navigation spring, or,
     * seeded by a finger's release, from its offset with its velocity)
     * and the frame writer run.
     */
    private startFlight(
        from: number,
        target: number,
        direction: SlideDirection,
        seed?: { offset: number; velocity: number },
    ): void {
        this.endRefit();
        this.stopReleaseSpring();
        this.runtime.gestureHooks.prepareFlight(target, direction);
        const toward = direction === 'next' ? 1 : -1;
        const position = this.engine(from);
        position.jump(from);
        if (seed) {
            position.grab();
            position.move(from + seed.offset);
            position.release(from + toward, seed.velocity);
        } else {
            position.navigate(from + toward);
        }
        this.flight = {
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
        this.runtime.gestureSeam.flying = true;
        this.host.classList.add('lg-dragging');
        this.navFlightCancel = this.startFlightRunner();
    }

    /** The flight's trio, queried once the positioning render has landed. */
    private ensureFlightEls(): NonNullable<DragSession['els']> | null {
        const flight = this.flight;
        if (!flight) {
            return null;
        }
        const outer = this.host;
        if (!flight.els) {
            flight.els = this.queryEls({
                els: null,
            } as unknown as DragSession);
            flight.width =
                flight.els.current?.offsetWidth || outer.offsetWidth || 0;
            [flight.els.current, flight.els.prev, flight.els.next].forEach(
                (item) => {
                    if (item) {
                        item.style.transitionProperty = 'none';
                    }
                },
            );
        }
        return flight.els;
    }

    /** One frame of the flight's trio and caption: styles only. */
    private renderFlight(at: number): void {
        const flight = this.flight;
        const els = this.ensureFlightEls();
        if (!flight || !els) {
            return;
        }
        this.applySlideFrame(els, at - flight.base, flight.width);
        this.applyCaptionStyle(at - flight.base);
    }

    /** What a flight step changes besides styles: the caption, the index. */
    private onFlightStep(step: PositionStep): void {
        const flight = this.flight;
        if (!flight) {
            return;
        }
        this.syncCaption(
            flight.from,
            flight.to,
            step.state.position - flight.base,
            'flight',
        );
        if (step.committed !== null) {
            this.commitFlightIndex(step.committed);
        }
    }

    /**
     * Run the flight from the engine's state: the pure frame goes to the
     * compositor (see the spring runner), the engine's steps carry the
     * midpoint commit and the caption swap. A press starts on the next
     * frame, once the positioning render has landed; a caught release
     * starts at once.
     */
    private startFlightRunner(): () => void {
        const start = (): (() => void) => {
            const els = this.ensureFlightEls();
            const position = this.position;
            if (!this.flight || !position || !els) {
                return () => undefined;
            }
            return runPositionFlight(
                position,
                (step) => this.onFlightStep(step),
                () => this.settleFlight(),
                {
                    elements: [
                        els.current,
                        els.prev,
                        els.next,
                        this.captionEl(),
                        ...this.innerWraps(els),
                    ],
                    render: (at) => this.renderFlight(at),
                },
            );
        };
        if (this.flight?.els) {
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
    private commitFlightIndex(virtual: number): void {
        const flight = this.flight;
        if (!flight) {
            return;
        }
        const real = virtual === flight.base ? flight.from : flight.to;
        if (
            real === flight.committed ||
            real === this.store.state().currentIndex
        ) {
            return;
        }
        if (flight.committed !== null) {
            // Sent back after a commit: the store must be free to commit
            // again.
            this.store.dispatch({ type: 'TRANSITION_END' });
        }
        flight.committed = real;
        this.runtime.gestureHooks.commitTouchNavigation(
            real,
            flight.direction,
            true,
        );
    }

    /**
     * The finger lands on a flight: the spring stops where it is, the
     * trio keeps its frame and its classes, and the drag goes on from
     * the fractional position. Nothing jumps, nothing is handed back.
     */
    private catchFlight(): void {
        const flight = this.flight;
        const position = this.position;
        if (!flight || !position) {
            return;
        }
        this.navFlightCancel?.();
        this.navFlightCancel = null;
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
    private catchReleaseSpring(): void {
        const spring = this.releaseSpring;
        if (!spring) {
            return;
        }
        // The runner's cancel leaves the slides on their current frame
        // and reports it through the frame writer (`lastX`).
        this.springCancel?.();
        this.springCancel = null;
        this.releaseSpring = null;
        // A navigation spring heads for the far slide, a snap-back for
        // the slide it left.
        const heading = this.navSpringActive ? 'to' : 'from';
        if (this.navSpringActive) {
            this.navSpringActive = false;
            this.runtime.gestureHooks.settleTouchNavigation();
        }
        const position = this.engine(spring.base);
        position.jump(spring.base);
        position.grab();
        position.move(
            spring.base + this.slideOffset(spring.lastX, spring.width),
        );
        this.flight = {
            base: spring.base,
            from: spring.base,
            to: spring.to,
            direction: spring.direction,
            els: spring.els,
            width: spring.width,
            committed:
                this.store.state().currentIndex === spring.to
                    ? spring.to
                    : null,
            held: true,
            heldAt: position.state.position,
            heading,
        };
        this.runtime.gestureSeam.flying = true;
        this.host.classList.add('lg-dragging');
    }

    /**
     * A held flight follows the finger from where it was caught. Only
     * the pair is on screen, so past either of them the drag meets the
     * wall. The index commits by the midpoint rule as it would in
     * flight: a drag back across it after a commit navigates back.
     */
    private moveCaughtFlight(deltaX: number): void {
        const flight = this.flight;
        const position = this.position;
        if (!flight || !position) {
            return;
        }
        if (!flight.els) {
            this.renderFlight(flight.heldAt);
        }
        const toward = flight.direction === 'next' ? 1 : -1;
        const lo = Math.min(flight.base, flight.base + toward);
        const hi = Math.max(flight.base, flight.base + toward);
        let next = flight.heldAt + this.slideOffset(deltaX, flight.width);
        if (next < lo) {
            next = lo - getRubberBand(lo - next, 1);
        } else if (next > hi) {
            next = hi + getRubberBand(next - hi, 1);
        }
        const before = position.state.index;
        position.move(next);
        if (position.state.index !== before) {
            this.commitFlightIndex(position.state.index);
        }
        this.renderFlight(next);
        this.syncCaption(flight.from, flight.to, next - flight.base, 'drag');
    }

    /**
     * The finger lets go of a held flight: momentum decides as a swipe
     * does (a throw that would carry the position past the midpoint
     * lands on the far slide), and the release spring flies it there.
     */
    private releaseCaughtFlight(velocityX: number, deltaX: number): void {
        const flight = this.flight;
        const position = this.position;
        if (!flight || !position) {
            return;
        }
        const settings = this.runtime.settings();
        const toward = flight.direction === 'next' ? 1 : -1;
        const velocity = this.slideOffset(velocityX, flight.width);
        const travel = (position.state.position - flight.base) * toward;
        const verdict = getCaughtReleaseVerdict({
            heading: flight.heading,
            projectedTravel: travel + project(velocity) * toward,
            swipe: getSwipeReleaseVerdict({
                deltaX,
                velocityX,
                threshold: settings.swipeThreshold,
                flickVelocity: settings.flickVelocity,
                viewportWidth: this.host.offsetWidth,
                direction: this.getDirection(),
            }),
            direction: flight.direction,
        });
        flight.held = false;
        if (verdict === 'beyond' && this.flyOnward(velocity, 'to')) {
            return;
        }
        if (verdict === 'behind' && this.flyOnward(velocity, 'from')) {
            return;
        }
        position.release(
            verdict === 'back' || verdict === 'behind'
                ? flight.base
                : flight.base + toward,
            velocity,
        );
        this.navFlightCancel = this.startFlightRunner();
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
    private flyOnward(velocity: number, end: 'to' | 'from'): boolean {
        const flight = this.flight;
        const position = this.position;
        const state = this.store.state();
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
        this.settleFlight();
        // The swipe's own transition may still be on its timer: the store
        // must be free for the new flight's commit.
        this.store.dispatch({ type: 'TRANSITION_END' });
        this.startFlight(landed, target, direction, { offset, velocity });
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
            this.applySlideFrame(gap, offset, width);
        }
        return true;
    }

    /** A finger delta (px) as slide units: one slide is the commit distance. */
    private slideOffset(deltaX: number, width: number): number {
        const commit = getDragCommitDistance(
            getDragMode(this.runtime.settings().mode),
            width,
        );
        if (!commit) {
            return 0;
        }
        return (-deltaX * (this.getDirection() === 'rtl' ? -1 : 1)) / commit;
    }

    /** The caption bar outside the slides ('bar' or 'outer' position). */
    private captionEl(): HTMLElement | null {
        for (const el of Array.from(
            this.host.querySelectorAll<HTMLElement>('.lg-sub-html'),
        )) {
            if (!el.closest('.lg-item')) {
                return el;
            }
        }
        return null;
    }
    private captionShown: number | null = null;
    // What the component was told (null: the current slide). Only a real
    // swap is a render; a drag that stays on its slide writes no signal.
    private captionScrubbed: number | null = null;

    // The caption bar reads the navigation's travel (slide units from the
    // slide it leaves): the caption on screen fades out to the midpoint,
    // where the arriving slide's caption takes its place and fades in as
    // it rises. Captions inside the slide ride their slide.
    // One point of the navigation for the indicators (the caption's
    // sites publish it: they read the same travel).
    private notifyTravel(
        from: number,
        to: number,
        travel: number,
        phase: IndicatorTravel['phase'],
    ): void {
        this.runtime.gestureHooks.onTravel({
            from,
            to,
            travel,
            index: this.store.state().currentIndex,
            phase,
        });
    }
    // The caption's text follows the travel: it swaps at the midpoint.
    private syncCaption(
        from: number,
        to: number,
        travel: number,
        phase: IndicatorTravel['phase'],
    ): void {
        this.notifyTravel(from, to, travel, phase);
        if (!this.captionEl()) {
            return;
        }
        const shown = Math.abs(travel) < 0.5 ? from : to;
        if (shown !== this.captionShown) {
            this.captionShown = shown;
            const scrub =
                shown === this.store.state().currentIndex ? null : shown;
            if (scrub !== this.captionScrubbed) {
                this.captionScrubbed = scrub;
                this.runtime.gestureHooks.scrubCaption(scrub);
            }
        }
    }
    // The caption's frame at `travel`: styles only (replayed when a
    // release is sampled for the compositor).
    private applyCaptionStyle(travel: number): void {
        const el = this.captionEl();
        if (!el) {
            return;
        }
        const frame = getCaptionFrame(travel, this.runtime.settings().motion);
        el.style.transitionProperty = 'none';
        el.style.opacity = String(frame.opacity);
        el.style.transform = frame.y ? `translate3d(0, ${frame.y}px, 0)` : '';
    }
    private applyCaptionFrame(from: number, to: number, travel: number): void {
        this.syncCaption(from, to, travel, 'drag');
        this.applyCaptionStyle(travel);
    }
    // The travel a plain drag's caption reads: 0 past an edge with
    // nothing there.
    private dragCaptionTravel(
        base: number,
        offset: number,
    ): { to: number; travel: number } {
        const state = this.store.state();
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
    private dragCaption(base: number, offset: number): void {
        const { to, travel } = this.dragCaptionTravel(base, offset);
        this.applyCaptionFrame(base, to, travel);
    }
    private clearCaptionFrame(): void {
        const el = this.captionEl();
        if (el) {
            el.style.opacity = '';
            el.style.transform = '';
            el.style.transitionProperty = '';
        }
        this.captionShown = null;
        if (this.captionScrubbed !== null) {
            this.captionScrubbed = null;
            this.runtime.gestureHooks.scrubCaption(null);
        }
        const index = this.store.state().currentIndex;
        this.notifyTravel(index, index, 0, 'rest');
    }

    retargetFlight(target: number): void {
        const flight = this.flight;
        if (!flight || !this.position) {
            return;
        }
        if (target === flight.from) {
            this.position.navigate(flight.base);
        } else if (target === flight.to) {
            this.position.navigate(
                flight.base + (flight.direction === 'next' ? 1 : -1),
            );
        }
    }

    private queryEls(session: DragSession): NonNullable<DragSession['els']> {
        const outer = this.host;
        session.els = {
            current:
                outer.querySelector<HTMLElement>('.lg-item.lg-current') ?? null,
            prev:
                outer.querySelector<HTMLElement>('.lg-item.lg-prev-slide') ??
                null,
            next:
                outer.querySelector<HTMLElement>('.lg-item.lg-next-slide') ??
                null,
            backdrop:
                outer.parentElement?.querySelector<HTMLElement>(
                    '.lg-backdrop',
                ) ?? null,
        };
        return session.els;
    }

    /**
     * The spring that follows a swipe's release while it runs: what it
     * counts from, the pair it moves between, their elements and its
     * last value, so a pointer can take it over as a flight.
     */
    private releaseSpring: {
        base: number;
        to: number;
        direction: SlideDirection;
        els: NonNullable<DragSession['els']>;
        width: number;
        lastX: number;
    } | null = null;

    private stopReleaseSpring(): void {
        this.springCancel?.();
        this.springCancel = null;
        this.releaseSpring = null;
        // A cancelled navigation spring still owes the mode restore.
        if (this.navSpringActive) {
            this.navSpringActive = false;
            this.runtime.gestureHooks.settleTouchNavigation();
        }
    }

    // Resolved reading direction ('auto' is resolved at settings time).
    private getDirection(): 'ltr' | 'rtl' {
        return this.runtime.settings().direction === 'rtl' ? 'rtl' : 'ltr';
    }

    // One gesture frame onto the slide trio: transform and opacity in the
    // mode's drag geometry (getDragFrame). Inline opacity is what keeps a
    // crossfade mode's hidden neighbor hidden while lg-dragging has the
    // transitions off.
    private applyDragFrame(
        els: NonNullable<DragSession['els']>,
        deltaX: number,
        width: number,
    ): void {
        const frame = getDragFrame(
            getDragMode(this.runtime.settings().mode),
            deltaX,
            width,
            this.getDirection(),
            this.runtime.settings().motion,
        );
        this.writeFrame(els, frame);
    }

    // Snap the dragged slides back to rest on a spring seeded with the
    // release velocity; lg-dragging stays on (transitions down) until it
    // settles, then the visuals are restored to the rendered state.
    private springHorizontalBack(
        session: DragSession,
        deltaX: number,
        velocityX: number,
    ): void {
        const els = session.els;
        const width = els?.current?.offsetWidth || this.host.offsetWidth || 0;
        if (!els || !width || Math.abs(deltaX) < 1) {
            this.restoreDragVisuals(session);
            return;
        }
        this.stopReleaseSpring();
        const base = this.store.state().currentIndex;
        const release = {
            base,
            to: this.dragCaptionTravel(base, this.slideOffset(deltaX, width))
                .to,
            direction: (this.slideOffset(deltaX, width) > 0
                ? 'next'
                : 'prev') as SlideDirection,
            els,
            width,
            lastX: deltaX,
        };
        this.releaseSpring = release;
        this.springCancel = runSprings(
            [
                {
                    ...getReleaseSpring(
                        this.runtime.settings().motion,
                        this.runtime.settings().speed,
                    ),
                    from: deltaX,
                    velocity: velocityX,
                    target: 0,
                },
            ],
            ([x]) => {
                release.lastX = x!;
                this.applyDragFrame(els, x!, width);
                this.applyCaptionStyle(
                    this.dragCaptionTravel(
                        this.store.state().currentIndex,
                        this.slideOffset(x!, width),
                    ).travel,
                );
            },
            () => {
                this.springCancel = null;
                this.releaseSpring = null;
                this.restoreDragVisuals(session);
            },
            {
                elements: [
                    els.current,
                    els.prev,
                    els.next,
                    this.captionEl(),
                    ...this.innerWraps(els),
                ],
                onTick: ([x]) => {
                    const base = this.store.state().currentIndex;
                    const { to, travel } = this.dragCaptionTravel(
                        base,
                        this.slideOffset(x!, width),
                    );
                    this.syncCaption(base, to, travel, 'flight');
                },
            },
        );
    }

    // Navigate at release (fromTouch semantics: events, counter and classes
    // flip immediately) while a spring carries the drag geometry to the x
    // where the arriving slide sits at exactly 0. The class flip is purely
    // declarative, so the inline transforms keep ruling the visuals until
    // the spring settles and hands everything back.
    private springHorizontalNavigate(
        session: DragSession,
        verdict: 'next' | 'prev',
        target: number,
        deltaX: number,
        velocityX: number,
    ): void {
        const els = session.els;
        const width = els?.current?.offsetWidth || this.host.offsetWidth || 0;
        this.stopReleaseSpring();
        // The commit render may rewrite the outer classes (dropping the
        // classList-added lg-dragging), so the driven slides opt out of
        // transitions inline for the flight.
        if (els && width) {
            [els.current, els.prev, els.next].forEach((el) => {
                if (el) {
                    el.style.transitionProperty = 'none';
                }
            });
        }
        const from = this.store.state().currentIndex;
        this.runtime.gestureHooks.commitTouchNavigation(target, verdict);
        if (!els || !width) {
            this.restoreDragVisuals(session);
            this.runtime.gestureHooks.settleTouchNavigation();
            return;
        }
        // The x where the arriving slide lands centred in the mode's drag
        // geometry (one width, plus the gutter for lg-slide).
        const springTarget =
            (verdict === 'next' ? -1 : 1) *
            (this.getDirection() === 'rtl' ? -1 : 1) *
            getDragCommitDistance(this.runtime.settings().mode, width);
        this.navSpringActive = true;
        const release = {
            base: from,
            to: target,
            direction: verdict as SlideDirection,
            els,
            width,
            lastX: deltaX,
        };
        this.releaseSpring = release;
        this.springCancel = runSprings(
            [
                {
                    ...getReleaseSpring(
                        this.runtime.settings().motion,
                        this.runtime.settings().speed,
                    ),
                    from: deltaX,
                    velocity: velocityX,
                    target: springTarget,
                },
            ],
            ([x]) => {
                release.lastX = x!;
                this.applyDragFrame(els, x!, width);
                this.applyCaptionStyle(
                    this.dragCaptionTravel(from, this.slideOffset(x!, width))
                        .travel,
                );
            },
            () => {
                this.springCancel = null;
                this.releaseSpring = null;
                this.navSpringActive = false;
                this.restoreDragVisuals(session);
                this.runtime.gestureHooks.settleTouchNavigation();
            },
            {
                elements: [
                    els.current,
                    els.prev,
                    els.next,
                    this.captionEl(),
                    ...this.innerWraps(els),
                ],
                onTick: ([x]) => {
                    const { to, travel } = this.dragCaptionTravel(
                        from,
                        this.slideOffset(x!, width),
                    );
                    this.syncCaption(from, to, travel, 'flight');
                },
            },
        );
    }

    // Same for a non-closing vertical drag: slide transform and backdrop
    // opacity spring home together.
    private springVerticalBack(
        session: DragSession,
        deltaY: number,
        velocityY: number,
    ): void {
        const els = session.els;
        if (!els?.current || Math.abs(deltaY) < 1) {
            this.restoreDragVisuals(session);
            return;
        }
        this.stopReleaseSpring();
        this.springCancel = runSprings(
            [
                {
                    ...getReleaseSpring(
                        this.runtime.settings().motion,
                        this.runtime.settings().speed,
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
                this.springCancel = null;
                this.restoreDragVisuals(session);
            },
            { elements: [els.current, els.backdrop] },
        );
    }

    /** Return every mid-drag DOM mutation to what Angular last rendered. */
    private restoreDragVisuals(session: DragSession): void {
        const outer = this.host;
        outer.parentElement?.classList.remove('lg-dragging-vertical');
        if (session.hidUi) {
            outer.classList.remove('lg-hide-items');
            outer.classList.add('lg-components-open');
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
            outer.querySelectorAll<HTMLElement>('.lg-item'),
        ).filter((el) => !el.classList.contains('lg-start-end-progress'));
        settled.forEach((el) => {
            el.style.transform = '';
        });
        this.clearInnerFrames();
        // Opacity on every slide: the drag frame writes it inline, and a
        // stale value would hold a flying slide back from its CSS fade.
        outer.querySelectorAll<HTMLElement>('.lg-item').forEach((el) => {
            el.style.opacity = '';
            el.style.removeProperty('--lg-shade');
        });
        // A mode that does not follow the finger had lg-slide geometry
        // forced onto it for the gesture; drop it inside the same
        // suppressed frame. The framework's own state flip lands a
        // render later, once transitions are live, and every slide then
        // animates from the slide-mode resting place to the configured
        // one.
        const mode = this.runtime.settings().mode;
        if (getDragMode(mode) !== mode) {
            outer.classList.remove('lg-slide');
        }
        this.clearCaptionFrame();
        // Flush the snap before transitions come back.
        void outer.offsetHeight;
        settled.forEach((el) => {
            el.style.transitionProperty = '';
        });
        outer.classList.remove('lg-dragging');
        if (session.els?.backdrop) {
            session.els.backdrop.style.opacity = '';
        }
    }

    private endSession(session: DragSession): void {
        this.detachWindow?.();
        this.detachWindow = null;
        this.session = null;
        // The ledger is session-scoped: once the window listeners detach
        // nothing can remove records, so clear them here (a suspended
        // second pointer would otherwise be stranded).
        this.runtime.gestureSeam.pointers = [];
        if (session.isMouse && this.runtime.settings().enableDrag) {
            this.host.classList.remove('lg-grabbing');
            this.host.classList.add('lg-grab');
        }
    }

    private readonly onWindowPointerMove = (event: PointerEvent): void => {
        const seam = this.runtime.gestureSeam;
        // Update only pointers that registered at pointerdown — hovering
        // mouse moves have no down/up lifecycle and would be stranded.
        if (seam.pointers.some((r) => r.id === event.pointerId)) {
            seam.pointers = upsertPointer(
                seam.pointers,
                seamRecord(seam.pointers, event),
            );
        }
        const session = this.session;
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
        // A caught flight is a horizontal drag by nature.
        session.axis = session.caught
            ? 'horizontal'
            : getSwipeAxis(deltaX, deltaY, session.axis);
        if (!session.axis) {
            return;
        }
        session.moved = true;
        if (session.caught) {
            this.moveCaughtFlight(deltaX);
            return;
        }
        const outer = this.host;
        const els = session.els ?? this.queryEls(session);

        if (session.axis === 'horizontal') {
            outer.classList.add('lg-dragging');
            // A refit in flight writes the photo wrap too: the drag's
            // frames own it from here (the rest is recorded again at
            // the next commit point).
            if (hasInnerFrame(getDragMode(this.runtime.settings().mode))) {
                this.endRefit();
            }
            const width = els.current?.offsetWidth || outer.offsetWidth || 0;
            // Rubber-band past the gallery ends: a missing neighbor in
            // the drag direction means there is nothing there.
            const rendered = getEdgeFrictionedDelta(
                deltaX,
                !!els.prev,
                !!els.next,
                this.getDirection(),
                width,
            );
            this.applyDragFrame(els, rendered, width);
            this.dragCaption(
                this.store.state().currentIndex,
                this.slideOffset(rendered, width),
            );
        } else if (this.runtime.settings().swipeToClose) {
            outer.parentElement?.classList.add('lg-dragging-vertical');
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
                outer.classList.toggle('lg-hide-items', effects.hideUi);
                outer.classList.toggle('lg-components-open', !effects.hideUi);
            }
        }

        if (session.isMouse) {
            this.runtime.emit('dragMove', undefined);
        }
    };

    private readonly onWindowPointerUp = (event: PointerEvent): void => {
        const seam = this.runtime.gestureSeam;
        seam.pointers = removePointer(seam.pointers, event.pointerId);
        const session = this.session;
        if (!session || event.pointerId !== session.pointerId) {
            return;
        }
        this.endSession(session);
        if (session.isMouse && session.moved) {
            this.runtime.emit('dragEnd', undefined);
        }
        if (session.caught) {
            this.releaseCaughtFlight(
                session.moved
                    ? getWindowedVelocity(session.samples, performance.now()).x
                    : 0,
                session.lastX - session.startX,
            );
            return;
        }
        const state = this.store.state();
        const settings = this.runtime.settings();

        if (session.suspended || !session.moved || !session.axis) {
            this.restoreDragVisuals(session);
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
                viewportWidth: this.host.offsetWidth || window.innerWidth,
                threshold: settings.swipeThreshold,
                flickVelocity: settings.flickVelocity,
                direction: this.getDirection(),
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
                !!session.els?.prev,
                !!session.els?.next,
                this.getDirection(),
                session.els?.current?.offsetWidth ?? 0,
            );
            if (target !== null) {
                this.springHorizontalNavigate(
                    session,
                    verdict === 'next' ? 'next' : 'prev',
                    target,
                    renderedDeltaX,
                    releaseVelocity.x,
                );
            } else {
                this.springHorizontalBack(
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
                    closable: settings.closable,
                    swipeToClose: settings.swipeToClose,
                },
            )
        ) {
            // The release velocity flies the photo home: the close that
            // follows reads the pose and velocity from the seam. The drag
            // visuals stay in place for the flight to continue from.
            this.runtime.gestureSeam.closeFling = {
                pose: session.closePose ?? { x: deltaX, y: deltaY, scale: 1 },
                velocity: releaseVelocity,
            };
            this.host.parentElement?.classList.remove('lg-dragging-vertical');
            this.runtime.actions.closeGallery();
        } else {
            // Only spring back what actually moved: with swipeToClose
            // off (a non-closable gallery, inline being the common case)
            // the drag applied nothing, so springing here would jump the
            // slide to the drag offset and animate it back.
            if (settings.swipeToClose) {
                this.springVerticalBack(session, deltaY, releaseVelocity.y);
            }
        }
    };

    private readonly onWindowPointerCancel = (event: PointerEvent): void => {
        const seam = this.runtime.gestureSeam;
        seam.pointers = removePointer(seam.pointers, event.pointerId);
        const session = this.session;
        if (!session || event.pointerId !== session.pointerId) {
            return;
        }
        this.endSession(session);
        if (session.caught) {
            this.releaseCaughtFlight(0, 0);
            return;
        }
        this.restoreDragVisuals(session);
    };

    private readonly onPointerDown = (event: PointerEvent): void => {
        if (!this.lgGestures()) {
            return;
        }
        const seam = this.runtime.gestureSeam;
        const registerPointer = (): void => {
            seam.pointers = upsertPointer(seam.pointers, {
                id: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                x: event.clientX,
                y: event.clientY,
            });
        };

        const session = this.session;
        if (session) {
            // Second pointer: core swipe stands down (pinch belongs to zoom).
            registerPointer();
            if (session.suspended) {
                return;
            }
            session.suspended = true;
            if (session.caught) {
                // The flight goes on from where the finger left it.
                this.releaseCaughtFlight(0, 0);
                return;
            }
            this.restoreDragVisuals(session);
            return;
        }
        if (seam.lockOwner !== null) {
            return;
        }
        const state = this.store.state();
        const settings = this.runtime.settings();
        // Transitioning means "in flight, catchable" once the engine
        // flies; the class path's transition still refuses the finger.
        if (state.transitioning && !this.flight && !this.releaseSpring) {
            return;
        }
        const isMouse = event.pointerType === 'mouse';
        if (isMouse ? !settings.enableDrag : !settings.enableSwipe) {
            return;
        }
        const target = event.target as Element | null;
        // Any slide, not only the current one; and while a flight or a
        // release spring runs, anywhere on the stage: the gutter between
        // two moving slides passes under the finger for a few frames, and
        // a touch there means the slides as much as one on a photo.
        if (
            !target?.closest?.('.lg-item') &&
            !this.flight &&
            !this.releaseSpring
        ) {
            return;
        }

        if (isMouse) {
            // Stop text selection / native image drag (2.x mousedown).
            event.preventDefault();
            this.host.classList.remove('lg-grab');
            this.host.classList.add('lg-grabbing');
            this.runtime.emit('dragStart', undefined);
        }

        // A navigation in flight is caught where it is; otherwise the new
        // session claims the visuals from a settling spring — only here: a
        // blocked tap (transitioning, chrome) must not freeze an in-flight
        // spring mid-glide.
        const caught = !!this.flight || !!this.releaseSpring;
        if (this.flight) {
            this.catchFlight();
        } else if (this.releaseSpring) {
            this.catchReleaseSpring();
        } else {
            this.stopReleaseSpring();
        }
        // Register only once a session actually starts — early-return paths
        // must not leave stale records behind (nothing would remove them).
        registerPointer();
        if (!caught) {
            this.runtime.gestureHooks.prepareDrag();
        }

        this.endRefit();
        this.session = {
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

        // Window-level listeners so drags that leave the gallery keep
        // tracking. Passive move is fine: scrolling is prevented by
        // touch-action on `.lg-inner`, not by preventDefault here.
        window.addEventListener('pointermove', this.onWindowPointerMove, {
            passive: true,
        });
        window.addEventListener('pointerup', this.onWindowPointerUp);
        window.addEventListener('pointercancel', this.onWindowPointerCancel);
        this.detachWindow = () => {
            window.removeEventListener('pointermove', this.onWindowPointerMove);
            window.removeEventListener('pointerup', this.onWindowPointerUp);
            window.removeEventListener(
                'pointercancel',
                this.onWindowPointerCancel,
            );
        };
    };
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
