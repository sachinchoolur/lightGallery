import {
    ChangeDetectionStrategy,
    Component,
    computed,
    input,
    output,
} from '@angular/core';
import type { ImageSize } from '@lightgallery/headless';

import type { LgGalleryItem } from './types';

/** A loading slide's placeholder: the thumbnail and the photo's box. */
export interface SlidePlaceholder {
    src: string;
    box: ImageSize;
}

/**
 * Default image renderer: `<picture class="lg-img-wrap">` with optional
 * `<source>` entries and the `lg-object lg-image` img — the same DOM the
 * vanilla core produces, so `lightgallery/css` styles it unchanged.
 */
@Component({
    selector: 'lg-image-slide',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <picture class="lg-img-wrap">
            @if (placeholder(); as ph) {
            <!-- Sharpen on load: the thumbnail, blurred and cover-cropped
                     into the photo's box, under the photo while it loads.
                     Sized like the dummy image. -->
            <span
                class="lg-placeholder-box"
                aria-hidden="true"
                [attr.data-index]="index()"
                [style]="placeholderStyle()"
            >
                <img
                    class="lg-placeholder"
                    [attr.src]="ph.src"
                    alt=""
                    draggable="false"
                />
            </span>
            } @if (!deferSrc()) { @for (source of item().sources ?? []; track
            $index) {
            <source
                [attr.media]="source.media ?? null"
                [attr.srcset]="source.srcset"
                [attr.sizes]="source.sizes ?? null"
                [attr.type]="source.type ?? null"
            />
            }
            <img
                class="lg-object lg-image"
                [attr.data-index]="index()"
                [attr.src]="item().src ?? null"
                [attr.srcset]="item().srcset ?? null"
                [attr.sizes]="item().sizes ?? null"
                [alt]="item().alt ?? ''"
                draggable="false"
                (load)="mediaLoad.emit($event)"
                (error)="mediaError.emit()"
                (dragstart)="$event.preventDefault()"
            />
            } @if (dummySrc(); as dummy) {
            <!-- v2 sizes the dummy to the fitted image box, capped at the
                     natural size; filling the wrap would stretch a small
                     image to stage size mid-flight. -->
            <img
                class="lg-dummy-img"
                [attr.src]="dummy"
                alt=""
                aria-hidden="true"
                draggable="false"
                [style]="dummyStyle()"
            />
            }
        </picture>
    `,
})
export class LgImageSlideComponent {
    readonly item = input.required<LgGalleryItem>();
    readonly index = input.required<number>();
    /** First-slide dummy (2.x): the thumb that flies while `src` loads. */
    readonly dummySrc = input<string | null>(null);
    /** Box the dummy flies at: the fitted image size, capped at natural. */
    readonly dummySize = input<ImageSize | null>(null);
    /** Where the dummy's box sits, px from the centre of the fitted box. */
    readonly dummyOffset = input<{ x: number; y: number } | null>(null);
    /** Hold back the real img while the origin flight runs (2.x). */
    readonly deferSrc = input(false);
    /** Sharpen on load: the thumbnail under the photo while it loads. */
    readonly placeholder = input<SlidePlaceholder | null>(null);

    /** The photo's fitted box, centred by its own half size. */
    protected readonly placeholderStyle = computed(() => {
        const box = this.placeholder()?.box;
        return box
            ? {
                  width: `${box.width}px`,
                  height: `${box.height}px`,
                  'margin-left': `-${box.width / 2}px`,
                  'margin-top': `-${box.height / 2}px`,
              }
            : null;
    });

    /**
     * v2 sizes the dummy to the fitted image box, which is capped at the
     * natural size. Filling the whole wrap instead stretches the thumb of
     * an image smaller than the stage up to stage size, then snaps it
     * down when the real image replaces it.
     */
    protected readonly dummyStyle = computed(() => {
        const size = this.dummySize();
        const offset = this.dummyOffset();
        const transform = offset
            ? `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`
            : 'translate(-50%, -50%)';
        return size
            ? {
                  width: `${size.width}px`,
                  height: `${size.height}px`,
                  transform,
              }
            : {
                  width: '100%',
                  height: '100%',
                  'object-fit': 'contain',
                  transform,
              };
    });
    /** Native image dragging would swallow the swipe gesture. */
    readonly mediaLoad = output<Event>();
    readonly mediaError = output<void>();
}
