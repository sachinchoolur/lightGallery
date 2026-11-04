import {
    MOTION_SPRINGS,
    SCALE_REST,
    SPRING_BOUNCE_DAMPING,
    clampPanToStage,
    fitImageSize,
    getActualSizeScale as getNaturalSizeScale,
    getActualSizeWidth,
    getPanBounds,
    getRubberBand,
    rubberBandPanToStage,
    getPointZoomPan,
    getPointerAngle,
    getRotatedVisualSize,
    getRotatedVisualSizeFor,
    getPinchScale,
    getTwistDelta,
    getTwoFingerPan,
    moveTwist,
    startTwist,
    getZoomStateAt,
    getZoomToggleTracks,
    shouldCloseOnPinch,
    getPointerDistance,
    getWindowedVelocity,
    project,
    pushVelocitySample,
    completesDoubleTap,
    isDoubleTap,
    tapHasMoved,
    type TapRecord,
    type FlightTrack,
    type RotateGesture,
    type TwistState,
    type Velocity,
    type VelocitySample,
    type ZoomPose,
    type ZoomVelocity,
    zoomDefaultIcons,
} from '@lightgallery/headless';

import { runSprings } from '../../lg-spring-runner';

import { ZoomSettings, zoomSettings } from './lg-zoom-settings';
import { LgQuery, lgQuery } from '../../lgQuery';
import { LightGallery } from '../../lightgallery';
import { lGEvents } from '../../lg-events';

interface Coords {
    x: number;
    y: number;
}

interface DragAllowedAxises {
    allowX: boolean;
    allowY: boolean;
}
interface ZoomTouchEvent {
    pageX: number;
    touches: { pageY: number; pageX: number }[];
    pageY: number;
}
interface PossibleCords {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

/**
 * How far a finger travels on a zoomed photo before it is a pan, px.
 * The origin is re-based by this much when it locks, so the photo never
 * jumps the slop in one frame.
 */
const ZOOM_SWIPE_SLOP = 15;

/**
 * How far two fingers' spread changes before it is a pinch, px. The
 * start spread and midpoint are re-based when it locks.
 */
const PINCH_SLOP = 5;

const clampSlop = (delta: number): number =>
    Math.sign(delta) * Math.min(Math.abs(delta), ZOOM_SWIPE_SLOP);

/** A toggle's destination: where it lands, and whether the natural-px swap follows. */
interface ZoomToggle {
    target: ZoomPose;
    swap: boolean;
}

/**
 * Write a pose: the image scales (and the dummy image, while an origin
 * open still shows it), the wrap pans.
 */
function writeZoomPose(
    wrap: HTMLElement | undefined,
    image: HTMLElement | undefined,
    dummy: HTMLElement | undefined,
    pose: ZoomPose,
): void {
    const scale = `scale3d(${pose.scale}, ${pose.scale}, 1)`;
    if (image) {
        image.style.transform = scale;
    }
    if (dummy) {
        dummy.style.transform = scale;
    }
    if (wrap) {
        wrap.style.transform = `translate3d(${pose.x}px, ${pose.y}px, 0)`;
    }
}

export default class Zoom {
    private core: LightGallery;
    private settings: ZoomSettings;
    private $LG!: LgQuery;
    private imageReset!: number | boolean;
    zoomableTimeout: any;
    /** The slide the zoom shown belongs to (a pinch's, a toggle's), -1 at fit. */
    private zoomIndex = -1;
    positionChanged!: boolean;
    pageX!: number;
    pageY!: number;
    scale!: number;

    containerRect!: ClientRect;
    dragAllowedAxises!: DragAllowedAxises;
    top!: number;
    left!: number;
    scrollTop!: number;
    /**
     * The spring in flight (a toggle, a release, a settle): its tracks,
     * so whatever interrupts it reads the pose and velocity from the
     * closed form and continues from there; its writer, bound to the
     * slide it started on; and its cancel.
     */
    private run?: {
        tracks: FlightTrack[];
        write: (pose: ZoomPose) => void;
        cancel: () => number;
        toggle?: ZoomToggle;
    };
    /**
     * A toggle a touch caught mid-flight: the finger holds the image
     * where it is; a tap resumes the toggle, a drag or a pinch keeps
     * the catch.
     */
    private caught?: ZoomToggle;
    constructor(instance: LightGallery, $LG: LgQuery) {
        // get lightGallery core plugin instance
        this.core = instance;
        this.$LG = $LG;

        this.settings = { ...zoomSettings, ...this.core.settings };

        return this;
    }

    // Append Zoom controls. Actual size, Zoom-in, Zoom-out
    buildTemplates(): void {
        // Zoom in/out and actual size repeat pinch and double-tap; touch
        // devices leave them out through mobileSettings.
        const gestureButtons = this.core.settings.showGestureButtons !== false;
        let zoomIcons =
            gestureButtons && this.settings.showZoomInOutIcons
                ? `<button id="${this.core.getIdName(
                      'lg-zoom-in',
                  )}" type="button" aria-label="${
                      this.settings.zoomPluginStrings?.zoomIn ??
                      this.core.settings.strings.zoomIn
                  }" class="lg-zoom-in lg-icon"></button><button id="${this.core.getIdName(
                      'lg-zoom-out',
                  )}" type="button" aria-label="${
                      this.settings.zoomPluginStrings?.zoomOut ??
                      this.core.settings.strings.zoomOut
                  }" class="lg-zoom-out lg-icon"></button>`
                : '';

        if (gestureButtons && this.settings.actualSize) {
            zoomIcons += `<button id="${this.core.getIdName(
                'lg-actual-size',
            )}" type="button" aria-label="${
                this.settings.zoomPluginStrings?.viewActualSize ??
                this.core.settings.strings.viewActualSize
            }" class="${
                this.settings.actualSizeIcons.zoomIn
            } lg-icon"></button>`;
        }

        this.core.outer.addClass('lg-use-transition-for-zoom');

        this.core.$toolbar.first().append(zoomIcons);
    }

    /**
     * @desc Enable zoom option only once the image is completely loaded
     * If zoomFromOrigin is true, Zoom is enabled once the dummy image has been inserted
     *
     * Zoom styles are defined under lg-zoomable CSS class.
     */
    enableZoom(event: CustomEvent): void {
        // delay will be 0 except first time
        let _speed = this.settings.enableZoomAfter + event.detail.delay;

        // set _speed value 0 if gallery opened from direct url and if it is first slide
        if (
            this.$LG('body').first().hasClass('lg-from-hash') &&
            event.detail.delay
        ) {
            // will execute only once
            _speed = 0;
        } else {
            // Remove lg-from-hash to enable starting animation.
            this.$LG('body').first().removeClass('lg-from-hash');
        }

        this.zoomableTimeout = setTimeout(() => {
            if (!this.isImageSlide(this.core.index)) {
                return;
            }
            this.core.getSlideItem(event.detail.index).addClass('lg-zoomable');
            if (event.detail.index === this.core.index) {
                this.setZoomEssentials();
            }
        }, _speed + 30);
    }

    enableZoomOnSlideItemLoad(): void {
        // Add zoomable class
        this.core.LGel.on(
            `${lGEvents.slideItemLoad}.zoom`,
            this.enableZoom.bind(this),
        );
    }

    getDragCords(e: MouseEvent): Coords {
        return {
            x: e.pageX,
            y: e.pageY,
        };
    }
    getSwipeCords(e: TouchEvent): Coords {
        const x = e.touches[0].pageX;
        const y = e.touches[0].pageY;
        return {
            x,
            y,
        };
    }

    getDragAllowedAxises(scale: number, scaleDiff?: number): DragAllowedAxises {
        if (!this.containerRect) {
            return {
                allowX: false,
                allowY: false,
            };
        }
        const box = this.getImageBox();

        let height = 0;
        let width = 0;
        const rect = box.rect;
        if (scale) {
            const visual = this.getVisualImageSize(
                box.image,
                box.width,
                box.height,
            );
            height = visual.height * scale;
            width = visual.width * scale;
        } else if (scaleDiff) {
            height = rect.height + scaleDiff * rect.height;
            width = rect.width + scaleDiff * rect.width;
        } else if (this.core.currentImageSize) {
            // Rendered size, transform-independent: the actual-size
            // machinery rewrites the element's layout after a zoom
            // (reset-transition !important transform, natural-px swap),
            // so a rect read races it, the fitted size scaled by the
            // live zoom is stable in every mode.
            const visual = this.getVisualImageSize(
                box.image,
                this.core.currentImageSize.width,
                this.core.currentImageSize.height,
            );
            height = visual.height * this.scale;
            width = visual.width * this.scale;
        } else {
            height = rect.height;
            width = rect.width;
        }
        const allowY = height > this.containerRect.height;
        const allowX = width > this.containerRect.width;
        return {
            allowX,
            allowY,
        };
    }

    setZoomEssentials(): void {
        this.containerRect = this.core.$content.get().getBoundingClientRect();
    }

