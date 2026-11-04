import {
    autoplayDefaultIcons,
    getKenBurnsExit,
    getKenBurnsOrigin,
    getKenBurnsScale,
    getKenBurnsTransform,
    KEN_BURNS_SCALE,
} from '@lightgallery/headless';
import { lGEvents, SlideItemLoadDetail } from '../../lg-events';
import { runSprings } from '../../lg-spring-runner';
import { LightGallery } from '../../lightgallery';
import { AutoplaySettings, autoplaySettings } from './lg-autoplay-settings';

/**
 * A photo drifting through its dwell (Ken Burns): the slide and its
 * photo, the frame loop while the dwell runs, the scale it has reached,
 * and the exit spring once something interrupts it.
 */
interface KenBurnsRun {
    index: number;
    img: HTMLElement;
    raf: number | null;
    scale: number;
    cancelExit: (() => void) | null;
}

/**
 * Creates the autoplay plugin.
 * @param {object} element - lightGallery element
 */
export default class Autoplay {
    core: LightGallery;
    settings: AutoplaySettings;
    /** True while the slideshow runs (counting down, or waiting for the slide on screen to load). */
    running = false;
    fromAuto!: boolean;
    pausedOnTouchDrag!: boolean;
    pausedOnSlideChange!: boolean;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private progressTimer: ReturnType<typeof setTimeout> | null = null;
    /** Index the countdown waits on; the slide has not loaded yet. */
    private waitingFor: number | null = null;
    private startedFromLoad = false;
    /** The dwell drift on the slide on screen (`kenBurns`). */
    private kenBurns: KenBurnsRun | null = null;
    /**
     * The drift the autoplay advance left on the departing slide: it
     * keeps its scale through the flight and is cleared once the slide
     * has gone, so nothing snaps while it is still in view.
     */
    private departing: KenBurnsRun | null = null;
    /** A drift easing back on its exit spring, and the dwell waiting on it. */
    private exiting: KenBurnsRun | null = null;
    private pendingKenBurns: number | null = null;

    constructor(instance: LightGallery) {
        this.core = instance;

        // extend module default settings with lightGallery core settings
        this.settings = { ...autoplaySettings, ...this.core.settings };

        return this;
    }

    public init(): void {
        this.core.registerDefaultIcons(autoplayDefaultIcons);
        if (!this.settings.autoplay) {
            return;
        }

        // Identify if slide happened from autoplay
        this.fromAuto = true;

        // Identify if autoplay canceled from touch/drag
        this.pausedOnTouchDrag = false;

        this.pausedOnSlideChange = false;

        // append autoplay controls
        if (this.settings.autoplayControls) {
            this.controls();
        }

        // Create progress bar
        if (this.settings.progressBar) {
            this.core.outer.append(
                '<div class="lg-progress-bar"><div class="lg-progress"></div></div>',
            );
        }

        // Start autoplay once the first slide has loaded, and resume a
        // countdown that waits for the slide on screen to load. A slide
        // that failed to load settles the same way (vanilla fires
        // slideItemLoad on error), so a broken image never stalls the show.
        this.core.LGel.on(
            `${lGEvents.slideItemLoad}.autoplay`,
            (event: CustomEvent<SlideItemLoadDetail>) => {
                if (this.settings.slideShowAutoplay && !this.startedFromLoad) {
                    this.startedFromLoad = true;
                    this.startAutoPlay();
                    return;
                }
                if (this.running && this.waitingFor === event.detail.index) {
                    this.countdown(event.detail.index);
                }
            },
        );

        // Pause on a drag start (the core raises it for a mouse) and on
        // a touch, resume on their end. The touch is read on the outer:
        // a fullscreen gallery's outer is not inside the gallery element,
        // so a listener there never saw it.
        const pause = () => {
            if (this.running) {
                this.stopAutoPlay();
                this.pausedOnTouchDrag = true;
            }
        };
        const resume = () => {
            if (!this.running && this.pausedOnTouchDrag) {
                this.startAutoPlay();
                this.pausedOnTouchDrag = false;
            }
        };
        this.core.LGel.on(`${lGEvents.dragStart}.autoplay`, pause);
        this.core.LGel.on(`${lGEvents.dragEnd}.autoplay`, resume);
        this.core.outer.on('touchstart.lg.autoplay', pause);
        this.core.outer.on(
            'touchend.lg.autoplay touchcancel.lg.autoplay',
            resume,
        );

        this.core.LGel.on(`${lGEvents.beforeSlide}.autoplay`, () => {
            if (!this.fromAuto && this.running) {
                this.stopAutoPlay();
                this.pausedOnSlideChange = true;
            } else {
                this.pausedOnSlideChange = false;
            }
            this.fromAuto = false;
        });

        // restore autoplay if autoplay canceled from touchstart / dragstart
        this.core.LGel.on(`${lGEvents.afterSlide}.autoplay`, () => {
            // The slide the advance left has gone: its drift goes with it.
            for (const run of [this.departing, this.kenBurns, this.exiting]) {
                if (run && run.index !== this.core.index) {
                    this.clearKenBurns(run);
                }
            }
            if (
                this.pausedOnSlideChange &&
                !this.running &&
                this.settings.forceSlideShowAutoplay
            ) {
                this.startAutoPlay();
                this.pausedOnSlideChange = false;
            }
        });
    }

