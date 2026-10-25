import {
    isPlatformBrowser,
    NgComponentOutlet,
    NgTemplateOutlet,
} from '@angular/common';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import {
    Overlay,
    type BlockScrollStrategy,
    type OverlayRef,
} from '@angular/cdk/overlay';
import { DomPortalOutlet, TemplatePortal } from '@angular/cdk/portal';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    contentChild,
    effect,
    ElementRef,
    inject,
    Injector,
    input,
    model,
    OnDestroy,
    output,
    PLATFORM_ID,
    signal,
    TemplateRef,
    untracked,
    ViewContainerRef,
    viewChild,
    type EmbeddedViewRef,
    type OutputEmitterRef,
    type Type,
} from '@angular/core';
import {
    getDragMode,
    takeLicenseNotice,
    clampIndex,
    fitImageSize,
    formatSlideAnnouncement,
    getCenterCloseTransform,
    getOriginTransform,
    getSlidePoolIndexes,
    getSlideType,
    isUsableOriginRect,
    parseImageSize,
    onTransitionSettle,
    resolveSettings,
    type CaptionPosition,
    type GalleryDirection,
    type CoreSettings,
    type GalleryCoreStrings,
    type GalleryMode,
    type MobileSettings,
    type VirtualizationSettings,
    type RectLike,
    type SlideDirection,
    type UserSettings,
    coreDefaultIcons,
    type ImageSize,
} from '@lightgallery/headless';

import { LgCaptionComponent } from './caption.component';
import { cx } from './cx';
import {
    dedupeFeatures,
    LG_FEATURE,
    LG_FEATURE_INIT,
    LG_PLUGIN_CONTEXT,
    type LgFeature,
    type LgMediaPosition,
    type LgPluginContext,
    type OriginFlightOverride,
    type OriginFlightResolver,
    type ResolvedFeatureSettings,
} from './features';
import { LgGesturesDirective } from './gestures.directive';
import { LgGalleryRuntime } from './runtime';
import { LgSlideComponent, type OriginAnimation } from './slide.component';
import { LgStageWrappersComponent } from './stage-wrappers.component';
import {
    LgCaptionDirective,
    LgCounterDirective,
    LgNextButtonDirective,
    LgPrevButtonDirective,
    type LgCounterContext,
} from './slots';
import {
    LgCiComponent,
    LgIconDirective,
    resolveIconSlot,
    type LgIconName,
} from './icons';
import { LightGalleryStore } from './store';
import { LgToolbarOverflowComponent } from './toolbar-overflow.component';
import { LgTimeouts } from './timeouts';
import type {
    HasVideoDetail,
    InitDetail,
    LgEventMap,
    LgGalleryHandle,
    LgGalleryItem,
    SlideEventDetail,
    SlideItemLoadDetail,
} from './types';

/** A measured zoom-from-origin flight: the built-in one or a feature's. */
interface OriginFlight extends OriginFlightOverride {
    imageSize: ImageSize;
}

/**
 * Open/close lifecycle phases, mirroring the vanilla class timeline (and the
 * React outlet's `OpenPhase`):
 * `pre-open`  — overlay attached (`lg-show`), backdrop still transparent
 * `opening`   — `lg-show-in` + backdrop `in` (fading in)
 * `open`      — backdrop settled, outer `lg-visible`
 * `closing`   — reverse animation; overlay stays attached until it finishes
 */
type OpenPhase = 'closed' | 'pre-open' | 'opening' | 'open' | 'closing';

interface SlideTimeline {
    /** Which slide carries `lg-current` right now. */
    shownIndex: number;
    /** `lg-prev-slide` / `lg-next-slide` assignments. */
    positions: Record<number, 'prev' | 'next'>;
    /** Outer `lg-no-trans` while slides are re-positioned. */
    noTrans: boolean;
    /** Slide carrying `lg-slide-progress` (outgoing slide). */
    progressIndex: number | null;
}

function defaultIsMobile(): boolean {
    return (
        typeof navigator !== 'undefined' &&
        /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
    );
}

function isSlideElement(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) {
        return false;
    }
    return ['lg-outer', 'lg-item', 'lg-img-wrap', 'lg-img-rotate'].some(
        (name) => target.classList.contains(name),
    );
}

const HIDE_BARS_ACTIVITY_EVENTS = ['mousemove', 'click', 'touchstart'] as const;

/**
 * The core gallery: an invisible host that projects the
 * uncontrolled triggers and opens the lightbox into a CDK overlay. Settings
 * are same-named signal inputs; events are outputs without the `on` prefix;
 * `[open]` + `(closed)` and `[(index)]` drive controlled mode; the
 * `#lg="lgGallery"` template ref exposes the imperative surface.
 */