    /**
     * @desc Image zoom: the target scale and the pan that keeps the
     * anchor point (the tap, or the stage centre) where it is, then the
     * springs that take the image there.
     *
     * @param scale - The scale to land on
     * @param scaleDiff - Its difference from the scale shown
     * @param reposition - Clamp the pan into the stage bounds
     * @param resetToMax - Swap the image to its natural pixels at rest
     * @param velocity - The velocity of a spring the toggle interrupted
     */
    zoomImage(
        scale: number,
        scaleDiff: number,
        reposition: boolean,
        resetToMax: boolean,
        velocity?: ZoomVelocity,
    ): void {
        if (!this.containerRect || Math.abs(scaleDiff) <= 0) return;

        const offsetX = this.containerRect.width / 2 + this.containerRect.left;

        const offsetY =
            this.containerRect.height / 2 +
            this.containerRect.top +
            this.scrollTop;

        let originalX;
        let originalY;

        if (scale === 1) {
            this.positionChanged = false;
        }

        if (this.positionChanged) {
            // A gesture or a rotate asks for a fresh origin, derived from
            // the pan at the scale shown. A scale of 0 would hand pageX
            // and pageY NaN, which voids the transform string outright,
            // so the pan silently stopped tracking until something else
            // reset it. No previous scale means no previous offset.
            const previousScale = this.scale;
            originalX = previousScale ? this.left / previousScale : 0;
            originalY = previousScale ? this.top / previousScale : 0;
            this.pageX = offsetX - originalX;
            this.pageY = offsetY - originalY;

            this.positionChanged = false;
        }

        let x;
        let y;
        let _x = offsetX - this.pageX;
        let _y = offsetY - this.pageY;

        if (scale - scaleDiff > 1) {
            const scaleVal = (scale - scaleDiff) / Math.abs(scaleDiff);
            _x =
                (scaleDiff < 0 ? -_x : _x) +
                this.left * (scaleVal + (scaleDiff < 0 ? -1 : 1));
            _y =
                (scaleDiff < 0 ? -_y : _y) +
                this.top * (scaleVal + (scaleDiff < 0 ? -1 : 1));
            x = _x / scaleVal;
            y = _y / scaleVal;
        } else {
            const scaleVal = (scale - scaleDiff) * scaleDiff;
            x = _x * scaleVal;
            y = _y * scaleVal;
        }

        if (reposition) {
            // Clamp with the shared bounds, the same ones the release
            // settle and every pinch run through. The local window is
            // wider than those on an axis the image barely overflows, so
            // a zoom aimed near an edge parked the image where the next
            // tap immediately yanked it back from — a wide, short image
            // zoomed near its bottom edge jumped up on the following
            // tap.
            const clamped = this.clampPinchPan({ x, y }, scale);
            x = clamped.x;
            y = clamped.y;
        }

        this.zoomTo({ scale, x, y }, resetToMax, velocity);
    }

    /** The pose the image shows: the live scale and pan. */
    private getPose(): ZoomPose {
        return { scale: this.scale, x: this.left, y: this.top };
    }

    /** Whether the current slide's real image is in the DOM. */
    private hasImage(): boolean {
        return !!this.core
            .getSlideItem(this.core.index)
            .find('.lg-image')
            .first()
            .get();
    }

    /**
     * The photo's box: the image and its layout size and rect. While
     * the first slide's dummy stands in (the real image lands with the
     * flight and has no layout until it loads), the dummy's size and
     * rect, the fitted box the image takes on load, so a pinch or a
     * tap before the load clamps against the photo the user sees.
     */
    private getImageBox(): {
        image: HTMLElement;
        width: number;
        height: number;
        rect: DOMRect;
    } {
        const $item = this.core.getSlideItem(this.core.index);
        const image = $item.find('.lg-image').first().get() as HTMLElement;
        const dummy = image.offsetWidth
            ? undefined
            : ($item.find('.lg-dummy-img').first().get() as
                  | HTMLElement
                  | undefined);
        const box = dummy ?? image;
        return {
            image,
            width: box.offsetWidth,
            height: box.offsetHeight,
            rect: box.getBoundingClientRect(),
        };
    }

    /**
     * Take the image to `target` on springs from the pose it shows (a
     * toggle: a double tap, a double click, the zoom buttons, actual
     * size), continuing with `velocity` when the toggle interrupted a
     * running spring. At rest a zoom back to fit strips the zoom styles
     * and a zoom that reaches actual size swaps the image to its natural
     * pixels. With motion reduced the target is written at once.
     */
    private zoomTo(
        target: ZoomPose,
        swap: boolean,
        velocity?: ZoomVelocity,
    ): void {
        const land = () => {
            if (target.scale <= 1) {
                this.resetZoom();
            } else if (swap) {
                this.setZoomImageSize();
            }
        };
        if (this.core.settings.motion === 'reduced') {
            this.stopZoomSpring();
            this.caught = undefined;
            this.left = target.x;
            this.top = target.y;
            this.setZoomStyles(target);
            land();
            return;
        }
        this.runZoom(
            getZoomToggleTracks(this.getPose(), target, velocity),
            land,
            {
                target,
                swap,
            },
        );
    }

    /**
     * Run springs on scale, x and y (in that order) for the current
     * slide, the wrap and the image handed to the compositor. One run
     * at a time: a new one stops the one in flight.
     */
    private runZoom(
        tracks: FlightTrack[],
        onDone: () => void,
        toggle?: ZoomToggle,
    ): void {
        this.stopZoomSpring();
        this.caught = undefined;
        const $item = this.core.getSlideItem(this.core.index);
        const wrap = $item.find('.lg-img-wrap').first().get() as
            | HTMLElement
            | undefined;
        const image = $item.find('.lg-image').first().get() as
            | HTMLElement
            | undefined;
        const dummy = this.core.outer
            .find('.lg-current .lg-dummy-img')
            .first()
            .get() as HTMLElement | undefined;
        const write = (pose: ZoomPose) => {
            this.scale = pose.scale;
            this.left = pose.x;
            this.top = pose.y;
            writeZoomPose(wrap, image, dummy, pose);
        };
        // The first frame is the pose shown, written at once.
        write({
            scale: tracks[0]!.from,
            x: tracks[1]!.from,
            y: tracks[2]!.from,
        });
        const run = { tracks, write, cancel: () => 0, toggle };
        run.cancel = runSprings(
            tracks,
            ([scale, x, y]) => write({ scale: scale!, x: x!, y: y! }),
            () => {
                if (this.run === run) {
                    this.run = undefined;
                }
                onDone();
            },
            {
                elements: [wrap, image, dummy],
                // The compositor plays the frames; the state follows them
                // so a reader mid-run (a tap's settle, a gesture start)
                // sees where the image is, not where the run began.
                onTick: ([scale, x, y]) => {
                    this.scale = scale!;
                    this.left = x!;
                    this.top = y!;
                },
            },
        );
        this.run = run;
    }

    resetImageTranslate(index: number): void {
        if (!this.isImageSlide(index)) {
            return;
        }
        const $image = this.core.getSlideItem(index).find('.lg-image').first();
        this.imageReset = false;
        $image.removeClass(
            'reset-transition reset-transition-y reset-transition-x',
        );
        this.core.outer.removeClass('lg-actual-size');
        $image.css('width', 'auto').css('height', 'auto');
        setTimeout(() => {
            $image.removeClass('no-transition');
        }, 10);
    }

    setZoomImageSize(delay = 0): void {
        const $image = this.core
            .getSlideItem(this.core.index)
            .find('.lg-image')
            .first();

        // The natural-px swap runs once the zoom springs rest (every
        // caller lands first). Both timers stand down if a NEW gesture
        // grabbed the image meanwhile: swapping to natural px (and the
        // reset-transition !important rules) mid-pinch freezes the
        // visible zoom and corrupts the release clamp's layout
        // measurements.
        setTimeout(() => {
            if (this.core.touchAction) {
                return;
            }
            const actualSizeScale = this.getCurrentImageActualSizeScale();

            if (this.scale >= actualSizeScale) {
                $image.addClass('no-transition');
                this.imageReset = true;
            }
        }, delay);

        setTimeout(() => {
            if (this.core.touchAction) {
                return;
            }
            const actualSizeScale = this.getCurrentImageActualSizeScale();

            if (this.scale >= actualSizeScale) {
                const dragAllowedAxises = this.getDragAllowedAxises(this.scale);

                // The natural-px swap uses the same actual-size
                // reference as the scale, `naturalWidth` is density-
                // corrected under srcset/sizes and would swap to
                // roughly the fitted size. Height follows the rendered
                // aspect ratio (ratios don't lie).
                const image = $image.get() as HTMLImageElement;
                const referenceWidth = this.getNaturalWidth(this.core.index);
                const referenceHeight =
                    image.naturalWidth > 0
                        ? (referenceWidth * image.naturalHeight) /
                          image.naturalWidth
                        : image.naturalHeight;
                $image
                    .css('width', referenceWidth + 'px')
                    .css('height', referenceHeight + 'px');

                this.core.outer.addClass('lg-actual-size');

                if (dragAllowedAxises.allowX && dragAllowedAxises.allowY) {
                    $image.addClass('reset-transition');
                } else if (
                    dragAllowedAxises.allowX &&
                    !dragAllowedAxises.allowY
                ) {
                    $image.addClass('reset-transition-x');
                } else if (
                    !dragAllowedAxises.allowX &&
                    dragAllowedAxises.allowY
                ) {
                    $image.addClass('reset-transition-y');
                }
            }
        }, delay + 50);
    }

