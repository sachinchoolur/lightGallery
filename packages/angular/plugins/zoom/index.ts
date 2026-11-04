import { NgTemplateOutlet } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    Injectable,
    input,
    signal,
    untracked,
    viewChild,
    type TemplateRef,
} from '@angular/core';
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
import {
    LG_FEATURE_INIT,
    LG_PLUGIN_CONTEXT,
    type LgFeature,
    type LgGalleryItem,
    runSprings,
    LgCiComponent,
    resolveIconSlot,
} from '@lightgallery/angular';

/**
 * Zoom feature (2.x `lg-zoom`): toolbar buttons, double-click/tap point
 * zoom, pinch, pan-when-zoomed — the gesture-consumer template other
 * features copy. Same performance contract as the core gestures:
 * pinch/pan write transforms straight to the DOM; every other motion (a
 * toggle, a release, a settle) runs on springs written frame by frame
 * or handed to the compositor; signals change only on discrete commits
 * (a landing, a gesture end).
 *
 * DOM deviation vs 2.x (deliberate, same as React):
 * transforms live on two plugin-owned wrapper divs instead of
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
    /** Enable/disable the feature. */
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

@Component({
    selector: 'lg-zoom-toolbar',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LgCiComponent],
    template: `
        @if (settings().zoom) { @if (settings().showGestureButtons !== false &&
        settings().showZoomInOutIcons) {
        <button
            type="button"
            [attr.aria-label]="
                settings().zoomPluginStrings?.zoomIn ?? coreStrings().zoomIn
            "
            class="lg-zoom-in lg-icon lg-icon-custom"
            (click)="emit(ZOOM_IN)"
        >
            <lg-ci
                [slot]="ciZoomIn()"
                [names]="['zoomIn']"
                [icons]="defaultIcons"
            />
        </button>
        <button
            type="button"
            [attr.aria-label]="
                settings().zoomPluginStrings?.zoomOut ?? coreStrings().zoomOut
            "
            class="lg-zoom-out lg-icon lg-icon-custom"
            (click)="emit(ZOOM_OUT)"
        >
            <lg-ci
                [slot]="ciZoomOut()"
                [names]="['zoomOut']"
                [icons]="defaultIcons"
            />
        </button>
        } @if (settings().showGestureButtons !== false && settings().actualSize)
        {
        <button
            type="button"
            [attr.aria-label]="
                settings().zoomPluginStrings?.viewActualSize ??
                coreStrings().viewActualSize
            "
            [class]="actualSizeClass() + ' lg-icon lg-icon-custom'"
            (click)="emit(ACTUAL)"
        >
            <lg-ci
                [slot]="ciActual()"
                [names]="['zoomIn', 'zoomOut']"
                [icons]="defaultIcons"
            />
        </button>
        } }
    `,
})
export class LgZoomToolbarComponent {
    private readonly ctx = inject(LG_PLUGIN_CONTEXT);
    protected readonly defaultIcons = zoomDefaultIcons;
    protected readonly ciZoomIn = computed(() =>
        resolveIconSlot(this.ctx.icons?.(), ['zoomIn']),
    );
    protected readonly ciZoomOut = computed(() =>
        resolveIconSlot(this.ctx.icons?.(), ['zoomOut']),
    );
    // The actual-size button carries BOTH zoom icons; its class, which
    // follows the zoom state, picks the one the CSS shows (vanilla swaps
    // the class the same way).
    protected readonly ciActual = computed(() =>
        resolveIconSlot(this.ctx.icons?.(), ['zoomIn', 'zoomOut']),
    );
    protected readonly settings = computed(
        () => this.ctx.settings() as unknown as ZoomResolved,
    );
    protected readonly zoomed = signal(false);
    protected readonly actualSizeClass = computed(() =>
        getActualSizeButtonClass(
            this.settings().actualSizeIcons,
            this.zoomed(),
        ),
    );
    protected readonly coreStrings = computed(
        () => this.ctx.settings().strings,
    );
    protected readonly ZOOM_IN = ZOOM_IN_EVENT;
    protected readonly ZOOM_OUT = ZOOM_OUT_EVENT;
    protected readonly ACTUAL = ACTUAL_SIZE_EVENT;

    constructor() {
        const off = this.ctx.events.on(ZOOMED_EVENT, (detail) => {
            this.zoomed.set((detail as ZoomedDetail).zoomed);
        });
        inject(DestroyRef).onDestroy(off);
    }

    protected emit(name: string): void {
        this.ctx.events.emit(name, undefined);
    }
}