@Component({
    selector: 'lg-gallery',
    exportAs: 'lgGallery',
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [
        LightGalleryStore,
        LgGalleryRuntime,
        {
            provide: LG_PLUGIN_CONTEXT,
            useFactory: () => inject(LgGalleryRuntime).pluginContext,
        },
    ],
    imports: [
        CdkTrapFocus,
        LgCaptionComponent,
        LgCiComponent,
        LgGesturesDirective,
        LgSlideComponent,
        LgStageWrappersComponent,
        LgToolbarOverflowComponent,
        NgComponentOutlet,
        NgTemplateOutlet,
    ],
    template: `
        <ng-content />
        <ng-template #galleryTpl>
            <div
                #containerEl
                [class]="containerClasses()"
                tabindex="-1"
                [attr.dir]="settings().direction === 'rtl' ? 'rtl' : 'ltr'"
                role="dialog"
                aria-modal="true"
                [cdkTrapFocus]="settings().trapFocus && isBodyContainer()"
                [attr.aria-label]="
                    settings().ariaLabelledby
                        ? null
                        : settings().strings.galleryLabel
                "
                [attr.aria-labelledby]="settings().ariaLabelledby || null"
                [attr.aria-describedby]="settings().ariaDescribedby || null"
            >
                <div
                    class="lg-backdrop"
                    [class.in]="showIn()"
                    [style.transition-duration]="
                        settings().backdropDuration + 'ms'
                    "
                ></div>
                @if (settings().ariaAnnouncements) {
                <div class="lg-announcer" role="status" aria-live="polite">
                    {{ announcement() }}
                </div>
                }
                <div
                    #outerEl
                    [class]="outerClasses()"
                    [attr.data-lg-slide-type]="currentSlideType()"
                    [lgGestures]="bodyLockActive()"
                    (pointerdown)="onOuterPointerDown($event)"
                    (pointermove)="onOuterPointerMove()"
                    (pointerup)="onOuterPointerUp($event)"
                >
                    <div
                        class="lg-content"
                        [style.top]="contentTopStyle()"
                        [style.bottom]="contentBottomStyle()"
                    >
                        <!-- The slide list renders through the feature
                             slidesWrapper chain (origin crop's stage
                             boxes); the arrows stay in the stage. Without
                             a wrapper it renders bare, as it always has. -->
                        @if (stageWrappers().length) {
                        <lg-stage-wrappers
                            [wrappers]="stageWrappers()"
                            [originAnim]="originAnim()"
                            [content]="innerTpl"
                        />
                        } @else {
                        <ng-container *ngTemplateOutlet="innerTpl" />
                        }
                        <ng-template #innerTpl>
                            <div
                                #innerEl
                                class="lg-inner"
                                style="touch-action: none"
                                [style.transition-timing-function]="
                                    settings().easing
                                "
                                [style.transition-duration]="
                                    settings().speed + 'ms'
                                "
                                [style.--lg-speed]="settings().speed + 'ms'"
                            >
                                <!-- 2.x \`$inner.empty()\`: the persistent
                                 shell keeps .lg-inner, but the items
                                 (and their lg-current) unmount once the
                                 close settles — stale items would flash
                                 into the next entrance. Mid-close they
                                 survive for the exit flight. -->
                                @if (phase() !== 'closed') { @for (idx of
                                slideIndexes(); track idx) {
                                <lg-slide
                                    [index]="idx"
                                    [item]="items()[idx]"
                                    [isShown]="timeline().shownIndex === idx"
                                    [position]="timeline().positions[idx]"
                                    [inProgress]="
                                        timeline().progressIndex === idx
                                    "
                                    [originAnim]="
                                        originAnim()?.index === idx
                                            ? originAnim()
                                            : null
                                    "
                                />
                                } }
                            </div>
                        </ng-template>
                        @if (settings().controls) {
                        <button
                            type="button"
                            [class]="
                                (disablePrev()
                                    ? 'lg-prev lg-icon disabled'
                                    : 'lg-prev lg-icon') +
                                (prevButtonSlot() ? '' : iconCls(['prev']))
                            "
                            [disabled]="disablePrev()"
                            [attr.aria-label]="settings().strings.previousSlide"
                            (click)="prevSlide()"
                        >
                            @if (prevButtonSlot(); as slot) {
                            <ng-container
                                *ngTemplateOutlet="slot.templateRef"
                            />
                            } @else {
                            <lg-ci
                                [slot]="customIcon(['prev'])"
                                [names]="['prev']"
                                [icons]="coreIcons"
                            />
                            }
                        </button>
                        <button
                            type="button"
                            [class]="
                                (disableNext()
                                    ? 'lg-next lg-icon disabled'
                                    : 'lg-next lg-icon') +
                                (nextButtonSlot() ? '' : iconCls(['next']))
                            "
                            [disabled]="disableNext()"
                            [attr.aria-label]="settings().strings.nextSlide"
                            (click)="nextSlide()"
                        >
                            @if (nextButtonSlot(); as slot) {
                            <ng-container
                                *ngTemplateOutlet="slot.templateRef"
                            />
                            } @else {
                            <lg-ci
                                [slot]="customIcon(['next'])"
                                [names]="['next']"
                                [icons]="coreIcons"
                            />
                            }
                        </button>
                        }
                    </div>
                    <div #toolbarEl class="lg-toolbar lg-group">
                        @if (settings().showMaximizeIcon) {
                        <button
                            type="button"
                            [class]="
                                'lg-maximize lg-icon' +
                                iconCls(['maximize', 'minimize'])
                            "
                            [attr.aria-label]="
                                settings().strings.toggleMaximize
                            "
                            (click)="toggleMaximize()"
                        >
                            <lg-ci
                                [slot]="customIcon(['maximize', 'minimize'])"
                                [names]="['maximize', 'minimize']"
                                [icons]="coreIcons"
                            />
                        </button>
                        } @if (settings().closable && settings().showCloseIcon)
                        {
                        <button
                            type="button"
                            [class]="'lg-close lg-icon' + iconCls(['close'])"
                            [attr.aria-label]="settings().strings.closeGallery"
                            (click)="closeGallery()"
                        >
                            <lg-ci
                                [slot]="customIcon(['close'])"
                                [names]="['close']"
                                [icons]="coreIcons"
                            />
                        </button>
                        } @if (settings().toolbarOverflow) {
                        <lg-toolbar-overflow />
                        } @if (showDownload()) {
                        <a
                            target="_blank"
                            rel="noopener"
                            [class]="
                                'lg-download lg-icon' + iconCls(['download'])
                            "
                            [attr.aria-label]="settings().strings.download"
                            [attr.href]="downloadHref()"
                            [attr.download]="downloadName()"
                        >
                            <lg-ci
                                [slot]="customIcon(['download'])"
                                [names]="['download']"
                                [icons]="coreIcons"
                            />
                        </a>
                        } @for (slot of toolbarSlots(); track slot) {
                        <ng-container
                            *ngComponentOutlet="
                                slot;
                                injector: runtime.featureInjector() ?? undefined
                            "
                        />
                        } @if (settings().counter) {
                        <!-- With the announcer active the counter is
                                 decorative — the announcer already conveys
                                 the position in a friendlier form. -->
                        <div
                            class="lg-counter"
                            [attr.role]="
                                settings().ariaAnnouncements ? null : 'status'
                            "
                            [attr.aria-live]="
                                settings().ariaAnnouncements ? null : 'polite'
                            "
                            [attr.aria-hidden]="
                                settings().ariaAnnouncements ? 'true' : null
                            "
                        >
                            @if (counterSlot(); as slot) {
                            <ng-container
                                *ngTemplateOutlet="
                                    slot.templateRef;
                                    context: counterContext()
                                "
                            />
                            } @else {
                            <span class="lg-counter-current">{{
                                store.currentIndex() + 1
                            }}</span
                            >{{ ' / '
                            }}<span class="lg-counter-all">{{
                                store.slidesCount()
                            }}</span>
                            }
                        </div>
                        }
                    </div>
                    @if (settings().captionPosition === 'outer') {
                    <lg-caption
                        [item]="currentItem()"
                        [index]="store.currentIndex()"
                    />
                    } @for (slot of outerSlots(); track slot) {
                    <ng-container
                        *ngComponentOutlet="
                            slot;
                            injector: runtime.featureInjector() ?? undefined
                        "
                    />
                    }
                    <div class="lg-components">
                        @if (settings().captionPosition === 'bar') {
                        <lg-caption
                            [item]="currentItem()"
                            [index]="store.currentIndex()"
                        />
                        } @for (slot of componentsSlots(); track slot) {
                        <ng-container
                            *ngComponentOutlet="
                                slot;
                                injector: runtime.featureInjector() ?? undefined
                            "
                        />
                        }
                    </div>
                </div>
            </div>
        </ng-template>
    `,
})
export class LgGalleryComponent implements LgGalleryHandle, OnDestroy {
    // ── Data / mode inputs ────────────────────────────────────────────────

    /**
     * The gallery data. When omitted, items come from `[lgGalleryItem]`
     * trigger directives in the projected content (uncontrolled mode).
     */
    readonly slides = input<LgGalleryItem[] | undefined>(undefined);

    /**
     * Controlled: whether the lightbox is open. Leave unbound for
     * uncontrolled mode where `[lgGalleryItem]` clicks open the gallery.
     */
    readonly open = input<boolean | undefined>(undefined);

    /** Emitted when the gallery requests to close (ESC / button / tap). */
    readonly closed = output<void>();

    /**
     * Two-way slide index (`[(index)]`). Deliberate deviation from React:
     * `model()` replaces the controlled/uncontrolled index split —
     * internal navigation writes the model, external writes navigate.
     */
    readonly index = model<number>(0);

    /** Extra class for the `lg-container` element (2.x `addClass`). */
    readonly className = input<string | undefined>(undefined);

    /**
     * Where the gallery mounts. Defaults to a CDK overlay over the page
     * (`document.body`); pass an element for an inline gallery (2.x
     * `container`) — scroll blocking, body classes and the focus trap stay
     * off in inline mode, and `showMaximizeIcon` toggles `lg-inline`.
     */
    readonly container = input<HTMLElement | null | undefined>(undefined);

    /**
     * Zoom-from-origin rect (viewport coordinates) for controlled mode,
     * where there is no trigger element to measure.
     */
    readonly originRect = input<RectLike | null | undefined>(undefined);

    /**
     * Feature values: `[features]="[withThumbnail(), withZoom()]"`.
     * Registered behind the `LG_FEATURE` multi-token in a per-gallery
     * feature injector.
     */
    readonly features = input<readonly LgFeature[]>([]);

    // ── Settings inputs (same-named, typed from headless) ─────────────────

    readonly mode = input<GalleryMode | undefined>(undefined);
    readonly easing = input<string | undefined>(undefined);
    readonly speed = input<number | undefined>(undefined);
    readonly licenseKey = input<string | undefined>(undefined);
    readonly height = input<string | undefined>(undefined);
    readonly width = input<string | undefined>(undefined);
    readonly startClass = input<string | undefined>(undefined);
    readonly zoomFromOrigin = input<boolean | undefined>(undefined);
    readonly startAnimationDuration = input<number | undefined>(undefined);
    readonly backdropDuration = input<number | undefined>(undefined);
    readonly hideBarsDelay = input<number | undefined>(undefined);
    readonly showBarsAfter = input<number | undefined>(undefined);
    readonly slideDelay = input<number | undefined>(undefined);
    readonly allowMediaOverlap = input<boolean | undefined>(undefined);
    readonly videoMaxSize = input<string | undefined>(undefined);
    readonly loadYouTubePoster = input<boolean | undefined>(undefined);
    readonly defaultCaptionHeight = input<number | undefined>(undefined);
    readonly ariaLabelledby = input<string | undefined>(undefined);
    readonly ariaDescribedby = input<string | undefined>(undefined);
    readonly ariaAnnouncements = input<boolean | undefined>(undefined);
    readonly hideScrollbar = input<boolean | undefined>(undefined);
    readonly resetScrollPosition = input<boolean | undefined>(undefined);
    readonly closable = input<boolean | undefined>(undefined);
    readonly swipeToClose = input<boolean | undefined>(undefined);
    readonly closeOnTap = input<boolean | undefined>(undefined);
    readonly showCloseIcon = input<boolean | undefined>(undefined);
    readonly showMaximizeIcon = input<boolean | undefined>(undefined);
    readonly loop = input<boolean | undefined>(undefined);
    readonly escKey = input<boolean | undefined>(undefined);
    readonly toolbarOverflow = input<boolean | undefined>(undefined);
    readonly showGestureButtons = input<boolean | undefined>(undefined);
    readonly keyPress = input<boolean | undefined>(undefined);
    readonly trapFocus = input<boolean | undefined>(undefined);
    readonly controls = input<boolean | undefined>(undefined);
    readonly slideEndAnimation = input<boolean | undefined>(undefined);
    readonly hideControlOnEnd = input<boolean | undefined>(undefined);
    readonly mousewheel = input<boolean | undefined>(undefined);
    readonly direction = input<GalleryDirection | undefined>(undefined);
    readonly captionPosition = input<CaptionPosition | undefined>(undefined);
    readonly preload = input<number | undefined>(undefined);
    readonly numberOfSlideItemsInDom = input<number | undefined>(undefined);
    readonly virtualization = input<VirtualizationSettings | undefined>(
        undefined,
    );
    readonly iframeWidth = input<string | undefined>(undefined);
    readonly iframeHeight = input<string | undefined>(undefined);
    readonly iframeMaxWidth = input<string | undefined>(undefined);
    readonly iframeMaxHeight = input<string | undefined>(undefined);
    readonly download = input<boolean | undefined>(undefined);
    readonly counter = input<boolean | undefined>(undefined);
    readonly swipeThreshold = input<number | undefined>(undefined);
    readonly flickVelocity = input<number | undefined>(undefined);
    readonly pinchToClose = input<boolean | undefined>(undefined);
    readonly enableSwipe = input<boolean | undefined>(undefined);
    readonly enableDrag = input<boolean | undefined>(undefined);
    readonly strings = input<Partial<GalleryCoreStrings> | undefined>(
        undefined,
    );
    readonly isMobile = input<(() => boolean) | undefined>(undefined);
    readonly mobileSettings = input<MobileSettings | undefined>(undefined);