    /**
     * @desc apply scale3d to image and translate to image wrap
     * @param {style} X,Y and scale
     */
    setZoomStyles(style: { x: number; y: number; scale: number }): void {
        const $item = this.core.getSlideItem(this.core.index);
        this.scale = style.scale;
        writeZoomPose(
            $item.find('.lg-img-wrap').first().get() as HTMLElement | undefined,
            $item.find('.lg-image').first().get() as HTMLElement | undefined,
            this.core.outer.find('.lg-current .lg-dummy-img').first().get() as
                | HTMLElement
                | undefined,
            style,
        );
    }

    /**
     * @param index - Index of the current slide
     * @param event - event will be available only if the function is called on clicking/taping the imags
     */
    setActualSize(index: number, event?: ZoomTouchEvent): void {
        const currentItem = this.core.galleryItems[this.core.index];
        // Allow zoom only on image
        // The photo lands with the first slide's flight: until then there
        // is nothing to zoom; from then on the toggle works, loaded or
        // not (the dummy standing in is scaled along).
        if (!currentItem.src || !this.hasImage()) {
            return;
        }
        // A spring in flight (a settle, a release, another toggle) hands
        // its pose and velocity on: the toggle continues the motion.
        const velocity = this.stopZoomSpring();
        // The second tap also started a pan session (the swipe handler
        // runs first on a zoomed photo); the double tap is the gesture,
        // so that session ends here: its move and release must not
        // write over the toggle or settle it mid-flight.
        if (this.core.touchAction === 'zoomSwipe') {
            this.core.touchAction = undefined;
        }
        this.resetImageTranslate(index);
        const scale = this.getCurrentImageActualSizeScale();
        const target = this.core.outer.hasClass('lg-zoomed')
            ? 1
            : this.getScale(scale);
        this.setPageCords(event);

        this.beginZoom(target);
        this.zoomImage(target, target - this.scale, true, true, velocity);
        this.core.outer.removeClass('lg-grabbing').addClass('lg-grab');
    }

    getNaturalWidth(index: number): number {
        const $image = this.core.getSlideItem(index).find('.lg-image').first();
        // Declared tiers first, `img.naturalWidth` lies under
        // srcset/sizes (density-corrected to roughly the slot width;
        // actual-size zoom collapses to ~1 on phones): data-width, the
        // ladder's largest candidate, lg-size, then the element.
        return getActualSizeWidth(
            this.core.galleryItems[index],
            {
                width: window.innerWidth,
                height: window.innerHeight,
                dpr: window.devicePixelRatio,
            },
            ($image.get() as HTMLImageElement).naturalWidth,
        );
    }

    getActualSizeScale(naturalWidth: number, width: number): number {
        let scale;
        if (naturalWidth >= width) {
            scale = getNaturalSizeScale(naturalWidth, width);
        } else {
            // Documented deviation from the shared helper: 2.x never
            // zooms an image rendered above its natural size below the
            // fitted scale.
            scale = 1;
        }
        return scale;
    }

    getCurrentImageActualSizeScale(): number {
        const $image = this.core
            .getSlideItem(this.core.index)
            .find('.lg-image')
            .first();
        const image = $image.get() as HTMLImageElement;
        // The FITTED width is the stable denominator in every mode. The
        // element's offsetWidth reads the current layout, after the
        // actual-size swap that IS naturalWidth, and dividing by it
        // returns 1: settleIntoBounds would then clamp a tap on a
        // zoomed image into a full animated un-zoom back to fit.
        let width = this.core.currentImageSize?.width;
        if (!width) {
            if (this.core.outer.hasClass('lg-actual-size')) {
                // zoomFromOrigin:false, dynamic mode and items without
                // lg-size never populate currentImageSize, recompute the
                // contain-fit analytically from the stage box instead of
                // trusting the swapped element's layout.
                if (!this.containerRect) {
                    this.setZoomEssentials();
                }
                // Reference dims, not the element's (density-corrected
                // under srcset, and the swap already rewrote its layout).
                const referenceWidth = this.getNaturalWidth(this.core.index);
                const referenceHeight =
                    image.naturalWidth > 0
                        ? (referenceWidth * image.naturalHeight) /
                          image.naturalWidth
                        : image.naturalHeight;
                width = fitImageSize(
                    {
                        width: referenceWidth,
                        height: referenceHeight,
                    },
                    this.containerRect.width,
                    this.containerRect.height,
                ).width;
            } else {
                width = image.offsetWidth;
            }
        }
        const naturalWidth = this.getNaturalWidth(this.core.index) || width;
        return this.getActualSizeScale(naturalWidth, width);
    }

    getPageCords(event?: ZoomTouchEvent): Coords {
        const cords: Coords = {} as Coords;
        if (event) {
            cords.x = event.pageX || event.touches[0].pageX;
            cords.y = event.pageY || event.touches[0].pageY;
        } else {
            const containerRect = this.core.$content
                .get()
                .getBoundingClientRect();
            cords.x = containerRect.width / 2 + containerRect.left;
            cords.y =
                containerRect.height / 2 + this.scrollTop + containerRect.top;
        }
        return cords;
    }

    setPageCords(event?: ZoomTouchEvent): void {
        const pageCords = this.getPageCords(event);

        this.pageX = pageCords.x;
        this.pageY = pageCords.y;
    }

    manageActualPixelClassNames(): void {
        const $actualSize = this.core.getElementById('lg-actual-size');
        $actualSize
            .removeClass(this.settings.actualSizeIcons.zoomIn)
            .addClass(this.settings.actualSizeIcons.zoomOut);
    }

    /**
     * The state a toggle lands in, set as it starts: the chrome, the
     * swipe and the actual-size button follow at once while the springs
     * run. A zoom back to fit strips its styles when the springs rest
     * (`resetZoom`), not here. Returns whether the toggle zooms in.
     */
    beginZoom(scale: number): boolean {
        this.core.outer.removeClass('lg-zoom-drag-transition lg-zoom-dragging');
        if (scale > 1) {
            this.zoomIndex = this.core.index;
            this.core.outer.addClass('lg-zoomed');
            this.manageActualPixelClassNames();
        } else {
            this.core.outer.removeClass('lg-zoomed');
            this.core
                .getElementById('lg-actual-size')
                .removeClass(this.settings.actualSizeIcons.zoomOut)
                .addClass(this.settings.actualSizeIcons.zoomIn);
        }
        return scale > 1;
    }

    getScale(scale: number): number {
        const actualSizeScale = this.getCurrentImageActualSizeScale();
        if (scale < 1) {
            scale = 1;
        } else if (scale > actualSizeScale) {
            scale = actualSizeScale;
        }
        return scale;
    }

