import { createContext, useContext, type Context, type Dispatch } from 'react';
import type {
    CoreSettings,
    GalleryAction,
    GalleryState,
    PointerRecord,
    RectLike,
    SlideDirection,
    OriginPose,
    IndicatorTravel,
    ImageSize,
    FlightBoxState,
    FlightTrack,
    RotateGesture,
} from '@lightgallery/headless';
import type { MutableRefObject } from 'react';

import type { LgEventEmitter } from './events';
import type { CounterRollDriver } from './indicatorRunners';
import type {
    LgPlugin,
    MediaPosition,
    PluginLayout,
    PluginRefs,
    OriginFlightResolver,
} from './plugins/types';
import type { GalleryItem, LightGalleryCallbacks, RenderSlots } from './types';

/**
 * Context split: `StateContext` changes per slide/drag
 * commit; `ActionsContext`, `SettingsContext` and `SlotContext` are stable
 * (or change only with props) so toolbar/thumbnail consumers can subscribe
 * narrowly.
 */

export interface NavigateOptions {
    /**
     * The commit of a flight the gallery is already performing: the
     * busy lock (`transitioning`) is its own and does not refuse it.
     */
    inFlight?: boolean;
}

export interface GalleryActions {
    openGallery: (index?: number) => void;
    closeGallery: () => void;
    goToSlide: (index: number) => void;
    nextSlide: () => void;
    prevSlide: () => void;
    refresh: () => void;
    /**
     * Internal: navigate with an explicit direction (gesture releases at the
     * loop edges need it); honors controlled-index mode like `goToSlide`.
     */
    navigate: (
        index: number,
        direction?: SlideDirection,
        options?: NavigateOptions,
    ) => void;
    /**
     * Navigate the way a press does: on the position engine when the mode
     * can fly, else through `navigate`. Plugins that move the gallery on
     * their own (autoplay) use it.
     */
    fly: (index: number, direction: SlideDirection) => void;
    dispatch: Dispatch<GalleryAction>;
}

export type EmitFn = <K extends keyof LightGalleryCallbacks>(
    name: K,
    ...args: Parameters<NonNullable<LightGalleryCallbacks[K]>>
) => void;

/** One `<LightGalleryItem>` registration (uncontrolled mode). */
export interface ItemRegistration {
    item: GalleryItem;
    element: HTMLElement | null;
}

/**
 * The gesture seam plugins consume: the zoom plugin
 * claims the lock while pinching/zoom-dragging — core swipe stands down —
 * and reads the live pointer records for its multi-pointer math. Mutable by
 * design: it changes per pointer event and must never trigger renders.
 */
export interface GestureSeam {
    /** Current lock owner; `null` means core swipe/drag may act. */
    lockOwner: 'pinch' | 'zoomSwipe' | null;
    claim(owner: 'pinch' | 'zoomSwipe' | null): void;
    /** Live pointers inside the gallery (multi-pointer bookkeeping). */
    pointers: PointerRecord[];
    /** The end bump, installed by the gesture hook while it is mounted. */
    bumpEdge?: (side: 'next' | 'prev') => void;
    /**
     * A swipe-to-close release, left here for the close that follows:
     * the dragged pose and the release velocity.
     */
    closeFling?: CloseFling;
    /**
     * Fly the closing slide home on springs from `closeFling`, aimed at
     * the thumbnail's pose (or along the throw when `null`); `onDone`
     * fires when the springs rest. Installed by the gesture hook.
     */
    flyClose?: (
        fling: CloseFling,
        target: OriginPose | null,
        onDone: () => void,
        boxes?: FlightBoxState[],
    ) => void;
    /**
     * Fly the opening slide in on springs from the thumbnail's pose
     * (`tracks`, see `getOpenFlightTracks`); the backdrop and the shadow
     * read the flight's progress; `onDone` fires at rest. Returns a
     * cancel that reports how far the flight had run, ms, so a close
     * that interrupts it carries the pose and velocity on. Installed by
     * the gesture hook.
     */
    flyOpen?: (tracks: FlightTrack[], onDone: () => void) => () => number;
    /**
     * The open photo's refit (see `getRefitPose`): `recordRest` at a
     * commit point (open landed, slide settled, photo loaded) marks where
     * the photo rests; `refit` after a relayout (a resize, the fullscreen
     * toggle, the inline maximize) springs it from there to its new fit
     * on `glide`, or only records when `instant`; `endRefit` stops a
     * running refit (a slide change, the close). Installed by the
     * gesture hook.
     */
    recordRest?: () => void;
    refit?: (instant: boolean) => void;
    endRefit?: () => void;
    /** A navigation is in flight on the position engine. */
    flying?: boolean;
    /**
     * Fly the slides to `target` in `direction` on the position engine:
     * the index commits at the midpoint, the classes land at rest.
     * Installed by the gesture hook.
     */
    flyToSlide?: (target: number, direction: SlideDirection) => void;
    /** A press during a flight: back to the slide it left, or on to its target. */
    retargetFlight?: (target: number) => void;
}

