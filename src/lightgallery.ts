import {
    MOTION_SPRINGS,
    createPosition,
    getCloseDragEffects,
    getCloseFlightDuration,
    getCloseFlightTracks,
    getEndBumpVelocity,
    getFlightChromeEnterMs,
    getFlightProgress,
    getFlightShadowOpacity,
    getFlightStateAt,
    getOpenFlightDuration,
    getOpenFlightTracks,
    formatOriginPose,
    getBoxFlightTracks,
    getOpenBoxStates,
    getRefitPose,
    getRefitTracks,
    isRefitNeeded,
    retargetRefit,
    type FlightBoxState,
    type FlightTrack,
    type RefitRect,
    type RefitTracks,
    getReleaseSpring,
    getSlideFrame,
    getCaptionFrame,
    getCounterRoll,
    getCounterRollTransform,
    getChromeTiming,
    getArrival,
    getPlaceholderBox,
    SPINNER_DELAY_MS,
    type IndicatorTravel,
    cssEasingTimeAt,
    OPEN_FLIGHT_EASING,
    getRubberBand,
    project,
    type OriginPose,
    type Position,
    type PositionStep,
    REDUCED_MOTION_PROFILE,
    applyMotionProfile,
    takeLicenseNotice,
    awaitDecode,
    whenImageHasPixels,
    formatSlideAnnouncement,
    getCenterCloseTransform,
    getDragCommitDistance,
    getDragFrame,
    getDragMode,
    hasInnerFrame,
    getEdgeFrictionedDelta,
    getFacadePoster,
    getYouTubePosterUrl,
    getSwipeAxis,
    getCaughtReleaseVerdict,
    getSwipeReleaseVerdict,
    getVerticalDragEffects,
    getWindowedVelocity,
    onTransitionSettle,
    pushVelocitySample,
    resolveGalleryMode,
    resolveSwipeTarget,
    shouldCloseOnVerticalDrag,
    type GalleryMode,
    type RotateGesture,
    type VelocitySample,
    coreDefaultIcons,
} from '@lightgallery/headless';

/**
 * One slide's drag/flight styles, written straight to the element; a
 * mode whose photo moves apart from its frame (lg-parallax) writes the
 * photo wrap's transform too, and a mode whose top card casts an edge
 * shade (lg-stack) writes its strength as the `--lg-shade` custom
 * property the stylesheet draws from.
 */
function writeSlideStyle(
    el: HTMLElement | undefined,
    style: {
        transform: string;
        opacity: number;
        inner?: string;
        shade?: number;
    },
): void {
    if (!el) {
        return;
    }
    el.style.transform = style.transform;
    el.style.opacity = String(style.opacity);
    if (style.shade !== undefined) {
        el.style.setProperty('--lg-shade', String(style.shade));
    }
    if (style.inner !== undefined) {
        const wrap = el.querySelector<HTMLElement>('.lg-img-wrap');
        if (wrap) {
            wrap.style.transform = style.inner;
        }
    }
}

/**
 * The photo wraps of the slides, for a mode whose frames move them
 * (lg-parallax): they ride the compositor with the slides and are
 * cleared with them at rest. Empty for every other mode.
 */
function innerWraps(
    mode: GalleryMode,
    slides: Array<HTMLElement | undefined>,
): HTMLElement[] {
    if (!hasInnerFrame(mode)) {
        return [];
    }
    return slides
        .map((el) => el?.querySelector<HTMLElement>('.lg-img-wrap'))
        .filter((wrap): wrap is HTMLElement => !!wrap);
}

import {
    AfterAppendSlideEventDetail,
    AfterAppendSubHtmlDetail,
    BeforeSlideDetail,
    lGEvents,
    SlideItemLoadDetail,
} from './lg-events';
import {
    LightGalleryAllSettings,
    lightGalleryCoreSettings,
    LightGallerySettings,
} from './lg-settings';
import { ToolbarOverflow } from './lg-toolbar-overflow';
import { applyCustomIcons, LgIcons } from './lg-icons';
import { runPositionFlight, runSprings } from './lg-spring-runner';
import { getSpringTransition } from './lg-motion';
import utils, { GalleryItem, ImageSize } from './lg-utils';
import { $LG, lgQuery } from './lgQuery';
import {
    Coords,
    MediaContainerPosition,
    SlideDirection,
    VideoInfo,
} from './types';

// @ref - https://stackoverflow.com/questions/3971841/how-to-resize-images-proportionally-keeping-the-aspect-ratio
// @ref - https://2ality.com/2017/04/setting-up-multi-platform-packages.html

// Unique id for each gallery
type MotionProfileKey = keyof typeof REDUCED_MOTION_PROFILE;

/** A navigation in flight on the position engine. */
interface SlideFlight {
    /** The slide it left (real index); the engine counts from `base`. */
    from: number;
    base: number;
    /** The slide it is heading for (real index). */
    to: number;
    direction: 'next' | 'prev';
    fromThumb: boolean;
    /** The outgoing slide and the neighbours on screen for the flight. */
    $outgoing: lgQuery;
    $prev: lgQuery;
    $next: lgQuery;
    width: number;
    /** The last midpoint commit's previous index, for afterSlide. */
    committedFrom: number | null;
    /** The finger holds the flight; `heldAt` is where it caught it. */
    held: boolean;
    heldAt: number;
    /** Where the flight was heading when the finger caught it. */
    heading: 'from' | 'to';
}

/** A stage box a plugin moves with a flight: its element and its shift at the thumbnail, px. */
export interface OriginFlightBox {
    el: HTMLElement;
    x: number;
    y: number;
}

/**
 * The numbers of an origin flight: the slide's pose on the thumbnail and,
 * for a plugin that crops the stage around the slides, the boxes that
 * fly with it. A spring flight animates these directly.
 */
export interface OriginFlight {
    pose: OriginPose;
    boxes?: OriginFlightBox[];
}

/** A stage box on a closing flight: its element and its motion. */
interface CloseFlightBox extends FlightBoxState {
    el: HTMLElement;
}

let lgId = 0;

export class LightGallery {
    public settings!: LightGalleryAllSettings;
    public galleryItems!: GalleryItem[];

    // Current gallery item
    public lgId!: number;

    public el!: HTMLElement;
    public LGel!: lgQuery;
    public lgOpened = false;

    public index = 0;

    // lightGallery modules
    public plugins: any[] = [];

    // false when lightGallery load first slide content;
    public lGalleryOn = false;

    // True when a slide animation is in progress
    public lgBusy = false;
    // Built-in icon SVGs: core defaults + whatever the instantiated
    // plugins register; `settings.icons` overrides per name at apply.
    private defaultIcons: LgIcons = { ...coreDefaultIcons };
    private toolbarOverflow?: ToolbarOverflow;

    // Type of touch action - {swipe, zoomSwipe, pinch}
    public touchAction?: 'swipe' | 'zoomSwipe' | 'pinch';

    /**
     * The two-finger twist a plugin offers the pinch: the rotate plugin
     * registers it (with `pinchToRotate`), the zoom plugin calls it from
     * its pinch when present. Plugins never import each other.
     */
    public rotateGesture?: RotateGesture;

    // Direction of swipe/drag - {horizontal, vertical}
    public swipeDirection?: 'horizontal' | 'vertical';

    // Rolling gesture samples, for the windowed release velocity
    private swipeSamples: VelocitySample[] = [];

    // Cancels a running release spring (slide snap-back / drag restore)
    private cancelSlideSpring?: () => void;

    // Timeout function for hiding controls;
    public hideBarTimeout: any;

    public currentItemsInDom: string[] = [];

    public outer!: lgQuery;

    public items: any;

    public $backdrop!: lgQuery;
    public $lgComponents!: lgQuery;

    public $container!: lgQuery;

    public $inner!: lgQuery;
    public $content!: lgQuery;
    public $toolbar!: lgQuery;

    // Scroll top value before lightGallery is opened
    public prevScrollTop = 0;

    // Element that held focus before the gallery opened; focus is returned
    // to it after close (dialog pattern; captured only when trapFocus runs).
    private prevActiveElement?: HTMLElement;

    public bodyPaddingRight = 0;

    private zoomFromOrigin!: boolean;

    // Read by the zoom plugin (upstream 2.x exposes it the same way).
    public currentImageSize?: ImageSize;

    private isDummyImageRemoved = false;

    private dragOrSwipeEnabled = false;

    private userSettings?: LightGallerySettings;

    /** The close drag's live pose, for the fling at release. */
    private closeDragPose?: { x: number; y: number; scale: number };
    /**
     * The thumbnail the open flight is about to fly with, loaded ahead
     * of the flight so the slide has pixels from its first frame; the
     * first slide's dummy image takes the element over.
     */
    private openThumb?: HTMLImageElement;

    /** A swipe-to-close release waiting for closeGallery to fly it home. */
    private pendingFling?: {
        pose: { x: number; y: number; scale: number };
        velocity: { x: number; y: number };
    };

    private cancelCloseFlight?: () => void;

    /** The teardown a swipe-to-close flight runs when its springs rest. */
    private onCloseFlightDone?: () => void;

    /**
     * The opening flight on springs while it runs: its cancel reports
     * how far it had come, so a close that interrupts it carries the
     * pose and velocity on; what waits for its landing (the first
     * slide's real image); the shadow under the flying photo.
     */
    private cancelOpenFlight?: () => number;
    private openFlightTracks?: FlightTrack[];
    private openFlightLanded: Array<() => void> = [];
    private flightShadow?: HTMLElement;

    /** The stage boxes a flight moves (a plugin's), to put back at its end. */
    private openFlightBoxes: HTMLElement[] = [];
    private closeFlightBoxes: HTMLElement[] = [];
    /**
     * The current photo's box at rest, as last laid out: the "first" of
     * a refit's FLIP. Measured at commit points (open landed, slide
     * settled, photo arrived, refit landed); a relayout measures the
     * "last" and springs the difference.
     */
    private restImageRect?: RefitRect;
    private cancelRefit?: () => number;
    private refitTracks?: RefitTracks;
    private refitWrap?: HTMLElement;

    /** Navigation as one number: the position engine, one per gallery. */
    private position?: Position;

    private cancelFlight?: () => void;

    private flight?: SlideFlight;

    /** The real index the engine's position counts from during a drag. */
    private dragBase = 0;

    /** The slide whose caption the caption bar shows. */
    private captionIndex = -1;

    /** The caption bar element, cached for the gesture in progress. */
    private captionBar: HTMLElement | null | undefined;

    /** The counter's rolling column, and the pair of numbers it holds. */
    private counterRoll: HTMLElement | null = null;
    private counterRollNumbers = '';

    /** The navigation in progress, as the indicators read it; none at rest. */
    private travel?: IndicatorTravel;

    /**
     * Sharpen on load, per slide: when its content was appended (a photo
     * that lands within a frame of it is cached and gets no fade), the
     * spinner's delay timer and the placeholder's leave timer.
     */
    private appendedAt = new Map<number, number>();
    private loadTimers = new Map<number, ReturnType<typeof setTimeout>>();
    private placeholderTimers = new Map<
        number,
        ReturnType<typeof setTimeout>
    >();

    /** Plugins that read the navigation's travel frame by frame. */
    private positionListeners: Array<(travel: IndicatorTravel) => void> = [];

    /**
     * The spring that follows a swipe's release while it runs: the engine
     * base it counts from, the pair it moves between and their elements,
     * so a touch can take it over as a flight.
     */
    private releaseSpring?: {
        base: number;
        to: number;
        direction: 'next' | 'prev';
        $current: lgQuery;
        $prev: lgQuery;
        $next: lgQuery;
        width: number;
    };

    /** The close flight waiting for the chrome to leave; cleared by open and destroy. */
    private closeFlightTimer: ReturnType<typeof setTimeout> | undefined;

    /** The configured values the calm profile replaces, kept to restore them. */
    private motionBaseline?: Partial<LightGalleryAllSettings>;

    private motionPreferenceQuery?: MediaQueryList;

    private onMotionPreferenceChange?: () => void;

    public mediaContainerPosition = {
        top: 0,
        bottom: 0,
    };

    constructor(element: HTMLElement, options?: LightGallerySettings) {
        if (!element) {
            return this;
        }
        lgId++;
        this.lgId = lgId;

        this.el = element;
        this.LGel = $LG(element);

        this.userSettings = options;
        this.generateSettings(options);

        this.buildModules();

        // When using dynamic mode, ensure dynamicEl is an array
        if (
            this.settings.dynamic &&
            this.settings.dynamicEl !== undefined &&
            !Array.isArray(this.settings.dynamicEl)
        ) {
            throw 'When using dynamic mode, you must also define dynamicEl as an Array.';
        }

        this.galleryItems = this.getItems();
        this.normalizeSettings();

        // Gallery items

        this.init();

        this.watchMotionPreference();

        this.validateLicense();

        return this;
    }

    private generateSettings(options?: LightGallerySettings) {
        // lightGallery settings
        this.settings = {
            ...lightGalleryCoreSettings,
            ...options,
            // Strings merge per-key (headless resolveSettings parity), // a partial override keeps every other default.
            strings: {
                ...lightGalleryCoreSettings.strings,
                ...(options?.strings ?? {}),
            },
        } as LightGalleryAllSettings;
        if (
            this.settings.isMobile &&
            typeof this.settings.isMobile === 'function'
                ? this.settings.isMobile()
                : utils.isMobile()
        ) {
            const mobileSettings = {
                ...this.settings.mobileSettings,
            };
            this.settings = { ...this.settings, ...mobileSettings };
        }

        // The motion setting: 'auto' follows the viewer's reduced-motion
        // preference (and keeps following it, see watchMotionPreference),
        // and the calm profile replaces the configured durations.
        this.motionBaseline = { motion: this.settings.motion };
        (Object.keys(REDUCED_MOTION_PROFILE) as MotionProfileKey[]).forEach(
            (key) => {
                (this.motionBaseline as Record<string, unknown>)[key] =
                    this.settings[key];
            },
        );
        this.settings = applyMotionProfile(
            this.settings,
            this.prefersReducedMotion(),
        );
    }

    private prefersReducedMotion(): boolean {
        return !!this.reducedMotionQuery()?.matches;
    }

    private reducedMotionQuery(): MediaQueryList | undefined {
        if (
            typeof window === 'undefined' ||
            typeof window.matchMedia !== 'function'
        ) {
            return undefined;
        }
        return window.matchMedia('(prefers-reduced-motion: reduce)');
    }

    /**
     * With `motion: 'auto'`, follow the preference while the gallery
     * lives: a change re-resolves the settings and re-applies the parts
     * the profile touches (mode class, durations, the reduced class).
     */
    private watchMotionPreference(): void {
        const query = this.reducedMotionQuery();
        if (
            !query ||
            typeof query.addEventListener !== 'function' ||
            this.motionBaseline?.motion !== 'auto'
        ) {
            return;
        }
        this.motionPreferenceQuery = query;
        this.onMotionPreferenceChange = () => {
            const previousMode = this.settings.mode;
            // Restore the configured values, then decide again.
            this.settings = applyMotionProfile(
                { ...this.settings, ...this.motionBaseline },
                query.matches,
            );
            this.settings.mode = resolveGalleryMode(this.settings.mode);
            this.zoomFromOrigin = this.settings.zoomFromOrigin;
            if (previousMode !== this.settings.mode) {
                this.outer.removeClass(previousMode);
                this.outer.addClass(this.settings.mode);
            }
            this.applyMotionStyles();
        };
        query.addEventListener('change', this.onMotionPreferenceChange);
    }

    /** The inline durations and the reduced-motion class the profile drives. */
    private applyMotionStyles(): void {
        this.$backdrop.css(
            'transition-duration',
            this.settings.backdropDuration + 'ms',
        );
        this.$inner.css('transition-timing-function', this.settings.easing);
        this.$inner.css('transition-duration', this.settings.speed + 'ms');
        // Slides read the speed per property: the transform runs for the
        // full duration while the crossfade stays short (see the mode
        // transitions in the stylesheet).
        this.$inner.css('--lg-speed', this.settings.speed + 'ms');
        if (this.settings.motion === 'reduced') {
            this.outer.addClass('lg-motion-reduced');
        } else {
            this.outer.removeClass('lg-motion-reduced');
        }
        this.publishChromeTiming();
    }

    /**
     * The chrome choreography's clock, as variables the stylesheet reads:
     * the snap spring (duration and easing), how long after the open the
     * controls may enter (65% of the open flight, or of the backdrop fade
     * without one) and their shared exit before the close flight.
     */
    private publishChromeTiming(
        flight: 'spring' | 'css' | 'fade' = this.settings.zoomFromOrigin &&
        this.settings.motion !== 'reduced' &&
        this.settings.startAnimationDuration > 0
            ? 'spring'
            : this.settings.zoomFromOrigin
            ? 'css'
            : 'fade',
    ): void {
        // Entrance at 65% of the way, not of the time: a spring flight
        // from its closed form, a CSS flight (a plugin's) from the
        // stylesheet's open curve, the backdrop fade from ease-in.
        let timing;
        let enterDelay;
        if (flight === 'spring') {
            const openMs = getOpenFlightDuration();
            timing = getChromeTiming(
                openMs,
                this.settings.motion,
                (progress) => getFlightChromeEnterMs(progress) / openMs,
            );
            // The springs start with the open; the chrome's clock starts
            // 10 ms in (see openGallery).
            enterDelay = timing.enterDelayMs - 10;
        } else {
            const flies = flight === 'css';
            timing = getChromeTiming(
                flies
                    ? this.settings.startAnimationDuration
                    : this.settings.backdropDuration,
                this.settings.motion,
                cssEasingTimeAt(flies ? OPEN_FLIGHT_EASING : 'ease-in'),
            );
            // A CSS flight's transform lands 100 ms after the open
            // starts, the chrome's clock starts 10 ms in.
            enterDelay = timing.enterDelayMs + (flies ? 90 : 0);
        }
        const { easing } = getSpringTransition('snap');
        this.outer.css('--lg-chrome-in', `${Math.max(0, enterDelay)}ms`);
        this.outer.css('--lg-chrome-duration', `${timing.durationMs}ms`);
        this.outer.css(
            '--lg-chrome-easing',
            timing.travels ? easing : 'ease-out',
        );
        this.outer.css('--lg-chrome-out', `${timing.exitMs}ms`);
    }

    private normalizeSettings() {
        // Resolve direction 'auto' against the gallery element once, // every direction-aware call site reads the resolved value.
        if (this.settings.direction === 'auto') {
            this.settings.direction =
                typeof window !== 'undefined' &&
                typeof window.getComputedStyle === 'function' &&
                window.getComputedStyle(this.el).direction === 'rtl'
                    ? 'rtl'
                    : 'ltr';
        }
        if (this.settings.slideEndAnimation) {
            this.settings.hideControlOnEnd = false;
        }
        if (!this.settings.closable) {
            this.settings.swipeToClose = false;
        }
        // A 2.x decorative mode removed in 3.1 renders as lg-slide (with
        // one warning); a custom transition keeps its own class.
        this.settings.mode = resolveGalleryMode(this.settings.mode);

        // And reset it on close to get the correct value next time
        // A dynamic gallery flies too, from the element passed to
        // openGallery, when that element or the item carries the media size.
        this.zoomFromOrigin = this.settings.zoomFromOrigin;

        if (this.settings.container) {
            const { container } = this.settings;
            if (typeof container === 'function') {
                this.settings.container = container();
            } else if (typeof container === 'string') {
                const el = document.querySelector<HTMLElement>(container);
                this.settings.container = el ?? document.body;
            }
        } else {
            this.settings.container = document.body;
        }

        // settings.preload should not be grater than $item.length
        this.settings.preload = Math.min(
            this.settings.preload,
            this.galleryItems.length,
        );
    }

    init(): void {
        this.addSlideVideoInfo(this.galleryItems);

        this.buildStructure();

        this.LGel.trigger(lGEvents.init, {
            instance: this,
        });

        if (this.settings.keyPress) {
            this.keyPress();
        }

        setTimeout(() => {
            this.enableDrag();
            this.enableSwipe();
            this.triggerPosterClick();
        }, 50);

        this.arrow();
        if (this.settings.mousewheel) {
            this.mousewheel();
        }

        if (!this.settings.dynamic) {
            this.openGalleryOnItemClick();
        }
    }

