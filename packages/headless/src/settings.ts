/**
 * Typed core settings and the non-mutating merge, ported from
 * `src/lg-settings.ts` (2.x) with the 3.x renames applied:
 * `appendSubHtmlTo` → `captionPosition`; DOM-scraping options
 * (`selector`, `extraProps`, `getCaptionFromTitleOrAlt`, …), HTML-string
 * options (`nextHtml`, `prevHtml`, `appendCounterTo`) and
 * `supportLegacyBrowser` are gone. `container`, `addClass`/`className` and
 * `index` are framework-layer props, not headless settings.
 */

/**
 * Transition modes. Every one follows the finger on swipe and drag (see
 * `drag-modes.ts`). The decorative 2.x modes were removed in 3.1;
 * `resolveGalleryMode` maps them to lg-slide with a warning.
 */
export type GalleryMode =
    | 'lg-slide'
    | 'lg-fade'
    | 'lg-zoom-in'
    | 'lg-zoom-in-big'
    | 'lg-zoom-out'
    | 'lg-zoom-out-big'
    | 'lg-soft-zoom'
    | 'lg-scale-up'
    | 'lg-slide-skew'
    | 'lg-parallax'
    | 'lg-stack'
    | 'lg-wipe';

/**
 * The 2.x decorative transition modes removed in 3.1. A gallery
 * configured with one renders as lg-slide and warns once per name.
 */
export const REMOVED_GALLERY_MODES = [
    'lg-zoom-out-in',
    'lg-zoom-in-out',
    'lg-slide-circular',
    'lg-slide-circular-vertical',
    'lg-slide-vertical',
    'lg-slide-vertical-growth',
    'lg-slide-skew-only',
    'lg-slide-skew-only-rev',
    'lg-slide-skew-only-y',
    'lg-slide-skew-only-y-rev',
    'lg-slide-skew-rev',
    'lg-slide-skew-cross',
    'lg-slide-skew-cross-rev',
    'lg-slide-skew-ver',
    'lg-slide-skew-ver-rev',
    'lg-slide-skew-ver-cross',
    'lg-slide-skew-ver-cross-rev',
    'lg-lollipop',
    'lg-lollipop-rev',
    'lg-rotate',
    'lg-rotate-rev',
    'lg-tube',
] as const;

const warnedRemovedModes = new Set<string>();

/**
 * Normalize a configured mode. A mode removed in 3.1 becomes lg-slide,
 * with one console warning per name; any other value passes through
 * untouched, so a custom transition keeps its own class.
 */
export function resolveGalleryMode(mode: string): GalleryMode {
    if (!(REMOVED_GALLERY_MODES as readonly string[]).includes(mode)) {
        return mode as GalleryMode;
    }
    if (!warnedRemovedModes.has(mode) && typeof console !== 'undefined') {
        warnedRemovedModes.add(mode);
        console.warn(
            `lightGallery: the transition mode "${mode}" was removed in 3.1 and renders as lg-slide. See https://www.lightgalleryjs.com/docs/migration/#transition-modes`,
        );
    }
    return 'lg-slide';
}

/** Where slide captions render (2.x `appendSubHtmlTo`, without selectors). */
export type CaptionPosition = 'bar' | 'slide' | 'outer';

/**
 * Gallery reading direction. `'auto'` inherits the page direction —
 * resolved by the framework layer (this module is DOM-free, so `'auto'`
 * reaches the runtimes unresolved, like `isMobile`).
 */
export type GalleryDirection = 'ltr' | 'rtl' | 'auto';

/** `direction` with `'auto'` already resolved against the document. */
export type ResolvedGalleryDirection = 'ltr' | 'rtl';

/**
 * How much the gallery moves. `'auto'` follows the viewer's
 * reduced-motion preference, read by the framework layer (this module is
 * DOM-free) and passed to `resolveSettings` as `prefersReducedMotion`.
 */
export type MotionPreference = 'auto' | 'full' | 'reduced';

/** `motion` with `'auto'` already resolved against the preference. */
export type ResolvedMotion = 'full' | 'reduced';

/** Virtualization knobs; the feature is off when the whole
 *  object is absent. */
export interface VirtualizationSettings {
    /** Mounted-slide pool size (overrides `numberOfSlideItemsInDom`). */
    slides?: number;
    /**
     * Thumbnail-strip windowing: overscan thumbs kept mounted on each
     * side of the visible range, or 'auto' for one extra viewport.
     */
    thumbs?: 'auto' | number;
}