    // ── Outputs (all 25 vanilla events, `on` prefix dropped) ──────────────

    readonly init = output<InitDetail>();
    readonly beforeOpen = output<void>();
    readonly afterOpen = output<void>();
    readonly slideItemLoad = output<SlideItemLoadDetail>();
    readonly beforeSlide = output<SlideEventDetail>();
    readonly afterSlide = output<SlideEventDetail>();
    readonly beforeNextSlide = output<{ index: number }>();
    readonly beforePrevSlide = output<{ index: number; fromTouch: boolean }>();
    readonly afterAppendSlide = output<{ index: number }>();
    readonly afterAppendSubHtml = output<{ index: number }>();
    readonly containerResize = output<{ index: number }>();
    readonly beforeClose = output<void>();
    readonly afterClose = output<void>();
    readonly dragStart = output<void>();
    readonly dragMove = output<void>();
    readonly dragEnd = output<void>();
    readonly posterClick = output<void>();
    readonly hasVideo = output<HasVideoDetail>();
    readonly autoplayStart = output<{ index: number }>();
    readonly autoplay = output<{ index: number }>();
    readonly autoplayStop = output<{ index: number }>();
    readonly rotateLeft = output<{ rotate: number }>();
    readonly rotateRight = output<{ rotate: number }>();
    readonly flipHorizontal = output<{ flipHorizontal: number }>();
    readonly flipVertical = output<{ flipVertical: number }>();

    private readonly outputRefs: {
        [K in keyof LgEventMap]: OutputEmitterRef<LgEventMap[K]>;
    } = {
        init: this.init,
        beforeOpen: this.beforeOpen,
        afterOpen: this.afterOpen,
        slideItemLoad: this.slideItemLoad,
        beforeSlide: this.beforeSlide,
        afterSlide: this.afterSlide,
        beforeNextSlide: this.beforeNextSlide,
        beforePrevSlide: this.beforePrevSlide,
        afterAppendSlide: this.afterAppendSlide,
        afterAppendSubHtml: this.afterAppendSubHtml,
        containerResize: this.containerResize,
        beforeClose: this.beforeClose,
        afterClose: this.afterClose,
        dragStart: this.dragStart,
        dragMove: this.dragMove,
        dragEnd: this.dragEnd,
        posterClick: this.posterClick,
        hasVideo: this.hasVideo,
        autoplayStart: this.autoplayStart,
        autoplay: this.autoplay,
        autoplayStop: this.autoplayStop,
        rotateLeft: this.rotateLeft,
        rotateRight: this.rotateRight,
        flipHorizontal: this.flipHorizontal,
        flipVertical: this.flipVertical,
    };

    // ── Wiring ────────────────────────────────────────────────────────────

    protected readonly store = inject(LightGalleryStore);
    protected readonly runtime = inject(LgGalleryRuntime);
    private readonly overlay = inject(Overlay);
    private readonly viewContainerRef = inject(ViewContainerRef);
    private readonly platformId = inject(PLATFORM_ID);

    private readonly galleryTpl =
        viewChild.required<TemplateRef<unknown>>('galleryTpl');
    private readonly containerEl =
        viewChild<ElementRef<HTMLDivElement>>('containerEl');
    private readonly outerEl = viewChild<ElementRef<HTMLDivElement>>('outerEl');
    private readonly innerEl = viewChild<ElementRef<HTMLDivElement>>('innerEl');
    private readonly toolbarEl =
        viewChild<ElementRef<HTMLDivElement>>('toolbarEl');

    protected readonly captionSlot = contentChild(LgCaptionDirective);
    protected readonly counterSlot = contentChild(LgCounterDirective);
    protected readonly prevButtonSlot = contentChild(LgPrevButtonDirective);
    protected readonly nextButtonSlot = contentChild(LgNextButtonDirective);
    protected readonly iconSlot = contentChild(LgIconDirective);

    /** The icon slot when it covers every name; '' vs class for [class]. */
    protected customIcon(names: LgIconName[]): LgIconDirective | undefined {
        return resolveIconSlot(this.iconSlot(), names);
    }
    protected iconCls(_names: LgIconName[]): string {
        // Defaults always render, so every icon button is SVG-mode.
        return ' lg-icon-custom';
    }
    protected readonly coreIcons = coreDefaultIcons;

    private overlayRef: OverlayRef | null = null;
    private domOutlet: DomPortalOutlet | null = null;
    /** Toggled across close/reopen — the persistent overlay must not
     *  keep the page scroll-locked while hidden. */
    private scrollStrategy: BlockScrollStrategy | null = null;
    /** The portal's embedded view — flushed on reopen (see openOverlay). */
    private portalViewRef: EmbeddedViewRef<unknown> | null = null;
    private readonly timers = new LgTimeouts();
    /** Disposer for the pending flight-landing gate (see runEntrance). */
    private originSettle: (() => void) | null = null;
    private clearOriginSettle(): void {
        this.originSettle?.();
        this.originSettle = null;
    }

    // ── Settings resolution (headless merge order) ────────────────────────

    // prefers-reduced-motion collapses every animation to 0ms and disables
    // the zoom-from-origin/bounce effects (a11y; checked once per instance).
    private readonly reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    private isMobileCache: boolean | null = null;

    private readonly userSettings = computed<UserSettings>(() => ({
        mode: this.mode(),
        easing: this.easing(),
        speed: this.speed(),
        licenseKey: this.licenseKey(),
        height: this.height(),
        width: this.width(),
        startClass: this.startClass(),
        zoomFromOrigin: this.zoomFromOrigin(),
        startAnimationDuration: this.startAnimationDuration(),
        backdropDuration: this.backdropDuration(),
        hideBarsDelay: this.hideBarsDelay(),
        showBarsAfter: this.showBarsAfter(),
        slideDelay: this.slideDelay(),
        allowMediaOverlap: this.allowMediaOverlap(),
        videoMaxSize: this.videoMaxSize(),
        loadYouTubePoster: this.loadYouTubePoster(),
        defaultCaptionHeight: this.defaultCaptionHeight(),
        ariaLabelledby: this.ariaLabelledby(),
        ariaDescribedby: this.ariaDescribedby(),
        ariaAnnouncements: this.ariaAnnouncements(),
        hideScrollbar: this.hideScrollbar(),
        resetScrollPosition: this.resetScrollPosition(),
        closable: this.closable(),
        swipeToClose: this.swipeToClose(),
        closeOnTap: this.closeOnTap(),
        showCloseIcon: this.showCloseIcon(),
        showMaximizeIcon: this.showMaximizeIcon(),
        loop: this.loop(),
        escKey: this.escKey(),
        toolbarOverflow: this.toolbarOverflow(),
        showGestureButtons: this.showGestureButtons(),
        keyPress: this.keyPress(),
        trapFocus: this.trapFocus(),
        controls: this.controls(),
        slideEndAnimation: this.slideEndAnimation(),
        hideControlOnEnd: this.hideControlOnEnd(),
        mousewheel: this.mousewheel(),
        direction: this.direction(),
        captionPosition: this.captionPosition(),
        preload: this.preload(),
        numberOfSlideItemsInDom: this.numberOfSlideItemsInDom(),
        virtualization: this.virtualization(),
        iframeWidth: this.iframeWidth(),
        iframeHeight: this.iframeHeight(),
        iframeMaxWidth: this.iframeMaxWidth(),
        iframeMaxHeight: this.iframeMaxHeight(),
        download: this.download(),
        counter: this.counter(),
        swipeThreshold: this.swipeThreshold(),
        flickVelocity: this.flickVelocity(),
        pinchToClose: this.pinchToClose(),
        enableSwipe: this.enableSwipe(),
        enableDrag: this.enableDrag(),
        strings: this.strings(),
        isMobile: this.isMobile(),
        mobileSettings: this.mobileSettings(),
    }));

    protected readonly dedupedFeatures = computed(() =>
        dedupeFeatures(this.features()),
    );

