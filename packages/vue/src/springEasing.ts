import {
    MOTION_SPRINGS,
    getSpringEasing,
    type SpringConfig,
    type SpringEasing,
    type SpringToken,
} from '@lightgallery/headless';

/**
 * The CSS side of the motion vocabulary: a spring token as a transition
 * easing and duration, through `linear()` where the browser has it and
 * a fitted `cubic-bezier()` elsewhere. The curves come from
 * `@lightgallery/headless`; this file owns only the one-time feature
 * check, which needs the DOM.
 */

let linearEasingSupport: boolean | undefined;

/** Whether `transition-timing-function: linear(...)` works here. */
export function supportsLinearEasing(): boolean {
    if (linearEasingSupport === undefined) {
        linearEasingSupport =
            typeof CSS !== 'undefined' &&
            typeof CSS.supports === 'function' &&
            CSS.supports('transition-timing-function', 'linear(0, 1)');
    }
    return linearEasingSupport;
}

/**
 * A spring, by token or configuration, as a CSS transition easing and
 * duration. Custom transitions and plugins use it to move on the same
 * curves as the gallery's own springs:
 *
 * ```ts
 * const { easing, duration } = getSpringTransition('snap');
 * el.style.transition = `transform ${duration}ms ${easing}`;
 * ```
 */
export function getSpringTransition(
    spring: SpringToken | SpringConfig,
): SpringEasing {
    const config = typeof spring === 'string' ? MOTION_SPRINGS[spring] : spring;
    return getSpringEasing(config, supportsLinearEasing());
}
