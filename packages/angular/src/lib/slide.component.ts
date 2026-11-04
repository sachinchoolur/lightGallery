import { NgComponentOutlet } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    input,
    signal,
    untracked,
    viewChild,
    type TemplateRef,
    type Type,
} from '@angular/core';
import {
    SPINNER_DELAY_MS,
    awaitDecode,
    getArrival,
    getPreloadIndexes,
    getSlideType,
    type FractionRect,
    type ImageSize,
} from '@lightgallery/headless';

import { LgCaptionContentComponent } from './caption.component';
import { cx } from './cx';
import { LgIframeSlideComponent } from './iframe-slide.component';
import {
    LgImageSlideComponent,
    type SlidePlaceholder,
} from './image-slide.component';
import { LgGalleryRuntime } from './runtime';
import { LgSlideWrappersComponent } from './slide-wrappers.component';
import { LightGalleryStore } from './store';
import type { LgGalleryItem } from './types';

/**
 * Zoom-from-origin animation state for the opening/closing slide, mirroring
 * the React outlet's `OriginAnimation`:
 * `init`  — slide parked on the trigger rect, no transition classes yet
 * `armed` — transition classes + duration applied, still on the rect
 * `run`   — animating to identity (or back to the rect when closing)
 */
export interface OriginAnimation {
    index: number;
    transform: string;
    /**
     * Fitted image box the flight lands on (capped at the natural size).
     * Absent for a centre close, which has no thumbnail to size against.
     */
    imageSize?: ImageSize;
    stage: 'init' | 'armed' | 'run';
    closing?: boolean;
    /**
     * Closing with no thumbnail to return to (hidden or collapsed trigger,
     * no lgSize): shrink about the stage centre and fade instead.
     */
    toCenter?: boolean;
    /**
     * A swipe-to-close release flies the slide on springs (the gesture
     * directive writes its frames inline): the slide renders no transform
     * of its own and no transition.
     */
    fling?: boolean;
    /**
     * The flight runs on springs written by the gesture directive (the
     * open, the button close, a fling): the slide renders no transform of
     * its own and no transition, and carries the shadow the frames write.
     */
    spring?: boolean;
    /**
     * A feature's flight (origin crop): transforms for the stage boxes
     * around the slides, the part of the image the dummy covers, and the
     * dummy's source when the gallery has none.
     */
    boxes?: { outer: string; inner: string };
    region?: FractionRect;
    dummySrc?: string;
}

/**
 * One `.lg-item` (the host element itself carries the class contract).
 * Content mounts lazily (2.x parity): the current slide loads
 * immediately; neighbors within `preload` load once the current slide's
 * media completes; once loaded, a slide keeps its content for as long as it
 * stays in the DOM window. The vanilla CSS shows the loading spinner until
 * `lg-complete` lands.
 */