    protected readonly settings = computed<ResolvedFeatureSettings>(() => {
        const user = this.userSettings();
        if (this.isMobileCache === null) {
            this.isMobileCache = user.isMobile
                ? user.isMobile()
                : defaultIsMobile();
        }
        // Settings merge order (identical to React; headless owns the merge):
        // core defaults < feature presets < feature defaults < user settings
        // (core inputs + `withX()` options) < mobile overrides. Non-mutating.
        const features = this.dedupedFeatures();
        const pluginDefaults = [
            ...features.map((feature) => feature.presets ?? {}),
            ...features.map(
                (feature) => (feature.defaults ?? {}) as Partial<CoreSettings>,
            ),
        ];
        const flatUser: Record<string, unknown> = { ...user };
        features.forEach((feature) => {
            if (feature.options) {
                Object.assign(flatUser, feature.options);
            }
        });
        const resolved = resolveSettings(flatUser as UserSettings, {
            isMobile: this.isMobileCache,
            pluginDefaults,
        }) as ResolvedFeatureSettings;
        // Resolve direction 'auto' from the page's dir attribute
        // (headless is DOM-free, so 'auto' arrives unresolved — same
        // seam as isMobile; the gallery teleports to body, so the root
        // attribute is the inherited direction).
        if (resolved.direction === 'auto') {
            resolved.direction =
                typeof document !== 'undefined' &&
                (document.documentElement.getAttribute('dir') === 'rtl' ||
                    document.body?.getAttribute('dir') === 'rtl')
                    ? 'rtl'
                    : 'ltr';
        }
        if (!this.reducedMotion) {
            return resolved;
        }
        return {
            ...resolved,
            speed: 0,
            backdropDuration: 0,
            startAnimationDuration: 0,
            zoomFromOrigin: false,
            slideEndAnimation: false,
        };
    });

    private readonly baseItems = computed<readonly LgGalleryItem[]>(
        () =>
            this.slides() ??
            this.runtime.registrations().map((entry) => entry.item()),
    );
    /** Feature `transformItems` results (vimeoThumbnail-style). */
    private readonly transformedItems = signal<readonly LgGalleryItem[] | null>(
        null,
    );
    protected readonly items = computed<readonly LgGalleryItem[]>(
        () => this.transformedItems() ?? this.baseItems(),
    );

    protected readonly toolbarSlots = computed<Type<unknown>[]>(() =>
        this.dedupedFeatures()
            .map((feature) => feature.slots?.toolbar)
            .filter((cmp): cmp is Type<unknown> => !!cmp),
    );
    protected readonly componentsSlots = computed<Type<unknown>[]>(() =>
        this.dedupedFeatures()
            .map((feature) => feature.slots?.components)
            .filter((cmp): cmp is Type<unknown> => !!cmp),
    );
    protected readonly outerSlots = computed<Type<unknown>[]>(() =>
        this.dedupedFeatures()
            .map((feature) => feature.slots?.outer)
            .filter((cmp): cmp is Type<unknown> => !!cmp),
    );

    // ── Open/close + transition presentation state ────────────────────────

    // Read by the template (the slide pool unmounts once a close
    // settles), so protected rather than private: the library build
    // type-checks templates and cannot reach a private member.
    protected readonly phase = signal<OpenPhase>('closed');
    private readonly visible = signal(false);
    private readonly componentsOpen = signal(false);
    private readonly useStartClass = signal(false);
    private readonly zoomFromImage = signal(false);
    private readonly maximized = signal(false);
    private readonly barsHidden = signal(false);
    private readonly edgeBounce = signal<'left' | 'right' | null>(null);
    protected readonly originAnim = signal<OriginAnimation | null>(null);
    private readonly contentOffsets = signal<{
        top: number;
        bottom: number;
    } | null>(null);
    protected readonly timeline = signal<SlideTimeline>({
        shownIndex: 0,
        positions: {},
        noTrans: false,
        progressIndex: null,
    });

    /** fromTouch commit path (gestures): drags animate as `lg-slide`. */
    private readonly touchSlideMode = signal(false);
    private fromTouch = false;

    /** Classes features toggled onto `.lg-outer` via `layout.setOuterClass`. */
    private readonly featureOuterClasses = signal<Record<string, boolean>>({});
    /** mediumZoom's media-position override, read by measureOffsets. */
    private mediaPositionOverride: (() => LgMediaPosition) | null = null;
    /** originCrop's flight override, consulted by computeOrigin. */
    private originFlightOverride: OriginFlightResolver | null = null;
    /** slidesWrapper chain around `.lg-inner`, features order = outermost-first. */
    protected readonly stageWrappers = computed(() =>
        this.runtime
            .features()
            .map((feature) => feature.slots?.slidesWrapper)
            .filter((cmp): cmp is Type<unknown> => !!cmp),
    );
    private featureInjectorRef: Injector | null = null;
    private transformAbort: AbortController | null = null;

    private usedZoom = false;
    private prevShown: number | null = null;
    private returnFocus: HTMLElement | null = null;
    private prevOpenControlled: boolean | null = null;
    private mouseDownOnSlide = false;

    private keydownListener: ((event: KeyboardEvent) => void) | null = null;
    private wheelListener: ((event: WheelEvent) => void) | null = null;
    private wheelTarget: HTMLElement | null = null;
    private lastWheelAt = 0;
    private resizeListener: (() => void) | null = null;
    private activityListener: (() => void) | null = null;
    private activityTarget: HTMLElement | null = null;
    private hideBarsArmTimer: ReturnType<typeof setTimeout> | null = null;
    private hideBarsTimer: ReturnType<typeof setTimeout> | null = null;

    // ── Derived template state ────────────────────────────────────────────

    protected readonly isBodyContainer = computed(() => {
        const container = this.container();
        return (
            !container ||
            (typeof document !== 'undefined' && container === document.body)
        );
    });

    protected readonly showIn = computed(
        () => this.phase() === 'opening' || this.phase() === 'open',
    );
    /** Open-and-not-closing — gates gestures/listeners (React's twin flag). */
    protected readonly bodyLockActive = computed(() => {
        const phase = this.phase();
        return phase === 'pre-open' || phase === 'opening' || phase === 'open';
    });
    private readonly zoomClosing = computed(
        () => this.phase() === 'closing' && this.originAnim()?.closing === true,
    );

    // v2 parity: after the first open the container STAYS in the DOM
    // across close/reopen — CSS hides it (`.lg-container` is
    // display:none without `lg-show`). Disposing the overlay per open
    // makes iOS Safari re-composite a fresh layer tree while the
    // entrance transitions run, which paints as visible flicker on
    // reopen; class toggles on a persistent tree (what vanilla does)
    // don't.
    protected readonly containerClasses = computed(() =>
        cx(
            'lg-container',
            this.phase() !== 'closed' && 'lg-show',
            this.className(),
            this.showIn() && 'lg-show-in',
            !this.isBodyContainer() && !this.maximized() && 'lg-inline',
        ),
    );

    protected readonly outerClasses = computed(() =>
        cx(
            'lg-outer',
            'lg-use-css3',
            'lg-css3',
            this.settings().mode,
            this.settings().enableDrag && 'lg-grab',
            this.items().length < 2 && 'lg-single-item',
            this.settings().allowMediaOverlap && 'lg-media-overlap',
            this.useStartClass() && this.settings().startClass,
            this.zoomFromImage() && 'lg-zoom-from-image',
            this.visible() && 'lg-visible',
            this.componentsOpen() && 'lg-components-open',
            (this.barsHidden() ||
                (this.phase() === 'closing' && !this.zoomClosing())) &&
                'lg-hide-items',
            this.zoomClosing() && 'lg-closing',
            this.zoomClosing() &&
                !!this.originAnim()?.toCenter &&
                'lg-close-to-center',
            this.timeline().noTrans && 'lg-no-trans',
            this.runtime.firstSlideLoading() && 'lg-first-slide-loading',
            this.touchSlideMode() &&
                this.settings().mode !== 'lg-slide' &&
                'lg-slide',
            this.edgeBounce() === 'right' && 'lg-right-end',
            this.edgeBounce() === 'left' && 'lg-left-end',
            this.featureOuterClassNames(),
            this.settings().download &&
                this.currentItem()?.downloadUrl === false &&
                'lg-hide-download',
        ),
    );

    private readonly featureOuterClassNames = computed(() => {
        const classes = this.featureOuterClasses();
        return Object.keys(classes)
            .filter((cls) => classes[cls])
            .join(' ');
    });

    protected readonly currentItem = computed(
        () => this.items()[this.store.currentIndex()],
    );
    protected readonly currentSlideType = computed(() => {
        const item = this.currentItem();
        return item ? getSlideType(item) : null;
    });

    // Slide-change announcement for the polite live region. Cleared while
    // closed so reopening at the same slide is a fresh mutation (identical
    // text would not re-announce).
    protected readonly announcement = computed(() => {
        const item = this.currentItem();
        if (
            !this.settings().ariaAnnouncements ||
            this.phase() === 'closed' ||
            !item
        ) {
            return '';
        }
        return formatSlideAnnouncement({
            template: this.settings().strings.slideAnnouncement,
            index: this.store.currentIndex() + 1,
            total: this.items().length,
            caption:
                typeof item.caption === 'string' ? item.caption : undefined,
        });
    });

