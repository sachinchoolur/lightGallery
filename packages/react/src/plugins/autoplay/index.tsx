import {
    autoplayDefaultIcons,
    getKenBurnsExit,
    getKenBurnsOrigin,
    getKenBurnsScale,
    getKenBurnsTransform,
    KEN_BURNS_SCALE,
} from '@lightgallery/headless';
import { useEffect, useRef, useState, type ReactElement } from 'react';

import { cx } from '../../cx';
import { useGalleryInternal } from '../../context';
import { useCustomIcons } from '../../icons';
import { runSprings } from '../../springRunner';
import { usePluginSettings } from '../runtime';
import type { LgPlugin, PluginContext } from '../types';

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

function AutoplayButton(): ReactElement | null {
    const internal = useGalleryInternal();
    const settings = usePluginSettings<AutoplaySettings>();
    const apIcon = useCustomIcons(
        ['autoplayPlay', 'autoplayPause'],
        autoplayDefaultIcons,
    );
    if (!settings.autoplay || !settings.autoplayControls) {
        return null;
    }
    return (
        <button
            type="button"
            aria-label={
                settings.autoplayPluginStrings?.toggleAutoplay ??
                settings.strings.toggleAutoplay
            }
            className={cx('lg-autoplay-button lg-icon', apIcon.className)}
            onClick={() => internal.events.emit(TOGGLE_EVENT, undefined)}
        >
            {apIcon.content}
        </button>
    );
}

function AutoplayProgressBar(): ReactElement | null {
    const internal = useGalleryInternal();
    const settings = usePluginSettings<AutoplaySettings>();
    const [cycle, setCycle] = useState(0);
    const [running, setRunning] = useState(false);
    // False while the timer waits for the slide on screen to load: the
    // bar sits at zero until the countdown really starts.
    const [counting, setCounting] = useState(false);
    // Two-phase start: the remounted bar must PAINT at width 0 before
    // lg-start lands — a fresh element has no prior style, so flipping
    // the class in the same frame renders the bar full instead of
    // animating (2.x staged this with a 20ms timer).
    const [armed, setArmed] = useState(false);

    useEffect(() => {
        const offs = [
            internal.events.on('autoplayStart', () => setRunning(true)),
            internal.events.on('autoplayStop', () => {
                setRunning(false);
                setCounting(false);
            }),
            internal.events.on(CYCLE_EVENT, (detail) => {
                setCounting((detail as AutoplayCycleDetail).counting);
                setCycle((value) => value + 1);
            }),
        ];
        return () => offs.forEach((off) => off());
    }, [internal.events]);

    useEffect(() => {
        setArmed(false);
        if (!running || !counting) {
            return;
        }
        const id = window.setTimeout(() => setArmed(true), 20);
        return () => window.clearTimeout(id);
    }, [running, counting, cycle]);

    if (!settings.autoplay || !settings.progressBar) {
        return null;
    }
    const duration = settings.speed + settings.slideShowInterval;
    const active = running && counting;
    return (
        <div className={cx('lg-progress-bar', active && armed && 'lg-start')}>
            <div
                // Remounting restarts the width transition each cycle.
                key={cycle}
                className="lg-progress"
                style={
                    active
                        ? { transition: `width ${duration}ms ease 0s` }
                        : undefined
                }
            />
        </div>
    );
}