@Component({
    selector: 'lg-zoom-wrapper',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet],
    template: `
        @if (enabled()) {
        <div
            #panEl
            class="lg-zoom-pan"
            [style.position]="'absolute'"
            [style.inset]="'0'"
            (pointerdown)="onPointerDown($event)"
            (dblclick)="onDoubleClick($event)"
        >
            <div
                #scaleEl
                class="lg-zoom-scale"
                [style.position]="'absolute'"
                [style.inset]="'0'"
                [style.transform-origin]="'center center'"
            >
                <ng-container [ngTemplateOutlet]="content()" />
            </div>
        </div>
        } @else {
        <ng-container [ngTemplateOutlet]="content()" />
        }
    `,
})
export class LgZoomWrapperComponent {
    readonly item = input.required<LgGalleryItem>();
    readonly index = input.required<number>();
    readonly isCurrent = input(false);
    readonly content = input.required<TemplateRef<unknown>>();

    private readonly ctx = inject(LG_PLUGIN_CONTEXT);
    protected readonly settings = computed(
        () => this.ctx.settings() as unknown as ZoomResolved,
    );
    protected readonly enabled = computed(
        () => this.settings().zoom && getSlideType(this.item()) === 'image',
    );

    private readonly panEl = viewChild<ElementRef<HTMLDivElement>>('panEl');
    private readonly scaleEl = viewChild<ElementRef<HTMLDivElement>>('scaleEl');