export interface GalleryCoreStrings {
    closeGallery: string;
    toggleMaximize: string;
    previousSlide: string;
    nextSlide: string;
    download: string;
    playVideo: string;
    mediaLoadingFailed: string;
    /** Accessible name of the gallery dialog when `ariaLabelledby` is not set. */
    galleryLabel: string;
    /**
     * Template announced to assistive technology on every slide change.
     * `{index}` and `{total}` are replaced with the 1-based slide position
     * and the slide count; the slide caption, when present, is appended.
     */
    slideAnnouncement: string;
    /** Label of the toolbar's More options menu button. */
    moreOptions: string;

    // Plugin labels: every user-facing string lives in this
    // one contract. The legacy per-plugin `*PluginStrings` objects remain
    // as deprecated aliases — an explicitly set legacy key wins.
    /** Share plugin: share button label. */
    share: string;
    /** Thumbnail plugin: strip toggle button label. */
    toggleThumbnails: string;
    /** Autoplay plugin: slideshow toggle button label. */
    toggleAutoplay: string;
    /** Fullscreen plugin: fullscreen toggle button label. */
    toggleFullscreen: string;
    /** Zoom plugin: zoom-in button label. */
    zoomIn: string;
    /** Zoom plugin: zoom-out button label. */
    zoomOut: string;
    /** Zoom plugin: actual-size button label. */
    viewActualSize: string;
    /** Rotate plugin: rotate-left button label. */
    rotateLeft: string;
    /** Rotate plugin: rotate-right button label. */
    rotateRight: string;
    /** Rotate plugin: horizontal flip button label. */
    flipHorizontal: string;
    /** Rotate plugin: vertical flip button label. */
    flipVertical: string;
    /** Comment plugin: comments toggle button label. */
    toggleComments: string;
}

export interface CoreSettings {
    /**
     * Type of transition between slides. Every mode follows the finger on
     * swipe and drag. `lg-parallax` (3.3) slides the frame with the finger
     * while the photo inside moves at half the speed, so the frame's edge
     * passes over it like a window. `lg-stack` (3.3) slides the next
     * slide over the current one, which recedes beneath it; going back
     * peels the top slide away. `lg-wipe` (3.3) reveals the next slide
     * behind a cut that sits under the finger, the current one dimming
     * in place beneath it. The decorative 2.x modes were removed
     * in 3.1 (`REMOVED_GALLERY_MODES`); a gallery still configured with
     * one renders as `lg-slide` and warns once.
     * See <a href="/demos/transitions/">Transitions</a>.
     */
    mode: GalleryMode;

    /** Slide animation CSS easing property. */
    easing: string;

    /** Transition duration in ms. */
    speed: number;

    /**
     * License key: by email with a commercial license, on request for
     * GPLv3 projects. lightGallery 3 keys start with `LIG`;
     * `0000-0000-000-0000` is the temporary evaluation key.
     */
    licenseKey: string;

    /** Height of the gallery, e.g. '100%', '300px'. */
    height: string;

    /** Width of the gallery, e.g. '100%', '300px'. */
    width: string;

    /**
     * Start animation class applied to the outer element while opening when
     * no zoom-from-origin transform is available. Empty string disables.
     */
    startClass: string;

    /**
     * Animate the opening slide from the trigger thumbnail's bounding rect.
     * Needs the natural image size via the item's `lgSize` field; falls back
     * to `startClass` when unavailable. On close, a slide with no thumbnail
     * to return to (its trigger is hidden or collapsed behind a "+9 photos"
     * tile, it has no `lgSize`, or the items came without trigger elements)
     * shrinks to the centre of the stage and fades instead of flying to a
     * thumbnail it cannot reach.
     */
    zoomFromOrigin: boolean;

    /** Zoom-from-origin animation duration in ms. */
    startAnimationDuration: number;

    /** Backdrop fade duration in ms. */
    backdropDuration: number;

    /** Delay in ms before hiding controls on idle. 0 keeps them visible. */
    hideBarsDelay: number;

    /** Delay before the idle-hide behavior arms after opening. */
    showBarsAfter: number;

    /** Delay slide transitions in ms (`lg-slide-progress` window). */
    slideDelay: number;

    /** If true, toolbar/captions/thumbnails may overlap the media. */
    allowMediaOverlap: boolean;

    /** Default video size as `"width-height"`. */
    videoMaxSize: string;

    /** Automatically load poster images for YouTube videos. */
    loadYouTubePoster: boolean;

    /** Caption height used for media positioning when overlap is off. */
    defaultCaptionHeight: number;