    init(): void {
        this.core.registerDefaultIcons(zoomDefaultIcons);
        if (!this.settings.zoom) {
            return;
        }
        this.buildTemplates();
        this.enableZoomOnSlideItemLoad();

        // The double tap, as the platform's own: the touch before was a
        // tap (it lifted without travelling), the next lands near it
        // soon after, and the toggle fires when that one lifts still. A
        // second touch that travels is a pan from its first move. So a
        // quick second pan, a tap that stops a glide and the pan after
        // it, or two flicks in a row never toggle the zoom.
        let tap: TapRecord | undefined;
        let second: TapRecord | undefined;

        this.core.outer.on('dblclick.lg', (event) => {
            if (!this.$LG(event.target).hasClass('lg-image')) {
                return;
            }
            this.setActualSize(this.core.index, event);
        });

        this.core.outer.on('touchstart.lg', (event) => {
            const $target = this.$LG(event.target);
            if (event.touches.length !== 1 || !$target.hasClass('lg-image')) {
                tap = undefined;
                second = undefined;
                return;
            }
            const point = {
                x: event.touches[0].pageX,
                y: event.touches[0].pageY,
                t: Date.now(),
                moved: false,
                lifted: false,
            };
            if (isDoubleTap(tap, point)) {
                tap = undefined;
                second = point;
                // Without this the browser synthesizes click + dblclick
                // after the double tap, and the dblclick toggles
                // straight back.
                event.preventDefault();
                return;
            }
            second = undefined;
            tap = point;
        });

        this.core.outer.on('touchmove.lg', (event) => {
            if (event.touches.length !== 1) {
                return;
            }
            const { pageX, pageY } = event.touches[0];
            if (tap && !tap.moved && tapHasMoved(tap, pageX, pageY)) {
                tap.moved = true;
            }
            if (second && tapHasMoved(second, pageX, pageY)) {
                // A pan, not a tap.
                second = undefined;
            }
        });

        this.core.outer.on('touchend.lg', () => {
            if (second) {
                const done = second;
                second = undefined;
                if (completesDoubleTap(done, Date.now())) {
                    this.setActualSize(this.core.index, {
                        pageX: done.x,
                        pageY: done.y,
                        touches: [],
                    });
                }
                return;
            }
            if (tap) {
                tap.lifted = true;
            }
        });

        this.core.outer.on('touchcancel.lg', () => {
            // A touch the system took was no tap.
            tap = undefined;
            second = undefined;
        });

        this.core.LGel.on(
            `${lGEvents.containerResize}.zoom ${lGEvents.rotateRight}.zoom ${lGEvents.rotateLeft}.zoom ${lGEvents.flipHorizontal}.zoom ${lGEvents.flipVertical}.zoom`,
            (event: CustomEvent) => {
                // A twist's turn: its release already projected the pan
                // through the pose the turn settles on.
                if (event.detail?.gesture) {
                    return;
                }
                if (
                    !this.core.lgOpened ||
                    !this.isImageSlide(this.core.index) ||
                    this.core.touchAction
                ) {
                    return;
                }
                // A release spring runs with touchAction unset, left
                // running it would overwrite the reset below from its
                // next frame and finish at the OLD layout's clamp target.
                // A caught toggle aimed at the old layout, so it is
                // dropped; a toggle in flight goes on to its scale from
                // the centre, the pan it aimed at being stale too.
                const toggle = this.run?.toggle;
                this.stopZoomSpring();
                this.caught = undefined;
                const _LGel = this.core
                    .getSlideItem(this.core.index)
                    .find('.lg-img-wrap')
                    .first();
                this.top = 0;
                this.left = 0;
                this.setZoomEssentials();
                this.setZoomSwipeStyles(_LGel, { x: 0, y: 0 });
                this.positionChanged = true;
                if (toggle) {
                    this.zoomTo(
                        { scale: toggle.target.scale, x: 0, y: 0 },
                        toggle.swap,
                    );
                }
            },
        );
        // Update zoom on resize and orientationchange
        this.$LG(window).on(`scroll.lg.zoom.global${this.core.lgId}`, () => {
            if (!this.core.lgOpened) return;
            this.scrollTop = this.$LG(window).scrollTop();
        });

        this.core.getElementById('lg-zoom-out').on('click.lg', () => {
            // Allow zoom only on image
            if (!this.isImageSlide(this.core.index)) {
                return;
            }

            const velocity = this.stopZoomSpring();
            if (this.imageReset) {
                this.resetImageTranslate(this.core.index);
            }
            let scale = this.scale - this.settings.scale;

            if (scale < 1) {
                scale = 1;
            }
            this.beginZoom(scale);
            this.zoomImage(
                scale,
                -this.settings.scale,
                true,
                !this.settings.infiniteZoom,
                velocity,
            );
        });

        this.core.getElementById('lg-zoom-in').on('click.lg', () => {
            this.zoomIn();
        });

        this.core.getElementById('lg-actual-size').on('click.lg', () => {
            this.setActualSize(this.core.index);
        });

        this.core.LGel.on(`${lGEvents.beforeOpen}.zoom`, () => {
            this.core.outer.find('.lg-item').removeClass('lg-zoomable');
        });
        this.core.LGel.on(`${lGEvents.afterOpen}.zoom`, () => {
            this.scrollTop = this.$LG(window).scrollTop();

            // Set the initial value center
            this.pageX = this.core.outer.width() / 2;
            this.pageY = this.core.outer.height() / 2 + this.scrollTop;

            this.scale = 1;
        });

        // Reset zoom on slide change
        this.core.LGel.on(
            `${lGEvents.afterSlide}.zoom`,
            (event: CustomEvent) => {
                const { prevIndex, index } = event.detail;
                // A pinch (or a toggle) during the flight zoomed the slide
                // the flight was landing on: that zoom stays, only the
                // slide left behind is stripped. Otherwise the zoom ends
                // with the slide it was on, as always.
                if (
                    index !== prevIndex &&
                    this.zoomIndex === index &&
                    (this.scale !== 1 ||
                        !!this.run ||
                        this.core.touchAction === 'pinch')
                ) {
                    this.stripZoomStyles(prevIndex);
                    this.resetImageTranslate(prevIndex);
                    this.setZoomEssentials();
                    return;
                }
                this.scale = 1;
                this.positionChanged = false;
                this.resetZoom(prevIndex);
                this.resetImageTranslate(prevIndex);
                if (this.isImageSlide(this.core.index)) {
                    this.setZoomEssentials();
                }
            },
        );

        // Drag option after zoom
        this.zoomDrag();

        this.pinchZoom();

        this.zoomSwipe();

        // Store the zoomable timeout value just to clear it while closing
        this.zoomableTimeout = false;
        this.positionChanged = false;
    }

    zoomIn(): void {
        // Allow zoom only on image
        if (!this.isImageSlide(this.core.index)) {
            return;
        }

        const velocity = this.stopZoomSpring();
        let scale = this.scale + this.settings.scale;

        if (!this.settings.infiniteZoom) {
            scale = this.getScale(scale);
        }
        this.beginZoom(scale);
        this.zoomImage(
            scale,
            Math.min(this.settings.scale, scale - this.scale),
            true,
            !this.settings.infiniteZoom,
            velocity,
        );
    }

    // Reset zoom effect
    resetZoom(index?: number): void {
        this.stopZoomSpring();
        this.caught = undefined;
        this.core.outer.removeClass('lg-zoomed lg-zoom-drag-transition');
        const $actualSize = this.core.getElementById('lg-actual-size');
        $actualSize
            .removeClass(this.settings.actualSizeIcons.zoomOut)
            .addClass(this.settings.actualSizeIcons.zoomIn);
        this.stripZoomStyles(index !== undefined ? index : this.core.index);
        this.scale = 1;
        this.left = 0;
        this.top = 0;
        this.zoomIndex = -1;

        // Reset pagx pagy values to center
        this.setPageCords();
    }

    /** Strip the zoom's inline styles (the wrap's pan, the image's scale) off a slide. */
    private stripZoomStyles(index: number): void {
        const $item = this.core.getSlideItem(index);
        $item.find('.lg-img-wrap').first().removeAttr('style');
        $item.find('.lg-image').first().removeAttr('style');
    }

    /**
     * Stop a running spring; the image and the state hold the pose it
     * had reached. Returns the velocity there (nothing without a run),
     * so a toggle that interrupts the spring continues the motion. A
     * toggle stopped this way is kept as caught: a tap resumes it.
     */
    stopZoomSpring(): ZoomVelocity | undefined {
        const run = this.run;
        if (!run) {
            return undefined;
        }
        this.run = undefined;
        const elapsed = run.cancel();
        // The cancel wrote the sampled frame; the closed form is exact.
        const state = getZoomStateAt(run.tracks, elapsed);
        run.write(state.pose);
        this.caught = run.toggle;
        return state.velocity;
    }

    /**
     * Any gesture end must leave the image inside its pan bounds: a tap
     * interrupts a settling spring (stopZoomSpring at its touchstart),
     * and if it never turns into a drag nothing else re-clamps, the
     * fused pinch pan can legitimately be far outside mid-settle.
     * Springs home from wherever the interruption stopped it; a no-op
     * when already in bounds (the common tap).
     */
    settleIntoBounds(): void {
        // A toggle the touch caught mid-flight resumes from where the
        // finger held it, toward the target it had.
        const caught = this.caught;
        if (caught) {
            this.caught = undefined;
            this.zoomTo(caught.target, caught.swap);
            return;
        }
        // A toggle in flight lands inside the bounds by itself (its
        // target is clamped); settling it here would strand it between.
        if (this.run?.toggle) {
            return;
        }
        // Absolute bounds from the transform-inclusive rendered size
        // (position-independent, the interrupted position may be far
        // out of bounds). Per axis the LEGAL ANCHOR range is
        // ±|imageSize − containerSize| / 2 whether or not the image
        // overflows: button/double-tap zooms deliberately park a
        // non-overflowing axis off-center to keep the tapped point
        // visible, and a plain tap must not recenter it. Only the
        // overflowing-Y floor is stage-aware (vacated strip).
        this.setZoomEssentials();
        const rect = this.getImageBox().rect;
        // The interrupted spring may also have been mid-SCALE (a pinch
        // release gliding into [1, actual size]); a stranded scale would
        // skip the actual-size machinery its completion owns. Project
        // the rendered sizes to the clamped target scale
        // (transform-invariant: rect × target / current).
        const actualSizeScale = this.getCurrentImageActualSizeScale();
        // infiniteZoom lifts the actual-size ceiling everywhere else, // a tap interrupting a glide above it must not spring the scale
        // back down to the cap.
        const targetScale = this.settings.infiniteZoom
            ? Math.max(this.scale, 1)
            : Math.min(Math.max(this.scale, 1), Math.max(actualSizeScale, 1));
        const sizeRatio = this.scale > 0 ? targetScale / this.scale : 1;
        const width = rect.width * sizeRatio;
        const height = rect.height * sizeRatio;
        const { bottom } = this.core.mediaContainerPosition;
        const halfX = Math.abs(width - this.containerRect.width) / 2;
        const halfY = Math.abs(height - this.containerRect.height) / 2;
        const floorY =
            height > this.containerRect.height
                ? Math.min(-halfY + bottom, halfY)
                : -halfY;
        const targetX = Math.min(Math.max(this.left, -halfX), halfX);
        const targetY = Math.min(Math.max(this.top, floorY), halfY);
        if (
            Math.abs(targetX - this.left) < 1 &&
            Math.abs(targetY - this.top) < 1 &&
            Math.abs(targetScale - this.scale) < 0.001
        ) {
            return;
        }
        this.core.outer.addClass('lg-zoom-drag-transition lg-zoom-dragging');
        this.runZoom(
            [
                {
                    ...MOTION_SPRINGS.glide,
                    ...SCALE_REST,
                    from: this.scale,
                    velocity: 0,
                    target: targetScale,
                },
                {
                    ...MOTION_SPRINGS.glide,
                    from: this.left,
                    velocity: 0,
                    target: targetX,
                },
                {
                    ...MOTION_SPRINGS.glide,
                    from: this.top,
                    velocity: 0,
                    target: targetY,
                },
            ],
            () => {
                this.core.outer.removeClass(
                    'lg-zoom-dragging lg-zoom-drag-transition',
                );
                // Mirror the pinch-release completion machinery.
                if (
                    targetScale > 1 &&
                    targetScale >= Math.max(actualSizeScale, 1)
                ) {
                    this.setZoomImageSize();
                }
            },
        );
    }

