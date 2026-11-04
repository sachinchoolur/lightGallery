import { Injectable, signal, type Injector, type Signal } from '@angular/core';
import {
    IndicatorTravel,
    createEmitter,
    type CoreSettings,
    type GalleryAction,
    type FlightBoxState,
    type FlightTrack,
    type ImageSize,
    type PointerRecord,
    type SlideDirection,
    type TypedEmitter,
    type OriginPose,
} from '@lightgallery/headless';

import type { LgFeature, LgPluginContext } from './features';

import type {
    LgCaptionDirective,
    LgCounterDirective,
    LgNextButtonDirective,
    LgPrevButtonDirective,
} from './slots';
import type { LgEventMap, LgGalleryHandle, LgGalleryItem } from './types';

/** One `[lgGalleryItem]` trigger registration (uncontrolled mode). */
export interface LgItemRegistration {
    /** Reads the trigger's current item data (a signal-backed input). */
    readonly item: () => LgGalleryItem;
    readonly element: HTMLElement;
}

/** Actions consumed by inner components and trigger directives. */
export interface LgGalleryActions extends LgGalleryHandle {
    /**
     * Internal: navigate with an explicit direction (gesture releases at the
     * loop edges need it); same gating as `goToSlide`.
     */
    navigate(index: number, direction?: SlideDirection): void;
    /**
     * Navigate the way a press does: on the position engine when the mode
     * can fly, else through `navigate`. Features that move the gallery on
     * their own (autoplay) use it.
     */
    fly(index: number, direction: SlideDirection): void;
    /** Raw reducer dispatch (feature runtime; React `GalleryActions` parity). */
    dispatch(action: GalleryAction): void;
}

/**
 * The gesture seam plugins consume, mirroring the React
 * `GestureSeam` field-for-field: the zoom feature claims the lock
 * while pinching/zoom-dragging — core swipe stands down — and reads the
 * live pointer records for its multi-pointer math. Mutable by design: it
 * changes per pointer event and must never trigger change detection.
 */
export interface LgGestureSeam {
    /** Current lock owner; `null` means core swipe/drag may act. */
    lockOwner: 'pinch' | 'zoomSwipe' | null;
    claim(owner: 'pinch' | 'zoomSwipe' | null): void;
    /** Live pointers inside the gallery (multi-pointer bookkeeping). */
    pointers: PointerRecord[];
    /** The end bump, installed by the gesture directive while it lives. */
    bumpEdge?: (side: 'next' | 'prev') => void;
    /**
     * A swipe-to-close release, left here for the close that follows:
     * the dragged pose and the release velocity.
     */
    closeFling?: CloseFling;
    /**
     * Fly the closing slide home on springs from `closeFling`, aimed at
     * the thumbnail's pose (or along the throw when `null`); `onDone`
     * fires when the springs rest. Installed by the gesture directive.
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
     * the gesture directive.
     */
    flyOpen?: (tracks: FlightTrack[], onDone: () => void) => () => number;
    /**
     * The open photo's refit (see `getRefitPose`): `recordRest` at a
     * commit point (open landed, slide settled, photo loaded) marks where
     * the photo rests; `refit` after a relayout (a resize, the fullscreen
     * toggle, the inline maximize) springs it from there to its new fit
     * on `glide`, or only records when `instant`; `endRefit` stops a
     * running refit (a slide change, the close). Installed by the
     * gesture directive.
     */
    recordRest?: () => void;
    refit?: (instant: boolean) => void;
    endRefit?: () => void;
    /** A navigation is in flight on the position engine. */
    flying?: boolean;
    /**
     * Fly the slides to `target` in `direction` on the position engine:
     * the index commits at the midpoint, the classes land at rest.
     * Installed by the gesture directive.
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

/** Timeline hooks the gesture directive drives on the gallery. */
export interface LgGestureHooks {
    /** Assign prev/next position classes around the current slide (1 render). */
    prepareDrag(): void;
    /** Position `target` on the side it flies in from (1 render). */
    prepareFlight(target: number, direction: SlideDirection): void;
    /**
     * Commit a release (or a flight's midpoint) to a slide change: the
     * classes flip under the inline transforms. `flight` marks a
     * navigation the gallery performs itself: fromTouch false, and the
     * transition ends when the gesture layer settles it.
     */
    commitTouchNavigation(
        target: number,
        direction: SlideDirection,
        flight?: boolean,
    ): void;
    /** The navigation spring settled (or died) — restore the slide mode. */
    settleTouchNavigation(): void;
    /**
     * The caption bar shows `index` (null: the current slide). A drag
     * swaps it at the midpoint of its travel, like the index.
     */
    scrubCaption(index: number | null): void;
    /**
     * One point of the navigation for everything that says "where am
     * I": the counter, the thumbnail ring, the pager. Called once per
     * frame of a drag or a flight, and once at rest; styles only, no
     * change detection.
     */
    onTravel(travel: IndicatorTravel): void;
}

/** Template slots discovered by the gallery via content queries. */
export interface LgGallerySlots {
    caption: Signal<LgCaptionDirective | undefined>;
    counter: Signal<LgCounterDirective | undefined>;
    prevButton: Signal<LgPrevButtonDirective | undefined>;
    nextButton: Signal<LgNextButtonDirective | undefined>;
}

/**
 * Per-gallery-instance plumbing shared between `<lg-gallery>` and its inner
 * components/directives — the Angular analog of the React track's split
 * contexts. Provided alongside `LightGalleryStore` on the
 * gallery component; the component assigns the late-bound fields once in its
 * constructor (single writer).
 */
@Injectable()
export class LgGalleryRuntime {
    /**
     * The plugin/core event bus — the shared headless emitter.
     * Outputs fan out from the same events via `emit`.
     */
    readonly events: TypedEmitter<LgEventMap> = createEmitter<LgEventMap>();

