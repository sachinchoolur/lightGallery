import {
    computed,
    defineComponent,
    h,
    inject,
    onBeforeUnmount,
    shallowRef,
    watch,
    type PropType,
} from 'vue';
import {
    flipHorizontal,
    flipVertical,
    formatRotateTransform,
    getNavSpring,
    getRotateFitScale,
    getRotateSnap,
    getRotateStateAt,
    getRotateTracks,
    isOrientationSwapped,
    getSlideType,
    initialRotateSlice,
    rotateLeft,
    rotateRight,
    type RotateGesture,
    type RotatePose,
    type RotateSlice,
    type RotateTracks,
    rotateDefaultIcons,
} from '@lightgallery/headless';
import { runSprings } from '../../springRunner';

import { LG_PLUGIN_CONTEXT, type LgVuePlugin } from '../types';
import { LG_ICONS, resolveCustomIcons } from '../../icons';
import type { LgGalleryItem } from '../../types';

/**
 * Rotate plugin (2.x `lg-rotate`): rotate/flip the current image.
 * Transform ownership follows the slide-wrapper pattern; compose with
 * zoom as `[Zoom, Rotate]` so zoom stays outermost (2.x DOM order).
 *
 * Deviation (shared with the siblings): 2.x kept rotate values for every
 * visited slide until close; here values live in the slide's wrapper, so
 * they reset if a slide leaves the windowed DOM.
 */

export interface RotateStrings {
    flipVertical: string;
    flipHorizontal: string;
    rotateLeft: string;
    rotateRight: string;
}

export interface RotateSettings {
    /** Enable the rotate buttons. */
    rotate: boolean;
    /** Rotate transition speed (ms). */
    rotateSpeed: number;
    rotateLeft: boolean;
    rotateRight: boolean;
    flipHorizontal: boolean;
    flipVertical: boolean;
    /**
     * Turn the photo with two fingers on a touch device. The twist rides
     * the zoom plugin's pinch (both plugins loaded, or no twist): past a
     * small lock the photo follows the fingers' line, scaling and panning
     * with them, and settles on the nearest quarter turn when they lift,
     * a flick carrying it over. The rotate events fire as they do for the
     * buttons. See <a href="/docs/settings/#rotate-plugin">Rotate settings</a>.
     * @default true
     * @version 3.1.0
     */
    pinchToRotate: boolean;
    /**
     * @deprecated Set these labels on the core `strings` object instead —
     * an explicitly set key here still wins (alias).
     */
    rotatePluginStrings?: Partial<RotateStrings>;
}

export const rotateSettings: RotateSettings = {
    rotate: true,
    rotateSpeed: 400,
    rotateLeft: true,
    rotateRight: true,
    flipHorizontal: true,
    flipVertical: true,
    pinchToRotate: true,
};

const ROTATE_LEFT_EVENT = 'lg-rotate-left';
const ROTATE_RIGHT_EVENT = 'lg-rotate-right';
const FLIP_HOR_EVENT = 'lg-flip-hor';
const FLIP_VER_EVENT = 'lg-flip-ver';

type RotateResolved = RotateSettings & Record<string, unknown>;