    // Pool size: virtualization.slides overrides the classic
    // numberOfSlideItemsInDom. The current slide is always in the window,
    // and zoom resets when a slide stops being current, so the pool never
    // recycles live zoom state.
    protected readonly slideIndexes = computed(() =>
        getSlidePoolIndexes({
            index: this.store.currentIndex(),
            prevIndex: this.store.previousIndex(),
            slidesCount: this.store.slidesCount(),
            poolSize:
                this.settings().virtualization?.slides ??
                this.settings().numberOfSlideItemsInDom,
            loop: this.store.loop(),
        }).sort((a, b) => a - b),
    );

    protected readonly disablePrev = computed(
        () =>
            !this.store.loop() &&
            this.settings().hideControlOnEnd &&
            this.store.currentIndex() === 0,
    );
    protected readonly disableNext = computed(
        () =>
            !this.store.loop() &&
            this.settings().hideControlOnEnd &&
            this.store.currentIndex() === this.store.slidesCount() - 1,
    );

    protected readonly showDownload = computed(() => {
        const item = this.currentItem();
        return this.settings().download && !!item && item.downloadUrl !== false;
    });
    protected readonly downloadHref = computed(() => {
        const item = this.currentItem();
        if (!item) {
            return null;
        }
        return typeof item.downloadUrl === 'string'
            ? item.downloadUrl
            : item.src ?? null;
    });
    protected readonly downloadName = computed(() => {
        const item = this.currentItem();
        return typeof item?.download === 'string' ? item.download : '';
    });

    protected readonly counterContext = computed<LgCounterContext>(() => ({
        $implicit: this.store.currentIndex() + 1,
        total: this.store.slidesCount(),
    }));

    protected readonly contentTopStyle = computed(() => {
        const offsets = this.contentOffsets();
        return !this.settings().allowMediaOverlap && offsets
            ? `${offsets.top}px`
            : null;
    });
    protected readonly contentBottomStyle = computed(() => {
        const offsets = this.contentOffsets();
        return !this.settings().allowMediaOverlap && offsets
            ? `${offsets.bottom}px`
            : null;
    });

    private readonly injector = inject(Injector);

    constructor() {
        this.runtime.settings = this.settings;
        this.runtime.items = this.items;
        this.runtime.features = this.dedupedFeatures;
        this.runtime.slots = {
            caption: this.captionSlot,
            counter: this.counterSlot,
            prevButton: this.prevButtonSlot,
            nextButton: this.nextButtonSlot,
        };
        this.runtime.emit = (name, detail) => this.emitEvent(name, detail);
        this.runtime.actions = {
            openGallery: (index) => this.openGallery(index),
            closeGallery: () => this.closeGallery(),
            goToSlide: (index) => this.goToSlide(index),
            nextSlide: () => this.nextSlide(),
            prevSlide: () => this.prevSlide(),
            refresh: () => this.refresh(),
            navigate: (index, direction) => this.navigate(index, direction),
            dispatch: (action) => this.store.dispatch(action),
        };
        this.runtime.gestureHooks = {
            prepareDrag: () => this.prepareDrag(),
            commitTouchNavigation: (target, direction) =>
                this.commitTouchNavigation(target, direction),
            settleTouchNavigation: () => this.touchSlideMode.set(false),
        };
        // The LG_PLUGIN_CONTEXT value: the React PluginContext
        // mirrored field-for-field onto signals.
        this.runtime.pluginContext = {
            state: this.store.state,
            settings: this.settings,
            items: this.items,
            actions: this.runtime.actions as LgPluginContext['actions'],
            events: this.runtime.events,
            gestureLock: this.runtime.gestureSeam,
            layout: {
                setOuterClass: (className, active) => {
                    this.featureOuterClasses.update((prev) =>
                        !!prev[className] === active
                            ? prev
                            : { ...prev, [className]: active },
                    );
                },
                toggleComponents: () => {
                    this.componentsOpen.update((value) => !value);
                },
                overrideMediaPosition: (fn) => {
                    this.mediaPositionOverride = fn;
                },
                overrideOriginFlight: (fn) => {
                    this.originFlightOverride = fn;
                },
            },
            refs: {
                getOuter: () => this.outerEl()?.nativeElement ?? null,
                getInner: () => this.innerEl()?.nativeElement ?? null,
                getCurrentSlide: () =>
                    this.outerEl()?.nativeElement.querySelector<HTMLElement>(
                        '.lg-item.lg-current',
                    ) ?? null,
            },
            emit: (name, detail) => this.emitEvent(name, detail),
            zoomOriginOpen: this.runtime.zoomOriginOpen.asReadonly(),
            getDummySrc: (index) => this.runtime.getDummySrc(index),
            icons: this.iconSlot,
        };

        // Feature injector lifecycle: rebuilt when the features array
        // changes; eager services (LG_FEATURE_INIT) instantiate immediately
        // so features can act while the gallery is closed (hash).
        effect(() => {
            const features = this.dedupedFeatures();
            untracked(() => this.rebuildFeatureInjector(features));
        });

        // React counterpart: the plugin `transformItems` effect (abortable).
        effect(() => {
            const features = this.dedupedFeatures();
            const baseItems = this.baseItems();
            untracked(() => this.runTransformItems(features, baseItems));
        });

        // React counterpart: the SET_SLIDES_COUNT sync effect in the
        // provider — mirrors the items into the reducer.
        effect(() => {
            this.store.setSlidesCount(this.items().length);
        });
        // A slide that leaves the pool unmounts its media. Its loaded flag
        // must go with it: a remount would otherwise land as `lg-complete`
        // (no loader) while the image downloads again.
        let mounted: number[] = [];
        effect(() => {
            const next = this.slideIndexes();
            const previous = mounted;
            mounted = next;
            untracked(() => {
                previous.forEach((idx) => {
                    if (next.indexOf(idx) === -1) {
                        this.store.dispatch({
                            type: 'SLIDE_UNLOADED',
                            index: idx,
                        });
                    }
                });
            });
        });
        // React counterpart: the SET_LOOP sync effect in the provider.
        effect(() => {
            this.store.setLoop(this.settings().loop);
        });
        // React counterpart: the mount-time onInit emit. A view effect
        // declared before the controlled `open` effect, not afterNextRender,
        // so `init` is the first event even for a gallery mounted with `open`
        // already true (init → beforeOpen → afterOpen), as in vanilla, React
        // and Vue. Nothing is tracked; it runs once.
        effect(() => {
            untracked(() => this.emitInit());
        });
        // React counterpart: the controlled `open` → reducer effect.
        effect(() => {
            const controlledOpen = this.open();
            const stateOpen = this.store.isOpen();
            untracked(() => {
                if (controlledOpen === undefined) {
                    return;
                }
                if (controlledOpen && !stateOpen) {
                    this.doOpen(this.index());
                } else if (!controlledOpen && stateOpen) {
                    this.store.close();
                }
            });
        });
        // React counterpart: the controlled/uncontrolled mode-switch warning.
        effect(() => {
            const controlled = this.open() !== undefined;
            if (
                this.prevOpenControlled !== null &&
                this.prevOpenControlled !== controlled
            ) {
                console.error(
                    'lightGallery: <lg-gallery> is changing between ' +
                        'controlled and uncontrolled `open`. Decide between ' +
                        'controlled and uncontrolled for the lifetime of ' +
                        'the component. See https://www.lightgalleryjs.com/docs/angular/',
                );
            }
            this.prevOpenControlled = controlled;
        });
        // React counterpart: the controlled `index` → reducer effect (waits
        // out a running transition; `model()` write-back keeps both in sync).
        effect(() => {
            const index = this.index();
            const open = this.store.isOpen();
            const transitioning = this.store.transitioning();
            untracked(() => {
                if (!open || transitioning) {
                    return;
                }
                if (index !== this.store.currentIndex()) {
                    this.store.goTo(index);
                    this.index.set(this.store.currentIndex());
                }
            });
        });
        // React counterpart: `state.open` → phase machine (GalleryOutlet).
        effect(() => {
            const open = this.store.isOpen();
            untracked(() => {
                if (open) {
                    if (
                        this.phase() === 'closed' ||
                        this.phase() === 'closing'
                    ) {
                        this.timers.clearAll();
                        this.clearOriginSettle();
                        this.originAnim.set(null);
                        this.openOverlay();
                    }
                } else if (
                    this.phase() !== 'closed' &&
                    this.phase() !== 'closing'
                ) {
                    this.beginClose();
                }
            });
        });
        // React counterpart: the slide-timeline effect (GalleryOutlet's
        // `[state.open, state.currentIndex]` commit watcher).
        effect(() => {
            const open = this.store.isOpen();
            const current = this.store.currentIndex();
            untracked(() => this.onIndexCommit(open, current));
        });
    }

    // ── Imperative surface (`#lg="lgGallery"`) ────────────────────────────

    openGallery(index?: number): void {
        if (this.store.isOpen() || this.open() !== undefined) {
            return;
        }
        this.doOpen(index ?? this.index());
    }