function useAutoplayPlugin(ctx: PluginContext): void {
    const settings = ctx.settings as unknown as AutoplaySettings & {
        speed: number;
        motion: string;
    };
    const enabled = settings.autoplay;
    const open = ctx.state.open;
    const ctxRef = useRef(ctx);
    ctxRef.current = ctx;
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const timerRef = useRef<number | null>(null);
    const runningRef = useRef(false);
    /** Index the countdown waits on; its slide has not loaded yet. */
    const waitingForRef = useRef<number | null>(null);
    const fromAutoRef = useRef(false);
    const pausedOnDragRef = useRef(false);
    const pausedOnSlideChangeRef = useRef(false);

    useEffect(() => {
        if (!enabled || !open) {
            return;
        }
        const { events, layout } = ctxRef.current;

        // The dwell drift (`kenBurns`) on the slide on screen, and the
        // one the advance left on the departing slide: it keeps its scale
        // through the flight and is cleared once the slide has gone, so
        // nothing snaps while it is still in view.
        let kenBurns: KenBurnsRun | null = null;
        let departing: KenBurnsRun | null = null;
        // A drift easing back on its exit spring, and the dwell waiting
        // on it.
        let exiting: KenBurnsRun | null = null;
        let pendingKenBurns: number | null = null;
        const freezeKenBurns = (run: KenBurnsRun): KenBurnsRun => {
            if (run.raf !== null) {
                cancelAnimationFrame(run.raf);
                run.raf = null;
            }
            return run;
        };
        const clearKenBurns = (run: KenBurnsRun) => {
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
        // Start the drift on the slide at `index`: the photo scales
        // toward the item's focal point over the cycle, one style write
        // per frame. Off under reduced motion. The slide is the current
        // one, or the one arriving as the advance's next.
        const startKenBurns = (index: number) => {
            const cfg = settingsRef.current;
            if (!cfg.kenBurns || cfg.motion === 'reduced') {
                return;
            }
            if (kenBurns?.index === index) {
                return;
            }
            // The slide's photo is still easing back from the last dwell
            // (a drag paused the show and the release resumed it): the
            // new dwell starts from rest once the exit lands, not over it.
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
            const dwell = cfg.speed + cfg.slideShowInterval;
            // The slide is the current one, or the one arriving as the
            // advance's next; at the advance's own instant the framework
            // may not have given it its place yet, so the loop looks
            // again each frame until it is there. The dwell is timed on
            // the frame clock from the frame that finds the photo.
            const resolve = (): boolean => {
                const { state, refs, items } = ctxRef.current;
                const slide =
                    index === state.currentIndex
                        ? refs.getCurrentSlide()
                        : refs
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
                    items[index]?.focalPoint,
                );
                // The layer hint lives on the photo while the drift runs
                // only (inline: the framework owns the class attribute);
                // a permanent layer on every full-size photo would cost
                // memory.
                img.style.willChange = 'transform';
                return true;
            };
            let startedAt: number | null = null;
            const tick = (now: number) => {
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
        // Ease the photo back to rest on the drift spring, from wherever
        // the dwell left it, instead of snapping: a touch, a drag, a stop.
        const exitKenBurns = () => {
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
                    // The dwell waiting on this exit, read before the
                    // clear drops it with the run.
                    const pending = pendingKenBurns;
                    clearKenBurns(run);
                    // Only while the show still dwells on that slide: a
                    // show that moved on starts the next slide's drift
                    // itself.
                    if (
                        pending !== null &&
                        runningRef.current &&
                        pending === ctxRef.current.state.currentIndex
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
        const clearAllKenBurns = () => {
            for (const run of [kenBurns, departing, exiting]) {
                if (run) {
                    clearKenBurns(run);
                }
            }
            pendingKenBurns = null;
        };

        const clearTimer = () => {
            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
                timerRef.current = null;
            }
            waitingForRef.current = null;
        };
        // Count the dwell of the slide at `index` down, its drift with it.
        const countdown = (index: number) => {
            clearTimer();
            const cfg = settingsRef.current;
            timerRef.current = window.setTimeout(() => {
                timerRef.current = null;
                advance();
            }, cfg.speed + cfg.slideShowInterval);
            events.emit(CYCLE_EVENT, { counting: true });
            startKenBurns(index);
        };
        // Arm the countdown for the slide at `index`. A slide still
        // loading holds it (and the bar at zero) until its slideItemLoad
        // arrives, so a slow connection never skips past images the
        // viewer has not seen.
        // `settledIndex` is a slide whose slideItemLoad is being handled
        // right now: its SLIDE_LOADED dispatch has not rendered yet, so
        // the state snapshot in the ref still reports it unloaded.
        const schedule = (index: number, settledIndex?: number) => {
            clearTimer();
            if (
                index === settledIndex ||
                ctxRef.current.state.loadedSlides.has(index)
            ) {
                countdown(index);
                return;
            }
            waitingForRef.current = index;
            events.emit(CYCLE_EVENT, { counting: false });
        };
        const advance = () => {
            const { state, actions } = ctxRef.current;
            // Mid-transition (a tiny interval, or a long slideDelay) the
            // core ignores navigation; try again after another cycle.
            if (state.transitioning) {
                countdown(state.currentIndex);
                return;
            }
            const next =
                state.currentIndex + 1 < state.slidesCount
                    ? state.currentIndex + 1
                    : 0;
            fromAutoRef.current = true;
            events.emit('autoplay', { index: next });
            actions.fly(next, 'next');
            if (runningRef.current) {
                schedule(next);
            }
        };
        const stop = () => {
            if (!runningRef.current) {
                return;
            }
            runningRef.current = false;
            clearTimer();
            exitKenBurns();
            layout.setOuterClass('lg-show-autoplay', false);
            events.emit('autoplayStop', {
                index: ctxRef.current.state.currentIndex,
            });
        };
        const start = (settledIndex?: number) => {
            if (runningRef.current) {
                return;
            }
            runningRef.current = true;
            layout.setOuterClass('lg-show-autoplay', true);
            const { currentIndex } = ctxRef.current.state;
            events.emit('autoplayStart', { index: currentIndex });
            schedule(currentIndex, settledIndex);
        };

        const pause = () => {
            if (runningRef.current) {
                stop();
                pausedOnDragRef.current = true;
            }
        };
        const resume = () => {
            if (pausedOnDragRef.current) {
                pausedOnDragRef.current = false;
                start();
            }
        };
        // A touch on the outer pauses the show until it lifts. Read on
        // the document: the outer may not be mounted when this binds.
        const onTouchDown = (event: PointerEvent) => {
            const outer = ctxRef.current.refs.getOuter();
            if (
                event.pointerType !== 'mouse' &&
                outer?.contains(event.target as Node)
            ) {
                pause();
            }
        };
        const onTouchUp = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') {
                resume();
            }
        };
        document.addEventListener('pointerdown', onTouchDown);
        window.addEventListener('pointerup', onTouchUp);
        window.addEventListener('pointercancel', onTouchUp);

        const offs = [
            events.on(TOGGLE_EVENT, () => {
                if (runningRef.current) {
                    stop();
                } else {
                    start();
                }
            }),
            // Pause during drags (the gesture code raises dragStart for a
            // mouse) and under a touch; resume after.
            events.on('dragStart', pause),
            events.on('dragEnd', resume),
            // User-initiated navigation stops the show unless forced.
            events.on('beforeSlide', () => {
                if (!fromAutoRef.current && runningRef.current) {
                    stop();
                    pausedOnSlideChangeRef.current = true;
                } else {
                    pausedOnSlideChangeRef.current = false;
                }
                fromAutoRef.current = false;
            }),
            events.on('afterSlide', () => {
                // The slide the advance left has gone: its drift goes
                // with it.
                const { currentIndex } = ctxRef.current.state;
                for (const run of [departing, kenBurns, exiting]) {
                    if (run && run.index !== currentIndex) {
                        clearKenBurns(run);
                    }
                }
                if (
                    pausedOnSlideChangeRef.current &&
                    !runningRef.current &&
                    settingsRef.current.forceSlideShowAutoplay
                ) {
                    pausedOnSlideChangeRef.current = false;
                    start();
                }
            }),
            // The awaited slide settled (loaded, or failed and shows its
            // error message): start its countdown.
            events.on('slideItemLoad', (detail) => {
                if (
                    runningRef.current &&
                    waitingForRef.current === detail.index
                ) {
                    countdown(detail.index);
                }
            }),
        ];

        let startedFromLoad: (() => void) | null = null;
        if (settingsRef.current.slideShowAutoplay) {
            startedFromLoad = events.on('slideItemLoad', (detail) => {
                startedFromLoad?.();
                startedFromLoad = null;
                start(detail.index);
            });
        }

        return () => {
            offs.forEach((off) => off());
            document.removeEventListener('pointerdown', onTouchDown);
            window.removeEventListener('pointerup', onTouchUp);
            window.removeEventListener('pointercancel', onTouchUp);
            startedFromLoad?.();
            // The gallery closes or the show is torn down: nothing to
            // ease, the drift goes at once.
            clearAllKenBurns();
            stop();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [enabled, open]);
}

const Autoplay: LgPlugin<AutoplaySettings> = {
    name: 'autoplay',
    defaults: autoplaySettings,
    slots: {
        toolbar: AutoplayButton,
        outer: AutoplayProgressBar,
    },
    usePlugin: useAutoplayPlugin,
};

declare module '../../types' {
    interface LightGalleryPluginSettings {
        autoplay: Partial<AutoplaySettings>;
    }
}

export default Autoplay;