@Component({
    selector: 'lg-slide',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LgCaptionContentComponent,
        LgIframeSlideComponent,
        LgImageSlideComponent,
        LgSlideWrappersComponent,
        NgComponentOutlet,
    ],
    host: {
        '[class]': 'hostClasses()',
        '[style.transform]': 'originTransform()',
        '[style.transition-duration]': 'originDuration()',
        '[style.transition-property]': 'originTransitionProperty()',
    },
    template: `
        <ng-template #slideContent>
            @if (renderer(); as rendererCmp) {
            <!-- Feature slide renderer wins (video). -->
            <ng-container
                *ngComponentOutlet="
                    rendererCmp;
                    inputs: rendererInputs();
                    injector: runtime.featureInjector() ?? undefined
                "
            />
            } @else if (slideType() === 'image') {
            <lg-image-slide
                [item]="item()!"
                [index]="index()"
                [dummySrc]="dummySrc()"
                [dummySize]="dummySize()"
                [dummyOffset]="dummyOffset()"
                [deferSrc]="deferSrc()"
                [placeholder]="dummySrc() ? null : placeholder()"
                (mediaLoad)="onLoad($event)"
                (mediaError)="onError()"
            />
            } @else if (slideType() === 'iframe') {
            <lg-iframe-slide
                [item]="item()!"
                [index]="index()"
                (mediaLoad)="onLoad()"
            />
            }
            <!-- Video items render nothing without the video feature. -->
        </ng-template>
        @if (renderContent()) {
        <lg-slide-wrappers
            [wrappers]="wrappers()"
            [item]="item()!"
            [index]="index()"
            [isCurrent]="isCurrent()"
            [content]="slideContentTpl()"
        />
        } @if (shadowStyle(); as shadowBox) {
        <!-- The shadow under a flying photo, sized like the photo's box;
             the gesture directive writes its opacity per frame. -->
        <span
            class="lg-flight-shadow"
            aria-hidden="true"
            [style]="shadowBox"
        ></span>
        } @if (error()) {
        <span class="lg-error-msg">{{
            runtime.settings().strings.mediaLoadingFailed
        }}</span>
        } @if (captionInSlide()) {
        <div class="lg-sub-html">
            <lg-caption-content [item]="item()" [index]="index()" />
        </div>
        }
    `,
})
export class LgSlideComponent {
    readonly index = input.required<number>();
    readonly item = input<LgGalleryItem | undefined>(undefined);
    /** Which slide carries `lg-current` right now (transition timeline). */
    readonly isShown = input(false);
    /** `lg-prev-slide` / `lg-next-slide` assignment from the timeline. */
    readonly position = input<'prev' | 'next' | undefined>(undefined);
    /** Slide carrying `lg-slide-progress` (outgoing slide). */
    readonly inProgress = input(false);
    readonly originAnim = input<OriginAnimation | null>(null);

    private readonly store = inject(LightGalleryStore);
    protected readonly runtime = inject(LgGalleryRuntime);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    protected readonly error = signal(false);
    private readonly sticky = signal(false);
    private appended = false;

    private readonly slideContentTplQuery =
        viewChild.required<TemplateRef<unknown>>('slideContent');
    protected readonly slideContentTpl = computed(() =>
        this.slideContentTplQuery(),
    );

    protected readonly isCurrent = computed(
        () => this.store.currentIndex() === this.index(),
    );

    /** First feature slide renderer that owns this item wins. */
    protected readonly renderer = computed<Type<unknown> | null>(() => {
        const item = this.item();
        if (!item) {
            return null;
        }
        for (const feature of this.runtime.features()) {
            if (feature.slideRenderer?.canRender(item)) {
                return feature.slideRenderer.component;
            }
        }
        return null;
    });
    protected readonly rendererInputs = computed<Record<string, unknown>>(
        () => ({ item: this.item(), index: this.index() }),
    );
    /** slideWrapper chain, features order = outermost-first (React parity). */
    protected readonly wrappers = computed(() =>
        this.runtime
            .features()
            .map((feature) => feature.slots?.slideWrapper)
            .filter((cmp): cmp is Type<unknown> => !!cmp),
    );
    private readonly completed = computed(
        () => this.store.loadedSlides().has(this.index()) || this.error(),
    );
    private readonly inPreloadRange = computed(
        () =>
            getPreloadIndexes(
                this.store.currentIndex(),
                this.runtime.settings().preload,
                this.store.slidesCount(),
            ).indexOf(this.index()) !== -1,
    );
    protected readonly shouldLoad = computed(() => {
        // Sticky content survives `isOpen` flipping false at close-START:
        // the close flight animates this slide back to the thumbnail,
        // and an open-gated unmount would fly an EMPTY item (invisible
        // close). Teardown belongs to the item's own unmount once the
        // close settles (the phase-gated @for) — the moment 2.x empties
        // `$inner`.
        if (this.sticky()) {
            return true;
        }
        if (!this.store.isOpen()) {
            return false;
        }
        const currentLoaded = this.store
            .loadedSlides()
            .has(this.store.currentIndex());
        return this.isCurrent() || (currentLoaded && this.inPreloadRange());
    });
    protected readonly renderContent = computed(
        () => this.shouldLoad() && !!this.item() && !this.error(),
    );
    protected readonly slideType = computed(() => {
        const item = this.item();
        return item ? getSlideType(item) : 'image';
    });
    protected readonly captionInSlide = computed(
        () =>
            this.runtime.settings().captionPosition === 'slide' &&
            this.shouldLoad() &&
            !!this.item(),
    );