    closeGallery(): void {
        if (!this.settings().closable || !this.store.isOpen()) {
            return;
        }
        this.closed.emit();
        if (this.open() === undefined) {
            this.store.close();
        }
    }

    goToSlide(index: number): void {
        this.navigate(index);
    }

    nextSlide(): void {
        const state = this.store.state();
        if (!state.open || state.transitioning) {
            return;
        }
        const target =
            state.currentIndex + 1 < state.slidesCount
                ? state.currentIndex + 1
                : state.loop
                ? 0
                : null;
        if (target !== null) {
            this.emitEvent('beforeNextSlide', { index: target });
            this.navigate(target, 'next');
        } else if (this.settings().slideEndAnimation) {
            this.bounce('right');
        }
    }

    prevSlide(): void {
        const state = this.store.state();
        if (!state.open || state.transitioning) {
            return;
        }
        const target =
            state.currentIndex > 0
                ? state.currentIndex - 1
                : state.loop
                ? state.slidesCount - 1
                : null;
        if (target !== null) {
            this.emitEvent('beforePrevSlide', {
                index: target,
                fromTouch: false,
            });
            this.navigate(target, 'prev');
        } else if (this.settings().slideEndAnimation) {
            this.bounce('left');
        }
    }

    /** Parity with vanilla's public API; updates are input-driven. */
    refresh(): void {}

    ngOnDestroy(): void {
        this.timers.clearAll();
        this.clearOriginSettle();
        this.unbindOpenListeners();
        if (isPlatformBrowser(this.platformId)) {
            this.removeBodyState();
        }
        this.detachOverlay();
        this.transformAbort?.abort();
        this.destroyFeatureInjector();
    }

    // ── Feature runtime plumbing ──────────────────────────────────────────

    private rebuildFeatureInjector(features: readonly LgFeature[]): void {
        this.destroyFeatureInjector();
        if (features.length === 0) {
            this.runtime.featureInjector.set(null);
            return;
        }
        const injector = Injector.create({
            name: 'lgFeatures',
            parent: this.injector,
            providers: [
                ...features.map((feature) => ({
                    provide: LG_FEATURE,
                    useValue: feature,
                    multi: true,
                })),
                ...features.flatMap((feature) => feature.providers ?? []),
            ],
        });
        // Eager feature services (effects that run while closed).
        injector.get(LG_FEATURE_INIT, [], { optional: true });
        this.featureInjectorRef = injector;
        this.runtime.featureInjector.set(injector);
    }

    private destroyFeatureInjector(): void {
        const injector = this.featureInjectorRef as
            | (Injector & { destroy?: () => void })
            | null;
        injector?.destroy?.();
        this.featureInjectorRef = null;
    }

    private runTransformItems(
        features: readonly LgFeature[],
        baseItems: readonly LgGalleryItem[],
    ): void {
        this.transformAbort?.abort();
        this.transformAbort = null;
        if (!features.some((feature) => feature.transformItems)) {
            this.transformedItems.set(null);
            return;
        }
        const controller = new AbortController();
        this.transformAbort = controller;
        void (async () => {
            let result = [...baseItems];
            for (const feature of features) {
                if (feature.transformItems) {
                    try {
                        result = await feature.transformItems(
                            result,
                            controller.signal,
                            this.settings(),
                        );
                    } catch {
                        // Aborted or failed transforms keep the previous list.
                    }
                }
            }
            if (!controller.signal.aborted) {
                this.transformedItems.set(result);
            }
        })();
    }

    // ── Actions plumbing ──────────────────────────────────────────────────

    private doOpen(index?: number): void {
        this.emitEvent('beforeOpen', undefined);
        this.store.open(index);
        this.index.set(this.store.currentIndex());
    }

    private navigate(rawIndex: number, direction?: SlideDirection): void {
        const state = this.store.state();
        if (!state.open || state.transitioning) {
            return;
        }
        const target = clampIndex(rawIndex, state.slidesCount, state.loop);
        if (target === state.currentIndex) {
            return;
        }
        this.store.goTo(rawIndex, direction);
        this.index.set(this.store.currentIndex());
    }

    // ── Gesture wiring : position classes at drag start, commit
    // at release — the only two renders a gesture causes. ─────────────────

    /** React counterpart: GalleryOutlet's `prepareDrag`. */
    private prepareDrag(): void {
        const count = this.store.slidesCount();
        const index = this.store.currentIndex();
        let prevN = index - 1;
        let nextN = index + 1;
        if (this.store.loop() && count > 2) {
            if (index === 0) {
                prevN = count - 1;
            } else if (index === count - 1) {
                nextN = 0;
            }
        }
        const positions: Record<number, 'prev' | 'next'> = {};
        if (prevN >= 0 && prevN < count && prevN !== index) {
            positions[prevN] = 'prev';
        }
        if (nextN >= 0 && nextN < count && nextN !== index && nextN !== prevN) {
            positions[nextN] = 'next';
        }
        this.timeline.update((tl) => ({ ...tl, positions }));
    }

    /** React counterpart: GalleryOutlet's `commitTouchNavigation`. */
    private commitTouchNavigation(
        target: number,
        direction: SlideDirection,
    ): void {
        this.fromTouch = true;
        // A mode that does not follow the finger animates as slide (2.x
        // adds lg-slide for the release animation); the gesture directive
        // restores it via settleTouchNavigation once its spring settles —
        // a fixed timer here could revert mid-flight.
        const mode = this.settings().mode;
        if (getDragMode(mode) !== mode) {
            this.touchSlideMode.set(true);
        }
        this.navigate(target, direction);
    }

    // Slide-end bounce (lg-left-end / lg-right-end) — 400ms, 2.x parity.
    private bounce(side: 'left' | 'right'): void {
        this.edgeBounce.set(side);
        this.timers.set(() => this.edgeBounce.set(null), 400);
    }

    private emitEvent<K extends keyof LgEventMap>(
        name: K,
        detail: LgEventMap[K],
    ): void {
        this.outputRefs[name].emit(detail);
        this.runtime.events.emit(name, detail);
    }

    private emitInit(): void {
        if (!isPlatformBrowser(this.platformId)) {
            // `init` is a mount event (React's effect, Vue's onMounted):
            // the server never emits it.
            return;
        }
        // The same license notice as the vanilla gallery, once per page.
        const notice = takeLicenseNotice(this.settings().licenseKey);
        if (notice) console[notice.level](notice.message);
        this.emitEvent('init', { instance: this });
    }

    protected toggleMaximize(): void {
        // Meaningful for inline containers; kept for DOM/API parity.
        this.maximized.update((value) => !value);
    }

    // ── Close-on-tap (2.x closeOnTap) ─────────────────────────────────────
    // Rides POINTER events, never the synthesized mouse burst iOS fires
    // ~300ms after a tap: that burst can land on the freshly opened
    // overlay (same screen point as the trigger) and close the gallery
    // right after it opened — the reopen bounce.

    protected onOuterPointerDown(event: PointerEvent): void {
        this.mouseDownOnSlide = isSlideElement(event.target);
    }

    protected onOuterPointerMove(): void {
        this.mouseDownOnSlide = false;
    }

    protected onOuterPointerUp(event: PointerEvent): void {
        if (
            this.settings().closeOnTap &&
            this.mouseDownOnSlide &&
            isSlideElement(event.target)
        ) {
            this.closeGallery();
        }
    }

    // ── Open/close machinery ──────────────────────────────────────────────

    private openOverlay(): void {
        if (!isPlatformBrowser(this.platformId)) {
            // SSR: the closed gallery renders only its triggers.
            return;
        }
        this.phase.set('pre-open');
        this.attachOverlay();
        // The entrance measures the just-shown DOM (computeOrigin reads
        // the outer's rect). On the FIRST open the portal attach renders
        // the view; on a persistent-overlay REOPEN nothing does — the
        // container would still be display:none (no lg-show committed
        // yet), every rect would read 0×0, and the degenerate guard
        // would silently downgrade the flight to the fade. The portal's
        // EMBEDDED view must be flushed — it hangs off the parent view
        // hierarchy, so the component's own ChangeDetectorRef misses it.
        this.portalViewRef?.detectChanges();
        this.runEntrance();
    }

    private attachOverlay(): void {
        if (this.overlayRef || this.domOutlet) {
            // Reopen on the persistent overlay: only the scroll lock
            // re-arms (the tree never left the DOM).
            this.scrollStrategy?.enable();
            return;
        }
        const portal = new TemplatePortal(
            this.galleryTpl(),
            this.viewContainerRef,
        );
        const container = this.container();
        if (container && !this.isBodyContainer()) {
            // Inline gallery (2.x `container`): render into the given
            // element — no global overlay, no scroll blocking.
            this.domOutlet = new DomPortalOutlet(container);
            this.portalViewRef = this.domOutlet.attach(portal);
            return;
        }
        // CDK overlay by design: global position + scroll blocking replace
        // the hand-rolled portal/body-lock pair from the React outlet.
        this.scrollStrategy = this.overlay.scrollStrategies.block();
        this.overlayRef = this.overlay.create({
            positionStrategy: this.overlay.position().global(),
            scrollStrategy: this.scrollStrategy,
        });
        this.portalViewRef = this.overlayRef.attach(portal);
    }