    getTouchDistance(e: TouchEvent): number {
        return getPointerDistance(
            { x: e.touches[0].pageX, y: e.touches[0].pageY },
            { x: e.touches[1].pageX, y: e.touches[1].pageY },
        );
    }

    /** The finger line's angle, degrees, clockwise on screen. */
    getTouchAngle(e: TouchEvent): number {
        return getPointerAngle(
            { x: e.touches[0].pageX, y: e.touches[0].pageY },
            { x: e.touches[1].pageX, y: e.touches[1].pageY },
        );
    }

    /**
     * Pinch midpoint relative to the stage centre, the focal anchor the
     * whole gesture projects through.
     */
    private getPinchMidPoint(e: TouchEvent): Coords {
        const centerX = this.containerRect.width / 2 + this.containerRect.left;
        const centerY =
            this.containerRect.height / 2 +
            this.containerRect.top +
            this.scrollTop;
        return {
            x: (e.touches[0].pageX + e.touches[1].pageX) / 2 - centerX,
            y: (e.touches[0].pageY + e.touches[1].pageY) / 2 - centerY,
        };
    }

    /**
     * Clamp a pan into the stage-aware bounds at the given scale,
     * measured from the untransformed layout size (offset dimensions
     * ignore transforms, so this stays correct mid-gesture). Y matches
     * `getPossibleSwipeDragCords`: the vacated components strip belongs
     * to the stage, so the pan-up floor sits where the image's bottom
     * edge meets the SCREEN bottom, not the content box.
     */
    /**
     * Bounds-relevant size of the image: layout offsets swapped and
     * shrunk by the rotate plugin's wrapper transform when present,
     * at 90°/270° the visual width runs along the layout height, and
     * offsets don't see transforms.
     */
    getVisualImageSize(
        $image: HTMLElement,
        width: number,
        height: number,
    ): { width: number; height: number } {
        const rotateWrap = $image.closest<HTMLElement>('.lg-img-rotate');
        return getRotatedVisualSize(width, height, rotateWrap?.style.transform);
    }

    clampPinchPan(
        pan: Coords,
        scale: number,
        visual?: { width: number; height: number },
    ): Coords {
        const box = this.getImageBox();
        visual =
            visual ?? this.getVisualImageSize(box.image, box.width, box.height);
        const bounds = getPanBounds(
            visual.width,
            visual.height,
            this.containerRect.width,
            this.containerRect.height,
            scale,
        );
        return clampPanToStage(
            pan,
            bounds,
            this.core.mediaContainerPosition.bottom,
        );
    }

