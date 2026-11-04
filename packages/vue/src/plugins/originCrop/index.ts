import {
    getOriginCropFlight,
    getOriginPose,
    getOriginTransform,
    getOriginWindow,
    isWholeImage,
    parseBackgroundFit,
    parseCssPosition,
    parseCssUrl,
    parseObjectFit,
    type OriginWindowInput,
    type RectLike,
} from '@lightgallery/headless';
import {
    computed,
    defineComponent,
    h,
    inject,
    watch,
    type CSSProperties,
    type PropType,
    type VNodeChild,
} from 'vue';

import type { OriginAnimation } from '../../LgSlide.vue';
import {
    LG_PLUGIN_CONTEXT,
    type LgPluginContext,
    type LgVuePlugin,
    type OriginFlightInput,
    type OriginFlightOverride,
} from '../types';

/**
 * originCrop plugin (vanilla `lg-origin-crop`): zoom-from-origin flights
 * from cropped thumbnails. A grid tile cropped with `object-fit: cover`
 * (or `background-size: cover`) shows a window of the image, and the
 * built-in flight squashes the whole image into the tile. With this
 * plugin the window grows from the tile at a uniform scale while two
 * boxes around the slides crop the rest of the image, revealed as the
 * flight lands; the close flies back the same way. The plugin reads the
 * thumbnail's computed fit and position, so no markup is needed;
 * thumbnails the built-in flight lands exactly keep it.
 */

export interface OriginCropSettings {
    /** Enable/disable flights from a thumbnail's crop. */
    originCrop: boolean;
}

export const originCropSettings: OriginCropSettings = {
    originCrop: true,
};

// The stage boxes at rest, and the easing the flight rules fall back to.
const REST = 'translate3d(0, 0, 0)';
const DEFAULT_EASING = 'cubic-bezier(0, 0, 0.25, 1)';
const TIMING_FUNCTION = /^\s*([a-z-]+\([^)]*\)|[a-z-]+)/i;
const RECT_EPSILON = 0.5;

// A stage box fills the stage (.lg-content) as .lg-inner does.
const BOX: CSSProperties = {
    position: 'absolute',
    top: '0',
    right: '0',
    bottom: '0',
    left: '0',
};

function sameRect(a: RectLike, b: RectLike): boolean {
    return (
        Math.abs(a.left - b.left) < RECT_EPSILON &&
        Math.abs(a.top - b.top) < RECT_EPSILON &&
        Math.abs(a.width - b.width) < RECT_EPSILON &&
        Math.abs(a.height - b.height) < RECT_EPSILON
    );
}

/**
 * How a trigger paints its thumbnail: an img's object-fit/-position and
 * natural size, or the size/position keywords of a background image.
 */
function getThumbPaint(
    thumb: HTMLElement,
    style: CSSStyleDeclaration,
): Pick<OriginWindowInput, 'thumbSize' | 'fit' | 'position'> {
    if (thumb instanceof HTMLImageElement) {
        return {
            thumbSize:
                thumb.naturalWidth > 0
                    ? {
                          width: thumb.naturalWidth,
                          height: thumb.naturalHeight,
                      }
                    : undefined,
            fit: parseObjectFit(style.getPropertyValue('object-fit')),
            position: parseCssPosition(
                style.getPropertyValue('object-position'),
            ),
        };
    }
    return {
        fit:
            parseBackgroundFit(style.getPropertyValue('background-size')) ||
            'fill',
        position: parseCssPosition(
            style.getPropertyValue('background-position'),
        ),
    };
}

/**
 * The flight for a trigger when the built-in one cannot land it exactly: a
 * cropped thumbnail, one letterboxed in its box, or a background
 * thumbnail. Undefined otherwise, and the gallery flies as it always does.
 */