    openGalleryOnItemClick(): void {
        // Using for loop instead of using bubbling as the items can be any html element.
        for (let index = 0; index < this.items.length; index++) {
            const element = this.items[index];
            const $element = $LG(element);
            // Using different namespace for click because click event should not unbind if selector is same object('this')
            // @todo manage all event listners - should have namespace that represent element
            const uuid = lgQuery.generateUUID();
            $element
                .attr('data-lg-id', uuid)
                .on(`click.lgcustom-item-${uuid}`, (e) => {
                    e.preventDefault();
                    const currentItemIndex = this.settings.index || index;
                    this.openGallery(currentItemIndex, element);
                });
        }
    }

    /**
     * Module constructor
     * Modules are build incrementally.
     * Gallery should be opened only once all the modules are initialized.
     * use moduleBuildTimeout to make sure this
     */
    buildModules(): void {
        this.settings.plugins.forEach((plugin) => {
            this.plugins.push(new plugin(this, $LG));
        });
    }

    validateLicense(): void {
        const notice = takeLicenseNotice(this.settings.licenseKey);
        if (notice) console[notice.level](notice.message);
    }

    getSlideItem(index: number): lgQuery {
        return $LG(this.getSlideItemId(index));
    }

    getSlideItemId(index: number): string {
        return `#lg-item-${this.lgId}-${index}`;
    }

    getIdName(id: string): string {
        return `${id}-${this.lgId}`;
    }
    getElementById(id: string): lgQuery {
        return $LG(`#${this.getIdName(id)}`);
    }

    manageSingleSlideClassName(): void {
        if (this.galleryItems.length < 2) {
            this.outer.addClass('lg-single-item');
        } else {
            this.outer.removeClass('lg-single-item');
        }
    }