    pinchZoom(): void {
        let startDist = 0;
        let pinchStarted = false;
        let initScale = 1;
        let startMaxScale = 1;
        let startPan: Coords = { x: 0, y: 0 };
        let startMid: Coords = { x: 0, y: 0 };
        // Largest scale the gesture reached, the pinch-to-close guard
        // (an over-then-under pinch is a correction, not a dismissal).
        let maxGestureScale = 1;
        // The midpoint's live position and velocity samples: two fingers
        // moving together pan the image (fused zoom-and-pan), and the
        // release springs inherit the midpoint's momentum.
        let lastMid: Coords = { x: 0, y: 0 };
        let midSamples: VelocitySample[] = [];
        // The photo's visual size at the start, for the edge wall the
        // live pan meets: the bounds at each frame's scale come from it
        // without a layout read.
        let startVisual = { width: 0, height: 0 };
        // The twist, when the rotate plugin offers one: the finger
        // line's angle through its lock, and its velocity samples
        // (degrees on x).
        let gesture: RotateGesture | undefined;
        let gestureStart = { angle: 0, fit: 1 };
        let twist: TwistState | undefined;
        let angleSamples: VelocitySample[] = [];
        let wasTwisted = false;
        // Whether the shrink under fit was free when the twist locked:
        // the twist disarms the close, but the band must not change
        // under the fingers, or the photo would jump toward fit.
        let freeUnderFitAtLock = false;

        // The fingers may rest on the outgoing slide while a flight lands
        // (the index has moved on at the midpoint): the pinch reads them
        // anywhere on the stage, as the core's own swipe does.
        const onStage = (target: EventTarget | null) =>
            target instanceof Node && this.core.$inner.get().contains(target);

        this.core.outer.on('touchstart.lg', (e) => {
            if (!this.isImageSlide(this.core.index)) {
                return;
            }
            if (e.touches.length === 2) {
                // Both fingers on the stage: with one on the toolbar or
                // an arrow the move and end handlers (on the stage) never
                // see it, and the pinch would stay armed, its touch
                // state and its dragging class with it.
                const fingerOnStage = (touch: Touch) =>
                    onStage((touch.target as Node | null) ?? e.target);
                if (
                    !fingerOnStage(e.touches[0]) ||
                    !fingerOnStage(e.touches[1])
                ) {
                    return;
                }
                e.preventDefault();
                // The photo lands with the first slide's flight; the
                // pinch waits for that, not for the load.
                if (!this.hasImage()) {
                    return;
                }
                this.stopZoomSpring();
                this.setZoomEssentials();
                initScale = this.scale || 1;
                startPan = { x: this.left, y: this.top };
                startMid = this.getPinchMidPoint(e);
                // Same choreography as zoomDrag/zoomSwipe: the
                // lg-zoom-dragging kill rule (0ms !important) makes the
                // transforms track the fingers 1:1 while both classes are
                // on; releasing drops only lg-zoom-dragging so the
                // lg-zoom-drag-transition settle ease animates the snap.
                this.core.outer.addClass(
                    'lg-zoom-drag-transition lg-zoom-dragging',
                );

                this.setPageCords(e);
                this.resetImageTranslate(this.core.index);
                // One snapshot serves the whole gesture: measured AFTER
                // the translate reset restores the fitted layout size
                // (actual-size mode renders at natural px), and the
                // fitted size cannot change mid-pinch (the resize recalc
                // stands down while touchAction is set). Live frames
                // must not pay a layout read.
                // The rotate plugin's twist, when offered: its begin
                // lands a turn in flight, so the snapshot measures the
                // resting pose.
                gesture = this.core.rotateGesture;
                const resting = gesture?.begin(this.core.index);
                if (resting) {
                    gestureStart = resting;
                } else {
                    gesture = undefined;
                }
                const angle = this.getTouchAngle(e);
                twist = startTwist(angle);
                angleSamples = [{ x: angle, y: 0, t: Date.now() }];
                wasTwisted = false;
                startMaxScale = this.getCurrentImageActualSizeScale();
                const box = this.getImageBox();
                startVisual = this.getVisualImageSize(
                    box.image,
                    box.width,
                    box.height,
                );

                this.core.touchAction = 'pinch';
                this.zoomIndex = this.core.index;

                startDist = this.getTouchDistance(e);
                maxGestureScale = initScale;
                lastMid = startMid;
                midSamples = [{ x: startMid.x, y: startMid.y, t: Date.now() }];
            }
        });

        this.core.$inner.on('touchmove.lg', (e) => {
            if (
                e.touches.length === 2 &&
                this.core.touchAction === 'pinch' &&
                onStage(e.target)
            ) {
                e.preventDefault();
                const endDist = this.getTouchDistance(e);

                const distance = startDist - endDist;
                if (twist) {
                    twist = moveTwist(twist, this.getTouchAngle(e));
                    angleSamples = pushVelocitySample(angleSamples, {
                        x: twist.last,
                        y: 0,
                        t: Date.now(),
                    });
                }
                // A twist past its lock is a gesture too, with or
                // without a change of spread.
                const twisted = !!gesture && !!twist && twist.locked;
                // With pinch-to-close armed (setting on, closable,
                // gesture never over fit) the under-fit squeeze is
                // free, the shrink is the close affordance; otherwise
                // it resists with friction.
                const closeArmed =
                    this.core.settings.pinchToClose &&
                    this.core.settings.closable &&
                    maxGestureScale <= 1;
                if (twisted && !wasTwisted) {
                    // The twist locks: the projection re-bases on the
                    // pose shown, so the pan the twist frees continues
                    // from the walled one instead of jumping to where
                    // the free projection would have put it; and the
                    // band under fit stays what it was.
                    wasTwisted = true;
                    freeUnderFitAtLock = closeArmed;
                    startDist = endDist;
                    startMid = this.getPinchMidPoint(e);
                    startPan = { x: this.left, y: this.top };
                    initScale = this.scale;
                }
                if (
                    !pinchStarted &&
                    (Math.abs(distance) > PINCH_SLOP || twisted)
                ) {
                    pinchStarted = true;
                    // The pinch takes over from a caught toggle.
                    this.caught = undefined;
                    // Re-base at the lock: the scale leaves the start
                    // scale from this spread and the pan from this
                    // midpoint, instead of jumping the slop's worth of
                    // ratio and travel in one frame.
                    startDist = endDist;
                    startMid = this.getPinchMidPoint(e);
                }
                if (pinchStarted) {
                    // A twist disarms the close (the release verdict),
                    // but keeps the band under fit as it was at the lock.
                    const _scale = getPinchScale(
                        startDist,
                        endDist,
                        initScale,
                        startMaxScale,
                        this.settings.infiniteZoom,
                        twisted ? freeUnderFitAtLock : closeArmed,
                    );
                    // 4-decimal precision: at 2 decimals a slow pinch
                    // quantizes into visible ~16px steps on a 1600px
                    // image.
                    const scale =
                        Math.round((_scale + Number.EPSILON) * 10000) / 10000;
                    // Project from the gesture-start state so the image
                    // point under the fingers stays put on every frame, // and follows the fingers: the midpoint's travel pans
                    // 1:1 (fused zoom-and-pan).
                    const mid = this.getPinchMidPoint(e);
                    lastMid = mid;
                    midSamples = pushVelocitySample(midSamples, {
                        x: mid.x,
                        y: mid.y,
                        t: Date.now(),
                    });
                    // The twist turns the photo about the fingers: the
                    // rotate plugin's wrapper takes the angle, the pan
                    // keeps the image point between them.
                    const delta = twisted ? getTwistDelta(twist!) : 0;
                    if (twisted) {
                        gesture!.move(delta);
                    }
                    const pan = getTwoFingerPan(
                        mid,
                        startMid,
                        startPan,
                        initScale,
                        scale,
                        delta,
                    );
                    // Zoomed, the pan meets the edge wall live, the
                    // bounds at this frame's scale from the start
                    // snapshot: the fingers feel the stage's edge and the
                    // release has little left to settle, instead of the
                    // photo jumping into the bounds once they lift. Under
                    // fit the pan stays free: the shrink follows the
                    // fingers (the close affordance). A stage without a
                    // size (hidden) has no wall. Nor has a twist: it turns
                    // the photo about the fingers, and a wall built for
                    // the unrotated box would pull it off them and jump
                    // at fit; the release clamps into the settled pose.
                    const shown =
                        scale > 1 &&
                        !twisted &&
                        this.containerRect.width > 0 &&
                        this.containerRect.height > 0
                            ? rubberBandPanToStage(
                                  pan,
                                  getPanBounds(
                                      startVisual.width,
                                      startVisual.height,
                                      this.containerRect.width,
                                      this.containerRect.height,
                                      scale,
                                  ),
                                  this.core.mediaContainerPosition.bottom,
                                  this.containerRect.width,
                                  this.containerRect.height,
                              )
                            : pan;
                    this.left = shown.x;
                    this.top = shown.y;
                    this.setZoomStyles({ x: shown.x, y: shown.y, scale });
                    maxGestureScale = Math.max(maxGestureScale, scale);
                }
            }
        });

        // The end of a pinch: a release (the midpoint's momentum carried,
        // a squeeze under fit closing when armed) or a cancel (the system
        // took the touches: no momentum, never a close).
        const endPinch = (cancelled: boolean) => {
            const locked = pinchStarted;
            pinchStarted = false;
            startDist = 0;
            if (cancelled) {
                midSamples = [];
            }
            // The twist settles first: the release math below projects
            // the pan through the pose its turn lands on, with the
            // quarter turn and the refit it brings.
            const twisted = !!gesture && !!twist && twist.locked;
            let settled: { angle: number; fit: number } | undefined;
            if (gesture) {
                if (cancelled || !locked) {
                    gesture.cancel();
                } else {
                    // A pinch that never twisted hands no angular
                    // momentum over: its drift would wobble the photo.
                    settled = gesture.end(
                        twisted ? getTwistDelta(twist!) : 0,
                        twisted
                            ? getWindowedVelocity(angleSamples, Date.now()).x
                            : 0,
                    );
                }
            }
            const turn = settled ? settled.angle - gestureStart.angle : 0;
            const fitRatio = settled
                ? settled.fit / (gestureStart.fit || 1)
                : 1;
            const settledVisual = settled
                ? (() => {
                      const box = this.getImageBox();
                      return getRotatedVisualSizeFor(
                          box.width,
                          box.height,
                          settled.angle,
                          settled.fit,
                      );
                  })()
                : undefined;
            gesture = undefined;
            twist = undefined;
            angleSamples = [];
            const held = this.caught;
            if (!locked && held) {
                // Two fingers that never pinched: the toggle they
                // caught goes on, as after a tap.
                this.caught = undefined;
                this.beginZoom(held.target.scale);
                this.zoomTo(held.target, held.swap);
                this.core.touchAction = undefined;
                return;
            }
            if (
                !cancelled &&
                shouldCloseOnPinch({
                    scale: this.scale,
                    maxGestureScale,
                    pinchToClose: this.core.settings.pinchToClose,
                    closable: this.core.settings.closable,
                    twisted,
                })
            ) {
                // The close flight continues from the pinched pose
                // with the midpoint's velocity: the image is centred
                // in the slide, so the zoom's scale and pan are the
                // slide's. The close strips the zoom styles in the
                // same task (destroyModules → resetZoom), the frame
                // the slide takes the pose over, so nothing snaps
                // back to fit first.
                this.core.outer.removeClass('lg-zoom-dragging');
                this.core.closeGalleryFrom(
                    this.getPose(),
                    getWindowedVelocity(midSamples, Date.now()),
                );
            } else if (this.scale <= 1) {
                // The under-fit squeeze springs back to fit exactly
                // like the over-fit snap. lg-zoomed drops now (swipe
                // availability and chrome state flip at release);
                // the drag classes stay so per-frame styles apply
                // uncut, and resetZoom's style strip at settle lands
                // as a visual no-op (state is at scale 1 / pan 0).
                this.core.outer.removeClass('lg-zoomed');
                this.runZoom(
                    [
                        {
                            ...MOTION_SPRINGS.glide,
                            ...SCALE_REST,
                            from: this.scale,
                            velocity: 0,
                            target: 1,
                        },
                        {
                            ...MOTION_SPRINGS.glide,
                            from: this.left,
                            velocity: 0,
                            target: 0,
                        },
                        {
                            ...MOTION_SPRINGS.glide,
                            from: this.top,
                            velocity: 0,
                            target: 0,
                        },
                    ],
                    () => {
                        this.core.outer.removeClass('lg-zoom-dragging');
                        this.resetZoom();
                    },
                );
            } else {
                // Snap into [1, actual size] and re-project the pan
                // through the same focal anchor, carried to the
                // midpoint's last position and projected along its
                // momentum, clamped into the exact bounds for the
                // landed scale. The gesture-start snapshot keeps the
                // cap identical to the live frames'. Velocity-seeded
                // springs animate the snap (bounce only where the
                // clamp cut the glide); transitions stand down until
                // they settle.
                const actualSizeScale = startMaxScale;
                const targetScale = Math.min(
                    this.scale,
                    Math.max(actualSizeScale, 1),
                );
                const midVelocity = getWindowedVelocity(midSamples, Date.now());
                const basePan = getTwoFingerPan(
                    lastMid,
                    startMid,
                    startPan,
                    initScale,
                    targetScale * fitRatio,
                    turn,
                );
                const glide = {
                    x: basePan.x + project(midVelocity.x),
                    y: basePan.y + project(midVelocity.y),
                };
                const pan = this.clampPinchPan(
                    glide,
                    targetScale,
                    settledVisual,
                );
                // Buttons re-derive their anchor from left/top.
                this.positionChanged = true;
                this.manageActualPixelClassNames();
                this.core.outer.addClass('lg-zoomed');

                this.runZoom(
                    [
                        {
                            ...MOTION_SPRINGS.glide,
                            ...SCALE_REST,
                            from: this.scale,
                            velocity: 0,
                            target: targetScale,
                        },
                        {
                            ...MOTION_SPRINGS.glide,
                            from: this.left,
                            velocity: midVelocity.x,
                            target: pan.x,
                            dampingRatio:
                                pan.x !== glide.x ? SPRING_BOUNCE_DAMPING : 1,
                        },
                        {
                            ...MOTION_SPRINGS.glide,
                            from: this.top,
                            velocity: midVelocity.y,
                            target: pan.y,
                            dampingRatio:
                                pan.y !== glide.y ? SPRING_BOUNCE_DAMPING : 1,
                        },
                    ],
                    () => {
                        this.core.outer.removeClass(
                            'lg-zoom-dragging lg-zoom-drag-transition',
                        );
                        if (targetScale >= actualSizeScale) {
                            this.setZoomImageSize();
                        }
                    },
                );
            }
            this.core.touchAction = undefined;
        };

        this.core.$inner.on('touchend.lg', (e) => {
            if (this.core.touchAction === 'pinch' && onStage(e.target)) {
                endPinch(false);
            }
        });

        this.core.$inner.on('touchcancel.lg', () => {
            if (this.core.touchAction === 'pinch') {
                endPinch(true);
            }
        });
    }

