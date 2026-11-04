import type { GalleryItem } from '@lightgallery/headless';

/**
 * Gallery item with the caption narrowed to a plain string:
 * rich captions use the `*lgCaption` template slot; raw HTML only via the
 * explicitly named `captionHtml` opt-in (Angular-sanitized `[innerHTML]`).
 */
export type LgGalleryItem = GalleryItem<string>;

/** Event payload shapes — identical to the React track's. */
export interface SlideEventDetail {
    index: number;
    prevIndex: number;
    fromTouch: boolean;
    fromThumb: boolean;
}

export interface SlideItemLoadDetail {
    index: number;
    /** For the first slide, the entrance-animation duration + 10ms (2.x parity). */
    delay: number;
    isFirstSlide: boolean;
}

export interface HasVideoDetail {
    index: number;
    src?: string;
    html5Video?: unknown;
    hasPoster: boolean;
}

/**
 * Imperative surface covering vanilla's public methods —
 * implemented by `LgGalleryComponent` and reachable in templates via
 * `#lg="lgGallery"`. Also the payload of `(init)` for parity with 2.x
 * `event.detail.instance`.
 */
export interface LgGalleryHandle {
    openGallery(index?: number): void;
    closeGallery(): void;
    goToSlide(index: number): void;
    nextSlide(): void;
    prevSlide(): void;
    /** API parity with vanilla; updates are input-driven in Angular. */
    refresh(): void;
}

export interface InitDetail {
    instance: LgGalleryHandle;
}

/**
 * All bus events and their payloads (outputs without the `on` prefix,
 * payload details identical to React). Core fires the
 * lifecycle subset; gesture and plugin events fire from their layers.
 */
export interface LgEventMap {
    init: InitDetail;
    beforeOpen: void;
    afterOpen: void;
    slideItemLoad: SlideItemLoadDetail;
    beforeSlide: SlideEventDetail;
    afterSlide: SlideEventDetail;
    beforeNextSlide: { index: number };
    beforePrevSlide: { index: number; fromTouch: boolean };
    afterAppendSlide: { index: number };
    afterAppendSubHtml: { index: number };
    containerResize: { index: number };
    beforeClose: void;
    afterClose: void;
    dragStart: void;
    dragMove: void;
    dragEnd: void;
    posterClick: void;
    hasVideo: HasVideoDetail;
    autoplayStart: { index: number };
    autoplay: { index: number };
    autoplayStop: { index: number };
    /** `gesture` is true when a two-finger twist turned the photo. */
    rotateLeft: { rotate: number; gesture?: boolean };
    rotateRight: { rotate: number; gesture?: boolean };
    flipHorizontal: { flipHorizontal: number };
    flipVertical: { flipVertical: number };
}