    // 2.x first-slide dummy (`getDummyImageContent`): while the
    // zoom-from-origin flight runs, the trigger's already-decoded
    // thumbnail flies enlarged in place of the still-loading image; the
    // real image mounts only once the flight lands and the dummy drops
    // shortly after the load settles (`loadContentOnFirstSlideLoad`).
    protected readonly dummySrc = signal<string | null>(null);
    protected readonly dummySize = signal<ImageSize | null>(null);
    protected readonly dummyOffset = signal<{ x: number; y: number } | null>(
        null,
    );
    private dummyDone = false;
    private dummyDropTimer: ReturnType<typeof setTimeout> | null = null;
    private destroyed = false;

    // Sharpen on load (vanilla `getPlaceholderContent` / `startLoadClock`
    // / `arrive`): a loading image slide shows its thumbnail, blurred, in
    // the photo's box; the spinner waits; a photo that took longer than a
    // frame fades in over the placeholder, which leaves after the fade.
    protected readonly placeholder = signal<SlidePlaceholder | null>(null);
    protected readonly loading = signal(false);
    protected readonly arriving = signal(false);
    private appendedAt = 0;
    private placeholderArmed = false;
    private spinnerTimer: ReturnType<typeof setTimeout> | null = null;
    private arriveTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly onStageResize = (): void => {
        const box = this.runtime.getPlaceholderBox(this.index());
        const current = this.placeholder();
        if (box && current) {
            this.placeholder.set({ ...current, box });
        }
    };
    private resizeBound = false;
    private bindStageResize(bind: boolean): void {
        if (bind === this.resizeBound) {
            return;
        }
        this.resizeBound = bind;
        if (bind) {
            window.addEventListener('resize', this.onStageResize);
        } else {
            window.removeEventListener('resize', this.onStageResize);
        }
    }
    /** v2 mounts the real image only once the flight lands. */
    protected readonly deferSrc = computed(() => {
        const anim = this.originAnim();
        return !!this.dummySrc() && !!anim && !anim.closing;
    });

