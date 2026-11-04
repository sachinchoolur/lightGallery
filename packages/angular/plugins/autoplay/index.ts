import {
    autoplayDefaultIcons,
    getKenBurnsExit,
    getKenBurnsOrigin,
    getKenBurnsScale,
    getKenBurnsTransform,
    KEN_BURNS_SCALE,
} from '@lightgallery/headless';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    Injectable,
    signal,
    untracked,
} from '@angular/core';
import {
    LG_FEATURE_INIT,
    LG_PLUGIN_CONTEXT,
    LgCiComponent,
    resolveIconSlot,
    runSprings,
    type LgFeature,
} from '@lightgallery/angular';

/**
 * Autoplay feature (2.x `lg-autoplay`): slideshow timer with progress bar.
 * The toolbar button and the timer service talk over the event bus;
 * run-state is mirrored to the `lg-show-autoplay` outer class (2.x parity,
 * drives the progress-bar CSS).
 */

export interface AutoplaySettings {
    /** Enable the autoplay feature. */
    autoplay: boolean;
    /** Start the slideshow as soon as the first slide loads. */
    slideShowAutoplay: boolean;
    /**
     * Time (ms) between transitions (added to `speed`). The countdown
     * starts once the slide on screen has loaded, so a slow connection
     * never advances past an image before it is visible.
     */
    slideShowInterval: number;
    /** Show the progress bar. */
    progressBar: boolean;
    /** Keep the slideshow running after user navigation. */
    forceSlideShowAutoplay: boolean;
    /** Show the play/pause toolbar button. */
    autoplayControls: boolean;
    /**
     * Ken Burns during the slideshow: while a slide dwells, its photo
     * scales from 1 to 1.06 about the item's `focalPoint` (the centre
     * when unset), so the show drifts toward what matters. A touch, a
     * drag or a stop eases it back instead of snapping. Off under
     * reduced motion.
     * @version 3.3
     * See <a href="/docs/settings/#kenBurns">kenBurns</a>.
     */
    kenBurns: boolean;
    /**
     * @deprecated Set these labels on the core `strings` object instead —
     * an explicitly set key here still wins (alias).
     */
    autoplayPluginStrings?: { toggleAutoplay?: string };
}

export const autoplaySettings: AutoplaySettings = {
    autoplay: true,
    slideShowAutoplay: false,
    slideShowInterval: 5000,
    progressBar: true,
    forceSlideShowAutoplay: false,
    autoplayControls: true,
    kenBurns: false,
};

const TOGGLE_EVENT = 'lg-autoplay-toggle';
/**
 * Timer → progress bar: a countdown started (`counting`), or the timer is
 * holding at zero for the slide on screen to load.
 */
const CYCLE_EVENT = 'lg-autoplay-cycle';

interface AutoplayCycleDetail {
    counting: boolean;
}

type AutoplayResolved = AutoplaySettings & { speed: number; motion: string };

/**
 * A photo drifting through its dwell (Ken Burns): the slide and its
 * photo, the frame loop while the dwell runs, the scale it has reached,
 * and the exit spring once something interrupts it.
 */
interface KenBurnsRun {
    index: number;
    /** The photo, once the frame loop has found it. */
    img: HTMLElement | null;
    raf: number | null;
    scale: number;
    cancelExit: (() => void) | null;
}

@Component({
    selector: 'lg-autoplay-button',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LgCiComponent],
    template: `
        @if (settings().autoplay && settings().autoplayControls) {
        <button
            type="button"
            class="lg-autoplay-button lg-icon lg-icon-custom"
            [attr.aria-label]="
                settings().autoplayPluginStrings?.toggleAutoplay ??
                coreStrings().toggleAutoplay
            "
            (click)="ctx.events.emit(TOGGLE, undefined)"
        >
            <lg-ci
                [slot]="customIcon()"
                [names]="['autoplayPlay', 'autoplayPause']"
                [icons]="defaultIcons"
            />
        </button>
        }
    `,
})
export class LgAutoplayButtonComponent {
    protected readonly ctx = inject(LG_PLUGIN_CONTEXT);
    protected readonly customIcon = computed(() =>
        resolveIconSlot(this.ctx.icons?.(), ['autoplayPlay', 'autoplayPause']),
    );
    protected readonly defaultIcons = autoplayDefaultIcons;
    protected readonly settings = computed(
        () => this.ctx.settings() as unknown as AutoplayResolved,
    );
    protected readonly coreStrings = computed(
        () => this.ctx.settings().strings,
    );
    protected readonly TOGGLE = TOGGLE_EVENT;
}