    touchendZoom(
        startCoords: Coords,
        endCoords: Coords,
        allowX: boolean,
        allowY: boolean,
        velocity: Velocity,
    ): void {
        const _LGel = this.core
            .getSlideItem(this.core.index)
            .find('.lg-img-wrap')
            .first();
        const possibleSwipeCords = this.getPossibleSwipeDragCords();

        // Where the fingers left the image (rubber-banding included).
        const current = this.getZoomSwipeCords(
            startCoords,
            endCoords,
            allowX,
            allowY,
            possibleSwipeCords,
        );

        // A toggle the finger caught and then dragged: the finger had its
        // pan, its scale finishes now, to the target the toggle had, the
        // pan carried along (the image point under the stage centre kept)
        // and clamped at that scale.
        const caught = this.caught;
        if (caught) {
            this.caught = undefined;
            const scale = caught.target.scale;
            const glide = {
                x: allowX ? current.x + project(velocity.x) : this.left,
                y: allowY ? current.y + project(velocity.y) : this.top,
            };
            const pan =
                scale > 1
                    ? this.clampPinchPan(
                          getPointZoomPan(
                              { x: 0, y: 0 },
                              glide,
                              this.scale,
                              scale,
                          ),
                          scale,
                      )
                    : { x: 0, y: 0 };
            this.left = current.x;
            this.top = current.y;
            this.positionChanged = true;
            this.beginZoom(scale);
            this.zoomTo({ scale, x: pan.x, y: pan.y }, caught.swap, {
                scale: 0,
                x: velocity.x,
                y: velocity.y,
            });
            return;
        }

        // Project the momentum, then clamp into the pan bounds. A
        // clamped axis settles with a soft bounce; a free one glides.
        const clampAxis = (value: number, min: number, max: number): number =>
            Math.min(Math.max(value, max), min);
        const targetX = allowX
            ? clampAxis(
                  current.x + project(velocity.x),
                  possibleSwipeCords.minX,
                  possibleSwipeCords.maxX,
              )
            : this.left;
        const targetY = allowY
            ? clampAxis(
                  current.y + project(velocity.y),
                  possibleSwipeCords.minY,
                  possibleSwipeCords.maxY,
              )
            : this.top;

        this.positionChanged = true;
        if (
            Math.abs(targetX - current.x) < 1 &&
            Math.abs(targetY - current.y) < 1
        ) {
            this.left = targetX;
            this.top = targetY;
            this.setZoomSwipeStyles(_LGel, { x: targetX, y: targetY });
            this.core.outer.removeClass(
                'lg-zoom-dragging lg-zoom-drag-transition',
            );
            return;
        }

        // The spring drives every frame, CSS transitions stand down
        // until it settles. The scale track rests where it is.
        this.core.outer.addClass('lg-zoom-dragging');
        this.runZoom(
            [
                {
                    ...MOTION_SPRINGS.glide,
                    ...SCALE_REST,
                    from: this.scale,
                    velocity: 0,
                    target: this.scale,
                },
                {
                    ...MOTION_SPRINGS.glide,
                    from: current.x,
                    velocity: velocity.x,
                    target: targetX,
                    dampingRatio:
                        targetX !== current.x + project(velocity.x)
                            ? SPRING_BOUNCE_DAMPING
                            : 1,
                },
                {
                    ...MOTION_SPRINGS.glide,
                    from: current.y,
                    velocity: velocity.y,
                    target: targetY,
                    dampingRatio:
                        targetY !== current.y + project(velocity.y)
                            ? SPRING_BOUNCE_DAMPING
                            : 1,
                },
            ],
            () => {
                this.core.outer.removeClass(
                    'lg-zoom-dragging lg-zoom-drag-transition',
                );
            },
        );
    }

    getZoomSwipeCords(
        startCoords: Coords,
        endCoords: Coords,
        allowX: boolean,
        allowY: boolean,
        possibleSwipeCords: PossibleCords,
    ): Coords {
        // Past the bounds the finger meets the edge wall, with the
        // stage as its limit; the release clamps back inside.
        const distance: Coords = {} as Coords;
        if (allowY) {
            distance.y = this.top + (endCoords.y - startCoords.y);
            if (this.isBeyondPossibleTop(distance.y, possibleSwipeCords.minY)) {
                distance.y =
                    possibleSwipeCords.minY +
                    getRubberBand(
                        distance.y - possibleSwipeCords.minY,
                        this.containerRect.height,
                    );
            } else if (
                this.isBeyondPossibleBottom(distance.y, possibleSwipeCords.maxY)
            ) {
                distance.y =
                    possibleSwipeCords.maxY +
                    getRubberBand(
                        distance.y - possibleSwipeCords.maxY,
                        this.containerRect.height,
                    );
            }
        } else {
            distance.y = this.top;
        }

        if (allowX) {
            distance.x = this.left + (endCoords.x - startCoords.x);
            if (
                this.isBeyondPossibleLeft(distance.x, possibleSwipeCords.minX)
            ) {
                distance.x =
                    possibleSwipeCords.minX +
                    getRubberBand(
                        distance.x - possibleSwipeCords.minX,
                        this.containerRect.width,
                    );
            } else if (
                this.isBeyondPossibleRight(distance.x, possibleSwipeCords.maxX)
            ) {
                distance.x =
                    possibleSwipeCords.maxX +
                    getRubberBand(
                        distance.x - possibleSwipeCords.maxX,
                        this.containerRect.width,
                    );
            }
        } else {
            distance.x = this.left;
        }

        return distance;
    }

    private isBeyondPossibleLeft(x: number, minX: number) {
        return x >= minX;
    }
    private isBeyondPossibleRight(x: number, maxX: number) {
        return x <= maxX;
    }
    private isBeyondPossibleTop(y: number, minY: number) {
        return y >= minY;
    }
    private isBeyondPossibleBottom(y: number, maxY: number) {
        return y <= maxY;
    }

    isImageSlide(index: number): boolean {
        const currentItem = this.core.galleryItems[index];
        return this.core.getSlideType(currentItem) === 'image';
    }

    getPossibleSwipeDragCords(scale?: number): PossibleCords {
        const imgRect = this.getImageBox().rect;

        let imageHeight = imgRect.height;
        let imageWidth = imgRect.width;

        if (scale) {
            imageHeight = imageHeight + scale * imageHeight;
            imageWidth = imageWidth + scale * imageWidth;
        }

        // Stage-aware bounds: the components strip (thumbnails+caption)
        // VACATES when zoomed, so the visible stage extends below the
        // content box to the screen bottom. The `+ bottom` floor stops
        // the pan-up exactly where the image's bottom edge meets the
        // SCREEN bottom, a symmetric content-box clamp would strand a
        // strip-height gap of black where the thumbnails were.
        const { bottom } = this.core.mediaContainerPosition;
        const minY = (imageHeight - this.containerRect.height) / 2;
        const maxY = (this.containerRect.height - imageHeight) / 2 + bottom;

        const minX = (imageWidth - this.containerRect.width) / 2;

        const maxX = (this.containerRect.width - imageWidth) / 2;

        const possibleSwipeCords = {
            minY: minY,
            maxY: maxY,
            minX: minX,
            maxX: maxX,
        };
        return possibleSwipeCords;
    }

    setZoomSwipeStyles(
        LGel: lgQuery,
        distance: { x: number; y: number },
    ): void {
        LGel.css(
            'transform',
            'translate3d(' + distance.x + 'px, ' + distance.y + 'px, 0)',
        );
    }