    constructor() {
        // React counterpart: Slide's sticky `shouldLoad` ref — once content
        // mounts it stays for as long as the slide is in the DOM window.
        effect(() => {
            if (this.shouldLoad()) {
                this.sticky.set(true);
            }
        });
        effect(() => {
            const anim = this.originAnim();
            if (
                this.dummyDone ||
                this.dummySrc() ||
                !anim ||
                anim.closing ||
                this.completed() ||
                this.slideType() !== 'image'
            ) {
                return;
            }
            untracked(() => {
                const src =
                    anim.dummySrc ?? this.runtime.getDummySrc(this.index());
                if (!src) {
                    this.dummyDone = true;
                    return;
                }
                this.dummySrc.set(src);
                // The flight's dummy is the thumbnail on screen (2.x): the
                // placeholder underneath would be the same pixels twice.
                this.placeholder.set(null);
                // A feature's flight may cover only a region of the image
                // with its dummy (a pre-cropped thumbnail file): size and
                // offset the dummy to that region of the fitted box.
                const { imageSize, region } = anim;
                if (imageSize && region) {
                    this.dummySize.set({
                        width: imageSize.width * region.width,
                        height: imageSize.height * region.height,
                    });
                    this.dummyOffset.set({
                        x:
                            imageSize.width *
                            (region.x + region.width / 2 - 0.5),
                        y:
                            imageSize.height *
                            (region.y + region.height / 2 - 0.5),
                    });
                } else {
                    this.dummySize.set(imageSize ?? null);
                    this.dummyOffset.set(null);
                }
                this.runtime.firstSlideLoading.set(true);
            });
        });
        effect(() => {
            if (!this.dummySrc() || !this.completed()) {
                return;
            }
            untracked(() => {
                this.dummyDropTimer = setTimeout(() => {
                    this.dummyDone = true;
                    this.dummySrc.set(null);
                    this.runtime.firstSlideLoading.set(false);
                }, 300);
            });
        });
        // Armed with the content. A slide opened with an origin flight
        // flies its dummy instead; without a thumbnail or a size there is
        // nothing to show (a square thumb stretched into a 3:2 box would
        // pop).
        effect(() => {
            if (!this.shouldLoad() || this.placeholderArmed) {
                return;
            }
            this.placeholderArmed = true;
            this.appendedAt = Date.now();
            untracked(() => {
                if (
                    this.originAnim() ||
                    this.completed() ||
                    this.slideType() !== 'image' ||
                    !this.item()
                ) {
                    return;
                }
                const index = this.index();
                const src = this.runtime.getDummySrc(index);
                // A slide created with the outer hands it over: the
                // gallery's view query is not resolved yet.
                const box = src
                    ? this.runtime.getPlaceholderBox(
                          index,
                          this.host.nativeElement.closest<HTMLElement>(
                              '.lg-outer',
                          ),
                      )
                    : null;
                if (src && box) {
                    this.placeholder.set({ src, box });
                }
            });
        });
        // The spinner shows only once a load has taken a while.
        effect(() => {
            const load = this.shouldLoad();
            const isComplete = this.completed();
            untracked(() => {
                this.clearSpinnerTimer();
                if (!load || isComplete) {
                    this.loading.set(false);
                    return;
                }
                this.spinnerTimer = setTimeout(() => {
                    this.spinnerTimer = null;
                    this.loading.set(true);
                }, SPINNER_DELAY_MS);
            });
        });
        // The box follows the stage, like the dummy image.
        effect(() => {
            const has = this.placeholder() !== null;
            untracked(() => this.bindStageResize(has));
        });
        inject(DestroyRef).onDestroy(() => {
            this.destroyed = true;
            this.clearSpinnerTimer();
            if (this.arriveTimer !== null) {
                clearTimeout(this.arriveTimer);
            }
            this.bindStageResize(false);
            if (this.dummyDropTimer !== null) {
                clearTimeout(this.dummyDropTimer);
            }
            if (this.dummySrc()) {
                this.runtime.firstSlideLoading.set(false);
            }
        });
        // React counterpart: Slide's afterAppendSlide mount effect (2.x
        // afterAppendSlide fired once when the slide's content mounts).
        effect(() => {
            if (this.shouldLoad() && !this.appended) {
                this.appended = true;
                untracked(() => {
                    const index = this.index();
                    this.runtime.emit('afterAppendSlide', { index });
                    if (this.runtime.settings().captionPosition === 'slide') {
                        this.runtime.emit('afterAppendSubHtml', { index });
                    }
                });
            }
        });
    }

    protected onLoad(event?: Event): void {
        const index = this.index();
        if (this.store.loadedSlides().has(index)) {
            return;
        }
        const isFirstSlide = !this.store.galleryOn();
        const complete = (): void => {
            this.arrive();
            this.store.dispatch({ type: 'SLIDE_LOADED', index });
            this.runtime.emit('slideItemLoad', {
                index,
                delay: this.loadDelay(isFirstSlide),
                isFirstSlide,
            });
            if (this.isCurrent()) {
                // The photo has its size now: where it rests.
                this.runtime.gestureSeam.recordRest?.();
            }
        };
        // Decode gate: `lg-complete` flips only once the browser can
        // paint the FULL image — a loaded-but-undecoded flip paints
        // partially on slow devices. Synchronous when `decode()` is
        // unavailable (the load event already fired); the timeout
        // fallback keeps a stalling decode from stranding the spinner.
        const target = event?.currentTarget ?? event?.target;
        if (
            target instanceof HTMLImageElement &&
            typeof target.decode === 'function'
        ) {
            void awaitDecode(target).then(() => {
                if (!this.destroyed) {
                    complete();
                }
            });
            return;
        }
        complete();
    }

    private loadDelay(isFirstSlide: boolean): number {
        const settings = this.runtime.settings();
        return isFirstSlide
            ? (settings.zoomFromOrigin
                  ? settings.startAnimationDuration
                  : settings.backdropDuration) + 10
            : 0;
    }