    /** Resolved settings (headless merge order). Assigned by the gallery. */
    settings!: Signal<CoreSettings>;

    /** The gallery data: `slides` input or trigger registrations, in order. */
    items!: Signal<readonly LgGalleryItem[]>;

    slots!: LgGallerySlots;

    /** Emits the matching output AND the bus event. */
    emit!: <K extends keyof LgEventMap>(name: K, detail: LgEventMap[K]) => void;

    actions!: LgGalleryActions;

    /** Assigned by the gallery; consumed by the gesture directive. */
    gestureHooks!: LgGestureHooks;

    /** Registered features, deduped, in `[features]` order. */
    features!: Signal<readonly LgFeature[]>;

    /**
     * Per-gallery feature injector: `LG_FEATURE` multi-providers + every
     * feature's own `providers`, parented on the gallery's node injector.
     * Slot components and slide renderers are created with it.
     */
    readonly featureInjector = signal<Injector | null>(null);

    /** The `LG_PLUGIN_CONTEXT` value; assigned by the gallery constructor. */
    pluginContext!: LgPluginContext;

    /**
     * The box a loading slide's placeholder fills: the item's size fitted
     * into the stage between the bars (the dummy image's box); null
     * without a usable size. Assigned by the gallery, which measures; a
     * slide that mounts with the outer passes it in, since the gallery's
     * view query is not resolved yet.
     */
    getPlaceholderBox!: (
        index: number,
        outer?: HTMLElement | null,
    ) => ImageSize | null;

    readonly gestureSeam: LgGestureSeam = (() => {
        const seam: LgGestureSeam = {
            lockOwner: null,
            claim(owner) {
                seam.lockOwner = owner;
            },
            pointers: [],
        };
        return seam;
    })();

    // Uncontrolled trigger registry — registration (mount) order defines
    // slide order, same caveat as the React `<LightGalleryItem>` registry.
    private readonly registrationsSignal = signal<LgItemRegistration[]>([]);
    readonly registrations = this.registrationsSignal.asReadonly();

    /** True while the first-slide dummy is up (`lg-first-slide-loading`). */
    readonly firstSlideLoading = signal(false);

    /** True while the zoom-from-origin flight is RUNNING (entrance →
     *  flight-end); features defer heavy work until it clears. */
    readonly zoomOriginOpen = signal(false);

    /**
     * Src for the first-slide dummy image (2.x `getDummyImageContent`):
     * the item's `thumb`, else the trigger's rendered img — pixels that
     * are already decoded and can fly without waiting on the network.
     */
    getDummySrc(index: number): string | null {
        const thumb = this.items()[index]?.thumb;
        if (thumb) {
            return thumb;
        }
        const element = this.registrationsSignal()[index]?.element;
        const img = element?.querySelector('img');
        return img?.currentSrc || img?.src || null;
    }

    registerItem(registration: LgItemRegistration): () => void {
        this.registrationsSignal.update((prev) => [...prev, registration]);
        return () => {
            this.registrationsSignal.update((prev) =>
                prev.filter((entry) => entry !== registration),
            );
        };
    }

    getItemIndex(registration: LgItemRegistration): number {
        return this.registrationsSignal().indexOf(registration);
    }
}