    /**
     * Start the dwell drift on the slide on screen: the photo scales
     * toward the item's focal point over the cycle, one style write per
     * frame. Off under reduced motion. A drift still on another slide
     * (the one the advance is leaving) holds until that slide has gone.
     */
    private startKenBurns(index: number): void {
        if (
            !this.settings.kenBurns ||
            this.core.settings.motion === 'reduced'
        ) {
            return;
        }
        if (this.kenBurns?.index === index) {
            return;
        }
        // The slide's photo is still easing back from the last dwell (a
        // drag paused the show and the release resumed it): the new
        // dwell starts from rest once the exit lands, not over it.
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
        const img = this.core
            .getSlideItem(index)
            .get()
            ?.querySelector<HTMLElement>('.lg-object');
        if (!img) {
            return;
        }
        const run: KenBurnsRun = {
            index,
            img,
            raf: null,
            scale: 1,
            cancelExit: null,
        };
        this.kenBurns = run;
        img.style.transformOrigin = getKenBurnsOrigin(
            this.core.galleryItems[index]?.focalPoint,
        );
        // The layer hint lives on the photo while the drift runs only; a
        // permanent layer on every full-size photo would cost memory.
        img.style.willChange = 'transform';
        const dwell = this.cycleDuration();
        // The dwell is timed on the frame clock, from the first frame.
        let startedAt: number | null = null;
        const tick = (now: number) => {
            run.raf = null;
            startedAt ??= now;
            run.scale = getKenBurnsScale(now - startedAt, dwell);
            img.style.transform = getKenBurnsTransform(run.scale);
            if (run.scale < KEN_BURNS_SCALE) {
                run.raf = requestAnimationFrame(tick);
            }
        };
        run.raf = requestAnimationFrame(tick);
    }