    protected onError(): void {
        const index = this.index();
        if (this.store.loadedSlides().has(index)) {
            return;
        }
        this.error.set(true);
        this.placeholder.set(null);
        this.arriving.set(false);
        const isFirstSlide = !this.store.galleryOn();
        this.store.dispatch({ type: 'SLIDE_ERROR', index });
        // A failed load settles the slide too (2.x fires slideItemLoad on
        // error): the error message is on screen, neighbours may preload
        // and the slideshow moves on instead of waiting forever.
        this.runtime.emit('slideItemLoad', {
            index,
            delay: this.loadDelay(isFirstSlide),
            isFirstSlide,
        });
    }

    private clearSpinnerTimer(): void {
        if (this.spinnerTimer !== null) {
            clearTimeout(this.spinnerTimer);
            this.spinnerTimer = null;
        }
    }

    /**
     * The photo has landed: a cached one (within a frame of the append)
     * shows at once; a slow one fades in on the snap spring and the
     * placeholder leaves once the fade is over.
     */
    private arrive(): void {
        if (!this.placeholder()) {
            return;
        }
        const arrival = getArrival(
            this.appendedAt,
            Date.now(),
            this.runtime.settings().motion,
        );
        if (!arrival.fade) {
            this.placeholder.set(null);
            return;
        }
        this.arriving.set(true);
        if (this.arriveTimer !== null) {
            clearTimeout(this.arriveTimer);
        }
        this.arriveTimer = setTimeout(() => {
            this.arriveTimer = null;
            this.placeholder.set(null);
            this.arriving.set(false);
        }, arrival.durationMs + 50);
    }

    protected readonly hostClasses = computed(() =>
        cx(
            'lg-item',
            this.isShown() && 'lg-current',
            this.position() === 'prev' && 'lg-prev-slide',
            this.position() === 'next' && 'lg-next-slide',
            this.inProgress() && 'lg-slide-progress',
            this.shouldLoad() && 'lg-loaded',
            this.completed() && 'lg-complete lg-complete_',
            !!this.dummySrc() && 'lg-first-slide',
            !!this.placeholder() && !this.dummySrc() && 'lg-has-placeholder',
            this.arriving() && 'lg-arrive',
            this.loading() && 'lg-loading',
            this.originClasses(),
        ),
    );

    /** The shadow's box while a spring flight runs; null otherwise. */
    protected readonly shadowStyle = computed(() => {
        const anim = this.originAnim();
        const box = anim?.spring ? anim.imageSize : undefined;
        return box
            ? {
                  width: `${box.width}px`,
                  height: `${box.height}px`,
                  'margin-left': `-${box.width / 2}px`,
                  'margin-top': `-${box.height / 2}px`,
              }
            : null;
    });

    protected readonly originTransform = computed(() => {
        const anim = this.originAnim();
        if (!anim || anim.fling || anim.spring) {
            return null;
        }
        if (anim.stage === 'init') {
            return anim.transform;
        }
        return anim.stage === 'run' && !anim.closing
            ? 'translate3d(0, 0, 0)'
            : anim.transform;
    });

    protected readonly originDuration = computed(() => {
        const anim = this.originAnim();
        return anim && anim.stage !== 'init' && !anim.fling && !anim.spring
            ? `${this.runtime.settings().startAnimationDuration}ms`
            : null;
    });

    // The origin transform must LAND, never animate: measuring
    // (computeOrigin) forces a recalc that baselines the item at
    // identity, and the `:not(.lg-start-end-progress)` inherit rule
    // would transition identity → origin — a visible
    // fullscreen→thumbnail shrink before the flight.
    protected readonly originTransitionProperty = computed(() => {
        const anim = this.originAnim();
        return anim && (anim.stage === 'init' || anim.fling || anim.spring)
            ? 'none'
            : null;
    });

    private readonly originClasses = computed(() => {
        const anim = this.originAnim();
        if (!anim || anim.stage === 'init') {
            return false as const;
        }
        return anim.closing || anim.fling || anim.spring
            ? 'lg-start-end-progress'
            : 'lg-start-progress lg-start-end-progress';
    });
}