    private detachOverlay(): void {
        this.overlayRef?.dispose();
        this.overlayRef = null;
        this.domOutlet?.dispose();
        this.domOutlet = null;
        this.scrollStrategy = null;
        this.portalViewRef = null;
    }

    /** Entrance timeline, once the overlay is in the DOM (2.x class order). */
    private runEntrance(): void {
        const settings = this.settings();
        this.contentOffsets.set(this.measureOffsets());

        // Belt for unmount-mid-gesture leaks: no gesture can be live at
        // open, so a lingering seam claim or pointer record is stale.
        this.runtime.gestureSeam.claim(null);
        this.runtime.gestureSeam.pointers = [];

        const currentIndex = this.store.currentIndex();
        const origin = this.computeOrigin(currentIndex);
        const transform = origin?.transform ?? null;
        this.usedZoom = transform !== null;
        this.runtime.zoomOriginOpen.set(this.usedZoom);
        this.useStartClass.set(transform === null);
        if (origin) {
            this.originAnim.set({
                index: currentIndex,
                transform: origin.transform,
                imageSize: origin.imageSize,
                boxes: origin.boxes,
                region: origin.region,
                dummySrc: origin.dummySrc,
                stage: 'init',
            });
            this.timers.set(() => {
                this.zoomFromImage.set(true);
                this.originAnim.update(
                    (anim) => anim && { ...anim, stage: 'armed' },
                );
            }, 10);
            this.timers.set(() => {
                this.originAnim.update(
                    (anim) => anim && { ...anim, stage: 'run' },
                );
                const land = () => {
                    this.originSettle = null;
                    this.originAnim.set(null);
                    this.runtime.zoomOriginOpen.set(false);
                    // 2.x adds lg-visible once the start animation lands —
                    // the zoom-from-origin path was missing it entirely.
                    this.visible.set(true);
                };
                // Land on the flight's own transitionend (fixed offset as
                // the no-transition fallback): the transition starts at
                // the first style recalc after the transform reset, which
                // the gallery's first layout can push past the offset — a
                // cached image mounted on the offset swaps in over the
                // still-scaling thumb.
                const flying = this.outerEl()?.nativeElement.querySelector(
                    '.lg-item.lg-current',
                );
                if (flying) {
                    this.originSettle = onTransitionSettle(
                        flying,
                        'transform',
                        settings.startAnimationDuration + 100,
                        land,
                    );
                } else {
                    this.timers.set(land, settings.startAnimationDuration);
                }
            }, 110);
        }

        this.timers.set(() => this.phase.set('opening'), 10);
        this.timers.set(() => {
            this.phase.set('open');
            if (!this.usedZoom) {
                this.visible.set(true);
            }
        }, 10 + settings.backdropDuration);
        this.timers.set(
            () => this.componentsOpen.set(true),
            settings.zoomFromOrigin ? 100 : settings.backdropDuration,
        );

        if (this.isBodyContainer()) {
            this.applyBodyState(settings);
        }
        this.bindOpenListeners(settings);

        if (settings.trapFocus && this.isBodyContainer()) {
            // Remember where focus came from; restored when the overlay
            // detaches (dialog pattern). Tab cycling is `cdkTrapFocus`'s job.
            this.returnFocus =
                document.activeElement instanceof HTMLElement
                    ? document.activeElement
                    : null;
            this.containerEl()?.nativeElement.focus({ preventScroll: true });
        }
        this.emitEvent('afterOpen', undefined);
    }

    private beginClose(): void {
        const settings = this.settings();
        this.clearOriginSettle();
        this.emitEvent('beforeClose', undefined);
        this.unbindOpenListeners();
        this.removeBodyState();
        this.phase.set('closing');
        this.visible.set(false);
        this.componentsOpen.set(false);
        this.barsHidden.set(false);

        const origin = this.usedZoom
            ? this.computeOrigin(this.store.currentIndex())
            : null;
        // Fly back to the thumbnail, or shrink about the stage centre when
        // there is nothing to fly to (hidden or collapsed trigger, no
        // lgSize, no trigger elements, zoomFromOrigin off).
        this.originAnim.set({
            index: this.store.currentIndex(),
            transform: origin?.transform ?? getCenterCloseTransform(),
            imageSize: origin?.imageSize,
            boxes: origin?.boxes,
            region: origin?.region,
            dummySrc: origin?.dummySrc,
            stage: 'run',
            closing: true,
            toCenter: !origin,
        });
        this.zoomFromImage.set(true);
        const closeDuration = Math.max(
            settings.startAnimationDuration,
            settings.backdropDuration,
        );

        this.timers.set(() => this.finishClose(), closeDuration + 100);
    }

    private finishClose(): void {
        this.phase.set('closed');
        this.originAnim.set(null);
        this.runtime.zoomOriginOpen.set(false);
        this.zoomFromImage.set(false);
        this.useStartClass.set(false);
        this.contentOffsets.set(null);
        this.usedZoom = false;
        if (this.returnFocus?.isConnected) {
            this.returnFocus.focus({ preventScroll: true });
        }
        this.returnFocus = null;
        // v2 parity: the overlay stays attached — the container hides via
        // the dropped lg-show class; only the scroll lock releases.
        // Disposal belongs to ngOnDestroy.
        this.scrollStrategy?.disable();
        this.emitEvent('afterClose', undefined);
    }

    // ── Body/document state (CSS parity classes; CDK owns scroll lock) ────

    private applyBodyState(settings: CoreSettings): void {
        document.documentElement.classList.add('lg-on');
        if (settings.hideScrollbar) {
            document.body.classList.add('lg-overlay-open');
        }
    }

    private removeBodyState(): void {
        document.documentElement.classList.remove('lg-on');
        document.body.classList.remove('lg-overlay-open');
    }

    // ── Document/window listeners while open ──────────────────────────────

    private bindOpenListeners(settings: CoreSettings): void {
        // ESC close (2.x escKey) + arrow navigation (2.x keyPress). Tab
        // cycling is handled by `cdkTrapFocus` on the overlay.
        this.keydownListener = (event: KeyboardEvent) => {
            if (this.settings().escKey && event.key === 'Escape') {
                event.preventDefault();
                this.closeGallery();
            }
            if (this.settings().keyPress && this.store.slidesCount() > 1) {
                // Physical arrows follow the reading direction.
                const rtl = this.settings().direction === 'rtl';
                if (event.key === 'ArrowLeft') {
                    event.preventDefault();
                    if (rtl) {
                        this.nextSlide();
                    } else {
                        this.prevSlide();
                    }
                } else if (event.key === 'ArrowRight') {
                    event.preventDefault();
                    if (rtl) {
                        this.prevSlide();
                    } else {
                        this.nextSlide();
                    }
                }
            }
        };
        document.addEventListener('keydown', this.keydownListener);

        // Mousewheel navigation, throttled to one slide per second (2.x
        // parity). Non-passive on purpose: the gallery owns the wheel while
        // open; the page behind must not scroll.
        const wheelTarget = this.outerEl()?.nativeElement ?? null;
        if (wheelTarget) {
            this.wheelListener = (event: WheelEvent) => {
                if (
                    !this.settings().mousewheel ||
                    this.store.slidesCount() < 2 ||
                    !event.deltaY
                ) {
                    return;
                }
                event.preventDefault();
                const now = Date.now();
                if (now - this.lastWheelAt < 1000) {
                    return;
                }
                this.lastWheelAt = now;
                if (event.deltaY > 0) {
                    this.nextSlide();
                } else {
                    this.prevSlide();
                }
            };
            wheelTarget.addEventListener('wheel', this.wheelListener, {
                passive: false,
            });
            this.wheelTarget = wheelTarget;
        }

        // 2.x containerResize: re-measure the media position and notify.
        this.resizeListener = () => {
            this.contentOffsets.set(this.measureOffsets());
            this.emitEvent('containerResize', {
                index: this.store.currentIndex(),
            });
        };
        window.addEventListener('resize', this.resizeListener);

        this.armHideBars(settings);
    }

    private unbindOpenListeners(): void {
        if (this.keydownListener) {
            document.removeEventListener('keydown', this.keydownListener);
            this.keydownListener = null;
        }
        if (this.wheelTarget && this.wheelListener) {
            this.wheelTarget.removeEventListener('wheel', this.wheelListener);
        }
        this.wheelTarget = null;
        this.wheelListener = null;
        if (this.resizeListener) {
            window.removeEventListener('resize', this.resizeListener);
            this.resizeListener = null;
        }
        this.clearHideBars();
    }

