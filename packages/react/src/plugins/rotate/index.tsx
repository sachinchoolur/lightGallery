import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type ReactElement,
} from 'react';
import {
    flipHorizontal,
    flipVertical,
    formatRotateTransform,
    getNavSpring,
    getRotateFitScale,
    getRotateSnap,
    getRotateStateAt,
    getRotateTracks,
    getSlideType,
    initialRotateSlice,
    isOrientationSwapped,
    rotateLeft,
    rotateRight,
    type RotateGesture,
    type RotatePose,
    type RotateSlice,
    type RotateTracks,
    rotateDefaultIcons,
} from '@lightgallery/headless';

import { useGalleryInternal } from '../../context';
import { cx } from '../../cx';
import { useCustomIcons } from '../../icons';
import { usePluginSettings } from '../runtime';
import { runSprings } from '../../springRunner';
import type { LgPlugin, SlideWrapperProps } from '../types';

/**
 * Rotate plugin (2.x `lg-rotate`): rotate/flip the current image. Transform
 * ownership follows the zoom plugin's slide-wrapper pattern; compose with
 * zoom as `plugins={[Zoom, Rotate]}` so zoom stays outermost (2.x DOM order).
 *
 * Deviation (noted): 2.x kept rotate values for every visited slide until
 * close; here values live in the slide's wrapper, so they reset if a slide
 * leaves the windowed DOM.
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

function RotateToolbar(): ReactElement | null {
    const internal = useGalleryInternal();
    const settings = usePluginSettings<RotateSettings>();
    const flipVerIcon = useCustomIcons(['flipVertical'], rotateDefaultIcons);
    const flipHorIcon = useCustomIcons(['flipHorizontal'], rotateDefaultIcons);
    const rotateLeftIcon = useCustomIcons(['rotateLeft'], rotateDefaultIcons);
    const rotateRightIcon = useCustomIcons(['rotateRight'], rotateDefaultIcons);
    if (!settings.rotate) {
        return null;
    }
    const emit = (name: string) => internal.events.emit(name, undefined);
    const legacy = settings.rotatePluginStrings;
    const strings = {
        flipVertical: legacy?.flipVertical ?? settings.strings.flipVertical,
        flipHorizontal:
            legacy?.flipHorizontal ?? settings.strings.flipHorizontal,
        rotateLeft: legacy?.rotateLeft ?? settings.strings.rotateLeft,
        rotateRight: legacy?.rotateRight ?? settings.strings.rotateRight,
    };
    return (
        <>
            {settings.flipVertical && (
                <button
                    type="button"
                    aria-label={strings.flipVertical}
                    className={cx('lg-flip-ver lg-icon', flipVerIcon.className)}
                    onClick={() => emit(FLIP_VER_EVENT)}
                >
                    {flipVerIcon.content}
                </button>
            )}
            {settings.flipHorizontal && (
                <button
                    type="button"
                    aria-label={strings.flipHorizontal}
                    className={cx('lg-flip-hor lg-icon', flipHorIcon.className)}
                    onClick={() => emit(FLIP_HOR_EVENT)}
                >
                    {flipHorIcon.content}
                </button>
            )}
            {settings.rotateLeft && (
                <button
                    type="button"
                    aria-label={strings.rotateLeft}
                    className={cx(
                        'lg-rotate-left lg-icon',
                        rotateLeftIcon.className,
                    )}
                    onClick={() => emit(ROTATE_LEFT_EVENT)}
                >
                    {rotateLeftIcon.content}
                </button>
            )}
            {settings.rotateRight && (
                <button
                    type="button"
                    aria-label={strings.rotateRight}
                    className={cx(
                        'lg-rotate-right lg-icon',
                        rotateRightIcon.className,
                    )}
                    onClick={() => emit(ROTATE_RIGHT_EVENT)}
                >
                    {rotateRightIcon.content}
                </button>
            )}
        </>
    );
}

const REST_POSE: RotatePose = { angle: 0, scaleX: 1, scaleY: 1 };
const REST_VELOCITY: RotatePose = { angle: 0, scaleX: 0, scaleY: 0 };

const samePose = (a: RotatePose, b: RotatePose) =>
    a.angle === b.angle && a.scaleX === b.scaleX && a.scaleY === b.scaleY;

interface RotateEvent {
    name: string;
    detail: Record<string, number | boolean>;
}

/**
 * The turn in flight: a rotate or flip runs on springs (angle and the
 * two scales) that settle in `rotateSpeed`; a press mid-turn continues
 * from the running pose and velocity; the public events fire when the
 * springs rest. The wrapper's transform is written here, per frame, not
 * bound.
 */