    zoomSwipe(): void {
        let startCoords = {} as Coords;
        let endCoords = {} as Coords;
        let isMoved = false;

        // Allow x direction drag
        let allowX = false;

        // Allow Y direction drag
        let allowY = false;

        let samples: VelocitySample[] = [];
        let possibleSwipeCords: PossibleCords;

        let _LGel: lgQuery;

        let $item = this.core.getSlideItem(this.core.index);

        this.core.$inner.on('touchstart.lg', (e) => {
            // Allow zoom only on image
            if (!this.isImageSlide(this.core.index)) {
                return;
            }
            $item = this.core.getSlideItem(this.core.index);
            if (
                (this.$LG(e.target).hasClass('lg-item') ||
                    $item.get().contains(e.target)) &&
                e.touches.length === 1 &&
                this.core.outer.hasClass('lg-zoomed')
            ) {
                e.preventDefault();
                this.stopZoomSpring();
                // A previous swipe hijacked by a pinch never reaches its
                // touchend, stale isMoved/endCoords would make the NEXT
                // tap run touchendZoom on garbage deltas.
                isMoved = false;
                endCoords = {} as Coords;
                const startPoint = this.getSwipeCords(e);
                samples = [{ x: startPoint.x, y: startPoint.y, t: Date.now() }];
                this.core.touchAction = 'zoomSwipe';
                _LGel = this.core
                    .getSlideItem(this.core.index)
                    .find('.lg-img-wrap')
                    .first();

                const dragAllowedAxises = this.getDragAllowedAxises(0);

                allowY = dragAllowedAxises.allowY;
                allowX = dragAllowedAxises.allowX;
                // Always captured: touchend runs on these whenever the
                // finger moved, and axis-gated capture fed it undefined
                // coords when both axes measured locked.
                startCoords = this.getSwipeCords(e);

                possibleSwipeCords = this.getPossibleSwipeDragCords();

                // reset opacity and transition duration
                this.core.outer.addClass(
                    'lg-zoom-dragging lg-zoom-drag-transition',
                );
            }
        });

        this.core.$inner.on('touchmove.lg', (e) => {
            if (
                e.touches.length === 1 &&
                this.core.touchAction === 'zoomSwipe' &&
                (this.$LG(e.target).hasClass('lg-item') ||
                    $item.get().contains(e.target))
            ) {
                e.preventDefault();
                this.core.touchAction = 'zoomSwipe';

                endCoords = this.getSwipeCords(e);
                samples = pushVelocitySample(samples, {
                    x: endCoords.x,
                    y: endCoords.y,
                    t: Date.now(),
                });

                if (
                    !isMoved &&
                    (Math.abs(endCoords.x - startCoords.x) > ZOOM_SWIPE_SLOP ||
                        Math.abs(endCoords.y - startCoords.y) > ZOOM_SWIPE_SLOP)
                ) {
                    isMoved = true;
                    // A caught toggle keeps its catch: the finger has its
                    // pan, its scale finishes at the release.
                    // Re-base the origin by the slop: the image starts
                    // moving from where it is and trails the finger by
                    // the slop, instead of jumping it in one frame.
                    startCoords = {
                        x:
                            startCoords.x +
                            clampSlop(endCoords.x - startCoords.x),
                        y:
                            startCoords.y +
                            clampSlop(endCoords.y - startCoords.y),
                    };
                }
                if (isMoved) {
                    this.setZoomSwipeStyles(
                        _LGel,
                        this.getZoomSwipeCords(
                            startCoords,
                            endCoords,
                            allowX,
                            allowY,
                            possibleSwipeCords,
                        ),
                    );
                }
            }
        });

        this.core.$inner.on('touchend.lg', (e) => {
            if (
                this.core.touchAction === 'zoomSwipe' &&
                (this.$LG(e.target).hasClass('lg-item') ||
                    $item.get().contains(e.target))
            ) {
                e.preventDefault();
                this.core.touchAction = undefined;
                this.core.outer.removeClass('lg-zoom-dragging');
                if (!isMoved) {
                    // The touchstart stopped any settling spring, a tap
                    // must not strand an out-of-bounds position.
                    this.settleIntoBounds();
                    return;
                }
                isMoved = false;
                this.touchendZoom(
                    startCoords,
                    endCoords,
                    allowX,
                    allowY,
                    getWindowedVelocity(samples, Date.now()),
                );
            }
        });

        this.core.$inner.on('touchcancel.lg', () => {
            if (this.core.touchAction !== 'zoomSwipe') {
                return;
            }
            // The system took the touch: a release without momentum,
            // nothing left armed.
            this.core.touchAction = undefined;
            this.core.outer.removeClass('lg-zoom-dragging');
            if (!isMoved) {
                this.settleIntoBounds();
                return;
            }
            isMoved = false;
            this.touchendZoom(startCoords, endCoords, allowX, allowY, {
                x: 0,
                y: 0,
            });
        });
    }

    zoomDrag(): void {
        let startCoords: Coords = {} as Coords;
        let endCoords: Coords = {} as Coords;
        let isDragging = false;
        let isMoved = false;

        // Allow x direction drag
        let allowX = false;

        // Allow Y direction drag
        let allowY = false;

        let dragSamples: VelocitySample[] = [];

        let possibleSwipeCords: PossibleCords;

        let _LGel: lgQuery;

        this.core.outer.on('mousedown.lg.zoom', (e) => {
            // Allow zoom only on image
            if (!this.isImageSlide(this.core.index)) {
                return;
            }
            const $item = this.core.getSlideItem(this.core.index);
            if (
                this.$LG(e.target).hasClass('lg-item') ||
                $item.get().contains(e.target)
            ) {
                // Only a drag that can actually take over may kill a
                // settling spring, an (often emulated) mousedown on an
                // un-zoomed image would strand the under-fit reset
                // mid-flight (zoomSwipe guards the same way).
                if (this.core.outer.hasClass('lg-zoomed')) {
                    this.stopZoomSpring();
                }
                dragSamples = [{ x: e.pageX, y: e.pageY, t: Date.now() }];
                _LGel = this.core
                    .getSlideItem(this.core.index)
                    .find('.lg-img-wrap')
                    .first();

                const dragAllowedAxises = this.getDragAllowedAxises(0);

                allowY = dragAllowedAxises.allowY;
                allowX = dragAllowedAxises.allowX;

                if (this.core.outer.hasClass('lg-zoomed')) {
                    if (
                        this.$LG(e.target).hasClass('lg-object') &&
                        (allowX || allowY)
                    ) {
                        e.preventDefault();
                        startCoords = this.getDragCords(e);

                        possibleSwipeCords = this.getPossibleSwipeDragCords();

                        isDragging = true;

                        this.core.outer
                            .removeClass('lg-grab')
                            .addClass(
                                'lg-grabbing lg-zoom-drag-transition lg-zoom-dragging',
                            );
                        // reset opacity and transition duration
                    }
                }
            }
        });

        this.$LG(window).on(
            `mousemove.lg.zoom.global${this.core.lgId}`,
            (e) => {
                if (isDragging) {
                    isMoved = true;
                    // A caught toggle keeps its catch: the finger has its
                    // pan, its scale finishes at the release.
                    endCoords = this.getDragCords(e);
                    dragSamples = pushVelocitySample(dragSamples, {
                        x: endCoords.x,
                        y: endCoords.y,
                        t: Date.now(),
                    });

                    const distance = this.getZoomSwipeCords(
                        startCoords,
                        endCoords,
                        allowX,
                        allowY,
                        possibleSwipeCords,
                    );

                    this.setZoomSwipeStyles(_LGel, distance);
                }
            },
        );

        this.$LG(window).on(`mouseup.lg.zoom.global${this.core.lgId}`, (e) => {
            if (isDragging) {
                isDragging = false;
                this.core.outer.removeClass('lg-zoom-dragging');

                // Fix for chrome mouse move on click
                if (
                    isMoved &&
                    (startCoords.x !== endCoords.x ||
                        startCoords.y !== endCoords.y)
                ) {
                    endCoords = this.getDragCords(e);

                    this.touchendZoom(
                        startCoords,
                        endCoords,
                        allowX,
                        allowY,
                        getWindowedVelocity(dragSamples, Date.now()),
                    );
                } else {
                    // The mousedown stopped any settling spring, a
                    // click must not strand an out-of-bounds position.
                    this.settleIntoBounds();
                }

                isMoved = false;
            } else if (this.caught) {
                // The mousedown caught a toggle but no drag took over: a
                // click lets it finish.
                this.settleIntoBounds();
            }

            this.core.outer.removeClass('lg-grabbing').addClass('lg-grab');
        });
    }

    closeGallery(): void {
        // A settled actual-size zoom swapped the image to natural px and
        // added the reset-transition !important rules, resetZoom's style
        // strip alone would leave the image at natural size, and the
        // zoom-from-origin close would shrink toward the wrong rect.
        if (this.imageReset) {
            this.resetImageTranslate(this.core.index);
        }
        this.resetZoom();
    }

    destroy(): void {
        // Unbind all events added by lightGallery zoom plugin
        this.$LG(window).off(`.lg.zoom.global${this.core.lgId}`);
        this.core.LGel.off('.lg.zoom');
        this.core.LGel.off('.zoom');
        clearTimeout(this.zoomableTimeout);
        this.zoomableTimeout = false;
    }
}