    /**
     * The pose shown. The wrappers' transforms are written here only,
     * never through a binding: a binding lags the inline writes until
     * the next change detection pass, which would then land a
     * committed transform over a spring's frame mid-flight.
     */
    private live: ZoomSlice = initialZoomSlice;
    private readonly pointers = new Map<number, ZoomPan>();
    private pinch: {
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
         * The twist, when the rotate feature offers one: the finger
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
    private panDrag: {
        pointerId: number;
        startX: number;
        startY: number;
        /** The finger has travelled the slop: it drives the image. */
        moved: boolean;
        slop: number;
        samples: VelocitySample[];
        startPan: ZoomPan;
    } | null = null;
    private detachWindow: (() => void) | null = null;
    /**
     * The spring in flight (a toggle, a release, a settle): its tracks,
     * so whatever interrupts it reads the pose and velocity from the
     * closed form and continues from there; its cancel; and the toggle
     * it serves, if any.
     */
    private run: {
        tracks: FlightTrack[];
        cancel: () => number;
        toggle?: ZoomToggle;
    } | null = null;
    /**
     * A toggle a touch caught mid-flight: the finger holds the image
     * where it is; a tap resumes the toggle, a drag or a pinch keeps
     * the catch.
     */
    private caught: ZoomToggle | null = null;
    /** The landing state: what `lg-zoomed` and the actual-size icon show. */
    private zoomedLanding = false;
    /** The touch that may be the first of a double tap (see `isDoubleTap`). */
    private tap: (TapRecord & { pointerId: number }) | null = null;
    /** The second touch of a double tap, the toggle waiting on its lift. */
    private secondTap: (TapRecord & { pointerId: number }) | null = null;
    private lastTouchToggle = 0;
    /** The pinch frame waiting for the next animation frame, if any. */
    private pinchFrame: number | null = null;

    constructor() {
        // The wrappers carry the pose from their first frame (the
        // identity at rest), written when they are created.
        effect(() => {
            this.panEl();
            this.scaleEl();
            untracked(() => this.applyLive(this.live));
        });
        // Toolbar buttons drive the current slide's wrapper via the bus.
        effect((onCleanup) => {
            if (!this.isCurrent() || !this.enabled()) {
                return;
            }
            const offs = [
                this.ctx.events.on(ZOOM_IN_EVENT, () =>
                    this.stepZoom(untracked(this.settings).scale),
                ),
                this.ctx.events.on(ZOOM_OUT_EVENT, () =>
                    this.stepZoom(-untracked(this.settings).scale),
                ),
                this.ctx.events.on(ACTUAL_SIZE_EVENT, () =>
                    this.toggleActualSize({ x: 0, y: 0 }),
                ),
            ];
            onCleanup(() => offs.forEach((off) => off()));
        });
        // Reset when the slide stops being current (2.x parity).
        effect(() => {
            if (!this.isCurrent()) {
                untracked(() => this.reset());
            }
        });
        // Close while zoomed: vanilla strips the zoom styles in the same
        // frame the zoom-from-origin shrink starts (closeGallery →
        // resetZoom), so the image flies back to the trigger at fit
        // scale, or from the pose a pinch handed to the close.
        effect(() => {
            if (!this.ctx.state().open) {
                untracked(() => this.reset());
            }
        });
        // A relayout (a resize, an orientation change) under a zoom: a
        // release spring left running would finish at the OLD layout's
        // clamp target, so it stops and the image springs into the
        // fresh bounds from where it is. A caught toggle aimed at the
        // old layout and is dropped; a toggle in flight goes on to its
        // scale from the centre, the pan it aimed at being stale too.
        const onWindowResize = (): void => {
            const toggle = this.run?.toggle;
            if (!this.isCurrent() || (!this.run && !this.live.zoomed)) {
                return;
            }
            this.stopSpring();
            this.caught = null;
            if (toggle) {
                this.zoomTo({ scale: toggle.target.scale, x: 0, y: 0 });
                return;
            }
            this.settleTo(
                clampScale(
                    this.live.scale,
                    this.maxScale(),
                    untracked(this.settings).infiniteZoom,
                ),
                this.live.pan,
            );
        };
        if (typeof window !== 'undefined') {
            window.addEventListener('resize', onWindowResize);
        }
        inject(DestroyRef).onDestroy(() => {
            if (typeof window !== 'undefined') {
                window.removeEventListener('resize', onWindowResize);
            }
            this.run?.cancel();
            this.run = null;
            this.detachWindow?.();
            this.cancelPinchFrame();
            // The lock is claimed at pinch FORMATION — before `zoomed`
            // is true, and a toggle's first frames sit at fit with the
            // landing claimed. Destroying mid-gesture (close with
            // fingers down) must release it, or core swipe stays stood
            // down after reopen. Guarded to this wrapper's own gesture
            // so an off-window slide unmounting cannot free another
            // slide's live claim.
            if (
                this.zoomedLanding ||
                this.live.zoomed ||
                this.pinch ||
                this.panDrag
            ) {
                this.publishZoomed(false);
                this.ctx.gestureLock.claim(null);
            }
        });
    }

    /**
     * The photo is in the slide: at once for most slides, at the landing
     * of the opening flight for its first slide (the thumbnail flies
     * alone until then). Loaded or not: the thumbnail stands in for the
     * measure.
     */
    private hasImage(): boolean {
        return !!this.scaleEl()?.nativeElement.querySelector('img.lg-image');
    }

    private measure(): {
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
            this.scaleEl()?.nativeElement.querySelector<HTMLImageElement>(
                'img.lg-image',
            );
        // Before the photo loads it has no box; the thumbnail flying in
        // its place (the first slide of an origin open) is the fitted
        // size the photo takes on load, so a gesture before the load
        // measures the photo the user sees.
        const dummy = img?.offsetWidth
            ? null
            : this.scaleEl()?.nativeElement.querySelector<HTMLElement>(
                  '.lg-dummy-img',
              );
        const box = dummy ?? img;
        const slide =
            this.panEl()?.nativeElement.closest<HTMLElement>('.lg-item');
        // The components strip (thumbnails+caption) below the content
        // box vacates when zoomed — the stage-aware clamps let the
        // image ride up until its bottom edge meets the SCREEN bottom.
        const stage =
            this.panEl()?.nativeElement.closest<HTMLElement>('.lg-inner');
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
    }

    private maxScale(): number {
        const { naturalWidth, layoutImageWidth } = this.measure();
        // `naturalWidth` lies under srcset/sizes (density-corrected to
        // roughly the slot width — actual-size zoom collapses to ~1 on
        // phones); the ladder's largest candidate is the true reference.
        return getActualSizeScale(
            getActualSizeWidth(
                this.item(),
                {
                    width: window.innerWidth,
                    height: window.innerHeight,
                    dpr: window.devicePixelRatio,
                },
                naturalWidth,
            ),
            layoutImageWidth,
        );
    }

    /**
     * The pan clamped into the stage at `scale`, the image's visual box
     * measured, or `visual` (the box a twist's turn settles on, before
     * the wrapper shows it).
     */
    private clampedPan(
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
        } = this.measure();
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

    /** Live transforms — direct DOM writes, zero CD. */
    private applyLive(slice: ZoomSlice): void {
        this.live = slice;
        const pan = this.panEl()?.nativeElement;
        if (pan) {
            pan.style.transform = `translate3d(${slice.pan.x}px, ${slice.pan.y}px, 0)`;
        }
        const scaleEl = this.scaleEl()?.nativeElement;
        if (scaleEl) {
            scaleEl.style.transform = `scale3d(${slice.scale}, ${slice.scale}, 1)`;
        }
    }

    private applyPose(pose: ZoomPose): void {
        this.applyLive({
            scale: pose.scale,
            pan: { x: pose.x, y: pose.y },
            zoomed: pose.scale > 1,
        });
    }

    private getPose(): ZoomPose {
        return {
            scale: this.live.scale,
            x: this.live.pan.x,
            y: this.live.pan.y,
        };
    }

    // The outer's lg-zoomed class and the toolbar's actual-size button
    // follow the same state (vanilla toggles both in beginZoom/resetZoom).
    private publishZoomed(zoomed: boolean): void {
        this.ctx.layout.setOuterClass('lg-zoomed', zoomed);
        this.ctx.events.emit(ZOOMED_EVENT, { zoomed } as ZoomedDetail);
    }

    /**
     * The landing state, set when a motion starts (vanilla's beginZoom):
     * the outer's class, the icon, and the core's swipe standing down
     * while zoomed (2.x `touchAction`).
     */
    private setLanding(zoomed: boolean): void {
        this.zoomedLanding = zoomed;
        this.publishZoomed(zoomed);
        this.ctx.gestureLock.claim(zoomed ? 'zoomSwipe' : null);
    }

    /**
     * Stop a running spring; the image and the live state hold the pose
     * it had reached. Returns the velocity there (nothing without a
     * run), so a toggle that interrupts the spring continues the motion.
     * A toggle stopped this way is kept as caught: a tap resumes it.
     */
    private stopSpring(): ZoomVelocity | undefined {
        const running = this.run;
        if (!running) {
            return undefined;
        }
        this.run = null;
        const elapsed = running.cancel();
        // The cancel wrote the sampled frame; the closed form is exact.
        const state = getZoomStateAt(running.tracks, elapsed);
        this.applyPose(state.pose);
        this.caught = running.toggle ?? null;
        return state.velocity;
    }

    /**
     * Run springs on scale, x and y (in that order), the two wrappers
     * handed to the compositor, the first frame written at once. One run
     * at a time: a new one stops the one in flight. The commit at
     * completion is visually a no-op that lands the committed state.
     */
    private runZoom(
        tracks: FlightTrack[],
        onDone: () => void,
        toggle?: ZoomToggle,
    ): void {
        this.stopSpring();
        this.caught = null;
        this.applyPose({
            scale: tracks[0]!.from,
            x: tracks[1]!.from,
            y: tracks[2]!.from,
        });
        const started = { tracks, cancel: () => 0, toggle };
        started.cancel = runSprings(
            tracks,
            ([scale, x, y]) => this.applyPose({ scale: scale!, x: x!, y: y! }),
            () => {
                if (this.run === started) {
                    this.run = null;
                }
                onDone();
            },
            {
                elements: [
                    this.panEl()?.nativeElement,
                    this.scaleEl()?.nativeElement,
                ],
                // The compositor plays the frames; the live state follows
                // them so a reader mid-run (a tap's settle, a gesture
                // start) sees where the image is, not where the run began.
                onTick: ([scale, x, y]) => {
                    this.live = {
                        scale: scale!,
                        pan: { x: x!, y: y! },
                        zoomed: scale! > 1,
                    };
                },
            },
        );
        this.run = started;
    }

    private commit(scale: number, pan: ZoomPan): void {
        const cfg = untracked(this.settings);
        const max = this.maxScale();
        const clamped = clampScale(scale, max, cfg.infiniteZoom);
        const next = applyZoom(
            this.live,
            clamped,
            this.clampedPan(pan, clamped),
            max,
            cfg.infiniteZoom,
        );
        this.applyLive(next);
        this.setLanding(next.zoomed);
    }

    /**
     * Take the image to `target` on springs from the pose it shows (a
     * toggle: a double tap, a double click, the zoom buttons, actual
     * size), continuing with `velocity` when the toggle interrupted a
     * running spring. The landing state shows at once; the committed
     * state lands at rest. With motion reduced the target is written at
     * once.
     */
    private zoomTo(target: ZoomPose, velocity?: ZoomVelocity): void {
        const pan = { x: target.x, y: target.y };
        this.setLanding(target.scale > 1);
        if (untracked(this.settings).motion === 'reduced') {
            this.stopSpring();
            this.caught = null;
            this.commit(target.scale, pan);
            return;
        }
        this.runZoom(
            getZoomToggleTracks(this.getPose(), target, velocity),
            () => this.commit(target.scale, pan),
            { target },
        );
    }

    /**
     * Spring from the pose shown into the bounds at `scale` (a tap that
     * held a release mid-glide, a cancelled pointer, a relayout),
     * `velocity` seeding the pan and a soft bounce where the clamp cut
     * its glide.
     */
    private settleTo(
        scale: number,
        glide: ZoomPan,
        velocity: ZoomPan = { x: 0, y: 0 },
        visual?: { width: number; height: number },
    ): void {
        const pan = this.clampedPan(glide, scale, visual);
        this.setLanding(scale > 1);
        this.runZoom(
            [
                {
                    ...MOTION_SPRINGS.glide,
                    ...SCALE_REST,
                    from: this.live.scale,
                    velocity: 0,
                    target: scale,
                },
                {
                    ...MOTION_SPRINGS.glide,
                    from: this.live.pan.x,
                    velocity: velocity.x,
                    target: pan.x,
                    dampingRatio: pan.x !== glide.x ? SPRING_BOUNCE_DAMPING : 1,
                },
                {
                    ...MOTION_SPRINGS.glide,
                    from: this.live.pan.y,
                    velocity: velocity.y,
                    target: pan.y,
                    dampingRatio: pan.y !== glide.y ? SPRING_BOUNCE_DAMPING : 1,
                },
            ],
            () => this.commit(scale, pan),
        );
    }

    private reset(): void {
        this.stopSpring();
        this.caught = null;
        this.pointers.clear();
        this.pinch?.gesture?.cancel();
        this.pinch = null;
        this.cancelPinchFrame();
        this.panDrag = null;
        this.detachWindow?.();
        this.detachWindow = null;
        this.applyLive(initialZoomSlice);
        this.setLanding(false);
    }

    private stepZoom(delta: number): void {
        // A spring in flight (a settle, a release, another toggle) hands
        // its pose and velocity on: the toggle continues the motion.
        const velocity = this.stopSpring();
        this.caught = null;
        const previous = this.live;
        const target = clampScale(
            previous.scale + delta,
            this.maxScale(),
            untracked(this.settings).infiniteZoom,
        );
        // Zoom about the center: the pan scales with the ratio.
        const pan = this.clampedPan(
            getPointZoomPan(
                { x: 0, y: 0 },
                previous.pan,
                previous.scale,
                target,
            ),
            target,
        );
        this.zoomTo({ scale: target, x: pan.x, y: pan.y }, velocity);
    }

    private toggleActualSize(point: ZoomPan): void {
        const velocity = this.stopSpring();
        this.caught = null;
        // The second tap of a double tap opened a pan session; the double
        // tap is the gesture, so that session ends here: its move and
        // release must not write over the toggle.
        this.panDrag = null;
        const previous = this.live;
        if (this.zoomedLanding) {
            this.zoomTo({ scale: 1, x: 0, y: 0 }, velocity);
            return;
        }
        const target = clampScale(this.maxScale(), this.maxScale(), true);
        const pan = this.clampedPan(
            getPointZoomPan(point, previous.pan, previous.scale, target),
            target,
        );
        this.zoomTo({ scale: target, x: pan.x, y: pan.y }, velocity);
    }

    private eventPoint(event: { clientX: number; clientY: number }): ZoomPan {
        // Anchor to the gesture-STABLE inner box, not the slide: the
        // slide's rect equals it at rest, but the slide itself
        // transforms during core drags/nav springs — measuring against
        // it would leak the drag displacement 1:1 into the fused pinch
        // pan when a pinch starts mid-drag.
        const stage =
            this.panEl()?.nativeElement.closest<HTMLElement>('.lg-inner');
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
     * latest positions. Each finger's pointermove arrives on its own, so
     * a frame computed on every event sees one finger moved and the
     * other not yet: the midpoint zigzags by half a step, the lock
     * re-bases on the zigzag, the image wobbles with it, and the release
     * reads it as momentum. Pointer events are frame-aligned, so the
     * frame costs no latency. Only the tracked pair drives the pinch; a
     * member that just lifted is handled by onUp's re-baseline.
     */
    private applyPinchFrame(): void {
        const pinch = this.pinch;
        if (!pinch) {
            return;
        }
        const a = this.pointers.get(pinch.ids[0]);
        const b = this.pointers.get(pinch.ids[1]);
        if (!a || !b) {
            return;
        }
        const cfg = untracked(this.settings);
        const distance = getPointerDistance(a, b);
        const currentMid = this.eventPoint({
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
            cfg.pinchToClose && cfg.closable && pinch.maxGestureScale <= 1;
        if (twisted && !wasTwisted) {
            // The twist locks: the projection re-bases on the pose
            // shown, so the pan the twist frees continues from the
            // walled one instead of jumping to where the free
            // projection would have put it; and the band under fit
            // stays what it was.
            pinch.freeUnderFit = closeArmed;
            pinch.startDistance = distance;
            pinch.startMid = currentMid;
            pinch.startPan = this.live.pan;
            pinch.startScale = this.live.scale;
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
            this.caught = null;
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
            this.maxScale(),
            cfg.infiniteZoom,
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
        // feature's wrapper takes the angle, the pan keeps the image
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
        this.applyLive({
            ...this.live,
            scale,
            pan: shown,
            zoomed: scale > 1,
        });
    }

    private schedulePinchFrame(): void {
        if (this.pinchFrame !== null) {
            return;
        }
        this.pinchFrame = requestAnimationFrame(() => {
            this.pinchFrame = null;
            this.applyPinchFrame();
        });
    }

    private cancelPinchFrame(): void {
        if (this.pinchFrame === null) {
            return;
        }
        cancelAnimationFrame(this.pinchFrame);
        this.pinchFrame = null;
    }

    /** A release reads the fingers' final positions: a pending frame applies first. */
    private flushPinchFrame(): void {
        if (this.pinchFrame === null) {
            return;
        }
        this.cancelPinchFrame();
        this.applyPinchFrame();
    }

    private attachWindowListeners(): void {
        if (this.detachWindow) {
            return;
        }
        const onMove = (event: PointerEvent): void => {
            if (!this.pointers.has(event.pointerId)) {
                return;
            }
            this.pointers.set(event.pointerId, {
                x: event.clientX,
                y: event.clientY,
            });
            const tap = this.tap;
            if (
                tap &&
                !tap.moved &&
                tap.pointerId === event.pointerId &&
                tapHasMoved(tap, event.clientX, event.clientY)
            ) {
                tap.moved = true;
            }
            const second = this.secondTap;
            if (
                second &&
                second.pointerId === event.pointerId &&
                tapHasMoved(second, event.clientX, event.clientY)
            ) {
                // A pan, not a tap.
                this.secondTap = null;
            }
            const pinch = this.pinch;
            if (pinch && this.pointers.size >= 2) {
                this.schedulePinchFrame();
                return;
            }
            const drag = this.panDrag;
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
                } = this.measure();
                const bounds = getPanBounds(
                    imageWidth,
                    imageHeight,
                    containerWidth,
                    containerHeight,
                    this.live.scale,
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
                this.applyLive({ ...this.live, pan });
            }
        };
        const onUp = (event: PointerEvent): void => {
            if (!this.pointers.has(event.pointerId)) {
                return;
            }
            this.flushPinchFrame();
            this.pointers.delete(event.pointerId);
            if (this.tap?.pointerId === event.pointerId) {
                this.tap.lifted = true;
            }
            const second = this.secondTap;
            if (second?.pointerId === event.pointerId) {
                this.secondTap = null;
                if (
                    event.type === 'pointerup' &&
                    completesDoubleTap(second, Date.now())
                ) {
                    // The double tap: the toggle, anchored at the tap.
                    // The pan session this finger opened ends with it.
                    this.lastTouchToggle = Date.now();
                    this.toggleActualSize(
                        this.eventPoint({
                            clientX: second.x,
                            clientY: second.y,
                        }),
                    );
                }
            }
            const endedPinch = this.pinch;
            if (
                endedPinch &&
                endedPinch.ids.includes(event.pointerId) &&
                this.pointers.size >= 2
            ) {
                // A pair finger lifted while another finger rests:
                // re-baseline onto the surviving pair — silently
                // re-pairing to map order would leap the midpoint 1:1
                // and poison the release velocity.
                const survivor =
                    endedPinch.ids[0] === event.pointerId
                        ? endedPinch.ids[1]
                        : endedPinch.ids[0];
                const otherId = [...this.pointers.keys()].find(
                    (id) => id !== survivor,
                )!;
                const a = this.pointers.get(survivor)!;
                const b = this.pointers.get(otherId)!;
                const mid = this.eventPoint({
                    clientX: (a.x + b.x) / 2,
                    clientY: (a.y + b.y) / 2,
                });
                endedPinch.ids = [survivor, otherId];
                endedPinch.startDistance = getPointerDistance(a, b);
                endedPinch.startScale = this.live.scale;
                endedPinch.startPan = this.live.pan;
                endedPinch.startMid = mid;
                endedPinch.lastMid = mid;
                endedPinch.midSamples = [{ x: mid.x, y: mid.y, t: Date.now() }];
                // The twist carries on from the new line, its turn kept.
                const angle = getPointerAngle(a, b);
                endedPinch.twist = {
                    base: angle - getTwistDelta(endedPinch.twist),
                    last: angle,
                    locked: endedPinch.twist.locked,
                    offset: 0,
                };
                endedPinch.angleSamples = [{ x: angle, y: 0, t: Date.now() }];
                return;
            }
            if (endedPinch && !endedPinch.ids.includes(event.pointerId)) {
                // A resting extra finger lifted — the pinch continues.
                return;
            }
            if (endedPinch && this.pointers.size < 2) {
                this.pinch = null;
                this.cancelPinchFrame();
                // The twist settles first: the release math below
                // projects the pan through the pose its turn lands on,
                // with the quarter turn and the refit it brings.
                const cancelled = event.type !== 'pointerup';
                const twisted = !!endedPinch.gesture && endedPinch.twist.locked;
                let settled: { angle: number; fit: number } | undefined;
                if (endedPinch.gesture) {
                    if (cancelled || !endedPinch.locked) {
                        endedPinch.gesture.cancel();
                    } else {
                        // A pinch that never twisted hands no angular
                        // momentum over: its drift would wobble the photo.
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
                          const layout = this.measure();
                          return getRotatedVisualSizeFor(
                              layout.layoutImageWidth,
                              layout.layoutImageHeight,
                              settled.angle,
                              settled.fit,
                          );
                      })()
                    : undefined;
                const held = this.caught;
                if (!endedPinch.locked && held) {
                    // Two fingers that never pinched: the toggle they
                    // caught goes on, as after a tap.
                    this.caught = null;
                    this.zoomTo(held.target);
                } else {
                    const cfg = untracked(this.settings);
                    const midVelocity = getWindowedVelocity(
                        endedPinch.midSamples,
                        Date.now(),
                    );
                    if (
                        shouldCloseOnPinch({
                            scale: this.live.scale,
                            maxGestureScale: endedPinch.maxGestureScale,
                            pinchToClose: cfg.pinchToClose,
                            closable: cfg.closable,
                            twisted,
                        })
                    ) {
                        // The close flight continues from the pinched pose
                        // with the midpoint's velocity: the image is centred
                        // in the slide, so the zoom's scale and pan are the
                        // slide's. The close strips the zoom styles before
                        // the slide's first flight frame paints, so nothing
                        // snaps back to fit first.
                        this.ctx.gestureLock.claim(null);
                        this.ctx.gestureLock.closeFling = {
                            pose: this.getPose(),
                            velocity: midVelocity,
                        };
                        this.ctx.actions.closeGallery();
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
                        this.live.scale,
                        this.maxScale(),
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
                    this.settleTo(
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
            const drag = this.panDrag;
            if (drag && event.pointerId === drag.pointerId) {
                this.panDrag = null;
                const held = this.caught;
                this.caught = null;
                if (held && !drag.moved) {
                    // The touch caught a toggle and never dragged: a tap
                    // lets it finish, toward the target it had.
                    this.zoomTo(held.target);
                } else if (held) {
                    // The finger had the toggle's pan; its scale finishes
                    // now, to the target the toggle had, the pan carried
                    // along (the image point under the stage centre kept)
                    // and clamped at that scale.
                    const velocity =
                        event.type === 'pointerup'
                            ? getWindowedVelocity(drag.samples, Date.now())
                            : { x: 0, y: 0 };
                    const current = this.live.pan;
                    const scale = held.target.scale;
                    const pan = this.clampedPan(
                        getPointZoomPan(
                            { x: 0, y: 0 },
                            {
                                x: current.x + project(velocity.x),
                                y: current.y + project(velocity.y),
                            },
                            this.live.scale,
                            scale,
                        ),
                        scale,
                    );
                    this.zoomTo(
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
                    const current = this.live.pan;
                    this.settleTo(
                        clampScale(
                            this.live.scale,
                            this.maxScale(),
                            untracked(this.settings).infiniteZoom,
                        ),
                        {
                            x: current.x + project(velocity.x),
                            y: current.y + project(velocity.y),
                        },
                        velocity,
                    );
                }
            }
            if (this.pointers.size === 0) {
                this.detachWindow?.();
                this.detachWindow = null;
            }
        };
        window.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        this.detachWindow = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
    }

    protected onPointerDown(event: PointerEvent): void {
        if (!this.enabled() || !this.isCurrent() || !this.hasImage()) {
            return;
        }
        this.pointers.set(event.pointerId, {
            x: event.clientX,
            y: event.clientY,
        });
        // Every insert gets its removal path: onUp/onCancel must be live
        // for this pointer or the ledger leaks a phantom that corrupts
        // the next gesture.
        this.attachWindowListeners();

        if (this.pointers.size === 2 && event.pointerType === 'touch') {
            // The forming pinch takes over whatever was settling; a
            // caught toggle stays caught until the pinch locks (two
            // fingers that never pinch let it go on).
            this.stopSpring();
            const ids = [...this.pointers.keys()] as [number, number];
            const [a, b] = [...this.pointers.values()];
            const startMid = this.eventPoint({
                clientX: (a!.x + b!.x) / 2,
                clientY: (a!.y + b!.y) / 2,
            });
            // The rotate feature's twist, when offered: its begin lands
            // a turn in flight, so the box below measures the resting
            // pose.
            const gesture = this.ctx.rotateGesture.current;
            const resting = gesture?.begin(this.index());
            const angle = getPointerAngle(a!, b!);
            this.pinch = {
                ids,
                locked: false,
                startDistance: getPointerDistance(a!, b!),
                startScale: this.live.scale,
                startPan: this.live.pan,
                startMid,
                maxGestureScale: this.live.scale,
                lastMid: startMid,
                midSamples: [{ x: startMid.x, y: startMid.y, t: Date.now() }],
                box: this.measure(),
                gesture: resting ? gesture : null,
                gestureStart: resting ?? { angle: 0, fit: 1 },
                twist: startTwist(angle),
                angleSamples: [{ x: angle, y: 0, t: Date.now() }],
                freeUnderFit: false,
            };
            this.panDrag = null;
            this.tap = null;
            this.secondTap = null;
            this.ctx.gestureLock.claim('pinch');
            return;
        }

        // The double tap for touch (mouse uses dblclick), gated to the
        // image itself (2.x `hasClass('lg-image')`), as the platform's
        // own: the touch before was a tap (it lifted without
        // travelling), this one lands near it soon after, and the toggle
        // fires when it lifts still (onUp). A second touch that travels
        // is a pan from its first move: the pan session below opens as
        // usual. So a quick second pan, a tap that stops a glide and the
        // pan after it, or two flicks in a row never toggle the zoom.
        if (
            event.pointerType === 'touch' &&
            this.pointers.size === 1 &&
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
            if (isDoubleTap(this.tap, point)) {
                this.tap = null;
                this.secondTap = point;
                // 2.x prevents the second touchstart's default: without
                // this the browser synthesizes click + dblclick after
                // the double tap, and onDoubleClick toggles straight
                // back to fit.
                event.preventDefault();
            } else {
                this.secondTap = null;
                this.tap = point;
            }
        } else {
            this.tap = null;
            this.secondTap = null;
        }

        // Grab-in-flight: a touch or a press on a zoomed photo holds a
        // running spring where it is; a toggle it caught resumes on a
        // tap, a drag keeps the catch. A tap on an un-zoomed image must
        // not kill the under-fit reset spring — nothing would restore
        // the stranded position.
        if (this.live.zoomed && this.pointers.size === 1) {
            this.stopSpring();
            event.stopPropagation();
            this.panDrag = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                moved: false,
                slop: event.pointerType === 'touch' ? ZOOM_SWIPE_SLOP : 0,
                samples: [
                    { x: event.clientX, y: event.clientY, t: Date.now() },
                ],
                startPan: this.live.pan,
            };
        }
    }

    protected onDoubleClick(event: MouseEvent): void {
        if (!this.enabled() || !this.isCurrent() || !this.hasImage()) {
            return;
        }
        if (!isImageTarget(event.target)) {
            return;
        }
        // Synthesized dblclick trailing a touch double-tap (belt for
        // browsers that fire it despite the canceled pointerdown).
        if (Date.now() - this.lastTouchToggle < 700) {
            return;
        }
        this.toggleActualSize(this.eventPoint(event));
    }
}

/**
 * `lg-use-transition-for-zoom` while registered (React `usePlugin`
 * twin). Decorative in v3 (the zoom wrappers animate on springs; 2.x
 * CSS targeted .lg-img-wrap/.lg-image) — kept as a public CSS hook
 * so consumer stylesheets can target zoom-enabled galleries.
 */
@Injectable()
export class LgZoomInitService {
    constructor() {
        const ctx = inject(LG_PLUGIN_CONTEXT);
        effect((onCleanup) => {
            const enabled = !!(ctx.settings() as { zoom?: boolean }).zoom;
            ctx.layout.setOuterClass('lg-use-transition-for-zoom', enabled);
            onCleanup(() =>
                ctx.layout.setOuterClass('lg-use-transition-for-zoom', false),
            );
        });
    }
}

export function withZoom(
    options: Partial<ZoomSettings> = {},
): LgFeature<ZoomSettings> {
    return {
        name: 'zoom',
        defaults: zoomSettings,
        options,
        slots: {
            toolbar: LgZoomToolbarComponent,
            slideWrapper: LgZoomWrapperComponent,
        },
        providers: [
            LgZoomInitService,
            {
                provide: LG_FEATURE_INIT,
                useExisting: LgZoomInitService,
                multi: true,
            },
        ],
    };
}