    /**
     * `hideBarsDelay` idle behavior (2.x `hideBars`): `showBarsAfter` ms
     * after opening, hide the toolbar/controls after `hideBarsDelay` ms of
     * inactivity; any mouse/touch activity on the gallery shows them again.
     */
    private armHideBars(settings: CoreSettings): void {
        if (settings.hideBarsDelay <= 0) {
            return;
        }
        this.hideBarsArmTimer = setTimeout(() => {
            this.hideBarsArmTimer = null;
            const outer = this.outerEl()?.nativeElement;
            if (!outer) {
                return;
            }
            const onActivity = (): void => {
                this.barsHidden.set(false);
                if (this.hideBarsTimer !== null) {
                    clearTimeout(this.hideBarsTimer);
                }
                this.hideBarsTimer = setTimeout(
                    () => this.barsHidden.set(true),
                    this.settings().hideBarsDelay,
                );
            };
            this.activityTarget = outer;
            this.activityListener = onActivity;
            HIDE_BARS_ACTIVITY_EVENTS.forEach((eventName) =>
                outer.addEventListener(eventName, onActivity),
            );
            onActivity();
        }, settings.showBarsAfter);
    }

    private clearHideBars(): void {
        if (this.hideBarsArmTimer !== null) {
            clearTimeout(this.hideBarsArmTimer);
            this.hideBarsArmTimer = null;
        }
        if (this.hideBarsTimer !== null) {
            clearTimeout(this.hideBarsTimer);
            this.hideBarsTimer = null;
        }
        if (this.activityTarget && this.activityListener) {
            const target = this.activityTarget;
            const listener = this.activityListener;
            HIDE_BARS_ACTIVITY_EVENTS.forEach((eventName) =>
                target.removeEventListener(eventName, listener),
            );
        }
        this.activityTarget = null;
        this.activityListener = null;
    }

    // ── Measurements (zoom-from-origin + media position) ──────────────────

    /** Toolbar, caption and thumbnail-strip offsets for media (2.x parity). */
    private measureOffsets(): { top: number; bottom: number } {
        // mediumZoom overrides the measurement entirely via the layout seam.
        if (this.mediaPositionOverride) {
            return this.mediaPositionOverride();
        }
        if (this.settings().allowMediaOverlap) {
            return { top: 0, bottom: 0 };
        }
        const outer = this.outerEl()?.nativeElement;
        const top = this.toolbarEl()?.nativeElement.clientHeight ?? 0;
        const caption = outer?.querySelector<HTMLElement>(
            '.lg-components .lg-sub-html',
        );
        const captionHeight =
            this.settings().defaultCaptionHeight || caption?.clientHeight || 0;
        // 2.x reserves the thumbnail strip as well as the caption, so the
        // media centers in the space left between the bars.
        const thumbs = outer?.querySelector<HTMLElement>('.lg-thumb-outer');
        const bottom = (thumbs?.clientHeight ?? 0) + captionHeight;
        return { top, bottom };
    }

    /**
     * The element a flight is measured from: the trigger's img, else the
     * trigger itself. Null for an explicit `originRect`, which has no
     * thumbnail a feature could read.
     */
    private getOriginTrigger(index: number): HTMLElement | null {
        if (this.originRect()) {
            return null;
        }
        const element = this.runtime.registrations()[index]?.element;
        return element ? element.querySelector('img') ?? element : null;
    }

    /** Zoom-from-origin rect: `originRect` input or the trigger element. */
    private getOriginRect(index: number): RectLike | null {
        const explicit = this.originRect();
        if (explicit) {
            return isUsableOriginRect(explicit) ? explicit : null;
        }
        const target = this.getOriginTrigger(index);
        if (!target) {
            return null;
        }
        const rect = target.getBoundingClientRect();
        // A hidden or collapsed trigger (a collage's overflow items behind a
        // "+N photos" tile) measures 0×0 at the viewport origin: no flight,
        // the caller falls back to the centred animation.
        if (!isUsableOriginRect(rect)) {
            return null;
        }
        return {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
        };
    }

    private computeOrigin(index: number): OriginFlight | null {
        const settings = this.settings();
        if (!settings.zoomFromOrigin) {
            return null;
        }
        const item = this.items()[index];
        const outer = this.outerEl()?.nativeElement;
        if (!item?.lgSize || !outer) {
            return null;
        }
        const triggerRect = this.getOriginRect(index);
        if (!triggerRect) {
            return null;
        }
        const natural = parseImageSize(item.lgSize, window.innerWidth);
        if (!natural) {
            return null;
        }
        const rect = outer.getBoundingClientRect();
        const containerRect = {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
        };
        const { top, bottom } = this.measureOffsets();
        const imageSize = fitImageSize(
            natural,
            containerRect.width,
            containerRect.height - (top + bottom),
        );
        // Degenerate measurement (zero-sized/hidden viewport, offsets
        // taller than the stage): the shared math would emit a mirrored
        // flight — fall back to the startClass fade instead.
        if (imageSize.width <= 0 || imageSize.height <= 0) {
            return null;
        }
        // A feature's flight for the trigger (origin crop) replaces the
        // built-in one; the dummy still flies at the fitted box.
        const override = this.originFlightOverride?.({
            index,
            trigger: this.getOriginTrigger(index),
            triggerRect,
            containerRect,
            top,
            bottom,
            imageSize,
        });
        if (override) {
            return { ...override, imageSize };
        }
        return {
            transform: getOriginTransform({
                triggerRect,
                containerRect,
                top,
                bottom,
                imageSize,
            }),
            // The dummy flies at this box: capped at the natural size, so
            // an image smaller than the stage never flies stage-sized.
            imageSize,
        };
    }

    // ── Slide transition timeline (2.x makeSlideAnimation) ────────────────

    private onIndexCommit(open: boolean, current: number): void {
        const fromTouch = this.fromTouch;
        this.fromTouch = false;
        if (!open) {
            this.prevShown = null;
            this.timeline.set({
                shownIndex: current,
                positions: {},
                noTrans: false,
                progressIndex: null,
            });
            return;
        }
        const previous = this.prevShown;
        this.prevShown = current;
        if (previous === null || previous === current) {
            this.timeline.update((tl) => ({ ...tl, shownIndex: current }));
            return;
        }
        if (!this.store.transitioning()) {
            // Index changed without animation (e.g. slides input shrank).
            this.timeline.set({
                shownIndex: current,
                positions: {},
                noTrans: false,
                progressIndex: null,
            });
            return;
        }
        const direction =
            this.store.slideDirection() ??
            (current > previous ? 'next' : 'prev');
        if (fromTouch) {
            this.runTouchTransition(previous, current, direction);
            return;
        }
        this.runTransition(previous, current, direction);
    }

    /**
     * 2.x fromTouch path (React counterpart: `runTouchTransition`): slides
     * are already positioned by the drag — switch lg-current immediately
     * (no lg-no-trans / 50ms phase) and keep only the incoming-side
     * neighbor positioned.
     */
    private runTouchTransition(
        from: number,
        to: number,
        direction: SlideDirection,
    ): void {
        this.emitEvent('beforeSlide', {
            index: to,
            prevIndex: from,
            fromTouch: true,
            fromThumb: false,
        });
        const count = this.store.slidesCount();
        const loop = this.store.loop();
        const positions: Record<number, 'prev' | 'next'> = {};
        if (direction === 'prev') {
            let neighbor = to + 1;
            if (neighbor >= count) {
                neighbor = loop && count > 2 ? 0 : -1;
            }
            if (neighbor >= 0 && neighbor !== to) {
                positions[neighbor] = 'next';
            }
        } else {
            let neighbor = to - 1;
            if (neighbor < 0) {
                neighbor = loop && count > 2 ? count - 1 : -1;
            }
            if (neighbor >= 0 && neighbor !== to) {
                positions[neighbor] = 'prev';
            }
        }
        this.timeline.set({
            shownIndex: to,
            positions,
            noTrans: false,
            progressIndex: null,
        });
        this.timers.set(() => {
            this.store.dispatch({ type: 'TRANSITION_END' });
            this.emitEvent('afterSlide', {
                index: to,
                prevIndex: from,
                fromTouch: true,
                fromThumb: false,
            });
        }, this.settings().speed + 100);
    }

    private runTransition(
        from: number,
        to: number,
        direction: SlideDirection,
    ): void {
        const settings = this.settings();
        const start = (): void => {
            this.timeline.set({
                shownIndex: from,
                positions: {
                    [to]: direction === 'next' ? 'next' : 'prev',
                    [from]: direction === 'next' ? 'prev' : 'next',
                },
                noTrans: true,
                progressIndex: from,
            });
            this.timers.set(() => {
                this.timeline.update((tl) => ({
                    ...tl,
                    shownIndex: to,
                    noTrans: false,
                }));
            }, 50);
            this.timers.set(() => {
                this.timeline.update((tl) => ({
                    ...tl,
                    progressIndex: null,
                }));
                this.store.dispatch({ type: 'TRANSITION_END' });
                this.emitEvent('afterSlide', {
                    index: to,
                    prevIndex: from,
                    fromTouch: false,
                    fromThumb: false,
                });
            }, settings.speed + 100 + settings.slideDelay);
        };
        this.emitEvent('beforeSlide', {
            index: to,
            prevIndex: from,
            fromTouch: false,
            fromThumb: false,
        });
        if (settings.slideDelay > 0) {
            this.timeline.update((tl) => ({ ...tl, progressIndex: from }));
            this.timers.set(start, settings.slideDelay);
        } else {
            start();
        }
    }
}