/** The pose and velocity a swipe-to-close release hands to the close. */
export interface CloseFling {
    pose: { x: number; y: number; scale: number };
    velocity: { x: number; y: number };
}

/** Internal plumbing shared between the root and the outlet/slides. */
export interface GalleryInternal {
    items: GalleryItem[];
    emit: EmitFn;
    registerItem: (registration: ItemRegistration) => () => void;
    getItemIndex: (registration: ItemRegistration) => number;
    /** Zoom-from-origin rect for a slide: `originRect` prop or trigger rect. */
    getOriginRect: (index: number) => RectLike | null;
    /**
     * The element `getOriginRect` measured (the trigger's img, else the
     * trigger); null for an explicit `originRect`.
     */
    getOriginTrigger: (index: number) => HTMLElement | null;
    /**
     * Src for the first-slide dummy image (2.x `getDummyImageContent`):
     * the item's `thumb`, else the trigger's rendered img — pixels that
     * are already decoded and can fly without waiting on the network.
     */
    getDummySrc: (index: number) => string | null;
    /**
     * The box a loading slide's placeholder fills: the item's size fitted
     * into the stage between the bars (the dummy image's box). The outlet,
     * which measures the stage, registers it; null without a usable size.
     */
    placeholderBoxRef: MutableRefObject<
        (index: number, outer?: HTMLElement | null) => ImageSize | null
    >;
    gestureSeam: GestureSeam;
    /** Plugin runtime. */
    plugins: readonly LgPlugin[];
    events: LgEventEmitter;
    layout: PluginLayout;
    refs: PluginRefs;
    /** Outlet reports its outer/inner elements for `refs`. */
    registerElements: (elements: {
        outer?: HTMLElement | null;
        inner?: HTMLElement | null;
    }) => void;
    /** Space-joined classes plugins toggled onto `.lg-outer`. */
    pluginOuterClassNames: string;
    /** The outlet registers its components-open toggle here. */
    componentsToggleRef: MutableRefObject<() => void>;
    /** True while the current open used the zoom-from-origin flight. */
    zoomOriginOpenRef: MutableRefObject<boolean>;
    /** mediumZoom's media-position override (read by the outlet). */
    mediaPositionOverrideRef: MutableRefObject<(() => MediaPosition) | null>;
    /** originCrop's flight override (read by the outlet). */
    originFlightOverrideRef: MutableRefObject<OriginFlightResolver | null>;
    /**
     * The two-finger twist the rotate plugin offers the zoom plugin's
     * pinch (`pinchToRotate`): the current slide's wrapper registers
     * while it shows, the pinch reads it when the second finger lands.
     * Plugins never import each other.
     */
    rotateGesture: MutableRefObject<RotateGesture | null>;
    /**
     * The navigation's travel as the indicators read it, published by
     * the gesture layer frame by frame: a drag, a flight and the rest
     * after them. Listeners write styles only.
     */
    subscribePosition: (listener: PositionListener) => () => void;
    positionListeners: Set<PositionListener>;
    /** The travel in progress; null at rest. */
    travelRef: MutableRefObject<IndicatorTravel | null>;
    /** The counter's rolling column, driven by the outlet. */
    counterRoll: CounterRollDriver;
}

export type PositionListener = (travel: IndicatorTravel) => void;

export const StateContext = createContext<GalleryState | null>(null);
export const ActionsContext = createContext<GalleryActions | null>(null);
export const SettingsContext = createContext<CoreSettings | null>(null);
export const SlotContext = createContext<RenderSlots>({});
export const InternalContext = createContext<GalleryInternal | null>(null);

function useRequiredContext<T>(context: Context<T | null>, name: string): T {
    const value = useContext(context);
    if (value === null) {
        throw new Error(
            `lightGallery: ${name} is only available inside <LightGallery>.`,
        );
    }
    return value;
}

export function useGalleryState(): GalleryState {
    return useRequiredContext(StateContext, 'gallery state');
}

export function useGalleryActions(): GalleryActions {
    return useRequiredContext(ActionsContext, 'gallery actions');
}

export function useGallerySettings(): CoreSettings {
    return useRequiredContext(SettingsContext, 'gallery settings');
}

export function useGallerySlots(): RenderSlots {
    return useContext(SlotContext);
}

export function useGalleryInternal(): GalleryInternal {
    return useRequiredContext(InternalContext, 'gallery internals');
}