    /** Hold a drift where it is: the loop stops, the scale stays. */
    private freezeKenBurns(run: KenBurnsRun): KenBurnsRun {
        if (run.raf !== null) {
            cancelAnimationFrame(run.raf);
            run.raf = null;
        }
        return run;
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
        if (run.scale <= 1 || run.cancelExit) {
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
                run.img.style.transform = getKenBurnsTransform(scale!);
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
                    pending === this.core.index
                ) {
                    this.startKenBurns(pending);
                }
            },
            { elements: [run.img] },
        );
        run.cancelExit = () => {
            cancel();
        };
    }

    /** Drop a drift at once: its loop, its exit, its styles. */
    private clearKenBurns(run: KenBurnsRun): void {
        this.freezeKenBurns(run);
        const cancelExit = run.cancelExit;
        run.cancelExit = null;
        cancelExit?.();
        run.img.style.transform = '';
        run.img.style.transformOrigin = '';
        run.img.style.willChange = '';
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

    private cycleDuration(): number {
        return this.core.settings.speed + this.settings.slideShowInterval;
    }

    /**
     * Restart the progress bar from zero. Two-phase: the bar must paint at
     * width 0 before `lg-start` lands, or a bar that was already full
     * renders full again instead of animating.
     */
    private showProgressBar() {
        if (!this.settings.progressBar) {
            return;
        }
        this.resetProgressBar();
        this.progressTimer = setTimeout(() => {
            this.progressTimer = null;
            if (!this.running || this.timer === null) {
                return;
            }
            this.core.outer
                .find('.lg-progress')
                .css(
                    'transition',
                    'width ' + this.cycleDuration() + 'ms ease 0s',
                );
            this.core.outer.find('.lg-progress-bar').addClass('lg-start');
        }, 20);
    }

    private resetProgressBar() {
        if (this.progressTimer !== null) {
            clearTimeout(this.progressTimer);
            this.progressTimer = null;
        }
        this.core.outer.find('.lg-progress').removeAttr('style');
        this.core.outer.find('.lg-progress-bar').removeClass('lg-start');
    }

    // Manage autoplay via play/stop buttons
    private controls() {
        const _html = `<button aria-label="${
            this.settings.autoplayPluginStrings?.toggleAutoplay ??
            this.core.settings.strings.toggleAutoplay
        }" type="button" class="lg-autoplay-button lg-icon"></button>`;

        // Append autoplay controls
        this.core.outer
            .find(this.settings.appendAutoplayControlsTo)
            .append(_html);

        this.core.outer
            .find('.lg-autoplay-button')
            .first()
            .on('click.lg.autoplay', () => {
                if (this.core.outer.hasClass('lg-show-autoplay')) {
                    this.stopAutoPlay();
                } else {
                    if (!this.running) {
                        this.startAutoPlay();
                    }
                }
            });
    }

    private isSlideLoaded(index: number): boolean {
        return this.core.getSlideItem(index).hasClass('lg-complete_');
    }

    private clearTimer() {
        if (this.timer !== null) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        this.waitingFor = null;
    }

    /**
     * Arm the countdown for the slide at `index`. A slide that is still
     * loading holds the countdown (and the progress bar at zero) until its
     * slideItemLoad arrives, so a slow connection never skips past images
     * the viewer has not seen.
     */
    private schedule(index: number) {
        this.clearTimer();
        if (this.isSlideLoaded(index)) {
            this.countdown(index);
            return;
        }
        this.waitingFor = index;
        this.resetProgressBar();
    }

    /** Count the dwell of the slide at `index` down, its drift with it. */
    private countdown(index: number) {
        this.clearTimer();
        this.timer = setTimeout(() => {
            this.timer = null;
            this.advance();
        }, this.cycleDuration());
        this.showProgressBar();
        this.startKenBurns(index);
    }

    private advance() {
        // Mid-transition (a tiny interval, or a long slideDelay) the core
        // ignores slide(); mutating index now would desync the counter
        // from the slide on screen. Try again after another cycle.
        if (this.core.lgBusy) {
            this.countdown(this.core.index);
            return;
        }
        // The index commits inside slide(): at the midpoint of the flight.
        const target =
            this.core.index + 1 < this.core.galleryItems.length
                ? this.core.index + 1
                : 0;

        this.core.LGel.trigger(lGEvents.autoplay, {
            index: target,
        });

        this.fromAuto = true;
        this.core.slide(target, false, false, 'next');
        if (this.running) {
            this.schedule(target);
        }
    }

    // Autostart gallery
    public startAutoPlay(): void {
        if (this.running) {
            return;
        }
        this.running = true;
        this.core.outer.addClass('lg-show-autoplay');
        this.core.LGel.trigger(lGEvents.autoplayStart, {
            index: this.core.index,
        });
        this.schedule(this.core.index);
    }

    // cancel Autostart
    public stopAutoPlay(): void {
        if (this.running) {
            this.core.LGel.trigger(lGEvents.autoplayStop, {
                index: this.core.index,
            });
            this.core.outer.removeClass('lg-show-autoplay');
        }
        this.running = false;
        this.clearTimer();
        this.resetProgressBar();
        this.exitKenBurns();
    }

    /** Drop every drift at once: a close or a destroy, nothing to ease. */
    private clearAllKenBurns(): void {
        for (const run of [this.kenBurns, this.departing, this.exiting]) {
            if (run) {
                this.clearKenBurns(run);
            }
        }
        this.pendingKenBurns = null;
    }

    public closeGallery(): void {
        // The slides fly out: nothing to ease, the drift goes at once.
        this.clearAllKenBurns();
        this.stopAutoPlay();
    }
    public destroy(): void {
        this.clearAllKenBurns();
        this.stopAutoPlay();
        if (this.settings.autoplay) {
            this.core.outer.find('.lg-progress-bar').remove();
        }
        // Remove all event listeners added by autoplay plugin
        this.core.LGel.off('.lg.autoplay');
        this.core.LGel.off('.autoplay');
        this.core.outer.off('.lg.autoplay');
    }
}
