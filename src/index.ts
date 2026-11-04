import { setLicenseKey } from '@lightgallery/headless';

import { getSpringTransition, supportsLinearEasing } from './lg-motion';
import { LightGallerySettings } from './lg-settings';
import { LightGallery } from './lightgallery';

function lightGallery(
    el: HTMLElement,
    options?: LightGallerySettings,
): LightGallery {
    return new LightGallery(el, options);
}
/**
 * Set the license key once for every gallery on the page, before creating
 * them. A gallery's own `licenseKey` still wins.
 * See <a href="/docs/license/">License</a>.
 */
lightGallery.setLicenseKey = setLicenseKey;
/**
 * A spring token (or spring configuration) as a CSS transition easing and
 * duration, for custom transitions and plugins that move on the gallery's
 * own curves: `lightGallery.getSpringTransition('snap')`.
 * See <a href="/docs/creating-plugins/">Creating plugins</a>.
 */
lightGallery.getSpringTransition = getSpringTransition;
/** Whether this browser runs `linear()` easings (else a fitted bezier). */
lightGallery.supportsLinearEasing = supportsLinearEasing;
export default lightGallery;
export type { LightGallery };
export type { LgIconName, LgIcons } from './lg-icons';
// The options object (core and plugin settings) and a `dynamicEl` item.
export type { LightGallerySettings } from './lg-settings';
export type { GalleryItem } from './lg-utils';
// Event `detail` payloads, as listed on the events docs page.
export type {
    AfterAppendSlideEventDetail,
    AfterAppendSubHtmlDetail,
    AfterCloseDetail,
    AfterOpenDetail,
    AfterSlideDetail,
    BeforeCloseDetail,
    BeforeNextSlideDetail,
    BeforeOpenDetail,
    BeforePrevSlideDetail,
    BeforeSlideDetail,
    ContainerResizeDetail,
    DragEndDetail,
    DragMoveDetail,
    DragStartDetail,
    FlipHorizontalDetail,
    FlipVerticalDetail,
    HasVideoDetail,
    InitDetail,
    PosterClickDetail,
    RotateLeftDetail,
    RotateRightDetail,
    SlideItemLoadDetail,
} from './lg-events';
