import {
    formatRotateTransform,
    getNavSpring,
    getRotateSnap,
    getRotateStateAt,
    getRotateTracks,
    isOrientationSwapped,
    rotateDefaultIcons,
    type RotateGesture,
    type RotatePose,
    type RotateTracks,
} from '@lightgallery/headless';
import { runSprings } from '../../lg-spring-runner';
import { lGEvents } from '../../lg-events';
import { LgQuery } from '../../lgQuery';
import { LightGallery } from '../../lightgallery';
import { rotateSettings, RotateSettings } from './lg-rotate-settings';

const REST_POSE: RotatePose = { angle: 0, scaleX: 1, scaleY: 1 };
const REST_VELOCITY: RotatePose = { angle: 0, scaleX: 0, scaleY: 0 };

const samePose = (a: RotatePose, b: RotatePose): boolean =>
    a.angle === b.angle && a.scaleX === b.scaleX && a.scaleY === b.scaleY;

/**
 * The transform a landed pose leaves on the wrapper: none at rest. An
 * inline transform, even the identity, keeps the wrapper a compositing
 * layer the photo zooms inside, which costs every pinch after.
 */
const restingTransform = (pose: RotatePose): string =>
    samePose(pose, REST_POSE) ? '' : formatRotateTransform(pose);

/**
 * A twist in progress: the wrapper it turns, the pose it left (the live
 * pose of a turn it took over) and that turn's events, which fire when
 * the twist's own turn lands.
 */
interface Twist {
    index: number;
    wrapper: HTMLElement;
    start: RotatePose;
    delta: number;
    events: Array<{ name: string; detail: unknown }>;
    /**
     * The wrapper has been written for this twist. A pinch that never
     * twists leaves the wrapper exactly as it found it: an inline
     * transform on it, even the resting one, is a compositing layer
     * the photo then zooms inside, and a cost on every pinch after.
     */
    written: boolean;
}

export default class Rotate {
    core: LightGallery;
    settings: RotateSettings;
    rotateValuesList!: {
        [key: string]: any;
    };
    private $LG!: LgQuery;
    /**
     * The turn in flight: a rotate or flip runs on springs (angle and
     * the two scales) that settle in `rotateSpeed`; a press mid-turn
     * continues from the running pose and velocity. Its events fire
     * when the springs rest.
     */
    private turn?: {
        index: number;
        wrapper: HTMLElement;
        target: RotatePose;
        tracks: RotateTracks;
        cancel: () => number;
        events: Array<{ name: string; detail: unknown }>;
    };
    /** The pose each slide's wrapper shows at rest. */
    private shown: { [index: number]: RotatePose } = {};
    /** The twist offered to the pinch while `pinchToRotate` is on. */
    private gesture?: RotateGesture;
    private twist?: Twist;
    constructor(instance: LightGallery, $LG: LgQuery) {
        // get lightGallery core plugin instance
        this.core = instance;
        this.$LG = $LG;

        // extend module default settings with lightGallery core settings
        this.settings = {
            ...rotateSettings,
            ...this.core.settings,
        };

        return this;
    }
    buildTemplates(): void {
        let rotateIcons = '';
        if (this.settings.flipVertical) {
            rotateIcons += `<button type="button" id="lg-flip-ver" aria-label="${
                this.settings.rotatePluginStrings?.flipVertical ??
                this.core.settings.strings.flipVertical
            }" class="lg-flip-ver lg-icon"></button>`;
        }
        if (this.settings.flipHorizontal) {
            rotateIcons += `<button type="button" id="lg-flip-hor" aria-label="${
                this.settings.rotatePluginStrings?.flipHorizontal ??
                this.core.settings.strings.flipHorizontal
            }" class="lg-flip-hor lg-icon"></button>`;
        }
        if (this.settings.rotateLeft) {
            rotateIcons += `<button type="button" id="lg-rotate-left" aria-label="${
                this.settings.rotatePluginStrings?.rotateLeft ??
                this.core.settings.strings.rotateLeft
            }" class="lg-rotate-left lg-icon"></button>`;
        }
        if (this.settings.rotateRight) {
            rotateIcons += `<button type="button" id="lg-rotate-right" aria-label="${
                this.settings.rotatePluginStrings?.rotateRight ??
                this.core.settings.strings.rotateRight
            }" class="lg-rotate-right lg-icon"></button>`;
        }
        this.core.$toolbar.append(rotateIcons);
    }