export const RotateToolbar = defineComponent({
    name: 'LgRotateToolbar',
    setup() {
        const ctx = inject(LG_PLUGIN_CONTEXT)!;
        const lgIcons = inject(LG_ICONS, undefined);
        const emitBus = (name: string): void =>
            ctx.events.emit(name, undefined);
        return () => {
            const cfg = ctx.settings.value as unknown as RotateResolved;
            if (!cfg.rotate) {
                return null;
            }
            const legacy = cfg.rotatePluginStrings;
            const coreStrings = ctx.settings.value.strings;
            const strings = {
                flipVertical: legacy?.flipVertical ?? coreStrings.flipVertical,
                flipHorizontal:
                    legacy?.flipHorizontal ?? coreStrings.flipHorizontal,
                rotateLeft: legacy?.rotateLeft ?? coreStrings.rotateLeft,
                rotateRight: legacy?.rotateRight ?? coreStrings.rotateRight,
            };
            const ciflipVertical = resolveCustomIcons(
                lgIcons?.value,
                ['flipVertical'],
                rotateDefaultIcons,
            );
            const ciflipHorizontal = resolveCustomIcons(
                lgIcons?.value,
                ['flipHorizontal'],
                rotateDefaultIcons,
            );
            const cirotateLeft = resolveCustomIcons(
                lgIcons?.value,
                ['rotateLeft'],
                rotateDefaultIcons,
            );
            const cirotateRight = resolveCustomIcons(
                lgIcons?.value,
                ['rotateRight'],
                rotateDefaultIcons,
            );
            return [
                cfg.flipVertical
                    ? h(
                          'button',
                          {
                              type: 'button',
                              class: [
                                  'lg-flip-ver lg-icon',
                                  ciflipVertical?.cls,
                              ],
                              'aria-label': strings.flipVertical,
                              onClick: () => emitBus(FLIP_VER_EVENT),
                          },
                          ciflipVertical?.children,
                      )
                    : null,
                cfg.flipHorizontal
                    ? h(
                          'button',
                          {
                              type: 'button',
                              class: [
                                  'lg-flip-hor lg-icon',
                                  ciflipHorizontal?.cls,
                              ],
                              'aria-label': strings.flipHorizontal,
                              onClick: () => emitBus(FLIP_HOR_EVENT),
                          },
                          ciflipHorizontal?.children,
                      )
                    : null,
                cfg.rotateLeft
                    ? h(
                          'button',
                          {
                              type: 'button',
                              class: [
                                  'lg-rotate-left lg-icon',
                                  cirotateLeft?.cls,
                              ],
                              'aria-label': strings.rotateLeft,
                              onClick: () => emitBus(ROTATE_LEFT_EVENT),
                          },
                          cirotateLeft?.children,
                      )
                    : null,
                cfg.rotateRight
                    ? h(
                          'button',
                          {
                              type: 'button',
                              class: [
                                  'lg-rotate-right lg-icon',
                                  cirotateRight?.cls,
                              ],
                              'aria-label': strings.rotateRight,
                              onClick: () => emitBus(ROTATE_RIGHT_EVENT),
                          },
                          cirotateRight?.children,
                      )
                    : null,
            ];
        };
    },
});

const REST_POSE: RotatePose = { angle: 0, scaleX: 1, scaleY: 1 };
const REST_VELOCITY: RotatePose = { angle: 0, scaleX: 0, scaleY: 0 };
const samePose = (a: RotatePose, b: RotatePose): boolean =>
    a.angle === b.angle && a.scaleX === b.scaleX && a.scaleY === b.scaleY;

