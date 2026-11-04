import {
    InjectionToken,
    type Provider,
    type Signal,
    type TemplateRef,
    type Type,
} from '@angular/core';
import type {
    IndicatorTravel,
    CoreSettings,
    FractionRect,
    GalleryAction,
    GalleryState,
    ImageSize,
    RectLike,
    TypedEmitter,
    OriginPose,
    RotateGesture,
} from '@lightgallery/headless';

import type { LgIconDirective } from './icons';
import type { LgGalleryActions, LgGestureSeam } from './runtime';
import type { OriginAnimation } from './slide.component';
import type { LgEventMap, LgGalleryItem } from './types';

/**
 * The feature-provider plugin contract. Features are VALUES on
 * the `[features]` input — never module/root providers — so two galleries on
 * a page can differ; the runtime registers them behind the `LG_FEATURE`
 * multi-token inside a per-gallery feature injector.
 */

/** Flat settings bag: core settings + every feature's merged settings. */
export type ResolvedFeatureSettings = CoreSettings & Record<string, unknown>;

export interface LgMediaPosition {
    top: number;
    bottom: number;
}

/** What a feature sees when a zoom-from-origin flight is measured. */
export interface OriginFlightInput {
    index: number;
    /**
     * The element the flight was measured from (the trigger's img, else
     * the trigger itself); null when an explicit `originRect` was given.
     */
    trigger: HTMLElement | null;
    triggerRect: RectLike;
    containerRect: RectLike;
    /** Media container offsets (toolbar; caption + thumb strip), px. */
    top: number;
    bottom: number;
    /** The fitted image box the flight lands on. */
    imageSize: ImageSize;
}

/** A feature's flight for a trigger, in place of the built-in one. */
export interface OriginFlightOverride {
    /** The slide's transform on the trigger. */
    transform: string;
    /**
     * The numbers behind `transform`: with them the flight runs on the
     * gallery's springs; without them it runs as a CSS transition.
     */
    pose?: OriginPose;
    /** Transforms for a `slidesWrapper`'s outer and inner boxes. */
    boxes?: { outer: string; inner: string };
    /**
     * The numbers behind `boxes`: each box's shift at the crop, px, which
     * a spring flight animates with the slide.
     */
    boxShifts?: {
        outer: { x: number; y: number };
        inner: { x: number; y: number };
    };
    /** The part of the image the flight's dummy covers (default: whole). */
    region?: FractionRect;
    /** Source of the flight's dummy when the gallery has none. */
    dummySrc?: string;
}

/** Returning null or undefined keeps the built-in flight. */
export type OriginFlightResolver = (
    input: OriginFlightInput,
) => OriginFlightOverride | null | undefined;

export interface LgFeatureLayout {
    /** Declaratively toggle a class on the `.lg-outer` element. */
    setOuterClass(className: string, active: boolean): void;
    /** Toggle the footer area (`lg-components-open`) — thumbnail toggle. */
    toggleComponents(): void;
    /**
     * mediumZoom's core-method override: replace the media
     * container position measurement. Pass `null` to restore the default.
     */
    overrideMediaPosition(fn: (() => LgMediaPosition) | null): void;
    /**
     * originCrop's core-method override: resolve the zoom-from-origin
     * flight for a trigger. Pass `null` to restore the built-in flight.
     */
    overrideOriginFlight(fn: OriginFlightResolver | null): void;
}

export interface LgFeatureRefs {
    getOuter(): HTMLElement | null;
    getInner(): HTMLElement | null;
    getCurrentSlide(): HTMLElement | null;
}

/**
 * What feature components/services inject via {@link LG_PLUGIN_CONTEXT} —
 * the React `PluginContext` mirrored field-for-field onto signals, plus
 * `emit` (Angular deviation, documented: outputs live on the component, so
 * features that must fire public outputs — video's `hasVideo`,
 * `slideItemLoad` — go through the same fan-out the core uses).
 */
export interface LgPluginContext {
    state: Signal<GalleryState>;
    settings: Signal<ResolvedFeatureSettings>;
    items: Signal<readonly LgGalleryItem[]>;
    actions: LgGalleryActions & {
        dispatch(action: GalleryAction): void;
    };
    events: TypedEmitter<LgEventMap>;
    gestureLock: LgGestureSeam;
    /**
     * The two-finger twist the rotate feature offers the zoom feature's
     * pinch (`pinchToRotate`): the current slide's wrapper sets it while
     * it shows, the pinch reads it when the second finger lands.
     * Features never import each other.
     */
    rotateGesture: { current: RotateGesture | null };
    layout: LgFeatureLayout;
    refs: LgFeatureRefs;
    emit<K extends keyof LgEventMap>(name: K, detail: LgEventMap[K]): void;
    /** True while the zoom-from-origin flight is RUNNING (entrance →
     *  flight-end); features defer heavy work until it clears. */
    zoomOriginOpen: Signal<boolean>;
    /**
     * Src for the first-slide dummy image (2.x `getDummyImageContent`):
     * the item's `thumb`, else the trigger's rendered img.
     */
    getDummySrc(index: number): string | null;
    /** The gallery's `<ng-template lgIcon>` slot, for feature buttons. */
    icons?: Signal<LgIconDirective | undefined>;
    /**
     * Watch the navigation's travel frame by frame: a drag, a flight and
     * the rest after them (the thumbnail ring and the pager read it).
     * Returns the function that stops watching. Listeners write styles
     * only; no change detection runs.
     */
    subscribePosition(listener: (travel: IndicatorTravel) => void): () => void;
    /** Whether a drag or a flight is moving the slides right now. */
    travelInProgress(): boolean;
}

