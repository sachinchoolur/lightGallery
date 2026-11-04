import {
    autoplayDefaultIcons,
    getKenBurnsExit,
    getKenBurnsOrigin,
    getKenBurnsScale,
    getKenBurnsTransform,
    KEN_BURNS_SCALE,
} from '@lightgallery/headless';
import {
    computed,
    defineComponent,
    h,
    inject,
    onBeforeUnmount,
    onScopeDispose,
    ref,
    watch,
} from 'vue';

import {
    LG_PLUGIN_CONTEXT,
    type LgPluginContext,
    type LgVuePlugin,
} from '../types';
import { LG_ICONS, resolveCustomIcons } from '../../icons';
import { runSprings } from '../../springRunner';

/**
 * Autoplay plugin (2.x `lg-autoplay`): slideshow timer with progress bar.
 * The toolbar button and the timer talk over the event bus; run-state is
 * mirrored to the `lg-show-autoplay` outer class (2.x parity, drives the
 * progress-bar CSS).
 */

export interface AutoplaySettings {
    /** Enable the autoplay plugin. */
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

export const AutoplayButton = defineComponent({
    name: 'LgAutoplayButton',
    setup() {
        const ctx = inject(LG_PLUGIN_CONTEXT)!;
        const lgIcons = inject(LG_ICONS, undefined);
        return () => {
            const cfg = ctx.settings.value as unknown as AutoplayResolved;
            if (!cfg.autoplay || !cfg.autoplayControls) {
                return null;
            }
            const ci = resolveCustomIcons(
                lgIcons?.value,
                ['autoplayPlay', 'autoplayPause'],
                autoplayDefaultIcons,
            );
            return h(
                'button',
                {
                    type: 'button',
                    class: ['lg-autoplay-button lg-icon', ci?.cls],
                    'aria-label':
                        cfg.autoplayPluginStrings?.toggleAutoplay ??
                        ctx.settings.value.strings.toggleAutoplay,
                    onClick: () => ctx.events.emit(TOGGLE_EVENT, undefined),
                },
                ci?.children,
            );
        };
    },
});

export const AutoplayProgress = defineComponent({
    name: 'LgAutoplayProgress',
    setup() {
        const ctx = inject(LG_PLUGIN_CONTEXT)!;
        const running = ref(false);
        // False while the timer waits for the slide on screen to load:
        // the bar sits at zero until the countdown really starts.
        const counting = ref(false);
        const cycle = ref(0);
        // Two-phase start: the remounted bar must PAINT at width 0 before
        // lg-start lands — a fresh element has no prior style, so flipping
        // the class in the same frame renders the bar full instead of
        // animating (2.x staged this with a 20ms timer).
        const armed = ref(false);
        let armTimer: ReturnType<typeof setTimeout> | null = null;
        watch([running, counting, cycle], () => {
            armed.value = false;
            if (armTimer !== null) {
                clearTimeout(armTimer);
                armTimer = null;
            }
            if (!running.value || !counting.value) {
                return;
            }
            armTimer = setTimeout(() => {
                armed.value = true;
                armTimer = null;
            }, 20);
        });
        const offs = [
            ctx.events.on('autoplayStart', () => (running.value = true)),
            ctx.events.on('autoplayStop', () => {
                running.value = false;
                counting.value = false;
            }),
            ctx.events.on(CYCLE_EVENT, (detail) => {
                counting.value = (detail as AutoplayCycleDetail).counting;
                cycle.value++;
            }),
        ];
        onBeforeUnmount(() => {
            offs.forEach((off) => off());
            if (armTimer !== null) {
                clearTimeout(armTimer);
            }
        });
        return () => {
            const cfg = ctx.settings.value as unknown as AutoplayResolved;
            if (!cfg.autoplay || !cfg.progressBar) {
                return null;
            }
            const duration = cfg.speed + cfg.slideShowInterval;
            const active = running.value && counting.value;
            return h(
                'div',
                {
                    class: [
                        'lg-progress-bar',
                        { 'lg-start': active && armed.value },
                    ],
                },
                // Recreating the element restarts the width transition
                // each cycle (keyed remount, sibling-parity trick).
                h('div', {
                    key: cycle.value,
                    class: 'lg-progress',
                    style: active
                        ? { transition: `width ${duration}ms ease 0s` }
                        : undefined,
                }),
            );
        };
    },
});

function setupAutoplay(ctx: LgPluginContext): void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running = false;
    /** Index the countdown waits on; its slide has not loaded yet. */
    let waitingFor: number | null = null;
    let fromAuto = false;
    let pausedOnDrag = false;
    let pausedOnSlideChange = false;

    const cfg = (): AutoplayResolved =>
        ctx.settings.value as unknown as AutoplayResolved;