@Component({
    selector: 'lg-autoplay-progress',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (settings().autoplay && settings().progressBar) {
        <div
            class="lg-progress-bar"
            [class.lg-start]="running() && counting() && armed()"
        >
            <!-- Recreating the element restarts the width transition
                     each cycle (the React key={cycle} trick). -->
            @for (cycle of [cycle()]; track cycle) {
            <div
                class="lg-progress"
                [style.transition]="
                    running() && counting()
                        ? 'width ' + duration() + 'ms ease 0s'
                        : null
                "
            ></div>
            }
        </div>
        }
    `,
})
export class LgAutoplayProgressComponent {
    private readonly ctx = inject(LG_PLUGIN_CONTEXT);
    protected readonly settings = computed(
        () => this.ctx.settings() as unknown as AutoplayResolved,
    );
    protected readonly running = signal(false);
    // False while the timer waits for the slide on screen to load: the
    // bar sits at zero until the countdown really starts.
    protected readonly counting = signal(false);
    protected readonly cycle = signal(0);
    // Two-phase start: the remounted bar must PAINT at width 0 before
    // lg-start lands — a fresh element has no prior style, so flipping
    // the class in the same frame renders the bar full instead of
    // animating (2.x staged this with a 20ms timer).
    protected readonly armed = signal(false);
    protected readonly duration = computed(
        () => this.settings().speed + this.settings().slideShowInterval,
    );

    constructor() {
        let armTimer: ReturnType<typeof setTimeout> | null = null;
        const rearm = () => {
            this.armed.set(false);
            if (armTimer !== null) {
                clearTimeout(armTimer);
                armTimer = null;
            }
            if (!this.running() || !this.counting()) {
                return;
            }
            armTimer = setTimeout(() => {
                this.armed.set(true);
                armTimer = null;
            }, 20);
        };
        const offs = [
            this.ctx.events.on('autoplayStart', () => {
                this.running.set(true);
                rearm();
            }),
            this.ctx.events.on('autoplayStop', () => {
                this.running.set(false);
                this.counting.set(false);
                rearm();
            }),
            this.ctx.events.on(CYCLE_EVENT, (detail) => {
                this.counting.set((detail as AutoplayCycleDetail).counting);
                this.cycle.update((value) => value + 1);
                rearm();
            }),
        ];
        inject(DestroyRef).onDestroy(() => {
            offs.forEach((off) => off());
            if (armTimer !== null) {
                clearTimeout(armTimer);
            }
        });
    }
}

/** The slideshow timer (React `useAutoplayPlugin` twin). */
@Injectable()
export class LgAutoplayService {
    private readonly ctx = inject(LG_PLUGIN_CONTEXT);
    private timer: ReturnType<typeof setTimeout> | null = null;
    private running = false;
    /** Index the countdown waits on; its slide has not loaded yet. */
    private waitingFor: number | null = null;
    private fromAuto = false;
    private pausedOnDrag = false;
    private pausedOnSlideChange = false;
    /** The dwell drift (`kenBurns`) on the slide on screen. */
    private kenBurns: KenBurnsRun | null = null;
    /**
     * The drift the advance left on the departing slide: it keeps its
     * scale through the flight and is cleared once the slide has gone,
     * so nothing snaps while it is still in view.
     */
    private departing: KenBurnsRun | null = null;
    /** A drift easing back on its exit spring, and the dwell waiting on it. */
    private exiting: KenBurnsRun | null = null;
    private pendingKenBurns: number | null = null;

    // Narrow computeds: the effect must re-run only when these BOOLEANS
    // change, never per state/settings object identity (a re-run tears the
    // running show down through its cleanup).
    private readonly enabled = computed(
        () => (this.ctx.settings() as unknown as AutoplayResolved).autoplay,
    );
    private readonly open = computed(() => this.ctx.state().open);

    constructor() {
        effect((onCleanup) => {
            if (!this.enabled() || !this.open()) {
                return;
            }
            untracked(() => this.bind(onCleanup));
        });
        inject(DestroyRef).onDestroy(() => {
            this.clearAllKenBurns();
            this.stop();
        });
    }

    private settings(): AutoplayResolved {
        return untracked(this.ctx.settings) as unknown as AutoplayResolved;
    }

    private freezeKenBurns(run: KenBurnsRun): KenBurnsRun {
        if (run.raf !== null) {
            cancelAnimationFrame(run.raf);
            run.raf = null;
        }
        return run;
    }

    private clearKenBurns(run: KenBurnsRun): void {
        this.freezeKenBurns(run);
        const cancelExit = run.cancelExit;
        run.cancelExit = null;
        cancelExit?.();
        if (run.img) {
            run.img.style.transform = '';
            run.img.style.transformOrigin = '';
            run.img.style.willChange = '';
        }
        if (this.kenBurns === run) {
            this.kenBurns = null;
        }
        if (this.departing === run) {
            this.departing = null;
        }
        if (this.exiting === run) {
            this.exiting = null;
            this.pendingKenBurns = null;
        }
    }

    private clearAllKenBurns(): void {
        for (const run of [this.kenBurns, this.departing, this.exiting]) {
            if (run) {
                this.clearKenBurns(run);
            }
        }
        this.pendingKenBurns = null;
    }

    /**
     * Start the drift on the slide at `index`: the photo scales toward
     * the item's focal point over the cycle, one style write per frame.
     * Off under reduced motion. The slide is the current one, or the one
     * arriving as the advance's next.
     */
    private startKenBurns(index: number): void {
        const cfg = this.settings();
        if (!cfg.kenBurns || cfg.motion === 'reduced') {
            return;
        }
        if (this.kenBurns?.index === index) {
            return;
        }
        // The slide's photo is still easing back from the last dwell (a
        // drag paused the show and the release resumed it): the new dwell
        // starts from rest once the exit lands, not over it.
        if (this.exiting?.index === index) {
            this.pendingKenBurns = index;
            return;
        }
        if (this.kenBurns) {
            if (this.departing) {
                this.clearKenBurns(this.departing);
            }
            this.departing = this.freezeKenBurns(this.kenBurns);
            this.kenBurns = null;
        }
        const run: KenBurnsRun = {
            index,
            img: null,
            raf: null,
            scale: 1,
            cancelExit: null,
        };
        this.kenBurns = run;
        const dwell = cfg.speed + cfg.slideShowInterval;
        // The slide is the current one, or the one arriving as the
        // advance's next; at the advance's own instant the framework may
        // not have given it its place yet, so the loop looks again each
        // frame until it is there. The dwell is timed on the frame clock
        // from the frame that finds the photo.
        const resolve = (): boolean => {
            const state = untracked(this.ctx.state);
            const slide =
                index === state.currentIndex
                    ? this.ctx.refs.getCurrentSlide()
                    : this.ctx.refs
                          .getOuter()
                          ?.querySelector<HTMLElement>(
                              '.lg-item.lg-next-slide',
                          );
            const img = slide?.querySelector<HTMLElement>('.lg-object');
            if (!img) {
                return false;
            }
            run.img = img;
            img.style.transformOrigin = getKenBurnsOrigin(
                untracked(this.ctx.items)[index]?.focalPoint,
            );
            // The layer hint lives on the photo while the drift runs only
            // (inline: the framework owns the class attribute); a
            // permanent layer on every full-size photo would cost memory.
            img.style.willChange = 'transform';
            return true;
        };
        let startedAt: number | null = null;
        const tick = (now: number): void => {
            run.raf = null;
            if (!run.img && !resolve()) {
                run.raf = requestAnimationFrame(tick);
                return;
            }
            startedAt ??= now;
            run.scale = getKenBurnsScale(now - startedAt, dwell);
            run.img!.style.transform = getKenBurnsTransform(run.scale);
            if (run.scale < KEN_BURNS_SCALE) {
                run.raf = requestAnimationFrame(tick);
            }
        };
        resolve();
        run.raf = requestAnimationFrame(tick);
    }

    /**
     * Ease the photo back to rest on the drift spring, from wherever the
     * dwell left it, instead of snapping: a touch, a drag, a stop.
     */
    private exitKenBurns(): void {
        const run = this.kenBurns;
        if (!run) {
            return;
        }
        this.kenBurns = null;
        this.pendingKenBurns = null;
        this.freezeKenBurns(run);
        const img = run.img;
        if (!img || run.scale <= 1 || run.cancelExit) {
            this.clearKenBurns(run);
            return;
        }
        if (this.exiting) {
            this.clearKenBurns(this.exiting);
        }
        this.exiting = run;
        const cancel = runSprings(
            [getKenBurnsExit(run.scale)],
            ([scale]) => {
                img.style.transform = getKenBurnsTransform(scale!);
            },
            () => {
                // The dwell waiting on this exit, read before the clear
                // drops it with the run.
                const pending = this.pendingKenBurns;
                this.clearKenBurns(run);
                // Only while the show still dwells on that slide: a show
                // that moved on starts the next slide's drift itself.
                if (
                    pending !== null &&
                    this.running &&
                    pending === untracked(this.ctx.state).currentIndex
                ) {
                    this.startKenBurns(pending);
                }
            },
            { elements: [img] },
        );
        run.cancelExit = () => {
            cancel();
        };
    }

    private clearTimer(): void {
        if (this.timer !== null) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        this.waitingFor = null;
    }

    /** Count the dwell of the slide at `index` down, its drift with it. */
    private countdown(index: number): void {
        this.clearTimer();
        const cfg = this.settings();
        this.timer = setTimeout(() => {
            this.timer = null;
            this.advance();
        }, cfg.speed + cfg.slideShowInterval);
        this.ctx.events.emit(CYCLE_EVENT, { counting: true });
        this.startKenBurns(index);
    }

    // Arm the countdown for the slide at `index`. A slide still loading
    // holds it (and the bar at zero) until its slideItemLoad arrives, so a
    // slow connection never skips past images the viewer has not seen.
    private schedule(index: number): void {
        this.clearTimer();
        if (untracked(this.ctx.state).loadedSlides.has(index)) {
            this.countdown(index);
            return;
        }
        this.waitingFor = index;
        this.ctx.events.emit(CYCLE_EVENT, { counting: false });
    }

    private advance(): void {
        const state = untracked(this.ctx.state);
        // Mid-transition (a tiny interval, or a long slideDelay) the core
        // ignores navigation; try again after another cycle.
        if (state.transitioning) {
            this.countdown(state.currentIndex);
            return;
        }
        const next =
            state.currentIndex + 1 < state.slidesCount
                ? state.currentIndex + 1
                : 0;
        this.fromAuto = true;
        this.ctx.emit('autoplay', { index: next });
        this.ctx.actions.fly(next, 'next');
        if (this.running) {
            this.schedule(next);
        }
    }

    private stop(): void {
        if (!this.running) {
            return;
        }
        this.running = false;
        this.clearTimer();
        this.exitKenBurns();
        this.ctx.layout.setOuterClass('lg-show-autoplay', false);
        this.ctx.emit('autoplayStop', {
            index: untracked(this.ctx.state).currentIndex,
        });
    }

    private start(): void {
        if (this.running) {
            return;
        }
        this.running = true;
        this.ctx.layout.setOuterClass('lg-show-autoplay', true);
        const index = untracked(this.ctx.state).currentIndex;
        this.ctx.emit('autoplayStart', { index });
        this.schedule(index);
    }

    private bind(onCleanup: (fn: () => void) => void): void {
        const events = this.ctx.events;
        const pause = (): void => {
            if (this.running) {
                this.stop();
                this.pausedOnDrag = true;
            }
        };
        const resume = (): void => {
            if (this.pausedOnDrag) {
                this.pausedOnDrag = false;
                this.start();
            }
        };
        // A touch on the outer pauses the show until it lifts. Read on
        // the document: the outer may not be mounted when this binds.
        const onTouchDown = (event: PointerEvent): void => {
            const outer = this.ctx.refs.getOuter();
            if (
                event.pointerType !== 'mouse' &&
                outer?.contains(event.target as Node)
            ) {
                pause();
            }
        };
        const onTouchUp = (event: PointerEvent): void => {
            if (event.pointerType !== 'mouse') {
                resume();
            }
        };
        document.addEventListener('pointerdown', onTouchDown);
        window.addEventListener('pointerup', onTouchUp);
        window.addEventListener('pointercancel', onTouchUp);
        const offs = [
            events.on(TOGGLE_EVENT, () => {
                if (this.running) {
                    this.stop();
                } else {
                    this.start();
                }
            }),
            // Pause during drags (the gesture code raises dragStart for a
            // mouse) and under a touch; resume after.
            events.on('dragStart', pause),
            events.on('dragEnd', resume),
            // User-initiated navigation stops the show unless forced.
            events.on('beforeSlide', () => {
                if (!this.fromAuto && this.running) {
                    this.stop();
                    this.pausedOnSlideChange = true;
                } else {
                    this.pausedOnSlideChange = false;
                }
                this.fromAuto = false;
            }),
            events.on('afterSlide', () => {
                // The slide the advance left has gone: its drift goes
                // with it.
                const { currentIndex } = untracked(this.ctx.state);
                for (const run of [
                    this.departing,
                    this.kenBurns,
                    this.exiting,
                ]) {
                    if (run && run.index !== currentIndex) {
                        this.clearKenBurns(run);
                    }
                }
                if (
                    this.pausedOnSlideChange &&
                    !this.running &&
                    this.settings().forceSlideShowAutoplay
                ) {
                    this.pausedOnSlideChange = false;
                    this.start();
                }
            }),
            // The awaited slide settled (loaded, or failed and shows its
            // error message): start its countdown.
            events.on('slideItemLoad', (detail) => {
                if (this.running && this.waitingFor === detail.index) {
                    this.countdown(detail.index);
                }
            }),
        ];

        let startedFromLoad: (() => void) | null = null;
        if (this.settings().slideShowAutoplay) {
            startedFromLoad = events.on('slideItemLoad', () => {
                startedFromLoad?.();
                startedFromLoad = null;
                this.start();
            });
        }

        onCleanup(() => {
            offs.forEach((off) => off());
            document.removeEventListener('pointerdown', onTouchDown);
            window.removeEventListener('pointerup', onTouchUp);
            window.removeEventListener('pointercancel', onTouchUp);
            startedFromLoad?.();
            // The gallery closes or the show is torn down: nothing to
            // ease, the drift goes at once.
            this.clearAllKenBurns();
            this.stop();
        });
    }
}

export function withAutoplay(
    options: Partial<AutoplaySettings> = {},
): LgFeature<AutoplaySettings> {
    return {
        name: 'autoplay',
        defaults: autoplaySettings,
        options,
        slots: {
            toolbar: LgAutoplayButtonComponent,
            outer: LgAutoplayProgressComponent,
        },
        providers: [
            LgAutoplayService,
            {
                provide: LG_FEATURE_INIT,
                useExisting: LgAutoplayService,
                multi: true,
            },
        ],
    };
}