    /** aria-labelledby attribute for the gallery dialog. */
    ariaLabelledby: string;

    /** aria-describedby attribute for the gallery dialog. */
    ariaDescribedby: string;

    /** Hide the page scrollbar (with padding compensation) while open. */
    hideScrollbar: boolean;

    /** Restore the previous scroll position when the gallery closes. */
    resetScrollPosition: boolean;

    /** If false the gallery cannot be closed (inline galleries). */
    closable: boolean;

    /** Allow vertical drag/swipe to close (forced off when not closable). */
    swipeToClose: boolean;

    /** Close when clicking the black area around the slide. */
    closeOnTap: boolean;

    /** Show the close button. */
    showCloseIcon: boolean;

    /** Show the maximize button (inline galleries). */
    showMaximizeIcon: boolean;

    /**
     * Keep the toolbar on one row: when its buttons do not fit beside the
     * counter, the lowest-priority ones move into a "More options" menu.
     * Set to `false` to let the buttons wrap onto a second row instead.
     */
    toolbarOverflow: boolean;

    /**
     * Show the toolbar buttons that repeat a touch gesture: zoom in, zoom
     * out and actual size (pinch and double-tap do the same). On by
     * default; `mobileSettings` turns it off on touch devices.
     */
    showGestureButtons: boolean;

    /** Loop back to the first slide from the last. */
    loop: boolean;

    /** Close on Escape. */
    escKey: boolean;

    /** Keyboard navigation (arrow keys). */
    keyPress: boolean;

    /** Trap focus within the gallery. */
    trapFocus: boolean;

    /** Show prev/next buttons. */
    controls: boolean;

    /** Bounce animation when navigating past the ends without loop. */
    slideEndAnimation: boolean;

    /**
     * Disable prev/next buttons on first/last slide. Ignored (forced false)
     * when `loop` or `slideEndAnimation` is on — 2.x parity.
     */
    hideControlOnEnd: boolean;

    /** Navigate on mousewheel. */
    mousewheel: boolean;

    /**
     * Gallery reading direction: keyboard arrows, swipe advance and the
     * slide/thumbnail transforms follow it. Visual mirroring is the
     * opt-in `lg-rtl.css` layer — load it whenever this resolves to
     * `'rtl'`. `'auto'` inherits the page direction; the default stays
     * `'ltr'` so upgrades never change behavior on existing pages.
     */
    direction: GalleryDirection;

    /**
     * How much the gallery moves. 'auto' follows the viewer's
     * reduced-motion preference and reacts when it changes; 'reduced'
     * always uses the calm profile; 'full' ignores the preference.
     * @description The calm profile keeps the gallery responsive instead
     * of switching animation off: slides crossfade in 150 ms instead of
     * travelling, the gallery opens and closes with a 200 ms fade in
     * place, the controls fade in 120 ms, and the slide-end bump is off.
     * Under it, the resolved settings read mode 'lg-fade', speed 150,
     * startAnimationDuration 200, backdropDuration 200, zoomFromOrigin
     * false and slideEndAnimation false.
     * See <a href="/docs/accessibility/#reduced-motion">Reduced motion</a>.
     * @version V3.2.0
     */
    motion: MotionPreference;

    /** Where slide captions render. */
    captionPosition: CaptionPosition;

    /** Number of slides to preload around the current slide. */
    preload: number;

    /** How many slide elements are kept mounted at a time (minimum 3). */
    numberOfSlideItemsInDom: number;

    /** iframe slide width. */
    iframeWidth: string;

    /** iframe slide height. */
    iframeHeight: string;

    /** iframe slide max width. */
    iframeMaxWidth: string;

    /** iframe slide max height. */
    iframeMaxHeight: string;

    /** Show the download button. */
    download: boolean;

    /** Show the slide counter. */
    counter: boolean;

    /** Minimum swipe distance in px to change slides. */
    swipeThreshold: number;

    /**
     * Release velocity (px/ms, measured over the gesture's final
     * ~100ms) at which a short swipe still changes slides — a flick.
     */
    flickVelocity: number;

    /**
     * Pinching down on an un-zoomed image and releasing closes the
     * gallery (iOS Photos). Guarded: a pinch that went past fit zoom
     * at any point is a zoom correction and never closes. Requires
     * `closable`.
     */
    pinchToClose: boolean;

    /** Enable touch swipe. */
    enableSwipe: boolean;

    /** Enable desktop mouse drag. */
    enableDrag: boolean;