    // The dwell drift (`kenBurns`) on the slide on screen, and the one
    // the advance left on the departing slide: it keeps its scale through
    // the flight and is cleared once the slide has gone, so nothing snaps
    // while it is still in view.
    let kenBurns: KenBurnsRun | null = null;
    let departing: KenBurnsRun | null = null;
    // A drift easing back on its exit spring, and the dwell waiting on it.
    let exiting: KenBurnsRun | null = null;
    let pendingKenBurns: number | null = null;
    const freezeKenBurns = (run: KenBurnsRun): KenBurnsRun => {
        if (run.raf !== null) {
            cancelAnimationFrame(run.raf);
            run.raf = null;
        }
        return run;
    };
    const clearKenBurns = (run: KenBurnsRun): void => {
        freezeKenBurns(run);
        const cancelExit = run.cancelExit;
        run.cancelExit = null;
        cancelExit?.();
        if (run.img) {
            run.img.style.transform = '';
            run.img.style.transformOrigin = '';
            run.img.style.willChange = '';
        }
        if (kenBurns === run) {
            kenBurns = null;
        }
        if (departing === run) {
            departing = null;
        }
        if (exiting === run) {
            exiting = null;
            pendingKenBurns = null;
        }
    };
    // Start the drift on the slide at `index`: the photo scales toward
    // the item's focal point over the cycle, one style write per frame.
    // Off under reduced motion. The slide is the current one, or the one
    // arriving as the advance's next.
    const startKenBurns = (index: number): void => {
        const settings = cfg();
        if (!settings.kenBurns || settings.motion === 'reduced') {
            return;
        }
        if (kenBurns?.index === index) {
            return;
        }
        // The slide's photo is still easing back from the last dwell (a
        // drag paused the show and the release resumed it): the new dwell
        // starts from rest once the exit lands, not over it.
        if (exiting?.index === index) {
            pendingKenBurns = index;
            return;
        }
        if (kenBurns) {
            if (departing) {
                clearKenBurns(departing);
            }
            departing = freezeKenBurns(kenBurns);
            kenBurns = null;
        }
        const run: KenBurnsRun = {
            index,
            img: null,
            raf: null,
            scale: 1,
            cancelExit: null,
        };
        kenBurns = run;
        const dwell = settings.speed + settings.slideShowInterval;
        // The slide is the current one, or the one arriving as the
        // advance's next; at the advance's own instant the framework may
        // not have given it its place yet, so the loop looks again each
        // frame until it is there. The dwell is timed on the frame clock
        // from the frame that finds the photo.
        const resolve = (): boolean => {
            const slide =
                index === ctx.store.currentIndex.value
                    ? ctx.refs.getCurrentSlide()
                    : ctx.refs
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
                ctx.items.value[index]?.focalPoint,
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
    };
    // Ease the photo back to rest on the drift spring, from wherever the
    // dwell left it, instead of snapping: a touch, a drag, a stop.
    const exitKenBurns = (): void => {
        const run = kenBurns;
        if (!run) {
            return;
        }
        kenBurns = null;
        pendingKenBurns = null;
        freezeKenBurns(run);
        const img = run.img;
        if (!img || run.scale <= 1 || run.cancelExit) {
            clearKenBurns(run);
            return;
        }
        if (exiting) {
            clearKenBurns(exiting);
        }
        exiting = run;
        const cancel = runSprings(
            [getKenBurnsExit(run.scale)],
            ([scale]) => {
                img.style.transform = getKenBurnsTransform(scale!);
            },
            () => {
                // The dwell waiting on this exit, read before the clear
                // drops it with the run.
                const pending = pendingKenBurns;
                clearKenBurns(run);
                // Only while the show still dwells on that slide: a show
                // that moved on starts the next slide's drift itself.
                if (
                    pending !== null &&
                    running &&
                    pending === ctx.store.currentIndex.value
                ) {
                    startKenBurns(pending);
                }
            },
            { elements: [img] },
        );
        run.cancelExit = () => {
            cancel();
        };
    };
    const clearAllKenBurns = (): void => {
        for (const run of [kenBurns, departing, exiting]) {
            if (run) {
                clearKenBurns(run);
            }
        }
        pendingKenBurns = null;
    };

    const clearTimer = (): void => {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
        waitingFor = null;
    };
    // Count the dwell of the slide at `index` down, its drift with it.
    const countdown = (index: number): void => {
        clearTimer();
        timer = setTimeout(() => {
            timer = null;
            advance();
        }, cfg().speed + cfg().slideShowInterval);
        ctx.events.emit(CYCLE_EVENT, { counting: true });
        startKenBurns(index);
    };
    // Arm the countdown for the slide at `index`. A slide still loading
    // holds it (and the bar at zero) until its slideItemLoad arrives, so a
    // slow connection never skips past images the viewer has not seen.
    const schedule = (index: number): void => {
        clearTimer();
        if (ctx.store.state.value.loadedSlides.has(index)) {
            countdown(index);
            return;
        }
        waitingFor = index;
        ctx.events.emit(CYCLE_EVENT, { counting: false });
    };
    const advance = (): void => {
        const state = ctx.store.state.value;
        // Mid-transition (a tiny interval, or a long slideDelay) the core
        // ignores navigation; try again after another cycle.
        if (state.transitioning) {
            countdown(state.currentIndex);
            return;
        }
        const next =
            state.currentIndex + 1 < state.slidesCount
                ? state.currentIndex + 1
                : 0;
        fromAuto = true;
        ctx.emit('autoplay', { index: next });
        ctx.actions.fly(next, 'next');
        if (running) {
            schedule(next);
        }
    };
    const stop = (): void => {
        if (!running) {
            return;
        }
        running = false;
        clearTimer();
        exitKenBurns();
        ctx.layout.setOuterClass('lg-show-autoplay', false);
        ctx.emit('autoplayStop', {
            index: ctx.store.currentIndex.value,
        });
    };
    const start = (): void => {
        if (running) {
            return;
        }
        running = true;
        ctx.layout.setOuterClass('lg-show-autoplay', true);
        const index = ctx.store.currentIndex.value;
        ctx.emit('autoplayStart', { index });
        schedule(index);
    };

    // Narrow boolean sources: a re-run tears the running show down via
    // its cleanup, so it must fire only when these flags actually flip.
    watch(
        [
            computed(() => cfg().autoplay),
            computed(() => ctx.store.isOpen.value),
        ],
        ([enabled, open], _prev, onCleanup) => {
            if (!enabled || !open) {
                return;
            }
            const pause = (): void => {
                if (running) {
                    stop();
                    pausedOnDrag = true;
                }
            };
            const resume = (): void => {
                if (pausedOnDrag) {
                    pausedOnDrag = false;
                    start();
                }
            };
            // A touch on the outer pauses the show until it lifts. Read
            // on the document: the outer may not be mounted when this
            // binds.
            const onTouchDown = (event: PointerEvent): void => {
                const outer = ctx.refs.getOuter();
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
                ctx.events.on(TOGGLE_EVENT, () => {
                    if (running) {
                        stop();
                    } else {
                        start();
                    }
                }),
                // Pause during drags (the gesture code raises dragStart
                // for a mouse) and under a touch; resume after.
                ctx.events.on('dragStart', pause),
                ctx.events.on('dragEnd', resume),
                // User navigation stops the show unless forced.
                ctx.events.on('beforeSlide', () => {
                    if (!fromAuto && running) {
                        stop();
                        pausedOnSlideChange = true;
                    } else {
                        pausedOnSlideChange = false;
                    }
                    fromAuto = false;
                }),
                ctx.events.on('afterSlide', () => {
                    // The slide the advance left has gone: its drift
                    // goes with it.
                    const currentIndex = ctx.store.currentIndex.value;
                    for (const run of [departing, kenBurns, exiting]) {
                        if (run && run.index !== currentIndex) {
                            clearKenBurns(run);
                        }
                    }
                    if (
                        pausedOnSlideChange &&
                        !running &&
                        cfg().forceSlideShowAutoplay
                    ) {
                        pausedOnSlideChange = false;
                        start();
                    }
                }),
                // The awaited slide settled (loaded, or failed and shows
                // its error message): start its countdown.
                ctx.events.on('slideItemLoad', (detail) => {
                    if (running && waitingFor === detail.index) {
                        countdown(detail.index);
                    }
                }),
            ];
            let startedFromLoad: (() => void) | null = null;
            if (cfg().slideShowAutoplay) {
                startedFromLoad = ctx.events.on('slideItemLoad', () => {
                    startedFromLoad?.();
                    startedFromLoad = null;
                    start();
                });
            }
            onCleanup(() => {
                offs.forEach((off) => off());
                document.removeEventListener('pointerdown', onTouchDown);
                window.removeEventListener('pointerup', onTouchUp);
                window.removeEventListener('pointercancel', onTouchUp);
                startedFromLoad?.();
                // The gallery closes or the show is torn down: nothing
                // to ease, the drift goes at once.
                clearAllKenBurns();
                stop();
            });
        },
        { immediate: true },
    );
    onScopeDispose(() => {
        clearAllKenBurns();
        stop();
    });
}

const Autoplay: LgVuePlugin<AutoplaySettings> = {
    name: 'autoplay',
    defaults: autoplaySettings,
    slots: {
        toolbar: AutoplayButton,
        outer: AutoplayProgress,
    },
    setup: setupAutoplay,
};

export default Autoplay;