export const LG_PLUGIN_CONTEXT = new InjectionToken<LgPluginContext>(
    'LG_PLUGIN_CONTEXT',
);

/**
 * Inputs every `slots.slideWrapper` component receives (zoom, rotate). The
 * wrapped content arrives as a `content` template to render wherever the
 * wrapper decides — the Angular expression of React's
 * `<Wrapper>{children}</Wrapper>` (documented deviation: a `TemplateRef`
 * input instead of `<ng-content>`, so wrappers can render children bare
 * when disabled without conditional-projection pitfalls).
 */
export interface LgSlideWrapperInputs {
    item: LgGalleryItem;
    index: number;
    isCurrent: boolean;
    content: TemplateRef<unknown>;
}

/**
 * Inputs a `slots.slidesWrapper` component receives: it wraps the whole
 * slide list (`.lg-inner`, the `content` template) and follows the
 * zoom-from-origin flight of the opening or closing slide (origin crop's
 * stage boxes).
 */
export interface LgSlidesWrapperInputs {
    originAnim: OriginAnimation | null;
    content: TemplateRef<unknown>;
}

/** Slide-content replacement (video): first matching feature wins. */
export interface LgSlideRenderer {
    /** Rendered with `{ item, index }` inputs instead of the built-ins. */
    component: Type<unknown>;
    /** Whether this renderer owns the given item (video items only, etc.). */
    canRender(item: LgGalleryItem): boolean;
}

export interface LgFeatureSlots {
    /** Buttons appended to `.lg-toolbar`. */
    toolbar?: Type<unknown>;
    /** Footer area (`.lg-components`): thumbnails, pager. */
    components?: Type<unknown>;
    /** Overlay panels inside `.lg-outer`: the comment box. */
    outer?: Type<unknown>;
    /** Wraps slide content (zoom/rotate); see {@link LgSlideWrapperInputs}. */
    slideWrapper?: Type<unknown>;
    /**
     * Wraps the slide list (`.lg-inner`): origin crop's stage boxes; see
     * {@link LgSlidesWrapperInputs}.
     */
    slidesWrapper?: Type<unknown>;
}

export interface LgFeature<TSettings extends object = object> {
    /** Settings prop name; also the duplicate-guard key. */
    name: string;
    /** Feature defaults, merged NON-mutating below user settings. */
    defaults?: TSettings;
    /** Opinionated core-settings overrides applied at merge (mediumZoom). */
    presets?: Partial<CoreSettings>;
    /** User options carried by the `withX({...})` factory call. */
    options?: Partial<TSettings>;
    /**
     * Per-gallery DI (services, effects). Instantiated inside the gallery's
     * feature injector; services that must run eagerly (hash's open-from-URL
     * effect) register under {@link LG_FEATURE_INIT}.
     */
    providers?: Provider[];
    slots?: LgFeatureSlots;
    slideRenderer?: LgSlideRenderer;
    /**
     * Transform the item list (vimeoThumbnail); may be async. The
     * signal aborts when the inputs change or the gallery is destroyed.
     */
    transformItems?: (
        items: LgGalleryItem[],
        signal?: AbortSignal,
        settings?: ResolvedFeatureSettings,
    ) => LgGalleryItem[] | Promise<LgGalleryItem[]>;
}

/** Multi-token carrying each registered feature in the feature injector. */
export const LG_FEATURE = new InjectionToken<LgFeature>('LG_FEATURE');

/**
 * Eager-init multi-token: anything provided here is instantiated as soon as
 * the gallery builds its feature injector (while the gallery may still be
 * closed) — the home for feature effects that must run outside the overlay
 * (the hash feature's open-from-URL effect).
 *
 * ```ts
 * providers: [
 *     MyFeatureService,
 *     { provide: LG_FEATURE_INIT, useExisting: MyFeatureService, multi: true },
 * ]
 * ```
 */
export const LG_FEATURE_INIT = new InjectionToken<readonly unknown[]>(
    'LG_FEATURE_INIT',
);

/** De-duplicate features by name (first wins), warning on duplicates. */
export function dedupeFeatures(features: readonly LgFeature[]): LgFeature[] {
    const seen = new Set<string>();
    const result: LgFeature[] = [];
    for (const feature of features) {
        if (seen.has(feature.name)) {
            console.warn(
                `lightGallery: duplicate feature "${feature.name}" ignored. See https://www.lightgalleryjs.com/docs/angular/`,
            );
            continue;
        }
        seen.add(feature.name);
        result.push(feature);
    }
    return result;
}

/**
 * RTL sugar: presets `direction: 'rtl'` so the whole feature
 * list reads naturally — `[withRtl(), withThumbnail()]`. An explicit
 * `[direction]` input still wins (presets merge below user settings).
 * Load the opt-in `lightgallery/css/lg-rtl.css` stylesheet alongside.
 */
export function withRtl(): LgFeature {
    return {
        name: 'rtl',
        presets: { direction: 'rtl' },
    };
}