export const RotateWrapper = defineComponent({
    name: 'LgRotateWrapper',
    props: {
        item: {
            type: Object as PropType<LgGalleryItem>,
            required: true,
        },
        index: { type: Number, required: true },
        isCurrent: { type: Boolean, default: false },
    },
    setup(props, { slots }) {
        const ctx = inject(LG_PLUGIN_CONTEXT)!;
        const settings = computed(
            () => ctx.settings.value as unknown as RotateResolved,
        );
        const enabled = computed(
            () => settings.value.rotate && getSlideType(props.item) === 'image',
        );
        const slice = shallowRef<RotateSlice>(initialRotateSlice);
        const wrapperEl = shallowRef<HTMLDivElement | null>(null);
        // The turn in flight: a rotate or flip runs on springs (angle and
        // the two scales) that settle in `rotateSpeed`; a press mid-turn
        // continues from the running pose and velocity; the public events
        // fire when the springs rest. The wrapper's transform is written
        // here, per frame, not bound.
        const turn: {
            shown: RotatePose;
            run: {
                target: RotatePose;
                tracks: RotateTracks;
                cancel: () => number;
            } | null;
            events: Array<{
                name:
                    | 'rotateLeft'
                    | 'rotateRight'
                    | 'flipHorizontal'
                    | 'flipVertical';
                next: RotateSlice;
                /** A two-finger twist's turn, not a press. */
                gesture?: boolean;
            }>;
        } = { shown: REST_POSE, run: null, events: [] };

        // At 90°/270° the image must refit the stage (offset dimensions
        // are transform-independent, so measuring stays correct
        // mid-rotation).
        function poseOf(current: RotateSlice): RotatePose {
            const wrapper = wrapperEl.value;
            const image = wrapper?.querySelector<HTMLElement>('.lg-object');
            const fitScale =
                wrapper && image
                    ? getRotateFitScale(
                          image.offsetWidth,
                          image.offsetHeight,
                          wrapper.clientWidth,
                          wrapper.clientHeight,
                          current,
                      )
                    : 1;
            return {
                angle: current.rotate,
                scaleX: current.flipHorizontal * fitScale,
                scaleY: current.flipVertical * fitScale,
            };
        }

        function emitAll(): void {
            turn.events.splice(0).forEach(({ name, next, gesture }) => {
                switch (name) {
                    case 'rotateLeft':
                        ctx.emit('rotateLeft', {
                            rotate: next.rotate,
                            ...(gesture ? { gesture } : {}),
                        });
                        break;
                    case 'rotateRight':
                        ctx.emit('rotateRight', {
                            rotate: next.rotate,
                            ...(gesture ? { gesture } : {}),
                        });
                        break;
                    case 'flipHorizontal':
                        ctx.emit('flipHorizontal', {
                            flipHorizontal: next.flipHorizontal,
                        });
                        break;
                    case 'flipVertical':
                        ctx.emit('flipVertical', {
                            flipVertical: next.flipVertical,
                        });
                }
            });
        }

        /** The wrapper rests on `pose`; the events waiting for it fire. */
        function land(pose: RotatePose): void {
            turn.run = null;
            turn.shown = pose;
            const wrapper = wrapperEl.value;
            if (wrapper) {
                wrapper.style.transitionProperty = '';
                // None at rest: an inline transform, even the identity,
                // keeps the wrapper a compositing layer the photo zooms
                // inside.
                wrapper.style.transform = samePose(pose, REST_POSE)
                    ? ''
                    : formatRotateTransform(pose);
            }
            emitAll();
        }

        /** A turn in flight lands on its target at once (a slide change, unmount). */
        function settleTurn(): void {
            const run = turn.run;
            if (run) {
                run.cancel();
                land(run.target);
            }
        }

        /**
         * Bring the wrapper to `target`: on springs from the pose shown
         * so far (or from where a running turn is, with its velocity;
         * or from the pose a twist's fingers left, `live`), or at once
         * with motion reduced or a speed of 0.
         */
        function turnTo(
            target: RotatePose,
            live?: { pose: RotatePose; velocity: RotatePose },
        ): void {
            const wrapper = wrapperEl.value;
            if (!wrapper) {
                return;
            }
            let from = turn.shown;
            let velocity: RotatePose | undefined;
            if (live) {
                if (turn.run) {
                    turn.run.cancel();
                    turn.run = null;
                }
                from = live.pose;
                velocity = live.velocity;
                // Fingers that lifted where the pose rests: nothing to run.
                if (
                    samePose(from, target) &&
                    samePose(velocity, REST_VELOCITY)
                ) {
                    land(target);
                    return;
                }
            } else if (turn.run) {
                const state = getRotateStateAt(
                    turn.run.tracks,
                    turn.run.cancel(),
                );
                turn.run = null;
                from = state.pose;
                velocity = state.velocity;
            } else if (samePose(from, target) && turn.events.length === 0) {
                return;
            }
            const instant =
                (settings.value as unknown as { motion?: string }).motion ===
                    'reduced' || !(settings.value.rotateSpeed > 0);
            if (instant) {
                land(target);
                return;
            }
            const tracks = getRotateTracks(
                from,
                target,
                getNavSpring(settings.value.rotateSpeed),
                velocity,
            );
            const render = ([angle = 0, scaleX = 1, scaleY = 1]: number[]) => {
                wrapper.style.transform = formatRotateTransform({
                    angle,
                    scaleX,
                    scaleY,
                });
            };
            wrapper.style.transitionProperty = 'none';
            render(tracks.map((track) => track.from));
            const run = { target, tracks, cancel: () => 0 };
            run.cancel = runSprings(
                tracks,
                render,
                () => {
                    if (turn.run === run) {
                        land(target);
                    }
                },
                { elements: [wrapper] },
            );
            turn.run = run;
        }

        // The turn follows the stored values once the DOM has them; at
        // 90°/270° a resize refits on the same springs.
        const onResize = (): void => turnTo(poseOf(slice.value));
        watch(
            [slice, enabled],
            ([next, isEnabled], _prev, onCleanup) => {
                if (!isEnabled) {
                    return;
                }
                turnTo(poseOf(next));
                if (!isOrientationSwapped(next)) {
                    return;
                }
                window.addEventListener('resize', onResize);
                onCleanup(() => window.removeEventListener('resize', onResize));
            },
            { flush: 'post' },
        );
        watch(
            () => props.isCurrent,
            (current) => {
                if (!current) {
                    settleTurn();
                }
            },
        );

        // The twist the zoom plugin's pinch calls into, offered while
        // this slide shows: the wrapper follows the fingers' line, and
        // their release picks the quarter turn the slice keeps, on the
        // same springs a press runs.
        watch(
            [
                computed(() => props.isCurrent),
                enabled,
                computed(() => settings.value.pinchToRotate),
            ],
            ([current, isEnabled, offered], _prev, onCleanup) => {
                if (!current || !isEnabled || !offered) {
                    return;
                }
                let twist: {
                    start: RotatePose;
                    delta: number;
                    written: boolean;
                } | null = null;
                const livePose = (at: {
                    start: RotatePose;
                    delta: number;
                }): RotatePose => ({
                    angle: at.start.angle + at.delta,
                    scaleX: at.start.scaleX,
                    scaleY: at.start.scaleY,
                });
                const handler: RotateGesture = {
                    begin: () => {
                        const wrapper = wrapperEl.value;
                        twist = null;
                        if (!wrapper) {
                            return undefined;
                        }
                        // A turn still running (a press, the last
                        // twist's release) hands over where it is: no
                        // jump to the quarter it was heading for; its
                        // events stay queued for the twist's landing.
                        const run = turn.run;
                        let start: RotatePose;
                        if (run) {
                            start = getRotateStateAt(
                                run.tracks,
                                run.cancel(),
                            ).pose;
                            turn.run = null;
                        } else {
                            start = poseOf(slice.value);
                        }
                        // A pinch that never twists leaves the wrapper exactly as it
                        // found it (an inline transform, even the resting one, is a
                        // compositing layer the photo then zooms inside); a turn taken
                        // over leaves its live frame to hold.
                        let written = false;
                        if (run) {
                            wrapper.style.transitionProperty = 'none';
                            wrapper.style.transform =
                                formatRotateTransform(start);
                            written = true;
                        }
                        turn.shown = start;
                        twist = { start, delta: 0, written };
                        return {
                            angle: start.angle,
                            fit: Math.abs(start.scaleX),
                        };
                    },
                    move: (delta) => {
                        const wrapper = wrapperEl.value;
                        if (!twist || !wrapper) {
                            return;
                        }
                        if (!twist.written) {
                            wrapper.style.transitionProperty = 'none';
                            twist.written = true;
                        }
                        twist.delta = delta;
                        wrapper.style.transform = formatRotateTransform(
                            livePose(twist),
                        );
                    },
                    end: (delta, velocity) => {
                        // The snap counts from where the twist began (the
                        // live angle of a turn it took over), the event
                        // from the quarter the slice held.
                        const previous = slice.value.rotate;
                        const snap = getRotateSnap(
                            twist ? twist.start.angle : previous,
                            delta,
                            velocity,
                        );
                        if (
                            twist &&
                            !twist.written &&
                            snap.angle === previous
                        ) {
                            // A pinch that never twisted: the wrapper was never
                            // touched, and stays that way.
                            twist = null;
                            const target = poseOf(slice.value);
                            return {
                                angle: target.angle,
                                fit: Math.abs(target.scaleX),
                            };
                        }
                        const next = { ...slice.value, rotate: snap.angle };
                        const target = poseOf(next);
                        if (snap.angle !== previous) {
                            // The public event fires once the turn rests.
                            turn.events.push({
                                name:
                                    snap.angle > previous
                                        ? 'rotateRight'
                                        : 'rotateLeft',
                                next,
                                gesture: true,
                            });
                        }
                        if (twist) {
                            twist.delta = delta;
                            turnTo(target, {
                                pose: livePose(twist),
                                velocity: {
                                    angle: velocity,
                                    scaleX: 0,
                                    scaleY: 0,
                                },
                            });
                            twist = null;
                        }
                        slice.value = next;
                        return {
                            angle: target.angle,
                            fit: Math.abs(target.scaleX),
                        };
                    },
                    cancel: () => {
                        if (!twist || !twist.written) {
                            twist = null;
                            return;
                        }
                        const left = twist;
                        twist = null;
                        turnTo(poseOf(slice.value), {
                            pose: livePose(left),
                            velocity: REST_VELOCITY,
                        });
                    },
                };
                ctx.rotateGesture.current = handler;
                onCleanup(() => {
                    if (ctx.rotateGesture.current === handler) {
                        ctx.rotateGesture.current = null;
                    }
                });
            },
            { immediate: true },
        );

        function commit(
            transition: (slice: RotateSlice) => RotateSlice,
            eventName:
                | 'rotateLeft'
                | 'rotateRight'
                | 'flipHorizontal'
                | 'flipVertical',
        ): void {
            const next = transition(slice.value);
            // The public event fires once the turn rests.
            turn.events.push({ name: eventName, next });
            slice.value = next;
        }

        watch(
            [computed(() => props.isCurrent), enabled],
            ([current, isEnabled], _prev, onCleanup) => {
                if (!current || !isEnabled) {
                    return;
                }
                const offs = [
                    ctx.events.on(ROTATE_LEFT_EVENT, () =>
                        commit(rotateLeft, 'rotateLeft'),
                    ),
                    ctx.events.on(ROTATE_RIGHT_EVENT, () =>
                        commit(rotateRight, 'rotateRight'),
                    ),
                    ctx.events.on(FLIP_HOR_EVENT, () =>
                        commit(flipHorizontal, 'flipHorizontal'),
                    ),
                    ctx.events.on(FLIP_VER_EVENT, () =>
                        commit(flipVertical, 'flipVertical'),
                    ),
                ];
                onCleanup(() => offs.forEach((off) => off()));
            },
            { immediate: true },
        );
        onBeforeUnmount(() => {
            turn.run?.cancel();
            turn.run = null;
        });

        return () => {
            if (!enabled.value) {
                return slots.default?.();
            }
            return h(
                'div',
                {
                    ref: wrapperEl,
                    class: 'lg-img-rotate',
                    style: { position: 'absolute', inset: '0' },
                },
                slots.default?.(),
            );
        };
    },
});

const Rotate: LgVuePlugin<RotateSettings> = {
    name: 'rotate',
    defaults: rotateSettings,
    slots: {
        toolbar: RotateToolbar,
        slideWrapper: RotateWrapper,
    },
};

export default Rotate;