    init(): void {
        this.core.registerDefaultIcons(rotateDefaultIcons);
        if (!this.settings.rotate) {
            return;
        }
        this.buildTemplates();

        // Save rotate config for each item to persist its rotate, flip values
        // even after navigating to diferent slides
        this.rotateValuesList = {};

        if (this.settings.pinchToRotate) {
            this.gesture = this.createGesture();
            this.core.rotateGesture = this.gesture;
        }

        // event triggered after appending slide content
        this.core.LGel.on(`${lGEvents.slideItemLoad}.rotate`, (event) => {
            const { index } = event.detail;

            const rotateEl = this.core
                .getSlideItem(index)
                .find('.lg-img-rotate')
                .get();
            if (!rotateEl) {
                const imageWrap = this.core
                    .getSlideItem(index)
                    .find('.lg-object')
                    .first();

                imageWrap.wrap('lg-img-rotate');
            }
        });

        this.core.outer
            .find('#lg-rotate-left')
            .first()
            .on('click.lg', this.rotateLeft.bind(this));

        this.core.outer
            .find('#lg-rotate-right')
            .first()
            .on('click.lg', this.rotateRight.bind(this));

        this.core.outer
            .find('#lg-flip-hor')
            .first()
            .on('click.lg', this.flipHorizontal.bind(this));

        this.core.outer
            .find('#lg-flip-ver')
            .first()
            .on('click.lg', this.flipVertical.bind(this));

        // Reset rotate on slide change
        this.core.LGel.on(`${lGEvents.beforeSlide}.rotate`, (event) => {
            // A turn still in flight lands where it was going.
            this.settleTurn();
            if (!this.rotateValuesList[event.detail.index]) {
                this.rotateValuesList[event.detail.index] = {
                    rotate: 0,
                    flipHorizontal: 1,
                    flipVertical: 1,
                };
            }
        });

        // A rotated image's fit scale depends on the stage size.
        this.$LG(window).on(`resize.lg.rotate.global${this.core.lgId}`, () => {
            if (
                this.core.lgOpened &&
                this.rotateValuesList[this.core.index] &&
                this.isImageOrientationChanged()
            ) {
                this.applyStyles();
            }
        });
    }

    // At 90/270 degrees the image's rendered width runs vertically, so it
    // must be scaled down to keep fitting the stage; rotation never
    // upscales. Offset dimensions ignore transforms, so measuring stays
    // correct regardless of the current rotation.
    getFitScale(index: number = this.core.index): number {
        const rotateValue = this.rotateValuesList[index];
        const normalized = ((rotateValue.rotate % 360) + 360) % 360;
        if (normalized !== 90 && normalized !== 270) {
            return 1;
        }
        const $rotateEl = this.core
            .getSlideItem(index)
            .find('.lg-img-rotate')
            .first();
        const stage = $rotateEl.get() as HTMLElement;
        const image = stage && stage.querySelector('.lg-object');
        if (!stage || !image) {
            return 1;
        }
        const imageWidth = (image as HTMLElement).offsetWidth;
        const imageHeight = (image as HTMLElement).offsetHeight;
        const stageWidth = stage.clientWidth;
        const stageHeight = stage.clientHeight;
        if (!imageWidth || !imageHeight || !stageWidth || !stageHeight) {
            return 1;
        }
        return Math.min(stageWidth / imageHeight, stageHeight / imageWidth, 1);
    }