export function resolveOriginCropFlight(
    input: OriginFlightInput,
): OriginFlightOverride | undefined {
    const { trigger: thumb, triggerRect: box, imageSize } = input;
    if (!thumb) {
        return undefined;
    }
    const img = thumb instanceof HTMLImageElement;
    const style = window.getComputedStyle(thumb);
    const dummySrc = img
        ? undefined
        : parseCssUrl(style.getPropertyValue('background-image'));
    if (!img && !dummySrc) {
        return undefined;
    }
    const origin = getOriginWindow({
        box,
        imageSize,
        ...getThumbPaint(thumb, style),
    });
    const cropped = !isWholeImage(origin.window);
    if (img && !cropped && sameRect(origin.rect, box)) {
        return undefined;
    }
    const stage = {
        triggerRect: origin.rect,
        containerRect: input.containerRect,
        top: input.top,
        bottom: input.bottom,
    };
    if (!cropped) {
        return {
            transform: getOriginTransform({ ...stage, imageSize }),
            pose: getOriginPose({ ...stage, imageSize }),
            region: origin.region,
            dummySrc,
        };
    }
    const crop = getOriginCropFlight({
        ...stage,
        imageSize,
        window: origin.window,
    });
    return {
        transform: crop.transform,
        pose: crop.pose,
        boxes: { outer: crop.outer, inner: crop.inner },
        boxShifts: { outer: crop.outerShift, inner: crop.innerShift },
        region: origin.region,
        dummySrc,
    };
}

/**
 * The two stage boxes around the slides. Inert at rest; through a flight
 * from a cropped thumbnail they hide their overflow and translate against
 * each other so that their intersection is the thumbnail's box, opening
 * (or closing) with the slide on its duration and easing. They render in
 * the same flush as the slide's own flight steps, so each frame agrees.
 */
export const LgOriginCropStage = defineComponent({
    name: 'LgOriginCropStage',
    props: {
        originAnim: {
            type: Object as PropType<OriginAnimation | null>,
            default: null,
        },
    },
    setup(props, { slots }) {
        const ctx = inject(LG_PLUGIN_CONTEXT) as LgPluginContext;
        let easing = DEFAULT_EASING;
        // The slide's flight classes are on once armed: read its easing so
        // the boxes follow the same curve.
        watch(
            () => props.originAnim?.stage,
            (stage) => {
                if (stage !== 'armed') {
                    return;
                }
                const slide = ctx.refs.getCurrentSlide();
                const timing = slide
                    ? window
                          .getComputedStyle(slide)
                          .getPropertyValue('transition-timing-function')
                    : '';
                easing =
                    (TIMING_FUNCTION.exec(timing) || [])[1] || DEFAULT_EASING;
            },
            { flush: 'post' },
        );
        const styles = computed((): [CSSProperties, CSSProperties] => {
            const anim = props.originAnim;
            const boxes = anim?.boxes;
            if (!anim || !boxes) {
                return [BOX, BOX];
            }
            if (anim.spring) {
                // A spring flight writes the boxes' translation each frame
                // (the gesture composable, with the slide's): they crop,
                // nothing else.
                const cropping: CSSProperties = { ...BOX, overflow: 'hidden' };
                return [cropping, cropping];
            }
            const atCrop = !!anim.closing || anim.stage !== 'run';
            const transitioning = anim.stage !== 'init';
            const shared: CSSProperties = {
                ...BOX,
                overflow: 'hidden',
                transitionProperty: transitioning ? 'transform' : 'none',
                transitionDuration: transitioning
                    ? `${ctx.settings.value.startAnimationDuration}ms`
                    : undefined,
                transitionTimingFunction: transitioning ? easing : undefined,
            };
            return [
                { ...shared, transform: atCrop ? boxes.outer : REST },
                { ...shared, transform: atCrop ? boxes.inner : REST },
            ];
        });
        return (): VNodeChild =>
            h('div', { class: 'lg-origin-crop', style: styles.value[0] }, [
                h(
                    'div',
                    { class: 'lg-origin-crop', style: styles.value[1] },
                    slots.default?.(),
                ),
            ]);
    },
});

function setupOriginCrop(ctx: LgPluginContext): void {
    watch(
        computed(
            () =>
                (ctx.settings.value as unknown as OriginCropSettings)
                    .originCrop,
        ),
        (enabled, _prev, onCleanup) => {
            if (!enabled) {
                return;
            }
            ctx.layout.overrideOriginFlight(resolveOriginCropFlight);
            onCleanup(() => ctx.layout.overrideOriginFlight(null));
        },
        { immediate: true },
    );
}

const OriginCrop: LgVuePlugin<OriginCropSettings> = {
    name: 'originCrop',
    defaults: originCropSettings,
    setup: setupOriginCrop,
    slots: { slidesWrapper: LgOriginCropStage },
};

declare module '../../types' {
    interface LightGalleryPluginSettings {
        originCrop: Partial<OriginCropSettings>;
    }
}

export default OriginCrop;