interface Turn {
    /** The pose the wrapper shows at rest. */
    shown: RotatePose;
    run: {
        target: RotatePose;
        tracks: RotateTracks;
        cancel: () => number;
    } | null;
    events: RotateEvent[];
}

function RotateWrapper({
    item,
    isCurrent,
    children,
}: SlideWrapperProps): ReactElement {
    const internal = useGalleryInternal();
    const settings = usePluginSettings<RotateSettings>();
    const enabled = settings.rotate && getSlideType(item) === 'image';
    const [slice, setSlice] = useState<RotateSlice>(initialRotateSlice);
    const sliceRef = useRef(slice);
    sliceRef.current = slice;
    const wrapperRef = useRef<HTMLDivElement>(null);
    const turnRef = useRef<Turn>({ shown: REST_POSE, run: null, events: [] });

    // At 90°/270° the image must refit the stage (offset dimensions are
    // transform-independent, so measuring stays correct mid-rotation).
    const poseOf = (current: RotateSlice): RotatePose => {
        const wrapper = wrapperRef.current;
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
    };

    /** The wrapper rests on `pose`; the events waiting for it fire. */
    const land = (pose: RotatePose) => {
        const turn = turnRef.current;
        turn.run = null;
        turn.shown = pose;
        const wrapper = wrapperRef.current;
        if (wrapper) {
            wrapper.style.transitionProperty = '';
            // None at rest: an inline transform, even the identity, keeps
            // the wrapper a compositing layer the photo zooms inside.
            wrapper.style.transform = samePose(pose, REST_POSE)
                ? ''
                : formatRotateTransform(pose);
        }
        turn.events
            .splice(0)
            .forEach(({ name, detail }) => internal.events.emit(name, detail));
    };

    /** A turn in flight lands on its target at once (a slide change, unmount). */
    const settle = () => {
        const run = turnRef.current.run;
        if (run) {
            run.cancel();
            land(run.target);
        }
    };

    /**
     * Bring the wrapper to `target`: on springs from the pose shown so
     * far (or from where a running turn is, with its velocity; or from
     * the pose a twist's fingers left, `live`), or at once with motion
     * reduced or a speed of 0.
     */
    const turnTo = (
        target: RotatePose,
        live?: { pose: RotatePose; velocity: RotatePose },
    ) => {
        const wrapper = wrapperRef.current;
        const turn = turnRef.current;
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
            if (samePose(from, target) && samePose(velocity, REST_VELOCITY)) {
                land(target);
                return;
            }
        } else if (turn.run) {
            const state = getRotateStateAt(turn.run.tracks, turn.run.cancel());
            turn.run = null;
            from = state.pose;
            velocity = state.velocity;
        } else if (samePose(from, target) && turn.events.length === 0) {
            return;
        }
        const instant =
            (settings as unknown as { motion?: string }).motion === 'reduced' ||
            !(settings.rotateSpeed > 0);
        if (instant) {
            land(target);
            return;
        }
        const tracks = getRotateTracks(
            from,
            target,
            getNavSpring(settings.rotateSpeed),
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
    };

    // The turn follows the stored values, before the frame paints; at
    // 90°/270° a resize refits on the same springs.
    useLayoutEffect(() => {
        if (!enabled) {
            return;
        }
        turnTo(poseOf(slice));
        if (!isOrientationSwapped(slice)) {
            return;
        }
        const onResize = () => turnTo(poseOf(slice));
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [slice, enabled]);
    useEffect(() => {
        if (!isCurrent) {
            settle();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isCurrent]);
    useEffect(
        () => () => {
            turnRef.current.run?.cancel();
            turnRef.current.run = null;
        },
        [],
    );

    // The twist the zoom plugin's pinch calls into, offered while this
    // slide shows: the wrapper follows the fingers' line, and their
    // release picks the quarter turn the slice keeps, on the same
    // springs a press runs.
    useEffect(() => {
        if (!isCurrent || !enabled || !settings.pinchToRotate) {
            return;
        }
        let twist: {
            start: RotatePose;
            delta: number;
            written: boolean;
        } | null = null;
        const livePose = (current: { start: RotatePose; delta: number }) => ({
            angle: current.start.angle + current.delta,
            scaleX: current.start.scaleX,
            scaleY: current.start.scaleY,
        });
        const handler: RotateGesture = {
            begin: () => {
                const wrapper = wrapperRef.current;
                twist = null;
                if (!wrapper) {
                    return undefined;
                }
                // A turn still running (a press, the last twist's
                // release) hands over where it is: no jump to the
                // quarter it was heading for; its events stay queued
                // for the twist's own landing.
                const run = turnRef.current.run;
                let start: RotatePose;
                if (run) {
                    start = getRotateStateAt(run.tracks, run.cancel()).pose;
                    turnRef.current.run = null;
                } else {
                    start = poseOf(sliceRef.current);
                }
                // A pinch that never twists leaves the wrapper exactly as it
                // found it (an inline transform, even the resting one, is a
                // compositing layer the photo then zooms inside); a turn taken
                // over leaves its live frame to hold.
                let written = false;
                if (run) {
                    wrapper.style.transitionProperty = 'none';
                    wrapper.style.transform = formatRotateTransform(start);
                    written = true;
                }
                turnRef.current.shown = start;
                twist = { start, delta: 0, written };
                return { angle: start.angle, fit: Math.abs(start.scaleX) };
            },
            move: (delta) => {
                const wrapper = wrapperRef.current;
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
                // The snap counts from where the twist began (the live
                // angle of a turn it took over), the event from the
                // quarter the slice held.
                const previous = sliceRef.current.rotate;
                const snap = getRotateSnap(
                    twist ? twist.start.angle : previous,
                    delta,
                    velocity,
                );
                if (twist && !twist.written && snap.angle === previous) {
                    // A pinch that never twisted: the wrapper was never
                    // touched, and stays that way.
                    twist = null;
                    const target = poseOf(sliceRef.current);
                    return {
                        angle: target.angle,
                        fit: Math.abs(target.scaleX),
                    };
                }
                const next = { ...sliceRef.current, rotate: snap.angle };
                sliceRef.current = next;
                const target = poseOf(next);
                if (snap.angle !== previous) {
                    // The public event fires once the turn rests.
                    turnRef.current.events.push({
                        name:
                            snap.angle > previous
                                ? 'rotateRight'
                                : 'rotateLeft',
                        detail: { rotate: next.rotate, gesture: true },
                    });
                }
                if (twist) {
                    twist.delta = delta;
                    turnTo(target, {
                        pose: livePose(twist),
                        velocity: { angle: velocity, scaleX: 0, scaleY: 0 },
                    });
                    twist = null;
                }
                setSlice(next);
                return { angle: target.angle, fit: Math.abs(target.scaleX) };
            },
            cancel: () => {
                if (!twist || !twist.written) {
                    twist = null;
                    return;
                }
                const left = twist;
                twist = null;
                turnTo(poseOf(sliceRef.current), {
                    pose: livePose(left),
                    velocity: REST_VELOCITY,
                });
            },
        };
        internal.rotateGesture.current = handler;
        return () => {
            if (internal.rotateGesture.current === handler) {
                internal.rotateGesture.current = null;
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isCurrent, enabled, settings.pinchToRotate]);

    useEffect(() => {
        if (!isCurrent || !enabled) {
            return;
        }
        const { events } = internal;
        const commit = (
            transition: (slice: RotateSlice) => RotateSlice,
            eventName: string,
            payload: (next: RotateSlice) => Record<string, number>,
        ) => {
            const next = transition(sliceRef.current);
            sliceRef.current = next;
            // The public event fires once the turn rests.
            turnRef.current.events.push({
                name: eventName,
                detail: payload(next),
            });
            setSlice(next);
        };
        const offs = [
            events.on(ROTATE_LEFT_EVENT, () =>
                commit(rotateLeft, 'rotateLeft', (next) => ({
                    rotate: next.rotate,
                })),
            ),
            events.on(ROTATE_RIGHT_EVENT, () =>
                commit(rotateRight, 'rotateRight', (next) => ({
                    rotate: next.rotate,
                })),
            ),
            events.on(FLIP_HOR_EVENT, () =>
                commit(flipHorizontal, 'flipHorizontal', (next) => ({
                    flipHorizontal: next.flipHorizontal,
                })),
            ),
            events.on(FLIP_VER_EVENT, () =>
                commit(flipVertical, 'flipVertical', (next) => ({
                    flipVertical: next.flipVertical,
                })),
            ),
        ];
        return () => offs.forEach((off) => off());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isCurrent, enabled]);

    if (!enabled) {
        return <>{children}</>;
    }

    return (
        <div
            ref={wrapperRef}
            className="lg-img-rotate"
            style={{ position: 'absolute', inset: 0 }}
        >
            {children}
        </div>
    );
}

const Rotate: LgPlugin<RotateSettings> = {
    name: 'rotate',
    defaults: rotateSettings,
    slots: {
        toolbar: RotateToolbar,
        slideWrapper: RotateWrapper,
    },
};

declare module '../../types' {
    interface LightGalleryPluginSettings {
        rotate: Partial<RotateSettings>;
    }
}

export default Rotate;
