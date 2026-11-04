import {
    shallowRef,
    type ComputedRef,
    type InjectionKey,
    type ShallowRef,
    type Slots,
} from 'vue';
import type {
    CoreSettings,
    ImageSize,
    FlightBoxState,
    FlightTrack,
    PointerRecord,
    RectLike,
    TypedEmitter,
    OriginPose,
    SlideDirection,
} from '@lightgallery/headless';

import type { LgEventMap, LgGalleryItem } from './types';
import type { LgPluginContext, LgVuePlugin } from './plugins/types';

/**
 * The gesture seam plugins consume, mirroring the sibling tracks'
 * field-for-field: the zoom plugin claims the lock while
 * pinching/zoom-dragging — core swipe stands down — and reads the live
 * pointer records for its multi-pointer math. Mutable by design: it
 * changes per pointer event and must never touch reactivity.
 */
export interface LgGestureSeam {
    /** Current lock owner; `null` means core swipe/drag may act. */
    lockOwner: 'pinch' | 'zoomSwipe' | null;
    claim(owner: 'pinch' | 'zoomSwipe' | null): void;
    /** Live pointers inside the gallery (multi-pointer bookkeeping). */
    pointers: PointerRecord[];
    /** The end bump, installed by the gesture composable while mounted. */
    bumpEdge?: (side: 'next' | 'prev') => void;
    /**
     * A swipe-to-close release, left here for the close that follows:
     * the dragged pose and the release velocity.
     */
    closeFling?: CloseFling;
    /**
     * Fly the closing slide home on springs from `closeFling`, aimed at
     * the thumbnail's pose (or along the throw when `null`); `onDone`
     * fires when the springs rest. Installed by the gesture composable.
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
     * the gesture composable.
     */
    flyOpen?: (tracks: FlightTrack[], onDone: () => void) => () => number;
    /**
     * The open photo's refit (see `getRefitPose`): `recordRest` at a
     * commit point (open landed, slide settled, photo loaded) marks where
     * the photo rests; `refit` after a relayout (a resize, the fullscreen
     * toggle, the inline maximize) springs it from there to its new fit
     * on `glide`, or only records when `instant`; `endRefit` stops a
     * running refit (a slide change, the close). Installed by the
     * gesture composable.
     */
    recordRest?: () => void;
    refit?: (instant: boolean) => void;
    endRefit?: () => void;
    /** A navigation is in flight on the position engine. */
    flying?: boolean;
    /**
     * Fly the slides to `target` in `direction` on the position engine:
     * the index commits at the midpoint, the classes land at rest.
     * Installed by the gesture composable.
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

export function createGestureSeam(): LgGestureSeam {
    const seam: LgGestureSeam = {
        lockOwner: null,
        claim(owner) {
            seam.lockOwner = owner;
        },
        pointers: [],
    };
    return seam;
}

/** One `<LgItem>` trigger registration (uncontrolled mode). */
export interface LgItemRegistration {
    /** Reads the trigger's current item data. */
    readonly item: () => LgGalleryItem;
    element: HTMLElement | null;
}

/**
 * Per-gallery-instance plumbing shared between `<LightGallery>` and its
 * inner components — the Vue expression of the sibling
 * tracks' split contexts. Assembled by `<LightGallery>`'s setup and
 * provided under `LG_RUNTIME`.
 */
export interface LgGalleryRuntime {
    readonly items: ComputedRef<readonly LgGalleryItem[]>;
    readonly settings: ComputedRef<CoreSettings>;
    /** The plugin/core event bus (shared headless emitter). */
    readonly events: TypedEmitter<LgEventMap>;
    /** Emits the matching kebab-case component event AND the bus event. */
    emit<K extends keyof LgEventMap>(name: K, detail: LgEventMap[K]): void;
    /** Uncontrolled trigger registry (mount order = slide order). */
    readonly registrations: ShallowRef<readonly LgItemRegistration[]>;
    registerItem(registration: LgItemRegistration): () => void;
    getItemIndex(registration: LgItemRegistration): number;
    /** Zoom-from-origin rect: `originRect` prop or the trigger element. */
    getOriginRect(index: number): RectLike | null;
    /**
     * Src for the first-slide dummy image (2.x `getDummyImageContent`):
     * the item's `thumb`, else the trigger's rendered img — pixels that
     * are already decoded and can fly without waiting on the network.
     */
    getDummySrc(index: number): string | null;
    /**
     * The box a loading slide's placeholder fills: the item's size fitted
     * into the stage between the bars (the dummy image's box); null
     * without a usable size. A slide that mounts with the outer passes
     * it in: the outer's template ref is set after the slide's setup.
     */
    getPlaceholderBox(
        index: number,
        outer?: HTMLElement | null,
    ): ImageSize | null;
    /** True while the first-slide dummy is up (`lg-first-slide-loading`). */
    readonly firstSlideLoading: ShallowRef<boolean>;
    /** True while the zoom-from-origin flight is RUNNING (entrance →
     *  flight-end); plugins defer heavy work until it clears. */
    readonly zoomOriginOpen: ShallowRef<boolean>;
    /** Multi-pointer seam (consumed by the zoom plugin). */
    readonly gestureSeam: LgGestureSeam;
    /** Registered plugins, deduped, in `:plugins` order. */
    readonly plugins: ComputedRef<readonly LgVuePlugin[]>;
    /** The context plugin `setup(ctx)` receives; also injectable. */
    readonly pluginContext: LgPluginContext;
}

export const LG_RUNTIME: InjectionKey<LgGalleryRuntime> = Symbol('lgRuntime');

/**
 * The gallery's own slots, provided so nested components (caption bar,
 * slide-position captions) can render the `#caption` scoped slot without
 * prop-drilling vnode arrays.
 */
export const LG_SLOTS: InjectionKey<Slots> = Symbol('lgSlots');

/** Registration-list helper shared by the runtime implementation. */
export function createRegistrationList(): {
    registrations: ShallowRef<readonly LgItemRegistration[]>;
    register(registration: LgItemRegistration): () => void;
    indexOf(registration: LgItemRegistration): number;
} {
    const registrations = shallowRef<readonly LgItemRegistration[]>([]);
    return {
        registrations,
        register(registration) {
            registrations.value = [...registrations.value, registration];
            return () => {
                registrations.value = registrations.value.filter(
                    (entry) => entry !== registration,
                );
            };
        },
        indexOf(registration) {
            return registrations.value.indexOf(registration);
        },
    };
}
