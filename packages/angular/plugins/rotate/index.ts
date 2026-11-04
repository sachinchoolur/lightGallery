import { NgTemplateOutlet } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    input,
    signal,
    untracked,
    viewChild,
    type ElementRef,
    type TemplateRef,
} from '@angular/core';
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
    isOrientationSwapped,
    initialRotateSlice,
    rotateLeft,
    rotateRight,
    type RotateGesture,
    type RotatePose,
    type RotateSlice,
    type RotateTracks,
    rotateDefaultIcons,
} from '@lightgallery/headless';
import {
    LG_PLUGIN_CONTEXT,
    type LgFeature,
    type LgGalleryItem,
    LgCiComponent,
    resolveIconSlot,
    runSprings,
} from '@lightgallery/angular';

const REST_POSE: RotatePose = { angle: 0, scaleX: 1, scaleY: 1 };
const REST_VELOCITY: RotatePose = { angle: 0, scaleX: 0, scaleY: 0 };
const samePose = (a: RotatePose, b: RotatePose): boolean =>
    a.angle === b.angle && a.scaleX === b.scaleX && a.scaleY === b.scaleY;

/**
 * Rotate feature (2.x `lg-rotate`): rotate/flip the current image.
 * Transform ownership follows the zoom slide-wrapper pattern; compose with
 * zoom as `[withZoom(), withRotate()]` so zoom stays outermost (2.x DOM).
 *
 * Deviation (noted, shared with React): 2.x kept rotate values for every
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
     * the zoom feature's pinch (both features loaded, or no twist): past
     * a small lock the photo follows the fingers' line, scaling and
     * panning with them, and settles on the nearest quarter turn when
     * they lift, a flick carrying it over. The rotate events fire as they
     * do for the buttons. See <a href="/docs/settings/#rotate-plugin">Rotate settings</a>.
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

@Component({
    selector: 'lg-rotate-toolbar',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LgCiComponent],
    template: `
        @if (settings().rotate) { @if (settings().flipVertical) {
        <button
            type="button"
            class="lg-flip-ver lg-icon lg-icon-custom"
            [attr.aria-label]="strings().flipVertical"
            (click)="emit(FLIP_VER)"
        >
            <lg-ci
                [slot]="ciFlipVertical()"
                [names]="['flipVertical']"
                [icons]="defaultIcons"
            />
        </button>
        } @if (settings().flipHorizontal) {
        <button
            type="button"
            class="lg-flip-hor lg-icon lg-icon-custom"
            [attr.aria-label]="strings().flipHorizontal"
            (click)="emit(FLIP_HOR)"
        >
            <lg-ci
                [slot]="ciFlipHorizontal()"
                [names]="['flipHorizontal']"
                [icons]="defaultIcons"
            />
        </button>
        } @if (settings().rotateLeft) {
        <button
            type="button"
            class="lg-rotate-left lg-icon lg-icon-custom"
            [attr.aria-label]="strings().rotateLeft"
            (click)="emit(ROTATE_LEFT)"
        >
            <lg-ci
                [slot]="ciRotateLeft()"
                [names]="['rotateLeft']"
                [icons]="defaultIcons"
            />
        </button>
        } @if (settings().rotateRight) {
        <button
            type="button"
            class="lg-rotate-right lg-icon lg-icon-custom"
            [attr.aria-label]="strings().rotateRight"
            (click)="emit(ROTATE_RIGHT)"
        >
            <lg-ci
                [slot]="ciRotateRight()"
                [names]="['rotateRight']"
                [icons]="defaultIcons"
            />
        </button>
        } }
    `,
})
export class LgRotateToolbarComponent {
    private readonly ctx = inject(LG_PLUGIN_CONTEXT);
    protected readonly defaultIcons = rotateDefaultIcons;
    protected readonly ciFlipVertical = computed(() =>
        resolveIconSlot(this.ctx.icons?.(), ['flipVertical']),
    );
    protected readonly ciFlipHorizontal = computed(() =>
        resolveIconSlot(this.ctx.icons?.(), ['flipHorizontal']),
    );
    protected readonly ciRotateLeft = computed(() =>
        resolveIconSlot(this.ctx.icons?.(), ['rotateLeft']),
    );
    protected readonly ciRotateRight = computed(() =>
        resolveIconSlot(this.ctx.icons?.(), ['rotateRight']),
    );
    protected readonly settings = computed(
        () => this.ctx.settings() as unknown as RotateResolved,
    );
    protected readonly strings = computed(() => {
        const legacy = this.settings().rotatePluginStrings;
        const coreStrings = this.ctx.settings().strings;
        return {
            flipVertical: legacy?.flipVertical ?? coreStrings.flipVertical,
            flipHorizontal:
                legacy?.flipHorizontal ?? coreStrings.flipHorizontal,
            rotateLeft: legacy?.rotateLeft ?? coreStrings.rotateLeft,
            rotateRight: legacy?.rotateRight ?? coreStrings.rotateRight,
        };
    });
    protected readonly ROTATE_LEFT = ROTATE_LEFT_EVENT;
    protected readonly ROTATE_RIGHT = ROTATE_RIGHT_EVENT;
    protected readonly FLIP_HOR = FLIP_HOR_EVENT;
    protected readonly FLIP_VER = FLIP_VER_EVENT;

    protected emit(name: string): void {
        this.ctx.events.emit(name, undefined);
    }
}

@Component({
    selector: 'lg-rotate-wrapper',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet],
    template: `
        @if (enabled()) {
        <div
            #wrapperEl
            class="lg-img-rotate"
            [style.position]="'absolute'"
            [style.inset]="'0'"
        >
            <ng-container [ngTemplateOutlet]="content()" />
        </div>
        } @else {
        <ng-container [ngTemplateOutlet]="content()" />
        }
    `,
})
export class LgRotateWrapperComponent {
    readonly item = input.required<LgGalleryItem>();
    readonly index = input.required<number>();
    readonly isCurrent = input(false);
    readonly content = input.required<TemplateRef<unknown>>();

    private readonly ctx = inject(LG_PLUGIN_CONTEXT);
    protected readonly settings = computed(
        () => this.ctx.settings() as unknown as RotateResolved,
    );
    protected readonly enabled = computed(
        () => this.settings().rotate && getSlideType(this.item()) === 'image',
    );

    private readonly slice = signal<RotateSlice>(initialRotateSlice);
    private readonly wrapperEl =
        viewChild<ElementRef<HTMLDivElement>>('wrapperEl');
    /**
     * The turn in flight: a rotate or flip runs on springs (angle and
     * the two scales) that settle in `rotateSpeed`; a press mid-turn
     * continues from the running pose and velocity; the public events
     * fire when the springs rest. The wrapper's transform is written
     * here, per frame, not bound.
     */
    private readonly turn: {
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

    // At 90°/270° the image must refit the stage (offset dimensions are
    // transform-independent, so measuring stays correct mid-rotation).
    private poseOf(current: RotateSlice): RotatePose {
        const wrapper = this.wrapperEl()?.nativeElement;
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

    private emitAll(): void {
        this.turn.events.splice(0).forEach(({ name, next, gesture }) => {
            switch (name) {
                case 'rotateLeft':
                    this.ctx.emit('rotateLeft', {
                        rotate: next.rotate,
                        ...(gesture ? { gesture } : {}),
                    });
                    break;
                case 'rotateRight':
                    this.ctx.emit('rotateRight', {
                        rotate: next.rotate,
                        ...(gesture ? { gesture } : {}),
                    });
                    break;
                case 'flipHorizontal':
                    this.ctx.emit('flipHorizontal', {
                        flipHorizontal: next.flipHorizontal,
                    });
                    break;
                case 'flipVertical':
                    this.ctx.emit('flipVertical', {
                        flipVertical: next.flipVertical,
                    });
            }
        });
    }

    /** The wrapper rests on `pose`; the events waiting for it fire. */
    private land(pose: RotatePose): void {
        this.turn.run = null;
        this.turn.shown = pose;
        const wrapper = this.wrapperEl()?.nativeElement;
        if (wrapper) {
            wrapper.style.transitionProperty = '';
            // None at rest: an inline transform, even the identity, keeps
            // the wrapper a compositing layer the photo zooms inside.
            wrapper.style.transform = samePose(pose, REST_POSE)
                ? ''
                : formatRotateTransform(pose);
        }
        this.emitAll();
    }

    /** A turn in flight lands on its target at once (a slide change, destroy). */
    private settleTurn(): void {
        const run = this.turn.run;
        if (run) {
            run.cancel();
            this.land(run.target);
        }
    }

    /**
     * Bring the wrapper to `target`: on springs from the pose shown so
     * far (or from where a running turn is, with its velocity; or from
     * the pose a twist's fingers left, `live`), or at once with motion
     * reduced or a speed of 0.
     */
    private turnTo(
        target: RotatePose,
        live?: { pose: RotatePose; velocity: RotatePose },
    ): void {
        const wrapper = this.wrapperEl()?.nativeElement;
        const turn = this.turn;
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
                this.land(target);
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
        const settings = untracked(this.settings);
        const instant =
            (settings as unknown as { motion?: string }).motion === 'reduced' ||
            !(settings.rotateSpeed > 0);
        if (instant) {
            this.land(target);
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
                    this.land(target);
                }
            },
            { elements: [wrapper] },
        );
        turn.run = run;
    }

    constructor() {
        effect((onCleanup) => {
            if (!this.isCurrent() || !this.enabled()) {
                return;
            }
            const events = this.ctx.events;
            const offs = [
                events.on(ROTATE_LEFT_EVENT, () =>
                    this.commit(rotateLeft, 'rotateLeft'),
                ),
                events.on(ROTATE_RIGHT_EVENT, () =>
                    this.commit(rotateRight, 'rotateRight'),
                ),
                events.on(FLIP_HOR_EVENT, () =>
                    this.commit(flipHorizontal, 'flipHorizontal'),
                ),
                events.on(FLIP_VER_EVENT, () =>
                    this.commit(flipVertical, 'flipVertical'),
                ),
            ];
            onCleanup(() => offs.forEach((off) => off()));
        });
        // The turn follows the stored values once the view has the
        // wrapper; at 90°/270° a resize refits on the same springs.
        effect((onCleanup) => {
            const slice = this.slice();
            if (!this.wrapperEl() || !this.enabled()) {
                return;
            }
            untracked(() => this.turnTo(this.poseOf(slice)));
            if (!isOrientationSwapped(slice)) {
                return;
            }
            const onResize = () => this.turnTo(this.poseOf(slice));
            window.addEventListener('resize', onResize);
            onCleanup(() => window.removeEventListener('resize', onResize));
        });
        effect(() => {
            if (!this.isCurrent()) {
                untracked(() => this.settleTurn());
            }
        });
        // The twist the zoom feature's pinch calls into, offered while
        // this slide shows: the wrapper follows the fingers' line, and
        // their release picks the quarter turn the slice keeps, on the
        // same springs a press runs.
        effect((onCleanup) => {
            if (
                !this.isCurrent() ||
                !this.enabled() ||
                !this.settings().pinchToRotate
            ) {
                return;
            }
            const handler = this.createGesture();
            this.ctx.rotateGesture.current = handler;
            onCleanup(() => {
                if (this.ctx.rotateGesture.current === handler) {
                    this.ctx.rotateGesture.current = null;
                }
            });
        });
        inject(DestroyRef).onDestroy(() => {
            this.turn.run?.cancel();
            this.turn.run = null;
        });
    }

    private createGesture(): RotateGesture {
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
        return {
            begin: () => {
                const wrapper = this.wrapperEl()?.nativeElement;
                twist = null;
                if (!wrapper) {
                    return undefined;
                }
                // A turn still running (a press, the last twist's
                // release) hands over where it is: no jump to the
                // quarter it was heading for; its events stay queued
                // for the twist's own landing.
                const run = this.turn.run;
                let start: RotatePose;
                if (run) {
                    start = getRotateStateAt(run.tracks, run.cancel()).pose;
                    this.turn.run = null;
                } else {
                    start = this.poseOf(untracked(this.slice));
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
                this.turn.shown = start;
                twist = { start, delta: 0, written };
                return { angle: start.angle, fit: Math.abs(start.scaleX) };
            },
            move: (delta) => {
                const wrapper = this.wrapperEl()?.nativeElement;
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
                const current = untracked(this.slice);
                const snap = getRotateSnap(
                    twist ? twist.start.angle : current.rotate,
                    delta,
                    velocity,
                );
                if (twist && !twist.written && snap.angle === current.rotate) {
                    // A pinch that never twisted: the wrapper was never
                    // touched, and stays that way.
                    twist = null;
                    const target = this.poseOf(current);
                    return {
                        angle: target.angle,
                        fit: Math.abs(target.scaleX),
                    };
                }
                const next = { ...current, rotate: snap.angle };
                const target = this.poseOf(next);
                if (snap.angle !== current.rotate) {
                    // The public event fires once the turn rests.
                    this.turn.events.push({
                        name:
                            snap.angle > current.rotate
                                ? 'rotateRight'
                                : 'rotateLeft',
                        next,
                        gesture: true,
                    });
                }
                if (twist) {
                    twist.delta = delta;
                    this.turnTo(target, {
                        pose: livePose(twist),
                        velocity: { angle: velocity, scaleX: 0, scaleY: 0 },
                    });
                    twist = null;
                }
                this.slice.set(next);
                return { angle: target.angle, fit: Math.abs(target.scaleX) };
            },
            cancel: () => {
                if (!twist || !twist.written) {
                    twist = null;
                    return;
                }
                const left = twist;
                twist = null;
                this.turnTo(this.poseOf(untracked(this.slice)), {
                    pose: livePose(left),
                    velocity: REST_VELOCITY,
                });
            },
        };
    }

    private commit(
        transition: (slice: RotateSlice) => RotateSlice,
        eventName:
            | 'rotateLeft'
            | 'rotateRight'
            | 'flipHorizontal'
            | 'flipVertical',
    ): void {
        const next = transition(untracked(this.slice));
        // The public event fires once the turn rests.
        this.turn.events.push({ name: eventName, next });
        this.slice.set(next);
    }
}

export function withRotate(
    options: Partial<RotateSettings> = {},
): LgFeature<RotateSettings> {
    return {
        name: 'rotate',
        defaults: rotateSettings,
        options,
        slots: {
            toolbar: LgRotateToolbarComponent,
            slideWrapper: LgRotateWrapperComponent,
        },
    };
}