    /** The pose a slide's stored values ask for. */
    private getTargetPose(index: number = this.core.index): RotatePose {
        const rotateValue = this.rotateValuesList[index];
        const fitScale = this.getFitScale(index);
        return {
            angle: rotateValue.rotate,
            scaleX: rotateValue.flipHorizontal * fitScale,
            scaleY: rotateValue.flipVertical * fitScale,
        };
    }

    /**
     * Bring a slide's wrapper to its stored pose: on springs that settle
     * in `rotateSpeed` (a press mid-turn continues from the running pose
     * and velocity; a twist's release from the pose the fingers left,
     * `live`), or at once with motion reduced or a speed of 0. The
     * wrapper rides the compositor for the run.
     */
    applyStyles(
        live?: { pose: RotatePose; velocity: RotatePose },
        index: number = this.core.index,
    ): void {
        const wrapper = this.core
            .getSlideItem(index)
            .find('.lg-img-rotate')
            .first()
            .get();
        if (!wrapper) {
            return;
        }
        const target = this.getTargetPose(index);
        let from = this.shown[index] ?? REST_POSE;
        let velocity: RotatePose | undefined;
        let events: Array<{ name: string; detail: unknown }> = [];
        if (live) {
            this.settleTurn();
            from = live.pose;
            velocity = live.velocity;
        } else if (this.turn && this.turn.index === index) {
            const turn = this.turn;
            this.turn = undefined;
            const state = getRotateStateAt(turn.tracks, turn.cancel());
            from = state.pose;
            velocity = state.velocity;
            events = turn.events;
        } else {
            this.settleTurn();
        }
        const instant =
            this.core.settings.motion === 'reduced' ||
            !(this.settings.rotateSpeed > 0) ||
            // Fingers that lifted where the pose rests: nothing to run.
            (!!live &&
                samePose(from, target) &&
                samePose(velocity!, REST_VELOCITY));
        if (instant) {
            wrapper.style.transitionProperty = '';
            wrapper.style.transform = restingTransform(target);
            this.shown[index] = target;
            this.fireEvents(events);
            return;
        }
        const tracks = getRotateTracks(
            from,
            target,
            getNavSpring(this.settings.rotateSpeed),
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
        const turn = {
            index,
            wrapper,
            target,
            tracks,
            cancel: () => 0,
            events,
        };
        turn.cancel = runSprings(
            tracks,
            render,
            () => {
                if (this.turn === turn) {
                    this.turn = undefined;
                }
                this.landTurn(turn);
            },
            { elements: [wrapper] },
        );
        this.turn = turn;
    }

    /**
     * The twist the pinch calls into: the wrapper follows the fingers'
     * line while they hold it, and their release picks the quarter turn
     * the stored values keep, on the same springs a press runs.
     */
    private createGesture(): RotateGesture {
        const livePose = (twist: Twist): RotatePose => ({
            angle: twist.start.angle + twist.delta,
            scaleX: twist.start.scaleX,
            scaleY: twist.start.scaleY,
        });
        return {
            begin: (index) => {
                this.twist = undefined;
                if (!this.rotateValuesList[index]) {
                    this.rotateValuesList[index] = {
                        rotate: 0,
                        flipHorizontal: 1,
                        flipVertical: 1,
                    };
                }
                const wrapper = this.core
                    .getSlideItem(index)
                    .find('.lg-img-rotate')
                    .first()
                    .get() as HTMLElement | undefined;
                if (!wrapper) {
                    this.settleTurn();
                    return undefined;
                }
                // A turn still running on this slide (a press, the last
                // twist's release) hands over where it is: the fingers
                // take the photo from its live angle, no jump to the
                // quarter it was heading for; its events fire when the
                // twist's own turn lands.
                let start: RotatePose;
                let events: Array<{ name: string; detail: unknown }> = [];
                let written = false;
                const turn = this.turn;
                if (turn && turn.index === index) {
                    this.turn = undefined;
                    start = getRotateStateAt(turn.tracks, turn.cancel()).pose;
                    events = turn.events;
                    // The cancelled turn leaves its live frame to hold.
                    wrapper.style.transitionProperty = 'none';
                    wrapper.style.transform = formatRotateTransform(start);
                    written = true;
                } else {
                    this.settleTurn();
                    start = this.getTargetPose(index);
                }
                this.shown[index] = start;
                this.twist = {
                    index,
                    wrapper,
                    start,
                    delta: 0,
                    events,
                    written,
                };
                return { angle: start.angle, fit: Math.abs(start.scaleX) };
            },
            move: (delta) => {
                const twist = this.twist;
                if (!twist) {
                    return;
                }
                if (!twist.written) {
                    twist.wrapper.style.transitionProperty = 'none';
                    twist.written = true;
                }
                twist.delta = delta;
                twist.wrapper.style.transform = formatRotateTransform(
                    livePose(twist),
                );
            },
            end: (delta, velocity) => {
                const twist = this.twist;
                this.twist = undefined;
                const index = twist ? twist.index : this.core.index;
                const values = this.rotateValuesList[index];
                if (!twist || !values) {
                    // The gallery closed under the fingers: nothing to turn.
                    return { angle: 0, fit: 1 };
                }
                // The snap counts from where the twist began (the live
                // angle of a turn it took over), the event from the
                // quarter the values held.
                const previous = values.rotate;
                const snap = getRotateSnap(twist.start.angle, delta, velocity);
                if (!twist.written && snap.angle === previous) {
                    // A pinch that never twisted: the wrapper was never
                    // touched, and stays that way.
                    const target = this.getTargetPose(index);
                    return {
                        angle: target.angle,
                        fit: Math.abs(target.scaleX),
                    };
                }
                values.rotate = snap.angle;
                const target = this.getTargetPose(index);
                twist.delta = delta;
                this.applyStyles(
                    {
                        pose: livePose(twist),
                        velocity: { angle: velocity, scaleX: 0, scaleY: 0 },
                    },
                    index,
                );
                this.carryEvents(twist, index);
                if (snap.angle !== previous) {
                    this.triggerEvents(
                        snap.angle > previous
                            ? lGEvents.rotateRight
                            : lGEvents.rotateLeft,
                        { rotate: values.rotate, gesture: true },
                    );
                }
                return { angle: target.angle, fit: Math.abs(target.scaleX) };
            },
            cancel: () => {
                const twist = this.twist;
                this.twist = undefined;
                if (!twist || !twist.written) {
                    return;
                }
                this.applyStyles(
                    { pose: livePose(twist), velocity: REST_VELOCITY },
                    twist.index,
                );
                this.carryEvents(twist, twist.index);
            },
        };
    }

    /**
     * The events of the turn a twist took over: queued on the twist's
     * own turn to fire when it lands, fired now when it landed at once.
     */
    private carryEvents(twist: Twist, index: number): void {
        if (!twist.events.length) {
            return;
        }
        if (this.turn && this.turn.index === index) {
            this.turn.events.unshift(...twist.events.splice(0));
        } else {
            this.fireEvents(twist.events);
        }
    }

    /** A turn in flight lands on its target at once (a slide change, the close). */
    private settleTurn(): void {
        const turn = this.turn;
        if (!turn) {
            return;
        }
        this.turn = undefined;
        turn.cancel();
        this.landTurn(turn);
    }

    private landTurn(turn: NonNullable<Rotate['turn']>): void {
        turn.wrapper.style.transitionProperty = '';
        turn.wrapper.style.transform = restingTransform(turn.target);
        this.shown[turn.index] = turn.target;
        this.fireEvents(turn.events);
    }

    private fireEvents(events: Array<{ name: string; detail: unknown }>): void {
        events.splice(0).forEach(({ name, detail }) => {
            this.core.LGel.trigger(name, detail);
        });
    }

    rotateLeft(): void {
        this.rotateValuesList[this.core.index].rotate -= 90;
        this.applyStyles();
        this.triggerEvents(lGEvents.rotateLeft, {
            rotate: this.rotateValuesList[this.core.index].rotate,
        });
    }

    rotateRight(): void {
        this.rotateValuesList[this.core.index].rotate += 90;
        this.applyStyles();
        this.triggerEvents(lGEvents.rotateRight, {
            rotate: this.rotateValuesList[this.core.index].rotate,
        });
    }

    getCurrentRotation(el: HTMLElement): number {
        if (!el) {
            return 0;
        }
        const st = this.$LG(el).style();
        const tm =
            st.getPropertyValue('-webkit-transform') ||
            st.getPropertyValue('-moz-transform') ||
            st.getPropertyValue('-ms-transform') ||
            st.getPropertyValue('-o-transform') ||
            st.getPropertyValue('transform') ||
            'none';
        if (tm !== 'none') {
            const values = tm.split('(')[1].split(')')[0].split(',') as any;
            if (values) {
                const angle = Math.round(
                    Math.atan2(values[1], values[0]) * (180 / Math.PI),
                );
                return angle < 0 ? angle + 360 : angle;
            }
        }
        return 0;
    }

    flipHorizontal(): void {
        // At 90° / 270° the axes swap: the stored angle says which (the
        // wrapper's matrix may be mid-turn).
        const rotateAxis = isOrientationSwapped(
            this.rotateValuesList[this.core.index],
        )
            ? 'flipVertical'
            : 'flipHorizontal';
        this.rotateValuesList[this.core.index][rotateAxis] *= -1;
        this.applyStyles();
        this.triggerEvents(lGEvents.flipHorizontal, {
            flipHorizontal: this.rotateValuesList[this.core.index][rotateAxis],
        });
    }

    flipVertical(): void {
        // At 90° / 270° the axes swap: the stored angle says which (the
        // wrapper's matrix may be mid-turn).
        const rotateAxis = isOrientationSwapped(
            this.rotateValuesList[this.core.index],
        )
            ? 'flipHorizontal'
            : 'flipVertical';
        this.rotateValuesList[this.core.index][rotateAxis] *= -1;

        this.applyStyles();

        this.triggerEvents(lGEvents.flipVertical, {
            flipVertical: this.rotateValuesList[this.core.index][rotateAxis],
        });
    }

    /** The turn's event fires when its springs rest (at once without a turn). */
    triggerEvents(event: string, detail: any): void {
        if (this.turn && this.turn.index === this.core.index) {
            this.turn.events.push({ name: event, detail });
            return;
        }
        this.core.LGel.trigger(event, detail);
    }

    isImageOrientationChanged(): boolean {
        const rotateValue = this.rotateValuesList[this.core.index];
        const isRotated = Math.abs(rotateValue.rotate) % 360 !== 0;
        const ifFlippedHor = rotateValue.flipHorizontal < 0;
        const ifFlippedVer = rotateValue.flipVertical < 0;
        return isRotated || ifFlippedHor || ifFlippedVer;
    }

    closeGallery(): void {
        // Nothing to reset when the plugin was switched off at init.
        if (!this.settings.rotate) return;
        if (this.isImageOrientationChanged()) {
            this.core.getSlideItem(this.core.index).css('opacity', 0);
        }
        this.settleTurn();
        this.twist = undefined;
        // The values reset with the gallery: the wrappers go back to
        // rest too (behind the hidden slide), so the next turn starts
        // from what shows.
        this.core.outer.find('.lg-img-rotate').css('transform', '');
        this.shown = {};
        this.rotateValuesList = {};
    }

    destroy(): void {
        this.settleTurn();
        this.twist = undefined;
        if (this.core.rotateGesture === this.gesture) {
            this.core.rotateGesture = undefined;
        }
        this.gesture = undefined;
        // Unbind all events added by lightGallery rotate plugin
        this.core.LGel.off('.lg.rotate');
        this.core.LGel.off('.rotate');
        this.$LG(window).off(`.lg.rotate.global${this.core.lgId}`);
    }
}