    /**
     * Large-gallery virtualization. Off when undefined — the
     * 2.x behavior: every thumbnail renders and the mounted-slide window
     * is `numberOfSlideItemsInDom`. `slides` overrides the mounted-slide
     * pool size; `thumbs` turns on thumbnail-strip windowing (only the
     * visible thumbs plus an overscan render, with spacers preserving the
     * strip geometry) — a number is the overscan thumb count per side,
     * 'auto' derives one extra viewport per side. The window advances at
     * commit points (release, slide change, resize), never per
     * pointermove — interaction stays zero-reactivity.
     */
    virtualization?: VirtualizationSettings;

    /**
     * Announce slide changes to assistive technology through a dedicated
     * polite live region (`strings.slideAnnouncement` + the slide caption).
     * While enabled, the counter and caption bar are not separate live
     * regions — the announcer is the single source of slide-change
     * announcements. Set to `false` to restore the 2.x behavior (live
     * counter and caption, no announcer).
     */
    ariaAnnouncements: boolean;

    /** Localizable UI strings. */
    strings: GalleryCoreStrings;

    /** Detect mobile devices; defaults to a UA sniff in the framework layer. */
    isMobile?: () => boolean;

    /**
     * Settings overrides applied when a mobile device is detected. By
     * default the arrows, the close button, the download button and the
     * gesture buttons are off and the thumbnails are smaller (60 × 48 px
     * instead of 100 × 80). Plugin settings may be given here too, the
     * thumbnail size among them. The object replaces the default, it
     * does not merge with it.
     */
    mobileSettings: MobileSettings;
}

/**
 * The overrides for mobile devices: any core setting, and any plugin
 * setting (the resolved settings carry every plugin's keys).
 */
export type MobileSettings = Partial<
    Omit<CoreSettings, 'mobileSettings' | 'isMobile'>
> & { [pluginSetting: string]: unknown };

/** User-facing shape: everything optional, strings mergeable per-key. */
export type UserSettings = Partial<Omit<CoreSettings, 'strings'>> & {
    strings?: Partial<GalleryCoreStrings>;
};

export const coreSettingsDefaults: CoreSettings = {
    mode: 'lg-slide',
    easing: 'ease',
    speed: 400,
    licenseKey: '0000-0000-000-0000',
    height: '100%',
    width: '100%',
    startClass: 'lg-start-zoom',
    zoomFromOrigin: true,
    startAnimationDuration: 400,
    backdropDuration: 300,
    hideBarsDelay: 0,
    showBarsAfter: 10000,
    slideDelay: 0,
    allowMediaOverlap: false,
    videoMaxSize: '1280-720',
    loadYouTubePoster: true,
    defaultCaptionHeight: 0,
    ariaLabelledby: '',
    ariaDescribedby: '',
    hideScrollbar: false,
    resetScrollPosition: true,
    closable: true,
    swipeToClose: true,
    closeOnTap: true,
    showCloseIcon: true,
    showMaximizeIcon: false,
    toolbarOverflow: true,
    showGestureButtons: true,
    loop: true,
    escKey: true,
    keyPress: true,
    trapFocus: true,
    controls: true,
    slideEndAnimation: true,
    hideControlOnEnd: false,
    mousewheel: false,
    direction: 'ltr',
    motion: 'auto',
    captionPosition: 'bar',
    preload: 2,
    numberOfSlideItemsInDom: 10,
    iframeWidth: '100%',
    iframeHeight: '100%',
    iframeMaxWidth: '100%',
    iframeMaxHeight: '100%',
    download: true,
    counter: true,
    swipeThreshold: 50,
    flickVelocity: 0.5,
    pinchToClose: true,
    enableSwipe: true,
    enableDrag: true,
    isMobile: undefined,
    ariaAnnouncements: true,
    mobileSettings: {
        controls: false,
        showCloseIcon: false,
        download: false,
        showGestureButtons: false,
        // The thumbnail plugin's size on a phone: more thumbnails in the
        // strip, less of the stage taken.
        thumbWidth: 60,
        thumbHeight: '48px',
    },
    strings: {
        closeGallery: 'Close gallery',
        toggleMaximize: 'Toggle maximize',
        previousSlide: 'Previous slide',
        nextSlide: 'Next slide',
        download: 'Download',
        playVideo: 'Play video',
        mediaLoadingFailed: 'Oops... Failed to load content...',
        galleryLabel: 'Gallery',
        slideAnnouncement: 'Image {index} of {total}',
        moreOptions: 'More options',
        share: 'Share',
        toggleThumbnails: 'Toggle thumbnails',
        toggleAutoplay: 'Toggle Autoplay',
        toggleFullscreen: 'Toggle Fullscreen',
        zoomIn: 'Zoom in',
        zoomOut: 'Zoom out',
        viewActualSize: 'View actual size',
        rotateLeft: 'Rotate left',
        rotateRight: 'Rotate right',
        flipHorizontal: 'Flip horizontal',
        flipVertical: 'Flip vertical',
        toggleComments: 'Toggle Comments',
    },
};