    buildStructure(): void {
        const container = this.$container && this.$container.get();
        if (container) {
            return;
        }
        let controls = '';
        let subHtmlCont = '';

        // Create controls
        if (this.settings.controls) {
            controls = `<button type="button" id="${this.getIdName(
                'lg-prev',
            )}" aria-label="${
                this.settings.strings['previousSlide']
            }" class="lg-prev lg-icon"> ${this.settings.prevHtml} </button>
                <button type="button" id="${this.getIdName(
                    'lg-next',
                )}" aria-label="${
                this.settings.strings['nextSlide']
            }" class="lg-next lg-icon"> ${this.settings.nextHtml} </button>`;
        }

        if (this.settings.appendSubHtmlTo !== '.lg-item') {
            // When the announcer owns slide-change announcements the caption
            // bar must not be a second live region (double announcements).
            subHtmlCont = this.settings.ariaAnnouncements
                ? '<div class="lg-sub-html"></div>'
                : '<div class="lg-sub-html" role="status" aria-live="polite"></div>';
        }

        let addClasses = '';

        if (this.settings.allowMediaOverlap) {
            // Do not remove space before last single quote
            addClasses += 'lg-media-overlap ';
        }

        // Dialogs need an accessible name; fall back to a localizable
        // aria-label when the consumer doesn't provide ariaLabelledby.
        const ariaLabelledby = this.settings.ariaLabelledby
            ? 'aria-labelledby="' + this.settings.ariaLabelledby + '"'
            : `aria-label="${this.settings.strings['galleryLabel']}"`;
        const ariaDescribedby = this.settings.ariaDescribedby
            ? 'aria-describedby="' + this.settings.ariaDescribedby + '"'
            : '';

        const containerClassName = `lg-container ${this.settings.addClass} ${
            document.body !== this.settings.container ? 'lg-inline' : ''
        }`;
        const closeIcon =
            this.settings.closable && this.settings.showCloseIcon
                ? `<button type="button" aria-label="${
                      this.settings.strings['closeGallery']
                  }" id="${this.getIdName(
                      'lg-close',
                  )}" class="lg-close lg-icon"></button>`
                : '';
        const maximizeIcon = this.settings.showMaximizeIcon
            ? `<button type="button" aria-label="${
                  this.settings.strings['toggleMaximize']
              }" id="${this.getIdName(
                  'lg-maximize',
              )}" class="lg-maximize lg-icon"></button>`
            : '';
        const template = `
        <div class="${containerClassName}" id="${this.getIdName(
            'lg-container',
        )}" tabindex="-1" aria-modal="true" ${ariaLabelledby} ${ariaDescribedby} role="dialog" dir="${this.getDirection()}"
        >
            <div id="${this.getIdName(
                'lg-backdrop',
            )}" class="lg-backdrop"></div>
            ${
                this.settings.ariaAnnouncements
                    ? `<div id="${this.getIdName(
                          'lg-announcer',
                      )}" class="lg-announcer" role="status" aria-live="polite"></div>`
                    : ''
            }

            <div id="${this.getIdName(
                'lg-outer',
            )}" class="lg-outer lg-use-css3 lg-css3 lg-hide-items ${addClasses} ">

              <div id="${this.getIdName('lg-content')}" class="lg-content">
                <div id="${this.getIdName('lg-inner')}" class="lg-inner">
                </div>
                ${controls}
              </div>
                <div id="${this.getIdName(
                    'lg-toolbar',
                )}" class="lg-toolbar lg-group">
                    ${maximizeIcon}
                    ${closeIcon}
                    </div>
                    ${
                        this.settings.appendSubHtmlTo === '.lg-outer'
                            ? subHtmlCont
                            : ''
                    }
                <div id="${this.getIdName(
                    'lg-components',
                )}" class="lg-components">
                    ${
                        this.settings.appendSubHtmlTo === '.lg-sub-html'
                            ? subHtmlCont
                            : ''
                    }
                </div>
            </div>
        </div>
        `;

        $LG(this.settings.container).append(template);

        if (document.body !== this.settings.container) {
            $LG(this.settings.container).css('position', 'relative');
        }

        this.outer = this.getElementById('lg-outer');
        this.$lgComponents = this.getElementById('lg-components');
        this.$backdrop = this.getElementById('lg-backdrop');
        this.$container = this.getElementById('lg-container');
        this.$inner = this.getElementById('lg-inner');
        this.$content = this.getElementById('lg-content');
        this.$toolbar = this.getElementById('lg-toolbar');

        let outerClassNames = `${this.settings.mode} `;

        this.manageSingleSlideClassName();

        if (this.settings.enableDrag) {
            outerClassNames += 'lg-grab ';
        }

        this.outer.addClass(outerClassNames);
        this.applyMotionStyles();

        if (this.settings.download) {
            this.$toolbar.append(
                `<a id="${this.getIdName(
                    'lg-download',
                )}" target="_blank" rel="noopener" aria-label="${
                    this.settings.strings['download']
                }" download class="lg-download lg-icon"></a>`,
            );
        }

        this.counter();

        $LG(window).on(
            `resize.lg.global${this.lgId} orientationchange.lg.global${this.lgId}`,
            () => {
                this.refreshOnResize();
            },
        );

        this.hideBars();

        this.manageCloseGallery();
        this.toggleMaximize();

        this.initModules();

        // After the plugins have appended their buttons, and before the
        // icon pass, so the More options button gets its icon too.
        if (this.settings.toolbarOverflow) {
            this.toolbarOverflow = new ToolbarOverflow(this.$toolbar.get(), {
                id: this.getIdName('lg-more'),
                label: this.settings.strings.moreOptions,
            });
            const update = () => this.toolbarOverflow?.update();
            this.LGel.on(`${lGEvents.afterOpen}.lg`, update);
            this.LGel.on(`${lGEvents.afterSlide}.lg`, update);
            this.LGel.on(`${lGEvents.containerResize}.lg`, update);
            this.LGel.on(`${lGEvents.beforeClose}.lg`, () =>
                this.toolbarOverflow?.close(false),
            );
        }

        // Icons: one pass after the plugins have appended their buttons
        // and registered their default sets, every icon element exists
        // by now. `settings.icons` overrides per name; pairs fall back
        // whole (see lg-icons.ts).
        applyCustomIcons(
            this.$container.get(),
            this.defaultIcons,
            this.settings.icons,
        );
    }

    /**
     * Merge a plugin's built-in icon SVGs into the default set (called
     * from plugin `init()`, before the icon pass runs). Consumer
     * `settings.icons` still win over anything registered here.
     */
    registerDefaultIcons(icons: LgIcons): void {
        this.defaultIcons = { ...this.defaultIcons, ...icons };
    }

    /**
     * Cache the fitted (contain) size of a slide's media. Every consumer
     * of `currentImageSize` measures against the CURRENT slide: the
     * actual-size zoom divides the natural width by it, and the
     * zoom-from-origin close flight positions against it. Recomputed on
     * every slide change, not just at open — one cached landscape size
     * makes a portrait slide zoom to the wrong scale and then snap to
     * its real size when the natural-px swap lands.
     */
    private updateCurrentImageSize(index: number): void {
        const { __slideVideoInfo, lgSize } = this.galleryItems[index];
        const { top, bottom } = this.mediaContainerPosition;
        this.currentImageSize = utils.getSize(
            this.items[index],
            this.outer,
            top + bottom,
            __slideVideoInfo && this.settings.videoMaxSize,
            lgSize,
        );
    }

    refreshOnResize(): void {
        if (this.lgOpened) {
            const currentGalleryItem = this.galleryItems[this.index];
            const { __slideVideoInfo } = currentGalleryItem;

            this.mediaContainerPosition = this.getMediaContainerPosition();
            this.updateCurrentImageSize(this.index);
            if (__slideVideoInfo) {
                this.resizeVideoSlide(this.index, this.currentImageSize);
            }
            if (this.zoomFromOrigin && !this.isDummyImageRemoved) {
                const imgStyle = this.getDummyImgStyles(this.currentImageSize);
                this.outer
                    .find('.lg-current .lg-dummy-img')
                    .first()
                    .attr('style', imgStyle);
            }
            this.resizePlaceholders();
            this.LGel.trigger(lGEvents.containerResize);
            // After the plugins' own resets (the zoom plugin writes the
            // wrap's translate back to zero), so the refit is the last word.
            this.refit();
        }
    }

    /** The current slide's photo and its wrap, when the slide shows an image. */
    private getRefitTarget(): { img: HTMLElement; wrap: HTMLElement } | null {
        const $slide = this.getSlideItem(this.index);
        const wrap = $slide.find('.lg-img-wrap').first().get();
        const img = $slide.find('.lg-object').first().get();
        if (!wrap || !img || !(img instanceof HTMLImageElement)) {
            return null;
        }
        return { img, wrap };
    }

    /** Whether a plugin has the current photo rotated or flipped (it owns the refit then). */
    private isCurrentSlideRotated(): boolean {
        const rotate = this.getSlideItem(this.index)
            .find('.lg-img-rotate')
            .first()
            .get();
        if (!rotate) {
            return false;
        }
        const transform = rotate.style.transform;
        return (
            /rotate\((?!0deg\))/.test(transform) || /scale3d\(-/.test(transform)
        );
    }

    /**
     * Remember where the current photo rests, at a commit point. A
     * running refit is left alone: its own landing records.
     */
    private recordImageRest(): void {
        if (this.cancelRefit) {
            return;
        }
        const target = this.getRefitTarget();
        this.restImageRect = target ? this.measureRect(target.img) : undefined;
    }

    private measureRect(el: HTMLElement): RefitRect {
        const { left, top, width, height } = el.getBoundingClientRect();
        return { left, top, width, height };
    }

    /**
     * The photo has a new fit: spring it there from where it was (a
     * FLIP on `glide`) instead of jumping. Resize, orientation change,
     * the fullscreen toggle (a resize to the browser) and the inline
     * maximize all come through here. A refit interrupted by another
     * relayout retargets from where the photo is, velocity kept, so a
     * window dragged by its edge has the photo trail it. Instant (the
     * CSS layout alone) while a flight, a drag or a slide transition
     * runs, when the zoom plugin is zoomed, when a plugin has the photo
     * rotated, and with motion reduced.
     */
    private refit(): void {
        const target = this.getRefitTarget();
        if (!target) {
            this.endRefit();
            this.restImageRect = undefined;
            return;
        }
        const { img, wrap } = target;
        const previous = this.restImageRect;
        const running =
            this.cancelRefit && this.refitTracks && previous
                ? {
                      elapsed: this.cancelRefit(),
                      tracks: this.refitTracks,
                      rest: previous,
                  }
                : undefined;
        this.endRefit();
        const next = this.measureRect(img);
        this.restImageRect = next;
        if (
            this.settings.motion === 'reduced' ||
            this.cancelOpenFlight ||
            this.cancelCloseFlight ||
            this.lgBusy ||
            this.flight ||
            this.touchAction ||
            this.outer.hasClass('lg-zoomed') ||
            // The zoom plugin writes the image's scale inline whenever
            // it holds the photo, zoomed or on its way back to fit
            // (`lg-zoomed` drops as that toggle starts); it resets its
            // own pan on a resize, and a spring on the wrap would fight
            // it.
            !!img.style.transform ||
            this.isCurrentSlideRotated()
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
        this.refitTracks = tracks;
        this.refitWrap = wrap;
        wrap.style.transitionProperty = 'none';
        const render = ([x, y, scale]: number[]) => {
            wrap.style.transform = `translate3d(${x}px, ${y}px, 0) scale3d(${scale}, ${scale}, 1)`;
        };
        // The first frame goes out with the relayout: the photo never
        // shows its new fit before it starts moving there.
        render(tracks.map((track) => track.from));
        this.cancelRefit = runSprings(
            tracks,
            render,
            () => {
                this.endRefit();
                this.restImageRect = this.measureRect(img);
            },
            { elements: [wrap] },
        );
    }

    /** Stop a refit and give the wrap back to the stylesheet. */
    private endRefit(): void {
        if (this.cancelRefit) {
            const cancel = this.cancelRefit;
            this.cancelRefit = undefined;
            cancel();
        }
        this.refitTracks = undefined;
        if (this.refitWrap) {
            this.refitWrap.style.transform = '';
            this.refitWrap.style.transitionProperty = '';
            this.refitWrap = undefined;
        }
    }

    resizeVideoSlide(index: number, imageSize?: ImageSize): void {
        const lgVideoStyle = this.getVideoContStyle(imageSize);
        const currentSlide = this.getSlideItem(index);
        currentSlide.find('.lg-video-cont').attr('style', lgVideoStyle);
    }

    /**
     * Update slides dynamically.
     * Add, edit or delete slides dynamically when lightGallery is opened.
     * Modify the current gallery items and pass it via updateSlides method
     * @note
     * - Do not mutate existing lightGallery items directly.
     * - Always pass a new list of gallery items
     * - You need to take care of thumbnails outside the gallery if any
     * - use this method only if you want to update slides when the gallery is opened. Otherwise, use `refresh()` method.
     * @param items Gallery items
     * @param index After the update operation, which slide gallery should navigate to
     * @category lGPublicMethods
     * @example
     * const plugin = lightGallery();
     *
     * // Adding slides dynamically
     * let galleryItems = [
     * // Access existing lightGallery items
     * // galleryItems are automatically generated internally from the gallery HTML markup
     * // or directly from galleryItems when dynamic gallery is used
     *   ...plugin.galleryItems,
     *     ...[
     *       {
     *         src: 'img/img-1.png',
     *           thumb: 'img/thumb1.png',
     *         },
     *     ],
     *   ];
     *   plugin.updateSlides(
     *     galleryItems,
     *     plugin.index,
     *   );
     *
     *
     * // Remove slides dynamically
     * galleryItems = JSON.parse(
     *   JSON.stringify(plugin.galleryItems),
     * );
     * galleryItems.shift();
     * plugin.updateSlides(galleryItems, 1);
     * @see <a href="/demos/update-slides/">Demo</a>
     */
    updateSlides(items: GalleryItem[], index: number): void {
        if (this.index > items.length - 1) {
            this.index = items.length - 1;
        }
        if (items.length === 1) {
            this.index = 0;
        }
        if (!items.length) {
            this.closeGallery();
            return;
        }
        const currentSrc = this.galleryItems[index].src;
        this.galleryItems = items;
        this.updateControls();
        this.$inner.empty();
        this.currentItemsInDom = [];

        let _index = 0;
        // Find the current index based on source value of the slide
        this.galleryItems.some((galleryItem, itemIndex) => {
            if (galleryItem.src === currentSrc) {
                _index = itemIndex;
                return true;
            }
            return false;
        });

        this.currentItemsInDom = this.organizeSlideItems(_index, -1);
        this.loadContent(_index, true);
        this.getSlideItem(_index).addClass('lg-current');

        this.index = _index;
        this.updateCurrentCounter(_index);
        this.LGel.trigger(lGEvents.updateSlides);
    }

    // Get gallery items based on multiple conditions
    getItems(): GalleryItem[] {
        // Gallery items
        this.items = [];
        if (!this.settings.dynamic) {
            if (this.settings.selector === 'this') {
                this.items.push(this.el);
            } else if (this.settings.selector) {
                if (typeof this.settings.selector === 'string') {
                    if (this.settings.selectWithin) {
                        const selectWithin = $LG(this.settings.selectWithin);
                        this.items = selectWithin
                            .find(this.settings.selector)
                            .get();
                    } else {
                        this.items = this.el.querySelectorAll(
                            this.settings.selector,
                        );
                    }
                } else {
                    this.items = this.settings.selector;
                }
            } else {
                this.items = this.el.children;
            }
            return utils.getDynamicOptions(
                this.items,
                this.settings.extraProps,
                this.settings.getCaptionFromTitleOrAlt,
                this.settings.exThumbImage,
            );
        } else {
            return this.settings.dynamicEl || [];
        }
    }

    shouldHideScrollbar(): boolean {
        return (
            this.settings.hideScrollbar &&
            document.body === this.settings.container
        );
    }

    hideScrollbar(): void {
        if (!this.shouldHideScrollbar()) {
            return;
        }
        this.bodyPaddingRight = parseFloat($LG('body').style().paddingRight);
        const bodyRect = document.documentElement.getBoundingClientRect();
        const scrollbarWidth = window.innerWidth - bodyRect.width;

        $LG(document.body).css(
            'padding-right',
            scrollbarWidth + this.bodyPaddingRight + 'px',
        );
        $LG(document.body).addClass('lg-overlay-open');
    }

    resetScrollBar(): void {
        if (!this.shouldHideScrollbar()) {
            return;
        }
        $LG(document.body).css('padding-right', this.bodyPaddingRight + 'px');
        $LG(document.body).removeClass('lg-overlay-open');
    }

    /**
     * Open lightGallery.
     * Open gallery with specific slide by passing index of the slide as parameter.
     * @category lGPublicMethods
     * @param {Number} index  - index of the slide
     * @param {HTMLElement} element - Which image lightGallery should zoom from
     *
     * @example
     * const $dynamicGallery = document.getElementById('dynamic-gallery-demo');
     * const dynamicGallery = lightGallery($dynamicGallery, {
     *     dynamic: true,
     *     dynamicEl: [
     *         {
     *              src: 'img/1.jpg',
     *              thumb: 'img/thumb-1.jpg',
     *              subHtml: '<h4>Image 1 title</h4><p>Image 1 descriptions.</p>',
     *         },
     *         ...
     *     ],
     * });
     * $dynamicGallery.addEventListener('click', function () {
     *     // Starts with third item.(Optional).
     *     // This is useful if you want use dynamic mode with
     *     // custom thumbnails (thumbnails outside gallery),
     *     dynamicGallery.openGallery(2);
     * });
     *
     */
    openGallery(index = this.settings.index, element?: HTMLElement): void {
        // prevent accidental double execution
        if (this.lgOpened) return;
        this.lgOpened = true;
        this.outer.removeClass('lg-hide-items');

        this.hideScrollbar();

        // Add display block, but still has opacity 0
        this.$container.addClass('lg-show');

        const itemsToBeInsertedToDom = this.getItemsToBeInsertedToDom(
            index,
            index,
        );
        this.currentItemsInDom = itemsToBeInsertedToDom;

        let items = '';
        itemsToBeInsertedToDom.forEach((item) => {
            items = items + `<div id="${item}" class="lg-item"></div>`;
        });

        this.$inner.append(items);
        this.addHtml(index);
        let transform: string | undefined = '';
        this.mediaContainerPosition = this.getMediaContainerPosition();
        const { top, bottom } = this.mediaContainerPosition;
        if (!this.settings.allowMediaOverlap) {
            this.setMediaContainerPosition(top, bottom);
        }
        const { __slideVideoInfo, lgSize } = this.galleryItems[index];
        let springFlight: OriginFlight | undefined;
        if (this.zoomFromOrigin && element) {
            this.currentImageSize = utils.getSize(
                element,
                this.outer,
                top + bottom,
                __slideVideoInfo && this.settings.videoMaxSize,
                lgSize,
            );
            transform = this.getOriginTransform(element, this.currentImageSize);
            springFlight = this.getSpringFlight(
                element,
                transform,
                this.currentImageSize,
            );
        }
        if (!this.zoomFromOrigin || !transform) {
            this.outer.addClass(this.settings.startClass);
            this.getSlideItem(index).removeClass('lg-complete');
        }
        // The chrome's clock follows the open this gallery gets.
        this.publishChromeTiming(
            springFlight ? 'spring' : transform ? 'css' : 'fade',
        );
        this.index = index;
        this.position = undefined;
        clearTimeout(this.closeFlightTimer);
        this.closeFlightTimer = undefined;
        this.LGel.trigger(lGEvents.beforeOpen);

        // add class lg-current to remove initial transition
        this.getSlideItem(index).addClass('lg-current');

        this.lGalleryOn = false;
        // Store the current scroll top value to scroll back after closing the gallery..
        this.prevScrollTop = $LG(window).scrollTop();

        // Remember where focus came from so it can be returned on close
        // (dialog pattern). Captured under the same condition that moves
        // focus into the gallery, never touched otherwise.
        if (
            this.settings.trapFocus &&
            document.body === this.settings.container
        ) {
            this.prevActiveElement =
                document.activeElement instanceof HTMLElement
                    ? document.activeElement
                    : undefined;
        }

        // The thumbnail the first slide flies with, loaded ahead of the
        // flight: a thumbnail the memory cache no longer holds (a first
        // open on a phone) would be fetched again by the flying element
        // and have nothing to paint for its first frames, the slide
        // flying empty over the backdrop until the photo lands. The wait
        // is invisible (the page still shows the grid) and capped.
        const thumbSrc =
            this.zoomFromOrigin && transform
                ? this.getPlaceholderSrc(index)
                : undefined;
        let thumb: HTMLImageElement | undefined;
        if (thumbSrc) {
            thumb = new Image();
            thumb.src = thumbSrc;
            this.openThumb = thumb;
        }
        const begin = () =>
            setTimeout(() => {
                // Need to check both zoomFromOrigin and transform values as we need to set set the
                // default opening animation if user missed to add the lg-size attribute

                if (this.zoomFromOrigin && transform && springFlight) {
                    // Flight 2.0: springs on x, y and scale from the
                    // thumbnail's pose, starting now.
                    this.flyOpen(this.getSlideItem(index), springFlight);
                } else if (this.zoomFromOrigin && transform) {
                    // A plugin's flight (its own transform): the CSS curve.
                    const currentSlide = this.getSlideItem(index);
                    currentSlide.css('transform', transform);
                    setTimeout(() => {
                        currentSlide
                            .addClass('lg-start-progress lg-start-end-progress')
                            .css(
                                'transition-duration',
                                this.settings.startAnimationDuration + 'ms',
                            );
                        this.outer.addClass('lg-zoom-from-image');
                    });
                    setTimeout(() => {
                        currentSlide.css('transform', 'translate3d(0, 0, 0)');
                    }, 100);
                }

                setTimeout(() => {
                    this.$backdrop.addClass('in');
                    // One clock for the chrome: every piece flips now and
                    // enters on its own offset from `--lg-chrome-in` (see the
                    // stylesheet), after the photo.
                    this.$container.addClass('lg-show-in');
                    this.outer.addClass('lg-components-open');
                }, 10);

                setTimeout(() => {
                    if (
                        this.settings.trapFocus &&
                        document.body === this.settings.container
                    ) {
                        this.trapFocus();
                    }
                }, this.settings.backdropDuration + 50);

                // lg-visible class resets gallery opacity to 1
                if (!this.zoomFromOrigin || !transform) {
                    setTimeout(() => {
                        this.outer.addClass('lg-visible');
                        this.recordImageRest();
                    }, this.settings.backdropDuration);
                }

                // initiate slide function
                this.slide(index, false, false, false);

                this.LGel.trigger(lGEvents.afterOpen);
            });
        if (thumb) {
            whenImageHasPixels(thumb, () => {
                if (this.lgOpened) {
                    begin();
                }
            });
        } else {
            begin();
        }

        if (document.body === this.settings.container) {
            $LG('html').addClass('lg-on');
        }
    }

    /**
     * The zoom-from-origin transform for a trigger: it lands the slide on
     * the trigger's thumbnail, the start of the opening flight and the end
     * of the closing one. Undefined when the trigger cannot anchor a flight,
     * and the gallery opens or closes about the stage centre instead.
     * Plugins may replace it on the instance to fly differently.
     */
    public getOriginTransform(
        element: HTMLElement,
        imageSize?: ImageSize,
    ): string | undefined {
        const { top, bottom } = this.mediaContainerPosition;
        return utils.getTransform(element, this.outer, top, bottom, imageSize);
    }

    /**
     * The numbers of the origin flight for a trigger: the slide's pose on
     * its thumbnail, which the spring flights animate. Undefined when the
     * trigger cannot anchor a flight. Plugins may replace it on the
     * instance to fly differently (the origin crop adds the stage boxes
     * that fly with the slide); one that replaces only `getOriginTransform`
     * keeps the CSS curve.
     */
    public getOriginFlight(
        element: HTMLElement,
        imageSize?: ImageSize,
    ): OriginFlight | undefined {
        const { top, bottom } = this.mediaContainerPosition;
        const pose = utils.getOriginPose(
            element,
            this.outer,
            top,
            bottom,
            imageSize,
        );
        return pose ? { pose } : undefined;
    }

    /**
     * The flight the springs run, when they do: the flight's numbers
     * agree with its transform (a plugin that replaces the transform
     * alone keeps the CSS curve), the pose is finite (an unmeasured stage
     * would never rest), the flight has a duration and the profile is not
     * the calm one.
     */
    private getSpringFlight(
        element: HTMLElement,
        transform: string | undefined,
        imageSize?: ImageSize,
    ): OriginFlight | undefined {
        if (
            !transform ||
            this.settings.startAnimationDuration <= 0 ||
            this.settings.motion === 'reduced'
        ) {
            return undefined;
        }
        const flight = this.getOriginFlight(element, imageSize);
        if (!flight) {
            return undefined;
        }
        const { pose } = flight;
        const numbers = [pose.x, pose.y, pose.scaleX, pose.scaleY];
        (flight.boxes ?? []).forEach((box) => numbers.push(box.x, box.y));
        if (!numbers.every(Number.isFinite)) {
            return undefined;
        }
        return formatOriginPose(pose) === transform ? flight : undefined;
    }

    /** A flight's stage boxes take their frames: cropping, no transition of their own. */
    private holdFlightBoxes(boxes: HTMLElement[]): void {
        boxes.forEach((box) => {
            box.style.overflow = 'hidden';
            box.style.transitionProperty = 'none';
        });
    }

    /** The flight is over: the boxes are inert again. */
    private releaseFlightBoxes(boxes: HTMLElement[]): void {
        boxes.forEach((box) => {
            box.style.overflow = '';
            box.style.transitionProperty = '';
            box.style.transform = '';
        });
    }

    /** One frame of a flight's stage boxes, from the tracks after the slide's four. */
    private writeFlightBoxes(boxes: HTMLElement[], values: number[]): void {
        boxes.forEach((box, i) => {
            box.style.transform = `translate3d(${values[4 + 2 * i]}px, ${
                values[5 + 2 * i]
            }px, 0)`;
        });
    }

    /**
     * The opening flight on springs: x and y on the flight family (y a
     * little slower, so the path bends), the scale critically damped,
     * from the thumbnail's pose to rest, handed to the compositor. The
     * backdrop and the shadow read the flight's progress; the chrome's
     * entrance is published from the same curve. The slide keeps the
     * `lg-start-end-progress` contract the stylesheet keys on (no mode
     * transition, no spinner) while the springs own its transform.
     */
    private flyOpen($slide: lgQuery, flight: OriginFlight): void {
        const slide = $slide.get();
        const backdrop = this.$backdrop.get();
        const shadow = this.mountFlightShadow($slide, this.currentImageSize);
        // A plugin's stage boxes fly with the slide, on the same springs,
        // from their crop to rest.
        const boxes = (flight.boxes ?? []).map((box) => box.el);
        const tracks: FlightTrack[] = [
            ...getOpenFlightTracks(flight.pose),
            ...getBoxFlightTracks(
                getOpenBoxStates(flight.boxes ?? []),
                MOTION_SPRINGS.flight,
                MOTION_SPRINGS.flightY,
            ),
        ];
        const scaleTrack = tracks[2]!;
        this.openFlightTracks = tracks;
        this.openFlightBoxes = boxes;
        this.holdFlightBoxes(boxes);
        $slide.addClass('lg-start-end-progress');
        slide.style.transitionProperty = 'none';
        this.outer.addClass('lg-zoom-from-image');
        this.$backdrop.css('transition-duration', '0ms');
        this.$backdrop.addClass('in');
        const backdropTo = this.getBackdropOpacity();
        const render = ([x, y, scaleX, scaleY]: number[]) => {
            const progress = getFlightProgress(
                scaleX!,
                scaleTrack.from,
                scaleTrack.target,
            );
            slide.style.transform = `translate3d(${x}px, ${y}px, 0) scale3d(${scaleX}, ${scaleY}, 1)`;
            backdrop.style.opacity = String(backdropTo * progress);
            shadow.style.opacity = String(getFlightShadowOpacity(progress));
        };
        const renderAll = (values: number[]) => {
            render(values);
            this.writeFlightBoxes(boxes, values);
        };
        // The first frame lands with the open: the photo starts on the
        // thumbnail, not a frame later.
        renderAll(tracks.map((track) => track.from));
        this.cancelOpenFlight = runSprings(
            tracks,
            renderAll,
            () => this.landOpenFlight($slide),
            { elements: [slide, backdrop, shadow, ...boxes] },
        );
    }

    /** The open flight rests: the slide is itself again, the gallery visible. */
    private landOpenFlight($slide: lgQuery): void {
        this.cancelOpenFlight = undefined;
        this.openFlightTracks = undefined;
        $slide
            .removeClass('lg-start-end-progress lg-start-progress')
            .removeAttr('style');
        this.removeFlightShadow();
        this.releaseFlightBoxes(this.openFlightBoxes);
        this.openFlightBoxes = [];
        const backdrop = this.$backdrop.get();
        backdrop.style.opacity = '';
        backdrop.style.transitionDuration =
            this.settings.backdropDuration + 'ms';
        this.outer.addClass('lg-visible');
        this.recordImageRest();
        const landed = this.openFlightLanded;
        this.openFlightLanded = [];
        landed.forEach((callback) => callback());
    }

    /** The backdrop's resting opacity, the theme's, read without any inline value. */
    private getBackdropOpacity(): number {
        const backdrop = this.$backdrop.get();
        const inline = backdrop.style.opacity;
        backdrop.style.opacity = '';
        const value = parseFloat(window.getComputedStyle(backdrop).opacity);
        backdrop.style.opacity = inline;
        return Number.isFinite(value) && value > 0 ? value : 1;
    }

    /**
     * The shadow under a flying photo, sized like the photo's box, for
     * the flight alone: the runtime writes its opacity per frame.
     */
    private mountFlightShadow(
        $slide: lgQuery,
        imageSize?: ImageSize,
    ): HTMLElement {
        this.removeFlightShadow();
        const shadow = document.createElement('span');
        shadow.className = 'lg-flight-shadow';
        shadow.setAttribute('aria-hidden', 'true');
        shadow.style.cssText = this.getDummyImgStyles(imageSize);
        // Under the photo by stacking (the stylesheet), so it can join
        // the slide before or after its content.
        $slide.get().appendChild(shadow);
        this.flightShadow = shadow;
        return shadow;
    }

    private removeFlightShadow(): void {
        this.flightShadow?.remove();
        this.flightShadow = undefined;
    }

    /**
     * Note - Changing the position of the media on every slide transition creates a flickering effect.
     * Therefore, the height of the caption is calculated dynamically, only once based on the first slide caption.
     * if you have dynamic captions for each media,
     * you can provide an appropriate height for the captions via defaultCaptionHeight option
     */
    public getMediaContainerPosition(): MediaContainerPosition {
        if (this.settings.allowMediaOverlap) {
            return {
                top: 0,
                bottom: 0,
            };
        }
        const top = this.$toolbar.get().clientHeight || 0;
        const subHtml = this.outer.find('.lg-components .lg-sub-html').get();
        const captionHeight =
            this.settings.defaultCaptionHeight ||
            (subHtml && subHtml.clientHeight) ||
            0;
        const thumbContainer = this.outer.find('.lg-thumb-outer').get();
        const thumbHeight = thumbContainer ? thumbContainer.clientHeight : 0;
        const bottom = thumbHeight + captionHeight;
        return {
            top,
            bottom,
        };
    }

    private setMediaContainerPosition(top = 0, bottom = 0): void {
        this.$content.css('top', top + 'px').css('bottom', bottom + 'px');
    }

    hideBars(): void {
        // Hide controllers if mouse doesn't move for some period
        setTimeout(() => {
            this.outer.removeClass('lg-hide-items');
            if (this.settings.hideBarsDelay > 0) {
                this.outer.on('mousemove.lg click.lg touchstart.lg', () => {
                    this.outer.removeClass('lg-hide-items');

                    clearTimeout(this.hideBarTimeout);

                    // Timeout will be cleared on each slide movement also
                    this.hideBarTimeout = setTimeout(() => {
                        this.outer.addClass('lg-hide-items');
                    }, this.settings.hideBarsDelay);
                });
                this.outer.trigger('mousemove.lg');
            }
        }, this.settings.showBarsAfter);
    }

    /**
     *  @desc Create image counter
     *  Ex: 1/10
     */
    counter(): void {
        if (this.settings.counter) {
            // With the announcer active the counter is decorative, the
            // announcer already conveys the position in a friendlier form.
            const counterA11yAttrs = this.settings.ariaAnnouncements
                ? 'aria-hidden="true"'
                : 'role="status" aria-live="polite"';
            // The current number: a column of digits that rolls with the
            // navigation (hidden from assistive tech, drawn by the
            // stylesheet from data attributes) beside the stable text a
            // screen reader, and a test, reads.
            const counterHtml = `<div class="lg-counter" ${counterA11yAttrs}>
                <span id="${this.getIdName(
                    'lg-counter-current',
                )}" class="lg-counter-current"><span class="lg-counter-roll" aria-hidden="true"></span><span class="lg-counter-text">${
                this.index + 1
            } </span></span> /
                <span id="${this.getIdName(
                    'lg-counter-all',
                )}" class="lg-counter-all">${
                this.galleryItems.length
            } </span></div>`;
            this.outer.find(this.settings.appendCounterTo).append(counterHtml);
            this.counterRoll =
                this.outer.find('.lg-counter-roll').get() ?? null;
            this.sizeCounter();
            this.renderCounterRoll({ numbers: [this.index], offset: 0 });
        }
    }

    /** The current number's window is as wide as the total, so nothing shifts. */
    private sizeCounter(): void {
        this.getElementById('lg-counter-current').css(
            'min-width',
            `${String(this.galleryItems.length).length}ch`,
        );
    }

    /**
     * The counter's digits at one point of a navigation: the column
     * holds the pair the travel moves between and lifts by the travel.
     * Rebuilt only when the pair changes; the lift is one transform.
     */
    private renderCounterRoll(roll: {
        numbers: number[];
        offset: number;
    }): void {
        const el = this.counterRoll;
        if (!el) {
            return;
        }
        const key = roll.numbers.join(',');
        if (key !== this.counterRollNumbers) {
            this.counterRollNumbers = key;
            el.innerHTML = roll.numbers
                .map((n) => `<i data-lg-n="${n + 1}"></i>`)
                .join('');
        }
        // An inline transform: applied every frame, where a stylesheet
        // transform derived from a custom property was held on a stale
        // frame by Safari on iOS.
        el.style.transform = getCounterRollTransform(roll.offset);
    }

    /**
     * One point of a navigation for everything that says "where am I":
     * the counter rolls here, the plugins that watch the position
     * (thumbnail ring, pager) paint their own. At rest the travel is 0
     * from the index.
     */
    private notifyPosition(
        from: number,
        to: number,
        travel: number,
        phase: IndicatorTravel['phase'],
    ): void {
        const point: IndicatorTravel = {
            from,
            to,
            travel,
            index: this.index,
            phase,
        };
        this.travel = phase === 'rest' ? undefined : point;
        if (this.settings.counter) {
            this.renderCounterRoll(getCounterRoll(point, this.settings.motion));
        }
        for (const listener of this.positionListeners) {
            listener(point);
        }
    }

    /** Whether a drag or a flight is moving the slides right now. */
    travelInProgress(): boolean {
        return this.travel !== undefined;
    }

    /**
     * Watch the navigation's travel frame by frame: a drag, a flight and
     * the rest after them. Returns the function that stops watching.
     * The listener writes styles only; it runs once per frame.
     */
    watchPosition(listener: (travel: IndicatorTravel) => void): () => void {
        this.positionListeners.push(listener);
        return () => {
            this.positionListeners = this.positionListeners.filter(
                (item) => item !== listener,
            );
        };
    }

    /**
     *  @desc add sub-html into the slide
     *  @param {Number} index - index of the slide
     */
    addHtml(index: number): void {
        this.captionIndex = index;
        let subHtml;
        let subHtmlUrl;
        if (this.galleryItems[index].subHtmlUrl) {
            subHtmlUrl = this.galleryItems[index].subHtmlUrl;
        } else {
            subHtml = this.galleryItems[index].subHtml;
        }

        if (!subHtmlUrl) {
            if (subHtml) {
                // get first letter of sub-html
                // if first letter starts with . or # get the html form the jQuery object
                const fL = subHtml.substring(0, 1);
                if (fL === '.' || fL === '#') {
                    try {
                        if (
                            this.settings.subHtmlSelectorRelative &&
                            !this.settings.dynamic
                        ) {
                            subHtml = $LG(this.items)
                                .eq(index)
                                .find(subHtml)
                                .first()
                                .html();
                        } else {
                            subHtml = $LG(subHtml).first().html();
                        }
                    } catch (error) {
                        console.warn(
                            `lightGallery: error processing subHtml selector "${subHtml}". See https://www.lightgalleryjs.com/demos/captions/`,
                        );
                        subHtml = '';
                    }
                }
            } else {
                subHtml = '';
            }
        }

        if (this.settings.appendSubHtmlTo !== '.lg-item') {
            if (subHtmlUrl) {
                utils.fetchCaptionFromUrl(
                    subHtmlUrl,
                    this.outer.find('.lg-sub-html'),
                    'replace',
                );
            } else {
                this.outer.find('.lg-sub-html').html(subHtml as string);
            }
        } else {
            const currentSlide = $LG(this.getSlideItemId(index));
            if (subHtmlUrl) {
                utils.fetchCaptionFromUrl(subHtmlUrl, currentSlide, 'append');
            } else {
                currentSlide.append(
                    `<div class="lg-sub-html">${subHtml}</div>`,
                );
            }
        }

        // Add lg-empty-html class if title doesn't exist
        if (typeof subHtml !== 'undefined' && subHtml !== null) {
            if (subHtml === '') {
                this.outer
                    .find(this.settings.appendSubHtmlTo)
                    .addClass('lg-empty-html');
            } else {
                this.outer
                    .find(this.settings.appendSubHtmlTo)
                    .removeClass('lg-empty-html');
            }
        }

        this.LGel.trigger<AfterAppendSubHtmlDetail>(
            lGEvents.afterAppendSubHtml,
            {
                index,
            },
        );
    }

    /**
     *  @desc Preload slides
     *  @param {Number} index - index of the slide
     * @todo preload not working for the first slide, Also, should work for the first and last slide as well
     */
    preload(index: number): void {
        for (let i = 1; i <= this.settings.preload; i++) {
            if (i >= this.galleryItems.length - index) {
                break;
            }

            this.loadContent(index + i, false);
        }

        for (let j = 1; j <= this.settings.preload; j++) {
            if (index - j < 0) {
                break;
            }

            this.loadContent(index - j, false);
        }
    }

    getDummyImgStyles(imageSize?: ImageSize): string {
        if (!imageSize) return '';
        return `width:${imageSize.width}px;
                margin-left: -${imageSize.width / 2}px;
                margin-top: -${imageSize.height / 2}px;
                height:${imageSize.height}px`;
    }
    getVideoContStyle(imageSize?: ImageSize): string {
        if (!imageSize) return '';
        return `width:${imageSize.width}px;
                height:${imageSize.height}px`;
    }

    /**
     * The thumbnail that flies in the open flight's slide while the photo
     * loads: the trigger's image (or `exThumbImage`), a dynamic item's
     * `thumb`. Without one the slide flies empty, which on a slow network
     * is a black box over a darkening page.
     */
    getDummyImageContent(
        $currentSlide: lgQuery,
        index: number,
        alt: string,
    ): HTMLImageElement | string {
        const dummyImgSrc = this.getPlaceholderSrc(index);
        if (!dummyImgSrc) {
            return '';
        }
        const imgStyle = this.getDummyImgStyles(this.currentImageSize);
        // The element the open loaded ahead of the flight, when it is the
        // same thumbnail: pixels from the first frame, no second fetch.
        const warm = this.openThumb;
        this.openThumb = undefined;
        const dummyImgContentImg =
            warm && warm.getAttribute('src') === dummyImgSrc
                ? warm
                : document.createElement('img');
        dummyImgContentImg.alt = alt || '';
        if (dummyImgContentImg !== warm) {
            dummyImgContentImg.src = dummyImgSrc;
        }
        dummyImgContentImg.className = `lg-dummy-img`;
        dummyImgContentImg.style.cssText = imgStyle;

        $currentSlide.addClass('lg-first-slide');
        this.outer.addClass('lg-first-slide-loading');

        return dummyImgContentImg;
    }

    setImgMarkup(src: string, $currentSlide: lgQuery, index: number): void {
        const currentGalleryItem = this.galleryItems[index];
        const { alt, srcset, sizes, sources } = currentGalleryItem;

        // Use the thumbnail as dummy image which will be resized to actual image size and
        // displayed on top of actual image
        let imgContent: string | HTMLImageElement = '';
        const altAttr = alt ? 'alt="' + alt + '"' : '';

        if (this.isFirstSlideWithZoomAnimation()) {
            imgContent = this.getDummyImageContent(
                $currentSlide,
                index,
                altAttr,
            );
        } else {
            imgContent = utils.getImgMarkup(
                index,
                src,
                altAttr,
                srcset,
                sizes,
                sources,
            );
        }
        const picture = document.createElement('picture');
        picture.className = 'lg-img-wrap';
        if (typeof imgContent === 'string') {
            const placeholder = this.getPlaceholderContent(index);
            if (placeholder) {
                picture.appendChild(placeholder);
                $currentSlide.addClass('lg-has-placeholder');
            }
        }
        $LG(picture).append(imgContent);
        $currentSlide.prepend(picture);
    }

    /** The thumbnail a slide's placeholder (and the dummy image) shows. */
    private getPlaceholderSrc(index: number): string | undefined {
        if (this.settings.dynamic) {
            return this.galleryItems[index]?.thumb;
        }
        const $item = $LG(this.items).eq(index);
        if (!$item.get()) {
            return undefined;
        }
        return this.settings.exThumbImage
            ? $item.attr(this.settings.exThumbImage)
            : $item.find('img').first().attr('src');
    }

    /**
     * A slide's photo fitted into the stage (its `lgSize`), or nothing.
     * A dynamic gallery has no trigger element: the size comes from the
     * item alone.
     */
    private getPlaceholderBoxFor(index: number): ImageSize | null {
        const item = this.items[index] as HTMLElement | undefined;
        const lgSize = this.galleryItems[index]?.lgSize;
        if (!item && !lgSize) {
            return null;
        }
        const { top, bottom } = this.mediaContainerPosition;
        const size = utils.getSize(
            item,
            this.outer,
            top + bottom,
            undefined,
            lgSize,
        );
        return getPlaceholderBox(
            size,
            this.outer.width(),
            this.outer.height() - top - bottom,
        );
    }

    /**
     * The placeholder under a loading photo: the thumbnail, blurred and
     * cover-cropped into the photo's box (sized like the dummy image, and
     * resized with it). Nothing without a thumbnail or a size: a square
     * thumbnail stretched into a 3:2 box would pop when the photo lands.
     */
    private getPlaceholderContent(index: number): HTMLElement | null {
        const src = this.getPlaceholderSrc(index);
        const box = this.getPlaceholderBoxFor(index);
        if (!src || !box) {
            return null;
        }
        const wrap = document.createElement('span');
        wrap.className = 'lg-placeholder-box';
        wrap.setAttribute('aria-hidden', 'true');
        wrap.setAttribute('data-index', String(index));
        wrap.style.cssText = this.getDummyImgStyles(box);
        const img = document.createElement('img');
        img.className = 'lg-placeholder';
        img.alt = '';
        img.draggable = false;
        img.src = src;
        wrap.appendChild(img);
        return wrap;
    }

    /** Resize every placeholder's box with the stage. */
    private resizePlaceholders(): void {
        this.outer
            .get()
            .querySelectorAll<HTMLElement>('.lg-placeholder-box')
            .forEach((boxEl) => {
                const index = Number(boxEl.getAttribute('data-index'));
                const box = this.getPlaceholderBoxFor(index);
                if (box) {
                    boxEl.style.cssText = this.getDummyImgStyles(box);
                }
            });
    }

    /** The slide's content is in the DOM: the spinner waits for a slow load. */
    private startLoadClock(index: number, $slide: lgQuery): void {
        this.appendedAt.set(index, Date.now());
        this.clearLoadTimer(index);
        this.loadTimers.set(
            index,
            setTimeout(() => {
                this.loadTimers.delete(index);
                $slide.addClass('lg-loading');
            }, SPINNER_DELAY_MS),
        );
    }

    private clearLoadTimer(index: number): void {
        const timer = this.loadTimers.get(index);
        if (timer !== undefined) {
            clearTimeout(timer);
            this.loadTimers.delete(index);
        }
    }

    /**
     * The slide's content has landed: the spinner goes; a photo that took
     * longer than a frame fades in over its placeholder, which leaves
     * once the fade is over; a cached one lands at once.
     */
    private arrive(index: number, $slide: lgQuery): void {
        this.clearLoadTimer(index);
        $slide.removeClass('lg-loading');
        const appended = this.appendedAt.get(index);
        if (!$slide.hasClass('lg-has-placeholder')) {
            return;
        }
        const arrival = getArrival(
            appended ?? Date.now(),
            Date.now(),
            this.settings.motion,
        );
        const leave = () => {
            this.placeholderTimers.delete(index);
            $slide.find('.lg-placeholder-box').remove();
            $slide.removeClass('lg-has-placeholder lg-arrive');
        };
        if (!arrival.fade) {
            leave();
            return;
        }
        $slide.addClass('lg-arrive');
        this.placeholderTimers.set(
            index,
            setTimeout(leave, arrival.durationMs + 50),
        );
    }

    private clearSlideTimers(): void {
        this.loadTimers.forEach((timer) => clearTimeout(timer));
        this.loadTimers.clear();
        this.placeholderTimers.forEach((timer) => clearTimeout(timer));
        this.placeholderTimers.clear();
        this.appendedAt.clear();
    }

    onSlideObjectLoad(
        $slide: lgQuery,
        isHTML5VideoWithoutPoster: boolean,
        onLoad: () => void,
        onError: () => void,
    ): void {
        const mediaObject = $slide.find('.lg-object').first();
        const media = mediaObject.get() as HTMLImageElement;
        // Decode gate (shared contract with the bindings): completion
        // flips only once the browser can paint the FULL image, a
        // loaded-but-undecoded flip paints partially on slow devices.
        // Synchronous when `decode()` is unavailable; the timeout
        // fallback keeps a stalling decode from stranding the spinner.
        const gated = (handler: () => void) => {
            if (
                media instanceof HTMLImageElement &&
                typeof media.decode === 'function'
            ) {
                void awaitDecode(media).then(handler);
            } else {
                handler();
            }
        };
        if (utils.isImageLoaded(media) || isHTML5VideoWithoutPoster) {
            gated(onLoad);
        } else {
            mediaObject.on('load.lg error.lg', () => {
                gated(() => onLoad && onLoad());
            });
            mediaObject.on('error.lg', () => {
                onError && onError();
            });
        }
    }

    /**
     *
     * @param $el Current slide item
     * @param index
     * @param delay Delay is 0 except first time
     * @param speed Speed is same as delay, except it is 0 if gallery is opened via hash plugin
     * @param isFirstSlide
     */
    onLgObjectLoad(
        currentSlide: lgQuery,
        index: number,
        delay: number,
        speed: number,
        isFirstSlide: boolean,
        isHTML5VideoWithoutPoster: boolean,
    ): void {
        this.onSlideObjectLoad(
            currentSlide,
            isHTML5VideoWithoutPoster,
            () => {
                this.triggerSlideItemLoad(
                    currentSlide,
                    index,
                    delay,
                    speed,
                    isFirstSlide,
                );
            },
            () => {
                this.clearLoadTimer(index);
                currentSlide.removeClass('lg-loading lg-has-placeholder');
                currentSlide.addClass('lg-complete lg-complete_');
                currentSlide.html(
                    '<span class="lg-error-msg">' +
                        this.settings.strings['mediaLoadingFailed'] +
                        '</span>',
                );
            },
        );
    }

    triggerSlideItemLoad(
        $currentSlide: lgQuery,
        index: number,
        delay: number,
        speed: number,
        isFirstSlide: boolean,
    ): void {
        const currentGalleryItem = this.galleryItems[index];

        // Adding delay for video slides without poster for better performance and user experience
        // Videos should start playing once once the gallery is completely loaded
        const _speed =
            isFirstSlide &&
            this.getSlideType(currentGalleryItem) === 'video' &&
            !currentGalleryItem.poster
                ? speed
                : 0;
        setTimeout(() => {
            $currentSlide.addClass('lg-complete lg-complete_');
            this.arrive(index, $currentSlide);
            if (index === this.index && !this.lgBusy) {
                this.recordImageRest();
            }
            this.LGel.trigger<SlideItemLoadDetail>(lGEvents.slideItemLoad, {
                index,
                delay: delay || 0,
                isFirstSlide,
            });
        }, _speed);
    }

    isFirstSlideWithZoomAnimation(): boolean {
        return !!(
            !this.lGalleryOn &&
            this.zoomFromOrigin &&
            this.currentImageSize
        );
    }

    // Add video slideInfo
    addSlideVideoInfo(items: GalleryItem[]): void {
        items.forEach((element, index) => {
            element.__slideVideoInfo = utils.isVideo(
                element.src as string,
                !!element.video,
                index,
            );
            const videoInfo = element.__slideVideoInfo;
            if (!videoInfo) {
                return;
            }
            if (this.settings.videoFacade !== false) {
                // Lite-embed facade: provider slides get a poster (item
                // poster → YouTube thumbnail endpoint → item thumb) so the
                // iframe is created only on play. The headless chain never
                // synthesizes a poster for html5 slides.
                element.poster = getFacadePoster(
                    element,
                    videoInfo,
                    this.settings.loadYouTubePoster,
                );
            } else if (
                this.settings.loadYouTubePoster &&
                !element.poster &&
                videoInfo.youtube
            ) {
                // videoFacade:false, 2.x behavior: only the YouTube
                // poster is synthesized.
                element.poster = getYouTubePosterUrl(videoInfo);
            }
        });
    }

    /**
     *  Load slide content into slide.
     *  This is used to load content into slides that is not visible too
     *  @param {Number} index - index of the slide.
     *  @param {Boolean} rec - if true call loadcontent() function again.
     */
    loadContent(index: number, rec: boolean): void {
        const currentGalleryItem = this.galleryItems[index];
        const $currentSlide = $LG(this.getSlideItemId(index));

        const { poster, srcset, sizes, sources } = currentGalleryItem;
        let { src } = currentGalleryItem;

        const video = currentGalleryItem.video;

        const _html5Video =
            video && typeof video === 'string' ? JSON.parse(video) : video;

        if (currentGalleryItem.responsive) {
            const srcDyItms = currentGalleryItem.responsive.split(',');
            src = utils.getResponsiveSrc(srcDyItms) || src;
        }

        const videoInfo = currentGalleryItem.__slideVideoInfo;
        let lgVideoStyle = '';

        const iframe = !!currentGalleryItem.iframe;

        const isFirstSlide = !this.lGalleryOn;

        // delay for adding complete class. it is 0 except first time.
        let delay = 0;
        if (isFirstSlide) {
            if (this.zoomFromOrigin && this.currentImageSize) {
                delay = this.settings.startAnimationDuration + 10;
            } else {
                delay = this.settings.backdropDuration + 10;
            }
        }

        if (!$currentSlide.hasClass('lg-loaded')) {
            if (videoInfo) {
                const { top, bottom } = this.mediaContainerPosition;
                const videoSize = utils.getSize(
                    this.items[index],
                    this.outer,
                    top + bottom,
                    videoInfo && this.settings.videoMaxSize,
                    this.galleryItems[index].lgSize,
                );
                lgVideoStyle = this.getVideoContStyle(videoSize);
            }
            if (iframe) {
                const markup = utils.getIframeMarkup(
                    this.settings.iframeWidth,
                    this.settings.iframeHeight,
                    this.settings.iframeMaxWidth,
                    this.settings.iframeMaxHeight,
                    src,
                    currentGalleryItem.iframeTitle,
                );
                $currentSlide.prepend(markup);
            } else if (poster) {
                let dummyImg: string | HTMLImageElement = '';
                const hasStartAnimation =
                    isFirstSlide &&
                    this.zoomFromOrigin &&
                    this.currentImageSize;
                if (hasStartAnimation) {
                    dummyImg = this.getDummyImageContent(
                        $currentSlide,
                        index,
                        '',
                    );
                }

                const markup = utils.getVideoPosterMarkup(
                    poster,
                    dummyImg || '',
                    lgVideoStyle,
                    this.settings.strings['playVideo'],
                    videoInfo,
                );
                $currentSlide.prepend(markup);
            } else if (videoInfo) {
                const markup = `<div class="lg-video-cont " style="${lgVideoStyle}"></div>`;
                $currentSlide.prepend(markup);
            } else {
                this.setImgMarkup(src as string, $currentSlide, index);
            }
            if (poster || videoInfo) {
                this.LGel.trigger(lGEvents.hasVideo, {
                    index,
                    src: src,
                    html5Video: _html5Video,
                    hasPoster: !!poster,
                });
            }

            // The first slide's photo lands only when its flight has (below):
            // its clock starts then, or a cached photo would show the
            // spinner for the frames between the landing and its decode.
            if (!this.isFirstSlideWithZoomAnimation()) {
                this.startLoadClock(index, $currentSlide);
            }
            this.LGel.trigger<AfterAppendSlideEventDetail>(
                lGEvents.afterAppendSlide,
                { index },
            );

            if (
                this.lGalleryOn &&
                this.settings.appendSubHtmlTo === '.lg-item'
            ) {
                this.addHtml(index);
            }
        }

        // For first time add some delay for displaying the start animation.
        let _speed = 0;

        // Do not change the delay value because it is required for zoom plugin.
        // If gallery opened from direct url (hash) speed value should be 0
        if (delay && !$LG(document.body).hasClass('lg-from-hash')) {
            _speed = delay;
        }

        // Only for first slide and zoomFromOrigin is enabled
        if (this.isFirstSlideWithZoomAnimation()) {
            // The real image lands only once the zoom-from-origin flight
            // has actually ended. The flight's transition starts at the
            // first style recalc after the transform reset, which the
            // gallery's own first layout can push well past the fixed
            // offset, and a fast (cached) image appended on that offset then
            // swaps in over the still-scaling thumbnail.
            // A spring flight lands when its springs rest; a plugin's CSS
            // flight when its transition ends.
            const settleFlight = (onLanded: () => void): void => {
                if (this.cancelOpenFlight) {
                    this.openFlightLanded.push(onLanded);
                    return;
                }
                onTransitionSettle(
                    $currentSlide.get(),
                    'transform',
                    this.settings.startAnimationDuration + 100,
                    onLanded,
                );
            };
            settleFlight(() => {
                $currentSlide
                    .removeClass('lg-start-end-progress lg-start-progress')
                    .removeAttr('style');
                // The open is over: the outer is visible, as it is after a
                // fade-in open (and in the other stacks), and the chrome's
                // entrance delay no longer applies to its toggles.
                this.outer.addClass('lg-visible');
                this.recordImageRest();
            });
            if (!$currentSlide.hasClass('lg-loaded')) {
                settleFlight(() => {
                    if (this.getSlideType(currentGalleryItem) === 'image') {
                        const { alt } = currentGalleryItem;
                        const altAttr = alt ? 'alt="' + alt + '"' : '';

                        $currentSlide
                            .find('.lg-img-wrap')
                            .append(
                                utils.getImgMarkup(
                                    index,
                                    src as string,
                                    altAttr,
                                    srcset,
                                    sizes,
                                    currentGalleryItem.sources,
                                ),
                            );
                        this.startLoadClock(index, $currentSlide);
                    }
                    if (
                        this.getSlideType(currentGalleryItem) === 'image' ||
                        (this.getSlideType(currentGalleryItem) === 'video' &&
                            poster)
                    ) {
                        this.onLgObjectLoad(
                            $currentSlide,
                            index,
                            delay,
                            _speed,
                            true,
                            false,
                        );

                        // load remaining slides once the slide is completely loaded
                        this.onSlideObjectLoad(
                            $currentSlide,
                            !!(videoInfo && videoInfo.html5 && !poster),
                            () => {
                                this.loadContentOnFirstSlideLoad(
                                    index,
                                    $currentSlide,
                                    _speed,
                                );
                            },
                            () => {
                                this.loadContentOnFirstSlideLoad(
                                    index,
                                    $currentSlide,
                                    _speed,
                                );
                            },
                        );
                    }
                });
            }
        }

        // SLide content has been added to dom
        $currentSlide.addClass('lg-loaded');

        if (
            !this.isFirstSlideWithZoomAnimation() ||
            (this.getSlideType(currentGalleryItem) === 'video' && !poster)
        ) {
            this.onLgObjectLoad(
                $currentSlide,
                index,
                delay,
                _speed,
                isFirstSlide,
                !!(videoInfo && videoInfo.html5 && !poster),
            );
        }

        // When gallery is opened once content is loaded (second time) need to add lg-complete class for css styling
        if (
            (!this.zoomFromOrigin || !this.currentImageSize) &&
            $currentSlide.hasClass('lg-complete_') &&
            !this.lGalleryOn
        ) {
            setTimeout(() => {
                $currentSlide.addClass('lg-complete');
            }, this.settings.backdropDuration);
        }

        // Content loaded
        // Need to set lGalleryOn before calling preload function
        this.lGalleryOn = true;

        if (rec === true) {
            if (!$currentSlide.hasClass('lg-complete_')) {
                $currentSlide
                    .find('.lg-object')
                    .first()
                    .on('load.lg error.lg', () => {
                        this.preload(index);
                    });
            } else {
                this.preload(index);
            }
        }
    }

    /**
     * @desc Remove dummy image content and load next slides
     * Called only for the first time if zoomFromOrigin animation is enabled
     * @param index
     * @param $currentSlide
     * @param speed
     */
    loadContentOnFirstSlideLoad(
        index: number,
        $currentSlide: lgQuery,
        speed: number,
    ): void {
        setTimeout(() => {
            $currentSlide.find('.lg-dummy-img').remove();
            $currentSlide.removeClass('lg-first-slide');
            this.outer.removeClass('lg-first-slide-loading');
            this.isDummyImageRemoved = true;
            this.preload(index);
        }, speed + 300);
    }

    getItemsToBeInsertedToDom(
        index: number,
        prevIndex: number,
        numberOfItems = 0,
    ): string[] {
        const itemsToBeInsertedToDom: string[] = [];
        // Minimum 2 items should be there
        let possibleNumberOfItems = Math.max(numberOfItems, 3);
        possibleNumberOfItems = Math.min(
            possibleNumberOfItems,
            this.galleryItems.length,
        );
        const prevIndexItem = `lg-item-${this.lgId}-${prevIndex}`;
        if (this.galleryItems.length <= 3) {
            this.galleryItems.forEach((_element, index) => {
                itemsToBeInsertedToDom.push(`lg-item-${this.lgId}-${index}`);
            });
            return itemsToBeInsertedToDom;
        }

        if (index < (this.galleryItems.length - 1) / 2) {
            for (
                let idx = index;
                idx > index - possibleNumberOfItems / 2 && idx >= 0;
                idx--
            ) {
                itemsToBeInsertedToDom.push(`lg-item-${this.lgId}-${idx}`);
            }
            const numberOfExistingItems = itemsToBeInsertedToDom.length;
            for (
                let idx = 0;
                idx < possibleNumberOfItems - numberOfExistingItems;
                idx++
            ) {
                itemsToBeInsertedToDom.push(
                    `lg-item-${this.lgId}-${index + idx + 1}`,
                );
            }
        } else {
            for (
                let idx = index;
                idx <= this.galleryItems.length - 1 &&
                idx < index + possibleNumberOfItems / 2;
                idx++
            ) {
                itemsToBeInsertedToDom.push(`lg-item-${this.lgId}-${idx}`);
            }
            const numberOfExistingItems = itemsToBeInsertedToDom.length;
            for (
                let idx = 0;
                idx < possibleNumberOfItems - numberOfExistingItems;
                idx++
            ) {
                itemsToBeInsertedToDom.push(
                    `lg-item-${this.lgId}-${index - idx - 1}`,
                );
            }
        }
        if (this.settings.loop) {
            if (index === this.galleryItems.length - 1) {
                itemsToBeInsertedToDom.push(`lg-item-${this.lgId}-${0}`);
            } else if (index === 0) {
                itemsToBeInsertedToDom.push(
                    `lg-item-${this.lgId}-${this.galleryItems.length - 1}`,
                );
            }
        }
        if (itemsToBeInsertedToDom.indexOf(prevIndexItem) === -1) {
            itemsToBeInsertedToDom.push(`lg-item-${this.lgId}-${prevIndex}`);
        }

        return itemsToBeInsertedToDom;
    }

    organizeSlideItems(index: number, prevIndex: number): string[] {
        // Pool size: virtualization.slides (large-gallery setting)
        // overrides the classic numberOfSlideItemsInDom. The current
        // slide is always in the window, and the zoom plugin resets zoom
        // on slide change, so removal never touches live zoom state.
        const itemsToBeInsertedToDom = this.getItemsToBeInsertedToDom(
            index,
            prevIndex,
            this.settings.virtualization?.slides ??
                this.settings.numberOfSlideItemsInDom,
        );

        itemsToBeInsertedToDom.forEach((item) => {
            if (this.currentItemsInDom.indexOf(item) === -1) {
                this.$inner.append(`<div id="${item}" class="lg-item"></div>`);
            }
        });

        this.currentItemsInDom.forEach((item) => {
            if (itemsToBeInsertedToDom.indexOf(item) === -1) {
                $LG(`#${item}`).remove();
            }
        });
        return itemsToBeInsertedToDom;
    }

    /**
     * Get previous index of the slide
     */
    getPreviousSlideIndex(): number {
        let prevIndex = 0;
        try {
            const currentItemId = this.outer
                .find('.lg-current')
                .first()
                .attr('id');
            prevIndex = parseInt(currentItemId.split('-')[3]) || 0;
        } catch (error) {
            prevIndex = 0;
        }
        return prevIndex;
    }

    setDownloadValue(index: number): void {
        if (this.settings.download) {
            const currentGalleryItem = this.galleryItems[index];
            const hideDownloadBtn =
                currentGalleryItem.downloadUrl === false ||
                currentGalleryItem.downloadUrl === 'false';
            if (hideDownloadBtn) {
                this.outer.addClass('lg-hide-download');
            } else {
                const $download = this.getElementById('lg-download');
                this.outer.removeClass('lg-hide-download');
                $download.attr(
                    'href',
                    currentGalleryItem.downloadUrl ||
                        (currentGalleryItem.src as string),
                );
                if (currentGalleryItem.download) {
                    $download.attr('download', currentGalleryItem.download);
                }
            }
        }
    }

    makeSlideAnimation(
        direction: 'next' | 'prev',
        currentSlideItem: lgQuery,
        previousSlideItem: lgQuery,
    ): void {
        if (this.lGalleryOn) {
            previousSlideItem.addClass('lg-slide-progress');
        }
        setTimeout(
            () => {
                // remove all transitions
                this.outer.addClass('lg-no-trans');

                this.outer
                    .find('.lg-item')
                    .removeClass('lg-prev-slide lg-next-slide');

                if (direction === 'prev') {
                    //prevslide
                    currentSlideItem.addClass('lg-prev-slide');
                    previousSlideItem.addClass('lg-next-slide');
                } else {
                    // next slide
                    currentSlideItem.addClass('lg-next-slide');
                    previousSlideItem.addClass('lg-prev-slide');
                }

                // give 50 ms for browser to add/remove class
                setTimeout(() => {
                    this.outer.find('.lg-item').removeClass('lg-current');

                    currentSlideItem.addClass('lg-current');

                    // reset all transitions
                    this.outer.removeClass('lg-no-trans');
                }, 50);
            },
            this.lGalleryOn ? this.settings.slideDelay : 0,
        );
    }

    /**
     * Goto a specific slide.
     * @param {Number} index - index of the slide
     * @param {Boolean} fromTouch - true if slide function called via touch event or mouse drag
     * @param {Boolean} fromThumb - true if slide function called via thumbnail click
     * @param {String} direction - Direction of the slide(next/prev)
     * @category lGPublicMethods
     * @example
     *  const plugin = lightGallery();
     *  // to go to 3rd slide
     *  plugin.slide(2);
     *
     */
    slide(
        index: number,
        fromTouch?: boolean,
        fromThumb?: boolean,
        direction?: SlideDirection | false,
    ): void {
        const prevIndex = this.getPreviousSlideIndex();
        this.currentItemsInDom = this.organizeSlideItems(index, prevIndex);

        // Prevent multiple call, Required for hsh plugin
        if (this.lGalleryOn && prevIndex === index) {
            return;
        }

        const numberOfGalleryItems = this.galleryItems.length;

        if (this.lgBusy && this.flight && !fromTouch) {
            // A press during a flight retargets it: back where it came
            // from, or on to where it is already going; nothing stacks.
            this.retargetFlight(index);
            return;
        }

        if (!this.lgBusy) {
            if (!direction) {
                if (index < prevIndex) {
                    direction = 'prev';
                } else if (index > prevIndex) {
                    direction = 'next';
                }
            }

            if (!fromTouch && this.lGalleryOn && direction && this.canFly()) {
                // Navigation as one number: the spring flies the slides,
                // the index commits at the midpoint, afterSlide at rest.
                this.flyToSlide(index, prevIndex, direction, !!fromThumb);
                return;
            }

            this.commitSlide(index, prevIndex, !!fromTouch, !!fromThumb);

            const currentSlideItem = this.getSlideItem(index);
            const previousSlideItem = this.getSlideItem(prevIndex);

            this.lgBusy = true;
            this.endRefit();

            clearTimeout(this.hideBarTimeout);

            if (!fromTouch) {
                this.makeSlideAnimation(
                    direction as SlideDirection,
                    currentSlideItem,
                    previousSlideItem,
                );
            } else {
                this.outer
                    .find('.lg-item')
                    .removeClass('lg-prev-slide lg-current lg-next-slide');
                let touchPrev;
                let touchNext;
                if (numberOfGalleryItems > 2) {
                    touchPrev = index - 1;
                    touchNext = index + 1;

                    if (index === 0 && prevIndex === numberOfGalleryItems - 1) {
                        // next slide
                        touchNext = 0;
                        touchPrev = numberOfGalleryItems - 1;
                    } else if (
                        index === numberOfGalleryItems - 1 &&
                        prevIndex === 0
                    ) {
                        // prev slide
                        touchNext = 0;
                        touchPrev = numberOfGalleryItems - 1;
                    }
                } else {
                    touchPrev = 0;
                    touchNext = 1;
                }

                if (direction === 'prev') {
                    this.getSlideItem(touchNext).addClass('lg-next-slide');
                } else {
                    this.getSlideItem(touchPrev).addClass('lg-prev-slide');
                }

                currentSlideItem.addClass('lg-current');
            }

            // Do not put load content in set timeout as it needs to load immediately when the gallery is opened
            if (!this.lGalleryOn) {
                this.loadContent(index, true);
            } else {
                setTimeout(() => {
                    this.loadContent(index, true);
                    // Add title if this.settings.appendSubHtmlTo === lg-sub-html
                    // (a drag swaps it at the midpoint itself).
                    if (
                        this.settings.appendSubHtmlTo !== '.lg-item' &&
                        this.captionIndex !== index
                    ) {
                        this.addHtml(index);
                    }
                }, this.settings.speed + 50 + (fromTouch ? 0 : this.settings.slideDelay));
            }

            setTimeout(() => {
                this.lgBusy = false;
                previousSlideItem.removeClass('lg-slide-progress');
                this.recordImageRest();
                this.LGel.trigger(lGEvents.afterSlide, {
                    prevIndex: prevIndex,
                    index,
                    fromTouch,
                    fromThumb,
                });
            }, (this.lGalleryOn ? this.settings.speed + 100 : 100) + (fromTouch ? 0 : this.settings.slideDelay));
        }

        this.index = index;
    }

    /** The position engine, created on the current slide and kept while open. */
    private engine(): Position {
        if (!this.position) {
            this.position = createPosition({
                index: this.index,
                speed: this.settings.speed,
                motion: this.settings.motion,
            });
        }
        return this.position;
    }

    /**
     * Modes whose geometry the table knows fly on the engine; a custom
     * transition keeps the class path and its CSS transitions.
     */
    private canFly(): boolean {
        const mode = this.settings.mode;
        // speed 0 means "no animation": the class path lands instantly.
        return (
            this.settings.speed > 0 &&
            (mode === 'lg-slide' || getDragMode(mode) === mode)
        );
    }

    /**
     * Everything that commits with the index: counter, announcer, slide
     * type, download, fitted size, the video box, beforeSlide, arrows.
     * A class-driven navigation runs it at press time, a flight at the
     * midpoint.
     */
    private commitSlide(
        index: number,
        prevIndex: number,
        fromTouch: boolean,
        fromThumb: boolean,
    ): void {
        if (this.settings.counter) {
            this.updateCurrentCounter(index);
        }
        this.announceSlide(index);

        const currentGalleryItem = this.galleryItems[index];
        const videoInfo = currentGalleryItem.__slideVideoInfo;

        this.outer.attr(
            'data-lg-slide-type',
            this.getSlideType(currentGalleryItem),
        );
        this.setDownloadValue(index);

        // The fitted size belongs to the slide on screen; consumers
        // (actual-size zoom, the close flight) measure against it.
        this.updateCurrentImageSize(index);

        if (videoInfo) {
            const { top, bottom } = this.mediaContainerPosition;
            const videoSize = utils.getSize(
                this.items[index],
                this.outer,
                top + bottom,
                videoInfo && this.settings.videoMaxSize,
                this.galleryItems[index].lgSize,
            );
            this.resizeVideoSlide(index, videoSize);
        }

        this.LGel.trigger<BeforeSlideDetail>(lGEvents.beforeSlide, {
            prevIndex,
            index,
            fromTouch,
            fromThumb,
        });

        this.arrowDisable(index);
    }

    /**
     * One frame of the slide trio at `offset` slide units from rest, in
     * the mode's own geometry (see `getSlideFrame`). Inline opacity is
     * what keeps a crossfade mode's hidden neighbour hidden while
     * lg-dragging has the transitions off.
     */
    private applySlideFrame(
        $current: lgQuery,
        $prev: lgQuery,
        $next: lgQuery,
        offset: number,
        width: number,
    ): void {
        const frame = getSlideFrame(
            getDragMode(this.settings.mode),
            offset,
            width,
            this.getDirection(),
            this.settings.motion,
        );
        // A zoomed photo keeps its pan on the wrap: it leaves with its
        // frame instead of the parallax (the zoom resets at the landing).
        if (this.outer.hasClass('lg-zoomed')) {
            frame.current.inner = undefined;
        }
        // Direct style writes: this runs per frame, and seventy times in
        // a row when a release is sampled for the compositor.
        writeSlideStyle($current.get(), frame.current);
        writeSlideStyle($prev.get(), frame.prev);
        writeSlideStyle($next.get(), frame.next);
    }

    /**
     * Fly from `prevIndex` to `index` on the position engine: the
     * arriving slide takes the side it comes from, the engine springs
     * one slide in that direction, every frame writes the trio, the
     * index commits when the position crosses the midpoint, and the
     * classes land at rest.
     */
    private flyToSlide(
        index: number,
        prevIndex: number,
        direction: 'next' | 'prev',
        fromThumb: boolean,
        // A flight that goes on from a finger's release (see flyOnward)
        // leaves from the finger's offset with its velocity.
        seed?: { offset: number; velocity: number },
    ): void {
        this.stopSlideSpring();
        this.lgBusy = true;
        this.endRefit();
        clearTimeout(this.hideBarTimeout);
        // The flight owns the commit: the index is the slide on screen
        // until the midpoint, whatever a caller set before slide().
        this.index = prevIndex;

        const $outgoing = this.getSlideItem(prevIndex);
        const $arriving = this.getSlideItem(index);
        this.outer.find('.lg-item').removeClass('lg-prev-slide lg-next-slide');
        $arriving.addClass(
            direction === 'next' ? 'lg-next-slide' : 'lg-prev-slide',
        );
        // The arriving slide carries its content from the first frame: a
        // slide the preload has not reached yet (the current photo still
        // loading) would fly in black and only get its placeholder and
        // its photo request at the landing.
        this.loadContent(index, true);
        const $prev = this.outer.find('.lg-prev-slide').first();
        const $next = this.outer.find('.lg-next-slide').first();
        const width = $outgoing.get().offsetWidth;
        this.outer.addClass('lg-dragging');

        const engine = this.engine();
        const toward = direction === 'next' ? 1 : -1;
        engine.jump(prevIndex);
        if (seed) {
            engine.grab();
            engine.move(prevIndex + seed.offset);
            engine.release(prevIndex + toward, seed.velocity);
        } else {
            engine.navigate(prevIndex + toward);
        }
        this.flight = {
            from: prevIndex,
            base: prevIndex,
            to: index,
            direction,
            fromThumb,
            $outgoing,
            $prev,
            $next,
            width,
            committedFrom: null,
            held: false,
            heldAt: 0,
            heading: 'to',
        };
        this.applySlideFrame(
            $outgoing,
            $prev,
            $next,
            seed ? seed.offset : 0,
            width,
        );
        this.startFlightRunner();
    }

    /**
     * Run the flight from the engine's state: the pure frame goes to
     * the compositor (see the spring runner), the engine's steps carry
     * the midpoint commit and the caption swap.
     */
    private startFlightRunner(): void {
        const flight = this.flight!;
        this.cancelFlight = runPositionFlight(
            this.engine(),
            (step) => this.onFlightStep(step),
            () => this.settleFlight(),
            {
                elements: [
                    flight.$outgoing.get(),
                    flight.$prev.get(),
                    flight.$next.get(),
                    this.captionEl(),
                    ...innerWraps(getDragMode(this.settings.mode), [
                        flight.$outgoing.get(),
                        flight.$prev.get(),
                        flight.$next.get(),
                    ]),
                ],
                render: (position) => this.renderFlight(position),
            },
        );
    }

    /** The real slide the engine's whole number means during a flight. */
    private realIndexAt(virtual: number): number {
        const flight = this.flight!;
        return virtual === flight.base ? flight.from : flight.to;
    }

    /** One frame of the flight's trio and caption: styles only. */
    private renderFlight(position: number): void {
        const flight = this.flight;
        if (!flight) {
            return;
        }
        this.applySlideFrame(
            flight.$outgoing,
            flight.$prev,
            flight.$next,
            position - flight.base,
            flight.width,
        );
        this.applyCaptionStyle(position - flight.base);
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
        );
        if (step.committed !== null) {
            this.commitFlightIndex(step.committed);
        }
        this.notifyPosition(
            flight.from,
            flight.to,
            step.state.position - flight.base,
            'flight',
        );
    }

    /** The engine crossed a midpoint: the real slide it means commits. */
    private commitFlightIndex(virtual: number): void {
        const flight = this.flight!;
        const real = this.realIndexAt(virtual);
        if (real === this.index) {
            return;
        }
        const prevIndex = this.index;
        this.index = real;
        flight.committedFrom = prevIndex;
        // A held crossing is still the flight's commit: fromTouch false,
        // as in every stack.
        this.commitSlide(real, prevIndex, false, flight.fromThumb);
    }

    /**
     * The finger lands on a flight: the spring stops where it is, the
     * trio keeps its frame and its classes, and the drag goes on from
     * the fractional position. Nothing jumps, nothing is handed back.
     */
    private catchFlight(): void {
        const flight = this.flight!;
        this.cancelFlight?.();
        this.cancelFlight = undefined;
        const engine = this.engine();
        flight.heading = engine.state.target === flight.base ? 'from' : 'to';
        engine.grab();
        flight.held = true;
        flight.heldAt = engine.state.position;
    }

    /**
     * A held flight follows the finger from where it was caught. Only
     * the pair is on screen, so past either of them the drag meets the
     * wall. The index commits by the midpoint rule as it would in
     * flight: a drag back across it after a commit navigates back.
     */
    private moveCaughtFlight(distanceX: number): void {
        const flight = this.flight!;
        const engine = this.engine();
        const toward = flight.direction === 'next' ? 1 : -1;
        const lo = Math.min(flight.base, flight.base + toward);
        const hi = Math.max(flight.base, flight.base + toward);
        let position =
            flight.heldAt + this.slideOffset(distanceX, flight.width);
        if (position < lo) {
            position = lo - getRubberBand(lo - position, 1);
        } else if (position > hi) {
            position = hi + getRubberBand(position - hi, 1);
        }
        const before = engine.state.index;
        engine.move(position);
        if (engine.state.index !== before) {
            this.commitFlightIndex(engine.state.index);
        }
        this.renderFlight(position);
        this.syncCaption(flight.from, flight.to, position - flight.base);
        this.notifyPosition(
            flight.from,
            flight.to,
            position - flight.base,
            'drag',
        );
    }

    /**
     * The finger lets go of a held flight: momentum decides between the
     * pair as a swipe does (a throw that would carry the position past
     * the midpoint lands on the far slide), and the release spring flies
     * it there. Once the far slide is the one on screen, a swipe of the
     * finger's own in the flight's direction goes on to the slide beyond
     * (see getCaughtReleaseVerdict and flyOnward).
     */
    private releaseCaughtFlight(velocityX: number, deltaX: number): void {
        const flight = this.flight!;
        const engine = this.engine();
        const toward = flight.direction === 'next' ? 1 : -1;
        const velocity = this.slideVelocity(velocityX, flight.width);
        const travel = (engine.state.position - flight.base) * toward;
        const verdict = getCaughtReleaseVerdict({
            heading: flight.heading,
            projectedTravel: travel + project(velocity) * toward,
            swipe: getSwipeReleaseVerdict({
                deltaX,
                velocityX,
                threshold: this.settings.swipeThreshold,
                flickVelocity: this.settings.flickVelocity,
                viewportWidth: this.outer.get().offsetWidth,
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
        engine.release(
            verdict === 'back' || verdict === 'behind'
                ? flight.base
                : flight.base + toward,
            velocity,
        );
        this.startFlightRunner();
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
        const flight = this.flight!;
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
            this.galleryItems.length,
            this.settings.loop,
        );
        if (target === null) {
            return false;
        }
        const engine = this.engine();
        const virtual = end === 'to' ? flight.base + toward : flight.base;
        const offset = engine.state.position - virtual;
        engine.jump(virtual);
        this.settleFlight();
        this.flyToSlide(target, landed, direction, false, {
            offset,
            velocity,
        });
        return true;
    }

    /**
     * The caption bar reads the navigation's travel (slide units from
     * the slide it leaves): the caption on screen fades out to the
     * midpoint, where the arriving slide's caption takes its place and
     * fades in as it rises. Captions inside the slide ride their slide.
     */
    /**
     * The caption bar outside the slides (none when captions ride the
     * slide), looked up once per gesture: the style writer runs per
     * frame, and seventy times in a row when a release is sampled.
     */
    private captionEl(): HTMLElement | null {
        if (this.settings.appendSubHtmlTo === '.lg-item') {
            return null;
        }
        if (this.captionBar === undefined) {
            this.captionBar = this.outer.find('.lg-sub-html').get() ?? null;
        }
        return this.captionBar;
    }

    /** The caption's text follows the travel: it swaps at the midpoint. */
    private syncCaption(from: number, to: number, travel: number): void {
        if (this.settings.appendSubHtmlTo === '.lg-item') {
            return;
        }
        const shown = Math.abs(travel) < 0.5 ? from : to;
        if (shown !== this.captionIndex) {
            this.addHtml(shown);
        }
    }

    /** The caption's frame at `travel`: styles only. */
    private applyCaptionStyle(travel: number): void {
        const el = this.captionEl();
        if (!el) {
            return;
        }
        const frame = getCaptionFrame(travel, this.settings.motion);
        el.style.transitionProperty = 'none';
        el.style.opacity = String(frame.opacity);
        el.style.transform = frame.y ? `translate3d(0, ${frame.y}px, 0)` : '';
    }

    /** The travel a plain drag's caption reads: 0 past an edge with nothing there. */
    private dragCaptionTravel(
        base: number,
        offset: number,
    ): { to: number; travel: number } {
        const to =
            offset === 0
                ? null
                : resolveSwipeTarget(
                      offset > 0 ? 'next' : 'prev',
                      base,
                      this.galleryItems.length,
                      this.settings.loop,
                  );
        return { to: to ?? base, travel: to === null ? 0 : offset };
    }

    /** The caption of a plain drag: toward the neighbour the finger reveals. */
    private dragCaption(base: number, offset: number): void {
        const { to, travel } = this.dragCaptionTravel(base, offset);
        this.syncCaption(base, to, travel);
        this.applyCaptionStyle(travel);
        this.notifyPosition(base, to, travel, 'drag');
    }

    private clearCaptionFrame(): void {
        const el = this.captionEl();
        this.captionBar = undefined;
        if (!el) {
            return;
        }
        el.style.opacity = '';
        el.style.transform = '';
        el.style.transitionProperty = '';
    }

    /**
     * A press during a flight: back to the slide it left, or on to the
     * one it is heading for. Any other target waits; nothing stacks.
     */
    private retargetFlight(index: number): void {
        const flight = this.flight;
        if (!flight) {
            return;
        }
        const engine = this.engine();
        if (index === flight.from) {
            engine.navigate(flight.base);
        } else if (index === flight.to) {
            engine.navigate(
                flight.base + (flight.direction === 'next' ? 1 : -1),
            );
        }
    }

    /** The flight rests: classes land, inline styles clear, afterSlide. */
    private settleFlight(): void {
        const flight = this.flight;
        if (!flight) {
            return;
        }
        const landed = this.realIndexAt(
            Math.round(this.engine().state.position),
        );
        if (landed !== this.index) {
            // A swipe's commit ran ahead of the midpoint rule and the
            // caught flight came back: the landing is the commit.
            const prevIndex = this.index;
            this.index = landed;
            flight.committedFrom = prevIndex;
            this.commitSlide(landed, prevIndex, false, flight.fromThumb);
        }
        this.flight = undefined;
        this.cancelFlight = undefined;
        const other = landed === flight.to ? flight.from : flight.to;
        // The other slide of the pair sits on the side it belongs to.
        const otherSide =
            landed === flight.to
                ? flight.direction === 'next'
                    ? 'lg-prev-slide'
                    : 'lg-next-slide'
                : flight.direction === 'next'
                ? 'lg-next-slide'
                : 'lg-prev-slide';
        this.outer
            .find('.lg-item')
            .removeClass('lg-prev-slide lg-current lg-next-slide');
        this.getSlideItem(other).addClass(otherSide);
        this.getSlideItem(landed).addClass('lg-current');
        this.endDragVisuals();
        this.lgBusy = false;
        this.recordImageRest();
        if (flight.committedFrom !== null) {
            this.loadContent(landed, true);
            if (
                this.settings.appendSubHtmlTo !== '.lg-item' &&
                this.captionIndex !== landed
            ) {
                this.addHtml(landed);
            }
            this.LGel.trigger(lGEvents.afterSlide, {
                prevIndex: flight.committedFrom,
                index: landed,
                fromTouch: false,
                fromThumb: flight.fromThumb,
            });
        }
    }

    updateCurrentCounter(index: number): void {
        this.getElementById('lg-counter-current')
            .find('.lg-counter-text')
            .html(index + 1 + ' ');
        // A navigation that is not a travel (a jump to a far slide, a
        // rebuild) lands the digits at once; a travel's commit leaves
        // the rolling column to the travel.
        if (!this.travel) {
            this.renderCounterRoll({ numbers: [index], offset: 0 });
        }
    }

    /**
     * Plain-text caption of a slide for the aria-live announcer. Resolves
     * the same sources addHtml uses (inline subHtml markup or a selector)
     * and strips the markup down to readable text. Remote captions
     * (subHtmlUrl) are skipped, announcing can't wait on a fetch.
     */
    private getSlideCaptionText(index: number): string {
        const currentGalleryItem = this.galleryItems[index];
        if (!currentGalleryItem || currentGalleryItem.subHtmlUrl) {
            return '';
        }
        let subHtml = currentGalleryItem.subHtml || '';
        const firstLetter = subHtml.substring(0, 1);
        if (firstLetter === '.' || firstLetter === '#') {
            try {
                if (
                    this.settings.subHtmlSelectorRelative &&
                    !this.settings.dynamic
                ) {
                    subHtml = $LG(this.items)
                        .eq(index)
                        .find(subHtml)
                        .first()
                        .html();
                } else {
                    subHtml = $LG(subHtml).first().html();
                }
            } catch (error) {
                subHtml = '';
            }
        }
        if (!subHtml) {
            return '';
        }
        const container = document.createElement('div');
        container.innerHTML = subHtml;
        return container.textContent || '';
    }

    /**
     * Update the polite live region with the shown slide's position and
     * caption ("Image X of Y, caption"). The single announcement source,
     * counter and caption bar are not live regions while this is enabled.
     */
    private announceSlide(index: number): void {
        if (!this.settings.ariaAnnouncements) {
            return;
        }
        const announcer = this.getElementById('lg-announcer').get();
        if (!announcer) {
            return;
        }
        announcer.textContent = formatSlideAnnouncement({
            template: this.settings.strings['slideAnnouncement'],
            index: index + 1,
            total: this.galleryItems.length,
            caption: this.getSlideCaptionText(index),
        });
    }

    updateCounterTotal(): void {
        this.getElementById('lg-counter-all').html(
            this.galleryItems.length + '',
        );
        this.sizeCounter();
    }

    getSlideType(item: GalleryItem): 'video' | 'iframe' | 'image' {
        if (item.__slideVideoInfo) {
            return 'video';
        } else if (item.iframe) {
            return 'iframe';
        } else {
            return 'image';
        }
    }

    /** Stop a running release spring; visuals stay at the live frame. */
    stopSlideSpring(): void {
        if (this.cancelSlideSpring) {
            this.cancelSlideSpring();
            this.cancelSlideSpring = undefined;
        }
        this.releaseSpring = undefined;
        if (this.flight) {
            // A navigation interrupted mid-flight (or held by the finger
            // when something else takes over) lands where it is: on
            // whichever slide the midpoint rule has committed.
            this.cancelFlight?.();
            this.cancelFlight = undefined;
            this.settleFlight();
        }
    }

    touchMove(startCoords: Coords, endCoords: Coords, e?: TouchEvent): void {
        const distanceX = endCoords.pageX - startCoords.pageX;
        const distanceY = endCoords.pageY - startCoords.pageY;

        this.swipeSamples = pushVelocitySample(this.swipeSamples, {
            x: endCoords.pageX,
            y: endCoords.pageY,
            t: Date.now(),
        });

        // A caught flight is a horizontal drag by nature.
        this.swipeDirection = this.flight?.held
            ? 'horizontal'
            : getSwipeAxis(distanceX, distanceY, this.swipeDirection);
        if (!this.swipeDirection) {
            return;
        }

        const $currentSlide = this.getSlideItem(this.index);

        if (this.swipeDirection === 'horizontal') {
            e?.preventDefault();
            // reset opacity and transition duration
            this.outer.addClass('lg-dragging');
            // A refit in flight writes the photo wrap too: the drag's
            // frames own it from here (the rest is recorded again at
            // the next commit point).
            if (hasInnerFrame(getDragMode(this.settings.mode))) {
                this.endRefit();
            }
            if (this.flight?.held) {
                this.moveCaughtFlight(distanceX);
                return;
            }

            // move current slide and its neighbors in the mode's own
            // geometry (lg-slide for modes that do not follow the
            // finger); past the gallery ends the drag rubber-bands
            // instead of tracking 1:1
            const width = $currentSlide.get().offsetWidth;
            const rendered = this.getEdgeDragDelta(distanceX, width);
            this.applyDragFrame(
                $currentSlide,
                this.outer.find('.lg-prev-slide').first(),
                this.outer.find('.lg-next-slide').first(),
                rendered,
                width,
            );
            const offset = this.slideOffset(rendered, width);
            this.engine().move(this.dragBase + offset);
            this.dragCaption(this.dragBase, offset);
        } else if (this.swipeDirection === 'vertical') {
            if (this.settings.swipeToClose) {
                e?.preventDefault();
                this.$container.addClass('lg-dragging-vertical');

                // The photo is held, not on a rail: it follows the finger
                // on both axes, shrinking with the distance.
                const effects = getCloseDragEffects(
                    distanceX,
                    distanceY,
                    window.innerWidth,
                    window.innerHeight,
                );
                this.closeDragPose = {
                    x: effects.x,
                    y: effects.y,
                    scale: effects.scale,
                };
                this.$backdrop.css('opacity', effects.backdropOpacity);
                $currentSlide.css('transform', effects.transform);
                if (effects.hideUi) {
                    this.outer
                        .addClass('lg-hide-items')
                        .removeClass('lg-components-open');
                }
            }
        }
    }

    /**
     * The horizontal delta as rendered: the edge wall, with the slide
     * width as its limit, when the drag points past the first/last
     * slide with nothing there (loop counts).
     */
    private getEdgeDragDelta(distanceX: number, slideWidth: number): number {
        const count = this.galleryItems.length;
        return getEdgeFrictionedDelta(
            distanceX,
            resolveSwipeTarget(
                'prev',
                this.index,
                count,
                this.settings.loop,
            ) !== null,
            resolveSwipeTarget(
                'next',
                this.index,
                count,
                this.settings.loop,
            ) !== null,
            this.getDirection(),
            slideWidth,
        );
    }

    /** Resolved reading direction ('auto' is resolved at init). */
    private getDirection(): 'ltr' | 'rtl' {
        return this.settings.direction === 'rtl' ? 'rtl' : 'ltr';
    }

    /**
     * Spring the dragged slides back to rest, seeded with the release
     * velocity. Returns false (no spring) for sub-pixel drags.
     */
    private springSlidesBack(deltaX: number, velocityX: number): boolean {
        if (Math.abs(deltaX) < 1) {
            return false;
        }
        const $currentSlide = this.getSlideItem(this.index);
        const $prev = this.outer.find('.lg-prev-slide').first();
        const $next = this.outer.find('.lg-next-slide').first();
        const width = $currentSlide.get().offsetWidth;
        this.stopSlideSpring();
        // The same position the finger held springs home on glide.
        const engine = this.engine();
        engine.move(this.dragBase + this.slideOffset(deltaX, width));
        engine.release(this.dragBase, this.slideVelocity(velocityX, width));
        const base = this.dragBase;
        const offset = engine.state.position - base;
        this.releaseSpring = {
            base,
            to: this.dragCaptionTravel(base, offset).to,
            direction: offset > 0 ? 'next' : 'prev',
            $current: $currentSlide,
            $prev,
            $next,
            width,
        };
        this.cancelSlideSpring = runPositionFlight(
            engine,
            (step) => {
                const { to, travel } = this.dragCaptionTravel(
                    base,
                    step.state.position - base,
                );
                this.syncCaption(base, to, travel);
                this.notifyPosition(base, to, travel, 'flight');
            },
            () => {
                this.cancelSlideSpring = undefined;
                this.releaseSpring = undefined;
                this.endDragVisuals();
            },
            {
                elements: [
                    $currentSlide.get(),
                    $prev.get(),
                    $next.get(),
                    this.captionEl(),
                    ...innerWraps(getDragMode(this.settings.mode), [
                        $currentSlide.get(),
                        $prev.get(),
                        $next.get(),
                    ]),
                ],
                render: (position) => {
                    this.applySlideFrame(
                        $currentSlide,
                        $prev,
                        $next,
                        position - base,
                        width,
                    );
                    this.applyCaptionStyle(
                        this.dragCaptionTravel(base, position - base).travel,
                    );
                },
            },
        );
        return true;
    }

    /** A finger delta (px) as slide units: one slide is the commit distance. */
    private slideOffset(deltaX: number, width: number): number {
        const commit = getDragCommitDistance(
            getDragMode(this.settings.mode),
            width,
        );
        if (!commit) {
            return 0;
        }
        return (-deltaX * (this.getDirection() === 'rtl' ? -1 : 1)) / commit;
    }

    /** A finger velocity (px/ms) as slide units per ms. */
    private slideVelocity(velocityX: number, width: number): number {
        return this.slideOffset(velocityX, width);
    }

    /**
     * Write one gesture frame to the current slide and its neighbors:
     * transform and opacity in the mode's drag geometry (see
     * `getDragFrame`). Inline opacity is what keeps a crossfade mode's
     * hidden neighbor hidden while lg-dragging has the transitions off.
     */
    private applyDragFrame(
        $current: lgQuery,
        $prev: lgQuery,
        $next: lgQuery,
        deltaX: number,
        width: number,
    ): void {
        const frame = getDragFrame(
            getDragMode(this.settings.mode),
            deltaX,
            width,
            this.getDirection(),
            this.settings.motion,
        );
        if (this.outer.hasClass('lg-zoomed')) {
            frame.current.inner = undefined;
        }
        writeSlideStyle($current.get(), frame.current);
        writeSlideStyle($prev.get(), frame.prev);
        writeSlideStyle($next.get(), frame.next);
    }

    /**
     * Carry the release velocity into a gesture navigation: navigate
     * immediately (events, counter and busy-lock on time; fromTouch
     * classes flip underneath, inline transforms keep the visuals),
     * then spring the same drag geometry until the arriving slide lands
     * at rest. Falls back to a snap-back when navigation declines
     * (busy, or an edge without loop, the 2.x end animation plays).
     */
    private springSlideNavigation(
        verdict: 'next' | 'prev',
        deltaX: number,
        velocityX: number,
    ): boolean {
        const $current = this.getSlideItem(this.index);
        const $prev = this.outer.find('.lg-prev-slide').first();
        const $next = this.outer.find('.lg-next-slide').first();
        const width = $current.get().offsetWidth;
        if (!width) {
            return false;
        }

        const prevIndex = this.index;
        if (verdict === 'next') {
            this.goToNextSlide(true);
        } else {
            this.goToPrevSlide(true);
        }
        if (this.index === prevIndex) {
            return this.springSlidesBack(deltaX, velocityX);
        }

        // One slide in the verdict's direction, in slide units: the
        // arriving neighbour lands centred in the mode's drag geometry.
        this.stopSlideSpring();
        const engine = this.engine();
        const base = this.dragBase;
        engine.move(base + this.slideOffset(deltaX, width));
        engine.release(
            base + (verdict === 'next' ? 1 : -1),
            this.slideVelocity(velocityX, width),
        );
        this.releaseSpring = {
            base,
            to: this.index,
            direction: verdict,
            $current,
            $prev,
            $next,
            width,
        };
        this.cancelSlideSpring = runPositionFlight(
            engine,
            (step) => {
                const { to, travel } = this.dragCaptionTravel(
                    base,
                    step.state.position - base,
                );
                this.syncCaption(base, to, travel);
                this.notifyPosition(base, to, travel, 'flight');
            },
            () => {
                this.cancelSlideSpring = undefined;
                this.releaseSpring = undefined;
                // Hands the slides back AND drops the forced lg-slide
                // geometry (the timer-based restore skips while
                // lg-dragging is on).
                this.endDragVisuals();
            },
            {
                elements: [
                    $current.get(),
                    $prev.get(),
                    $next.get(),
                    this.captionEl(),
                    ...innerWraps(getDragMode(this.settings.mode), [
                        $current.get(),
                        $prev.get(),
                        $next.get(),
                    ]),
                ],
                render: (position) => {
                    this.applySlideFrame(
                        $current,
                        $prev,
                        $next,
                        position - base,
                        width,
                    );
                    this.applyCaptionStyle(
                        this.dragCaptionTravel(base, position - base).travel,
                    );
                },
            },
        );
        return true;
    }

    /**
     * Hand the slides back to CSS after a gesture. The inline transforms
     * go first, while lg-dragging still pins transition-duration to 0s,
     * so the snap from the released position to the slide's resting
     * place lands in a single frame. Dropping the class first animates
     * that snap instead, and the outgoing slide is seen travelling back
     * toward the centre while its fade is still running.
     */
    /**
     * The end bump: a navigation asked for past the first or last slide
     * (no loop) kicks the current slide with a velocity impulse on the
     * bounce spring and hands it back at rest. Transform only, on the
     * current slide alone, and a pointer down interrupts it like any
     * slide spring.
     */
    private bumpEdge(side: 'next' | 'prev'): void {
        const $current = this.getSlideItem(this.index);
        const current = $current.get();
        if (!current) {
            return;
        }
        this.stopSlideSpring();
        this.outer.addClass('lg-dragging');
        this.cancelSlideSpring = runSprings(
            [
                {
                    ...MOTION_SPRINGS.bounce,
                    from: 0,
                    velocity: getEndBumpVelocity(side, this.getDirection()),
                    target: 0,
                },
            ],
            ([x]) => {
                $current.css('transform', `translate3d(${x}px, 0px, 0px)`);
            },
            () => {
                this.cancelSlideSpring = undefined;
                $current.css('transform', '');
                // Flush the snap before transitions come back.
                void this.outer.get().offsetHeight;
                this.outer.removeClass('lg-dragging');
            },
            { elements: [current] },
        );
    }

    /**
     * The swipe-to-close flight: x, y and scale on the exit springs,
     * seeded with the release velocity and aimed at the thumbnail's
     * pose. The backdrop reads the flight's progress, so the two share
     * one clock; with no thumbnail the slide keeps going along the
     * throw and fades with its progress.
     */
    private flyClose(
        pose: { x: number; y: number; scale: number },
        velocity: { x: number; y: number },
        target?: OriginPose,
        imageSize?: ImageSize,
        boxes: CloseFlightBox[] = [],
    ): void {
        const $slide = this.getSlideItem(this.index);
        const slide = $slide.get();
        const backdrop = this.$backdrop.get();
        const backdropStart = parseFloat(backdrop.style.opacity);
        const backdropFrom = Number.isFinite(backdropStart) ? backdropStart : 1;
        const { tracks: slideTracks, fade } = getCloseFlightTracks({
            from: pose,
            velocity,
            target: target ?? null,
            viewportHeight: window.innerHeight,
        });
        // A plugin's stage boxes fly home with the slide, on the exit family.
        const boxEls = boxes.map((box) => box.el);
        const tracks: FlightTrack[] = [
            ...slideTracks,
            ...getBoxFlightTracks(
                boxes,
                MOTION_SPRINGS.flightOut,
                MOTION_SPRINGS.flightOutY,
            ),
        ];
        this.closeFlightBoxes = boxEls;
        this.holdFlightBoxes(boxEls);
        const scaleTrack = tracks[2]!;
        // The shadow rides the close too, a little lighter.
        const shadow = this.mountFlightShadow(
            $slide,
            imageSize ?? this.currentImageSize,
        );
        this.$backdrop.css('transition-duration', '0ms');
        const render = (values: number[]) => {
            const [x, y, scaleX, scaleY] = values;
            const progress = getFlightProgress(
                scaleX!,
                scaleTrack.from,
                scaleTrack.target,
            );
            slide.style.transform = `translate3d(${x}px, ${y}px, 0) scale3d(${scaleX}, ${scaleY}, 1)`;
            if (fade) {
                slide.style.opacity = String(1 - progress);
            }
            backdrop.style.opacity = String(backdropFrom * (1 - progress));
            shadow.style.opacity = String(
                getFlightShadowOpacity(progress, true),
            );
            this.writeFlightBoxes(boxEls, values);
        };
        this.cancelCloseFlight?.();
        render(tracks.map((track) => track.from));
        this.cancelCloseFlight = runSprings(
            tracks,
            render,
            () => {
                this.cancelCloseFlight = undefined;
                this.onCloseFlightDone?.();
            },
            { elements: [slide, backdrop, shadow, ...boxEls] },
        );
    }

    private endDragVisuals(): void {
        this.outer.find('.lg-item').removeAttr('style');
        // The photo wraps a parallax frame moved go back to the stylesheet.
        if (hasInnerFrame(getDragMode(this.settings.mode))) {
            this.outer.find('.lg-item .lg-img-wrap').removeAttr('style');
        }
        this.clearCaptionFrame();
        this.notifyPosition(this.index, this.index, 0, 'rest');
        // A mode that does not follow the finger had lg-slide geometry
        // forced onto it for the gesture; drop it inside the same
        // suppressed frame. Restoring the mode after the hand-back
        // animates every slide from the slide-mode resting place to the
        // configured one, which is the outgoing slide gliding back to
        // the centre as it fades.
        if (getDragMode(this.settings.mode) !== this.settings.mode) {
            this.outer.removeClass('lg-slide');
        }
        // Flush the snap before transitions come back.
        void this.outer.get().offsetHeight;
        this.outer.removeClass('lg-dragging');
    }

    /**
     * Spring a non-closing vertical drag back to rest, slide transform
     * and backdrop opacity together, seeded with the release velocity.
     */
    private springVerticalRestore(deltaY: number, velocityY: number): boolean {
        if (Math.abs(deltaY) < 1) {
            return false;
        }
        const $currentSlide = this.getSlideItem(this.index);
        this.stopSlideSpring();
        this.$container.addClass('lg-dragging-vertical');
        this.cancelSlideSpring = runSprings(
            [
                {
                    ...getReleaseSpring(
                        this.settings.motion,
                        this.settings.speed,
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
                this.$backdrop.css('opacity', effects.backdropOpacity);
                $currentSlide.css('transform', effects.transform);
            },
            () => {
                this.cancelSlideSpring = undefined;
                this.$container.removeClass('lg-dragging-vertical');
                this.endDragVisuals();
                this.$backdrop.css('opacity', 1);
            },
            { elements: [$currentSlide.get(), this.$backdrop.get()] },
        );
        return true;
    }

    touchEnd(endCoords: Coords, startCoords: Coords, event: TouchEvent): void {
        // Read the release velocity NOW, the work below is deferred a
        // tick, and velocity is defined at the moment the finger lifts.
        const releaseVelocity = getWindowedVelocity(
            this.swipeSamples,
            Date.now(),
        );

        // A mode that does not follow the finger releases as lg-slide
        // (drag-aware modes spring in their own geometry, see
        // getDragFrame).
        if (getDragMode(this.settings.mode) !== this.settings.mode) {
            this.outer.addClass('lg-slide');
        }

        // set transition duration
        setTimeout(() => {
            this.$container.removeClass('lg-dragging-vertical');
            this.outer
                .removeClass('lg-hide-items')
                .addClass('lg-components-open');

            let triggerClick = true;
            let springing = false;

            if (this.swipeDirection === 'horizontal' && this.flight?.held) {
                triggerClick = false;
                springing = true;
                this.releaseCaughtFlight(
                    releaseVelocity.x,
                    endCoords.pageX - startCoords.pageX,
                );
            } else if (this.swipeDirection === 'horizontal') {
                // Navigate past swipeThreshold, a quick flick, or a
                // momentum projection past the midpoint, shared release
                // verdict, all runtimes.
                const verdict = getSwipeReleaseVerdict({
                    deltaX: endCoords.pageX - startCoords.pageX,
                    velocityX: releaseVelocity.x,
                    threshold: this.settings.swipeThreshold,
                    flickVelocity: this.settings.flickVelocity,
                    viewportWidth: this.outer.get().offsetWidth,
                    direction: this.getDirection(),
                });
                // Springs start from the RENDERED delta, rubber-banded
                // at the gallery ends, identical to raw elsewhere.
                const renderedDeltaX = this.getEdgeDragDelta(
                    endCoords.pageX - startCoords.pageX,
                    this.getSlideItem(this.index).get().offsetWidth,
                );
                if (verdict === 'next' || verdict === 'prev') {
                    triggerClick = false;
                    springing = this.springSlideNavigation(
                        verdict,
                        renderedDeltaX,
                        releaseVelocity.x,
                    );
                } else {
                    // Snap back on a spring seeded with the release
                    // velocity; lg-dragging stays on (transitions down)
                    // until it settles.
                    springing = this.springSlidesBack(
                        renderedDeltaX,
                        releaseVelocity.x,
                    );
                }
            } else if (this.swipeDirection === 'vertical') {
                if (
                    shouldCloseOnVerticalDrag(
                        endCoords.pageY - startCoords.pageY,
                        releaseVelocity.y,
                        window.innerHeight,
                        {
                            closable: this.settings.closable,
                            swipeToClose: this.settings.swipeToClose,
                        },
                    )
                ) {
                    // The release velocity flies the photo home: a flick
                    // lands fast, a slow drag drifts.
                    this.pendingFling = {
                        pose: this.closeDragPose ?? {
                            x: endCoords.pageX - startCoords.pageX,
                            y: endCoords.pageY - startCoords.pageY,
                            scale: 1,
                        },
                        velocity: releaseVelocity,
                    };
                    this.closeDragPose = undefined;
                    this.closeGallery();
                    return;
                }
                this.closeDragPose = undefined;
                // Only spring back what actually moved. With
                // swipeToClose off (a non-closable gallery, inline being
                // the common case) the drag applied nothing, so springing
                // here would jump the slide to the drag offset and
                // animate it back.
                if (this.settings.swipeToClose) {
                    springing = this.springVerticalRestore(
                        endCoords.pageY - startCoords.pageY,
                        releaseVelocity.y,
                    );
                }
            }
            if (!springing) {
                this.endDragVisuals();
                this.$backdrop.css('opacity', 1);
            }

            if (
                triggerClick &&
                Math.abs(endCoords.pageX - startCoords.pageX) < 5
            ) {
                // Trigger click if distance is less than 5 pix
                const target = $LG(event.target);
                if (this.isPosterElement(target)) {
                    this.LGel.trigger(lGEvents.posterClick);
                }
            }

            this.swipeDirection = undefined;
        });

        // remove the forced slide class once drag/swipe is completed
        setTimeout(() => {
            if (
                !this.outer.hasClass('lg-dragging') &&
                getDragMode(this.settings.mode) !== this.settings.mode
            ) {
                this.outer.removeClass('lg-slide');
            }
        }, this.settings.speed + 100);
    }

    /**
     * A second finger landed during a swipe: the swipe stands down. A
     * flight the finger caught goes on from where it held it (as a
     * release without a swipe); a slide it dragged springs home; a
     * vertical drag restores; a finger that never moved leaves the
     * engine at rest. Nothing stays grabbed, busy or dragging.
     */
    private standDownSwipe(
        startCoords: Coords,
        endCoords: Coords,
        moved: boolean,
    ): void {
        if (this.flight?.held) {
            this.releaseCaughtFlight(0, 0);
        } else if (moved && this.swipeDirection) {
            this.$container.removeClass('lg-dragging-vertical');
            this.outer
                .removeClass('lg-hide-items')
                .addClass('lg-components-open');
            let springing = false;
            if (this.swipeDirection === 'horizontal') {
                const width = this.getSlideItem(this.index).get().offsetWidth;
                springing = this.springSlidesBack(
                    this.getEdgeDragDelta(
                        endCoords.pageX - startCoords.pageX,
                        width,
                    ),
                    0,
                );
            } else {
                this.closeDragPose = undefined;
                if (this.settings.swipeToClose) {
                    springing = this.springVerticalRestore(
                        endCoords.pageY - startCoords.pageY,
                        0,
                    );
                }
            }
            if (!springing) {
                this.endDragVisuals();
                this.$backdrop.css('opacity', 1);
            }
        } else if (!this.releaseSpring) {
            // Grabbed where it rests: let it rest.
            this.engine().jump(this.index);
        }
        this.swipeDirection = undefined;
    }

    /**
     * Whether a press lands on the slides. Any slide, not only the
     * current one: during a flight the index has moved on at the midpoint
     * while the finger still meets the outgoing slide. And while a flight
     * or a release spring runs, anywhere on the stage: the gutter between
     * two moving slides passes under the finger for a few frames, and a
     * touch there means the slides as much as one on a photo.
     */
    private isSlideTarget(target: EventTarget | null): boolean {
        const el = target as Element | null;
        const inner = this.$inner.get();
        if (!el || !inner.contains(el)) {
            return false;
        }
        return (
            !!el.closest?.('.lg-item') || !!this.flight || !!this.releaseSpring
        );
    }

    enableSwipe(): void {
        let startCoords: Coords = {} as Coords;
        let endCoords: Coords = {} as Coords;
        let isMoved = false;
        let isSwiping = false;

        if (this.settings.enableSwipe) {
            this.$inner.on('touchstart.lg', (e) => {
                this.dragOrSwipeEnabled = true;
                if (isSwiping && e.touches.length === 2) {
                    // A second finger: the swipe stands down, the pinch
                    // belongs to the zoom plugin. Its session ends here,
                    // not at a touchend it will never see.
                    isSwiping = false;
                    this.touchAction = undefined;
                    this.standDownSwipe(startCoords, endCoords, isMoved);
                    isMoved = false;
                    return;
                }
                if (
                    this.isSlideTarget(e.target) &&
                    !this.outer.hasClass('lg-zoomed') &&
                    // Busy means "in flight, catchable": the finger may
                    // take a flight or a release spring over; nothing
                    // else may stack on it.
                    (!this.lgBusy || !!this.flight || !!this.releaseSpring) &&
                    e.touches.length === 1
                ) {
                    isSwiping = true;
                    this.touchAction = 'swipe';
                    // A swipe hijacked by a pinch never reaches its
                    // touchend, stale isMoved/endCoords would make the
                    // NEXT tap run touchEnd on garbage deltas (same
                    // pattern zoomSwipe had).
                    isMoved = false;
                    endCoords = {} as Coords;
                    this.beginSlideDrag();
                    this.swipeSamples = [
                        {
                            x: e.touches[0].pageX,
                            y: e.touches[0].pageY,
                            t: Date.now(),
                        },
                    ];
                    startCoords = {
                        pageX: e.touches[0].pageX,
                        pageY: e.touches[0].pageY,
                    };
                }
            });

            this.$inner.on('touchmove.lg', (e) => {
                if (
                    isSwiping &&
                    this.touchAction === 'swipe' &&
                    e.touches.length === 1
                ) {
                    endCoords = {
                        pageX: e.touches[0].pageX,
                        pageY: e.touches[0].pageY,
                    };
                    this.touchMove(startCoords, endCoords, e);
                    isMoved = true;
                }
            });

            this.$inner.on('touchend.lg', (event: TouchEvent) => {
                if (this.touchAction === 'swipe') {
                    if (isMoved) {
                        isMoved = false;
                        this.touchEnd(endCoords, startCoords, event);
                    } else if (isSwiping) {
                        const target = $LG(event.target);
                        if (this.isPosterElement(target)) {
                            this.LGel.trigger(lGEvents.posterClick);
                        }
                    }
                    this.touchAction = undefined;
                    isSwiping = false;
                }
            });

            this.$inner.on('touchcancel.lg', () => {
                // The system took the touch (a notification pull, an edge
                // swipe, a call): a release without momentum, nothing
                // held or dragging, as the frameworks' pointercancel.
                if (this.touchAction !== 'swipe') {
                    return;
                }
                this.touchAction = undefined;
                isSwiping = false;
                this.standDownSwipe(startCoords, endCoords, isMoved);
                isMoved = false;
            });
        }
    }

    enableDrag(): void {
        let startCoords: Coords = {} as Coords;
        let endCoords: Coords = {} as Coords;
        let isDraging = false;
        let isMoved = false;
        if (this.settings.enableDrag) {
            this.outer.on('mousedown.lg', (e) => {
                this.dragOrSwipeEnabled = true;
                if (this.isSlideTarget(e.target)) {
                    if (
                        !this.outer.hasClass('lg-zoomed') &&
                        (!this.lgBusy || !!this.flight || !!this.releaseSpring)
                    ) {
                        e.preventDefault();
                        this.beginSlideDrag();
                        this.swipeSamples = [
                            { x: e.pageX, y: e.pageY, t: Date.now() },
                        ];
                        startCoords = {
                            pageX: e.pageX,
                            pageY: e.pageY,
                        };
                        isDraging = true;

                        // ** Fix for webkit cursor issue https://code.google.com/p/chromium/issues/detail?id=26723
                        this.outer.get().scrollLeft += 1;
                        this.outer.get().scrollLeft -= 1;

                        // *

                        this.outer
                            .removeClass('lg-grab')
                            .addClass('lg-grabbing');

                        this.LGel.trigger(lGEvents.dragStart);
                    }
                }
            });

            $LG(window).on(`mousemove.lg.global${this.lgId}`, (e) => {
                if (isDraging && this.lgOpened) {
                    isMoved = true;
                    endCoords = {
                        pageX: e.pageX,
                        pageY: e.pageY,
                    };
                    this.touchMove(startCoords, endCoords);
                    this.LGel.trigger(lGEvents.dragMove);
                }
            });

            $LG(window).on(`mouseup.lg.global${this.lgId}`, (event) => {
                if (!this.lgOpened) {
                    return;
                }
                const target = $LG(event.target);
                if (isMoved) {
                    isMoved = false;
                    this.touchEnd(endCoords, startCoords, event);
                    this.LGel.trigger(lGEvents.dragEnd);
                } else if (this.isPosterElement(target)) {
                    this.LGel.trigger(lGEvents.posterClick);
                }

                // Prevent execution on click
                if (isDraging) {
                    isDraging = false;
                    this.outer.removeClass('lg-grabbing').addClass('lg-grab');
                }
            });
        }
    }

    triggerPosterClick(): void {
        this.$inner.on('click.lg', (event) => {
            if (
                !this.dragOrSwipeEnabled &&
                this.isPosterElement($LG(event.target))
            ) {
                this.LGel.trigger(lGEvents.posterClick);
            }
        });
    }

    /**
     * The finger takes the position. A flight in progress is caught
     * where it is; otherwise the engine counts this drag from the
     * current slide and the neighbours take their sides.
     */
    private beginSlideDrag(): void {
        if (this.flight) {
            this.catchFlight();
            return;
        }
        if (this.releaseSpring) {
            this.catchReleaseSpring();
            return;
        }
        this.stopSlideSpring();
        this.dragBase = this.index;
        this.engine().jump(this.index);
        this.engine().grab();
        this.manageSwipeClass();
    }

    /**
     * The finger lands on the spring that follows a swipe (the slides
     * still settling after its release, or snapping back): the spring
     * stops where it is and becomes a held flight, so the drag goes on
     * from the fractional position with the flight's own rules: the
     * midpoint commit, the release by momentum, the classes landing at
     * rest. The swipe's commit stands; a drag back across the midpoint
     * navigates back.
     */
    private catchReleaseSpring(): void {
        const spring = this.releaseSpring!;
        // The runner's cancel leaves the slides on their current frame
        // (and, handed off, brings the engine to the animation's time).
        this.cancelSlideSpring?.();
        this.cancelSlideSpring = undefined;
        this.releaseSpring = undefined;
        const engine = this.engine();
        engine.grab();
        this.lgBusy = true;
        this.endRefit();
        this.cancelFlight = undefined;
        this.flight = {
            from: spring.base,
            base: spring.base,
            to: spring.to,
            direction: spring.direction,
            fromThumb: false,
            $outgoing: spring.$current,
            $prev: spring.$prev,
            $next: spring.$next,
            width: spring.width,
            committedFrom: null,
            held: true,
            heldAt: engine.state.position,
            // A navigation spring heads for the far slide, a snap-back
            // for the slide it left.
            heading: engine.state.target === spring.base ? 'from' : 'to',
        };
    }

    manageSwipeClass(): void {
        let _touchNext = this.index + 1;
        let _touchPrev = this.index - 1;
        if (this.settings.loop && this.galleryItems.length > 2) {
            if (this.index === 0) {
                _touchPrev = this.galleryItems.length - 1;
            } else if (this.index === this.galleryItems.length - 1) {
                _touchNext = 0;
            }
        }

        this.outer.find('.lg-item').removeClass('lg-next-slide lg-prev-slide');
        if (_touchPrev > -1) {
            this.getSlideItem(_touchPrev).addClass('lg-prev-slide');
        }

        this.getSlideItem(_touchNext).addClass('lg-next-slide');
    }

    /**
     * Go to next slide
     * @param {Boolean} fromTouch - true if slide function called via touch event
     * @category lGPublicMethods
     * @example
     *  const plugin = lightGallery();
     *  plugin.goToNextSlide();
     * @see <a href="/demos/methods/">Demo</a>
     */
    goToNextSlide(fromTouch?: boolean): void {
        let _loop = this.settings.loop;
        if (fromTouch && this.galleryItems.length < 3) {
            _loop = false;
        }

        if (!this.lgBusy) {
            // The index commits inside slide(): at press time on the
            // class path, at the midpoint of a flight.
            if (this.index + 1 < this.galleryItems.length) {
                const target = this.index + 1;
                this.LGel.trigger(lGEvents.beforeNextSlide, {
                    index: target,
                });
                this.slide(target, !!fromTouch, false, 'next');
            } else {
                if (_loop) {
                    this.LGel.trigger(lGEvents.beforeNextSlide, {
                        index: 0,
                    });
                    this.slide(0, !!fromTouch, false, 'next');
                } else if (this.settings.slideEndAnimation && !fromTouch) {
                    this.bumpEdge('next');
                }
            }
        }
    }

    /**
     * Go to previous slide
     * @param {Boolean} fromTouch - true if slide function called via touch event
     * @category lGPublicMethods
     * @example
     *  const plugin = lightGallery({});
     *  plugin.goToPrevSlide();
     * @see <a href="/demos/methods/">Demo</a>
     *
     */
    goToPrevSlide(fromTouch?: boolean): void {
        let _loop = this.settings.loop;
        if (fromTouch && this.galleryItems.length < 3) {
            _loop = false;
        }

        if (!this.lgBusy) {
            if (this.index > 0) {
                const target = this.index - 1;
                this.LGel.trigger(lGEvents.beforePrevSlide, {
                    index: target,
                    fromTouch,
                });
                this.slide(target, !!fromTouch, false, 'prev');
            } else {
                if (_loop) {
                    const target = this.galleryItems.length - 1;
                    this.LGel.trigger(lGEvents.beforePrevSlide, {
                        index: target,
                        fromTouch,
                    });
                    this.slide(target, !!fromTouch, false, 'prev');
                } else if (this.settings.slideEndAnimation && !fromTouch) {
                    this.bumpEdge('prev');
                }
            }
        }
    }

    keyPress(): void {
        $LG(window).on(`keydown.lg.global${this.lgId}`, (e) => {
            if (
                this.lgOpened &&
                this.settings.escKey === true &&
                e.keyCode === 27
            ) {
                e.preventDefault();
                if (
                    this.settings.allowMediaOverlap &&
                    this.outer.hasClass('lg-can-toggle') &&
                    this.outer.hasClass('lg-components-open')
                ) {
                    this.outer.removeClass('lg-components-open');
                } else {
                    this.closeGallery();
                }
            }
            if (this.lgOpened && this.galleryItems.length > 1) {
                // Physical arrows follow the reading direction.
                const rtl = this.getDirection() === 'rtl';
                if (e.keyCode === 37) {
                    e.preventDefault();
                    if (rtl) {
                        this.goToNextSlide();
                    } else {
                        this.goToPrevSlide();
                    }
                }

                if (e.keyCode === 39) {
                    e.preventDefault();
                    if (rtl) {
                        this.goToPrevSlide();
                    } else {
                        this.goToNextSlide();
                    }
                }
            }
        });
    }

    arrow(): void {
        this.getElementById('lg-prev').on('click.lg', () => {
            this.goToPrevSlide();
        });
        this.getElementById('lg-next').on('click.lg', () => {
            this.goToNextSlide();
        });
    }

    arrowDisable(index: number): void {
        // Disable arrows if settings.hideControlOnEnd is true
        if (!this.settings.loop && this.settings.hideControlOnEnd) {
            const $prev = this.getElementById('lg-prev');
            const $next = this.getElementById('lg-next');
            if (index + 1 === this.galleryItems.length) {
                $next.attr('disabled', 'disabled').addClass('disabled');
            } else {
                $next.removeAttr('disabled').removeClass('disabled');
            }

            if (index === 0) {
                $prev.attr('disabled', 'disabled').addClass('disabled');
            } else {
                $prev.removeAttr('disabled').removeClass('disabled');
            }
        }
    }

    setTranslate(
        $el: lgQuery,
        xValue: number,
        yValue: number,
        scaleX = 1,
        scaleY = 1,
    ): void {
        $el.css(
            'transform',
            'translate3d(' +
                xValue +
                'px, ' +
                yValue +
                'px, 0px) scale3d(' +
                scaleX +
                ', ' +
                scaleY +
                ', 1)',
        );
    }

    mousewheel(): void {
        let lastCall = 0;
        this.outer.on('wheel.lg', (e) => {
            if (!e.deltaY || this.galleryItems.length < 2) {
                return;
            }
            e.preventDefault();
            const now = new Date().getTime();
            if (now - lastCall < 1000) {
                return;
            }
            lastCall = now;
            if (e.deltaY > 0) {
                this.goToNextSlide();
            } else if (e.deltaY < 0) {
                this.goToPrevSlide();
            }
        });
    }

    isSlideElement(target: lgQuery): boolean {
        return (
            target.hasClass('lg-outer') ||
            target.hasClass('lg-item') ||
            target.hasClass('lg-img-wrap') ||
            target.hasClass('lg-img-rotate')
        );
    }

    isPosterElement(target: lgQuery): boolean {
        const playButton = this.getSlideItem(this.index)
            .find('.lg-video-play-button')
            .get();
        return (
            target.hasClass('lg-video-poster') ||
            target.hasClass('lg-video-play-button') ||
            (playButton && playButton.contains(target.get()))
        );
    }

    /**
     * Bind the inline gallery's maximize button: each click toggles the
     * gallery between its container and the full viewport. Called once
     * during initialization.
     */
    toggleMaximize(): void {
        this.getElementById('lg-maximize').on('click.lg', () => {
            this.$container.toggleClass('lg-inline');
            this.refreshOnResize();
        });
    }

    invalidateItems(): void {
        for (let index = 0; index < this.items.length; index++) {
            const element = this.items[index];
            const $element = $LG(element);
            $element.off(`click.lgcustom-item-${$element.attr('data-lg-id')}`);
        }
    }

    trapFocus(): void {
        this.$container.get().focus({
            preventScroll: true,
        });
        $LG(window).on(`keydown.lg.global${this.lgId}`, (e) => {
            if (!this.lgOpened) {
                return;
            }

            const isTabPressed = e.key === 'Tab' || e.keyCode === 9;
            if (!isTabPressed) {
                return;
            }
            const focusableEls = utils.getFocusableElements(
                this.$container.get(),
            );
            const firstFocusableEl = focusableEls[0];
            const lastFocusableEl = focusableEls[focusableEls.length - 1];

            if (e.shiftKey) {
                if (document.activeElement === firstFocusableEl) {
                    (lastFocusableEl as HTMLElement).focus();
                    e.preventDefault();
                }
            } else {
                if (document.activeElement === lastFocusableEl) {
                    (firstFocusableEl as HTMLElement).focus();
                    e.preventDefault();
                }
            }
        });
    }

    manageCloseGallery(): void {
        if (!this.settings.closable) return;
        let mousedown = false;
        this.getElementById('lg-close').on('click.lg', () => {
            this.closeGallery();
        });

        if (this.settings.closeOnTap) {
            // If you drag the slide and release outside gallery gets close on chrome
            // for preventing this check mousedown and mouseup happened on .lg-item or lg-outer
            this.outer.on('mousedown.lg', (e) => {
                const target = $LG(e.target);
                if (this.isSlideElement(target)) {
                    mousedown = true;
                } else {
                    mousedown = false;
                }
            });

            this.outer.on('mousemove.lg', () => {
                mousedown = false;
            });

            this.outer.on('mouseup.lg', (e) => {
                const target = $LG(e.target);
                if (this.isSlideElement(target) && mousedown) {
                    if (!this.outer.hasClass('lg-dragging')) {
                        this.closeGallery();
                    }
                }
            });
        }
    }

    /**
     * Close from a pose the current slide is held at, with the velocity
     * it has: the close flight continues from there, seeded like a
     * swipe-to-close release, instead of starting from rest. A plugin's
     * gesture that shrinks the photo under fit (the zoom plugin's pinch)
     * closes this way; the image is centred in the slide, so the
     * image's scale and pan read as the slide's. Nothing closes when
     * the gallery is not closable.
     *
     * @param pose - The slide's translation (px) and scale, 1 at rest
     * @param velocity - The release velocity, px per ms
     * @return the estimated time to close completely, like closeGallery
     */
    closeGalleryFrom(
        pose: { x: number; y: number; scale: number },
        velocity: { x: number; y: number },
    ): number {
        if (!this.lgOpened || !this.settings.closable) {
            return 0;
        }
        this.pendingFling = { pose, velocity };
        return this.closeGallery();
    }

    /**
     * Close lightGallery if it is opened.
     *
     * @description If closable is false in the settings, you need to pass true via closeGallery method to force close gallery
     * @return returns the estimated time to close gallery completely including the close animation duration
     * @category lGPublicMethods
     * @example
     *  const plugin = lightGallery();
     *  plugin.closeGallery();
     *
     */
    closeGallery(force?: boolean): number {
        if (!this.lgOpened || (!this.settings.closable && !force)) {
            return 0;
        }
        this.LGel.trigger(lGEvents.beforeClose);
        this.endRefit();
        this.restImageRect = undefined;

        if (this.settings.resetScrollPosition && !this.settings.hideScrollbar) {
            $LG(window).scrollTop(this.prevScrollTop);
        }

        const currentItem = this.items[this.index];
        let transform: string | undefined;
        let originPose: OriginPose | undefined;
        let imageSize: ImageSize | undefined;
        let springFlight: OriginFlight | undefined;
        if (this.zoomFromOrigin && currentItem) {
            const { top, bottom } = this.mediaContainerPosition;
            const { __slideVideoInfo, poster } = this.galleryItems[this.index];
            imageSize = utils.getSize(
                currentItem,
                this.outer,
                top + bottom,
                __slideVideoInfo && poster && this.settings.videoMaxSize,
            );
            originPose = utils.getOriginPose(
                currentItem,
                this.outer,
                top,
                bottom,
                imageSize,
            );
            transform = originPose
                ? this.getOriginTransform(currentItem, imageSize)
                : undefined;
            springFlight = this.getSpringFlight(
                currentItem,
                transform,
                imageSize,
            );
        }
        // The thumbnail a spring close lands on: the flight's own pose (a
        // plugin's, for a cropped tile), else the core's.
        const closePose = springFlight?.pose ?? originPose;
        // A plugin's stage boxes on the close: from rest (or from where
        // an interrupted open left them) to their crop; boxes an open
        // moved that the close has no crop for return to rest.
        const closeBoxes: CloseFlightBox[] = (springFlight?.boxes ?? []).map(
            (box) => ({
                el: box.el,
                from: { x: 0, y: 0 },
                velocity: { x: 0, y: 0 },
                target: { x: box.x, y: box.y },
            }),
        );
        let fling = this.pendingFling;
        this.pendingFling = undefined;
        if (this.cancelOpenFlight && this.openFlightTracks) {
            // A close during the open: the flight turns where it is,
            // with the velocity it has (the cancel reports how far the
            // springs had run; the closed form gives the rest), and
            // starts at once like a fling: nothing waits mid-air.
            const elapsed = this.cancelOpenFlight();
            const { values, velocities } = getFlightStateAt(
                this.openFlightTracks,
                elapsed,
            );
            this.cancelOpenFlight = undefined;
            this.openFlightTracks = undefined;
            this.openFlightLanded = [];
            fling = fling ?? {
                pose: { x: values[0]!, y: values[1]!, scale: values[2]! },
                velocity: { x: velocities[0]!, y: velocities[1]! },
            };
            this.openFlightBoxes.forEach((el, i) => {
                const from = { x: values[4 + 2 * i]!, y: values[5 + 2 * i]! };
                const velocity = {
                    x: velocities[4 + 2 * i]!,
                    y: velocities[5 + 2 * i]!,
                };
                const box = closeBoxes.find((entry) => entry.el === el);
                if (box) {
                    box.from = from;
                    box.velocity = velocity;
                } else {
                    closeBoxes.push({
                        el,
                        from,
                        velocity,
                        target: { x: 0, y: 0 },
                    });
                }
            });
            this.openFlightBoxes = [];
        }
        // A button, key or backdrop close with a thumbnail to land on
        // flies on the exit springs too, from rest, after the chrome.
        const springClose = !fling && !!springFlight;
        if (fling) {
            // A swipe-to-close release: the flight runs on springs seeded
            // with the release velocity, aimed at the thumbnail, or along
            // the throw with a fade when there is nothing to land on.
            this.outer.addClass('lg-closing lg-zoom-from-image lg-dragging');
            this.getSlideItem(this.index).addClass('lg-start-end-progress');
            this.flyClose(
                fling.pose,
                fling.velocity,
                closePose,
                imageSize,
                closeBoxes,
            );
            transform = transform ?? getCenterCloseTransform();
        } else if (!transform) {
            // No thumbnail to fly back to (hidden or collapsed trigger, no
            // lg-size, zoomFromOrigin off, a dynamic gallery): shrink
            // about the stage centre and fade, the mirror of the
            // startClass open.
            transform = getCenterCloseTransform();
            this.outer.addClass('lg-close-to-center');
        }
        // The chrome leaves first, together and faster than it came (see
        // the stylesheet); the flight starts once it has gone. A fling's
        // chrome is already hidden by the drag, so its flight starts now.
        const chromeExit = fling
            ? 0
            : getChromeTiming(
                  this.settings.startAnimationDuration,
                  this.settings.motion,
              ).exitMs;
        const flightTransform = transform;
        const startFlight = () => {
            if (fling) {
                // The springs own the slide and the backdrop until the
                // teardown below.
            } else if (springClose) {
                this.outer.addClass('lg-zoom-from-image lg-dragging');
                const $slide = this.getSlideItem(this.index);
                $slide.addClass('lg-start-end-progress');
                $slide.get().style.transitionProperty = 'none';
                this.flyClose(
                    { x: 0, y: 0, scale: 1 },
                    { x: 0, y: 0 },
                    closePose,
                    imageSize,
                    closeBoxes,
                );
            } else if (flightTransform) {
                this.outer.addClass('lg-zoom-from-image');
                this.getSlideItem(this.index)
                    .addClass('lg-start-end-progress')
                    .css(
                        'transition-duration',
                        this.settings.startAnimationDuration + 'ms',
                    )
                    .css('transform', flightTransform);
            } else {
                this.outer.addClass('lg-hide-items');
                // lg-zoom-from-image is used for setting the opacity to 1 if zoomFromOrigin is true
                // If the closing item doesn't have the lg-size attribute, remove this class to avoid the closing css conflicts
                this.outer.removeClass('lg-zoom-from-image');
            }
            this.outer.removeClass('lg-visible');
            // Resetting opacity to 0 isd required as  vertical swipe to close function adds inline opacity.
            this.$backdrop.removeClass('in');
            if (!fling && !springClose) {
                this.$backdrop.css('opacity', 0);
            }
        };
        if (!fling) {
            this.outer.addClass('lg-closing');
        }
        if (chromeExit > 0) {
            clearTimeout(this.closeFlightTimer);
            this.closeFlightTimer = setTimeout(() => {
                this.closeFlightTimer = undefined;
                // A gallery torn down meanwhile has nothing left to fly.
                if (!this.outer.get()?.isConnected) {
                    return;
                }
                startFlight();
            }, chromeExit);
        } else {
            startFlight();
        }

        // Unbind all events added by lightGallery
        // @todo
        //this.$el.off('.lg.tm');

        this.destroyModules();

        if (this.cancelFlight) {
            this.cancelFlight();
            this.cancelFlight = undefined;
            this.flight = undefined;
        }
        this.lgBusy = false;

        this.lGalleryOn = false;
        this.isDummyImageRemoved = false;
        this.zoomFromOrigin = this.settings.zoomFromOrigin;

        clearTimeout(this.hideBarTimeout);
        this.hideBarTimeout = false;
        $LG('html').removeClass('lg-on');

        this.outer.removeClass('lg-components-open');

        const springs = !!fling || springClose;
        const removeTimeout =
            chromeExit +
            (springs
                ? getCloseFlightDuration() + 50
                : transform
                ? Math.max(
                      this.settings.startAnimationDuration,
                      this.settings.backdropDuration,
                  )
                : this.settings.backdropDuration);
        this.$container.removeClass('lg-show-in');

        // Once the closing animation is completed and the gallery is
        // invisible. A fling tears down when its springs rest (with a
        // safety timer behind it), the CSS close on its timer.
        let finished = false;
        const finish = () => {
            if (finished) {
                return;
            }
            finished = true;
            if (springs) {
                this.onCloseFlightDone = undefined;
                this.cancelCloseFlight?.();
                this.cancelCloseFlight = undefined;
                this.outer.removeClass('lg-dragging');
            }
            this.removeFlightShadow();
            this.releaseFlightBoxes(this.closeFlightBoxes);
            this.closeFlightBoxes = [];
            if (transform) {
                this.outer.removeClass('lg-zoom-from-image');
            }
            this.$container.removeClass('lg-show');

            // Reset scrollbar
            this.resetScrollBar();

            // Need to remove inline opacity as it is used in the stylesheet as well
            this.$backdrop
                .removeAttr('style')
                .css(
                    'transition-duration',
                    this.settings.backdropDuration + 'ms',
                );

            this.outer.removeClass(
                `lg-closing lg-close-to-center ${this.settings.startClass}`,
            );

            this.getSlideItem(this.index).removeClass('lg-start-end-progress');
            this.$inner.empty();

            // Clear the announcer so reopening at the same slide is a fresh
            // live-region mutation (otherwise identical text = silence).
            const announcer = this.getElementById('lg-announcer').get();
            if (announcer) {
                announcer.textContent = '';
            }

            if (this.lgOpened) {
                this.LGel.trigger(lGEvents.afterClose, {
                    instance: this,
                });
            }
            if (this.$container.get()) {
                this.$container.get().blur();
            }

            // Return focus to where it was before the gallery opened
            // (dialog pattern; captured only when trapFocus moved it).
            if (this.prevActiveElement && this.prevActiveElement.isConnected) {
                this.prevActiveElement.focus({ preventScroll: true });
            }
            this.prevActiveElement = undefined;

            this.lgOpened = false;
        };
        if (springs) {
            this.onCloseFlightDone = finish;
            setTimeout(finish, (removeTimeout + 100) * 4);
        } else {
            setTimeout(finish, removeTimeout + 100);
        }
        return removeTimeout + 100;
    }

    initModules(): void {
        this.plugins.forEach((module) => {
            try {
                module.init();
            } catch (err) {
                console.warn(
                    `lightGallery:- make sure lightGallery module is properly initiated. See https://www.lightgalleryjs.com/docs/methods/`,
                );
            }
        });
    }

    destroyModules(destroy?: true): void {
        this.plugins.forEach((module) => {
            try {
                if (destroy) {
                    module.destroy();
                } else {
                    module.closeGallery && module.closeGallery();
                }
            } catch (err) {
                console.warn(
                    `lightGallery:- make sure lightGallery module is properly destroyed. See https://www.lightgalleryjs.com/docs/methods/`,
                );
            }
        });
    }

    /**
     * Refresh lightGallery with new set of children.
     *
     * @description This is useful to update the gallery when the child elements are changed without calling destroy method.
     *
     * If you are using dynamic mode, you can pass the modified array of dynamicEl as the first parameter to refresh the dynamic gallery
     * @see <a href="/demos/dynamic-mode/">Demo</a>
     * @category lGPublicMethods
     * @example
     *  const plugin = lightGallery();
     *  // Delete or add children, then call
     *  plugin.refresh();
     *
     */
    refresh(galleryItems?: GalleryItem[]): void {
        if (!this.settings.dynamic) {
            this.invalidateItems();
        }
        if (galleryItems) {
            this.galleryItems = galleryItems;
        } else {
            this.galleryItems = this.getItems();
        }
        this.updateControls();
        this.openGalleryOnItemClick();
        this.LGel.trigger(lGEvents.updateSlides);
    }

    updateControls(): void {
        this.addSlideVideoInfo(this.galleryItems);
        this.updateCounterTotal();
        this.manageSingleSlideClassName();
    }

    private destroyGallery(): void {
        this.clearSlideTimers();
        if (this.motionPreferenceQuery && this.onMotionPreferenceChange) {
            this.motionPreferenceQuery.removeEventListener(
                'change',
                this.onMotionPreferenceChange,
            );
            this.motionPreferenceQuery = undefined;
            this.onMotionPreferenceChange = undefined;
        }
        this.destroyModules(true);
        if (!this.settings.dynamic) {
            this.invalidateItems();
        }
        $LG(window).off(`.lg.global${this.lgId}`);
        this.LGel.off('.lg');
        this.toolbarOverflow?.destroy();
        this.toolbarOverflow = undefined;
        this.$container.remove();
    }

    /**
     * Destroy lightGallery.
     * Destroy lightGallery and its plugin instances completely
     *
     * @description This method also calls closeGallery function internally. Returns the time it takes to completely close and destroy the instance.
     * In case if you want to re-initialize lightGallery right after destroying it, initialize it only once the destroy process is completed.
     * You can use refresh method most of the time.
     * @category lGPublicMethods
     * @example
     *  const plugin = lightGallery();
     *  plugin.destroy();
     *
     */
    destroy(): number {
        const closeTimeout = this.closeGallery(true);
        if (closeTimeout) {
            setTimeout(this.destroyGallery.bind(this), closeTimeout);
        } else {
            this.destroyGallery();
        }
        return closeTimeout;
    }
}