export interface ResolveSettingsOptions {
    /**
     * Whether the current device is mobile — decided by the framework layer
     * (headless cannot touch `navigator`). Applies `mobileSettings`.
     */
    isMobile?: boolean;

    /**
     * Plugin default settings merged below user settings (plugin runtime). Merged
     * left-to-right, never mutating any input.
     */
    pluginDefaults?: ReadonlyArray<Partial<CoreSettings>>;

    /**
     * Whether the viewer asks for reduced motion
     * (`prefers-reduced-motion: reduce`), read by the framework layer.
     * Resolves `motion: 'auto'` and, when the result is `'reduced'`,
     * applies `REDUCED_MOTION_PROFILE`.
     */
    prefersReducedMotion?: boolean;
}

/**
 * The calm profile: what the gallery does under reduced motion. Not a
 * blackout: slides crossfade briefly instead of travelling, the open and
 * close are short fades in place, and the only thing switched off is the
 * slide-end bump. Spread over resolved settings by `applyMotionProfile`.
 */
export const REDUCED_MOTION_PROFILE: Readonly<
    Pick<
        CoreSettings,
        | 'mode'
        | 'speed'
        | 'startAnimationDuration'
        | 'backdropDuration'
        | 'zoomFromOrigin'
        | 'slideEndAnimation'
    >
> = {
    mode: 'lg-fade',
    speed: 150,
    startAnimationDuration: 200,
    backdropDuration: 200,
    zoomFromOrigin: false,
    slideEndAnimation: false,
};

/** `motion` with `'auto'` decided by the viewer's preference. */
export function resolveMotion(
    motion: MotionPreference,
    prefersReducedMotion: boolean,
): ResolvedMotion {
    if (motion === 'auto') {
        return prefersReducedMotion ? 'reduced' : 'full';
    }
    return motion;
}

/**
 * Resolve `motion` and apply the calm profile when it comes out
 * `'reduced'`. Returns a new object; the input is left untouched. Used by
 * `resolveSettings` and by renderers that merge settings themselves.
 */
export function applyMotionProfile<T extends { motion: MotionPreference }>(
    settings: T,
    prefersReducedMotion: boolean,
): T {
    const motion = resolveMotion(settings.motion, prefersReducedMotion);
    if (motion === 'reduced') {
        return { ...settings, ...REDUCED_MOTION_PROFILE, motion } as T;
    }
    return { ...settings, motion };
}

/** Drop `undefined` values so optional framework props never shadow defaults. */
function definedEntries<T extends object>(source: T): Partial<T> {
    const target: Record<string, unknown> = {};
    (Object.keys(source) as Array<keyof T>).forEach((key) => {
        if (source[key] !== undefined) {
            target[key as string] = source[key];
        }
    });
    return target as Partial<T>;
}

/**
 * Merge defaults + plugin defaults + user settings + mobile overrides into a
 * resolved settings object. Non-mutating by construction: every input object
 * is left untouched (2.x mutated `settings` in place; 3.x never does).
 */
export function resolveSettings(
    user: UserSettings = {},
    options: ResolveSettingsOptions = {},
): CoreSettings {
    let merged: CoreSettings = {
        ...coreSettingsDefaults,
        ...(options.pluginDefaults ?? []).reduce<Partial<CoreSettings>>(
            (acc, defaults) => ({ ...acc, ...definedEntries(defaults) }),
            {},
        ),
        ...definedEntries(user),
        strings: {
            ...coreSettingsDefaults.strings,
            ...definedEntries(user.strings ?? {}),
        },
    };

    if (options.isMobile) {
        const mobile = definedEntries(merged.mobileSettings);
        merged = {
            ...merged,
            ...mobile,
            strings: { ...merged.strings, ...(mobile.strings ?? {}) },
        };
    }

    // 2.x normalization rules (normalizeSettings).
    if (merged.slideEndAnimation) {
        merged.hideControlOnEnd = false;
    }
    if (!merged.closable) {
        merged.swipeToClose = false;
    }
    merged.mode = resolveGalleryMode(merged.mode);

    return applyMotionProfile(merged, options.prefersReducedMotion ?? false);
}
