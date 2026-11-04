/** Public API surface of @lightgallery/angular. */
export { LgGalleryComponent } from './lib/gallery.component';
export { LgGalleryItemDirective } from './lib/item.directive';
export { setLicenseKey } from '@lightgallery/headless';
export { LgGesturesDirective } from './lib/gestures.directive';
export {
    LgCaptionComponent,
    LgCaptionContentComponent,
} from './lib/caption.component';
export { LgImageSlideComponent } from './lib/image-slide.component';
export { LgIframeSlideComponent } from './lib/iframe-slide.component';
export { LgSlideComponent, type OriginAnimation } from './lib/slide.component';
export { LgSlideWrappersComponent } from './lib/slide-wrappers.component';
export { LgStageWrappersComponent } from './lib/stage-wrappers.component';
export {
    dedupeFeatures,
    withRtl,
    LG_FEATURE,
    LG_FEATURE_INIT,
    LG_PLUGIN_CONTEXT,
    type LgFeature,
    type LgFeatureLayout,
    type LgFeatureRefs,
    type LgFeatureSlots,
    type LgMediaPosition,
    type LgPluginContext,
    type LgSlideRenderer,
    type LgSlideWrapperInputs,
    type LgSlidesWrapperInputs,
    type OriginFlightInput,
    type OriginFlightOverride,
    type OriginFlightResolver,
    type ResolvedFeatureSettings,
} from './lib/features';
export {
    LgCaptionDirective,
    LgCounterDirective,
    LgNextButtonDirective,
    LgPrevButtonDirective,
    type LgCaptionContext,
    type LgCounterContext,
} from './lib/slots';
export {
    LgCiComponent,
    LgIconDirective,
    resolveIconSlot,
    type LgIconContext,
    type LgIconName,
} from './lib/icons';
export { LightGalleryStore } from './lib/store';
export {
    LgGalleryRuntime,
    type LgGestureHooks,
    type LgGestureSeam,
    type LgItemRegistration,
} from './lib/runtime';
export type {
    HasVideoDetail,
    InitDetail,
    LgEventMap,
    LgGalleryHandle,
    LgGalleryItem,
    SlideEventDetail,
    SlideItemLoadDetail,
} from './lib/types';

export { runSprings, type SpringTrack } from './lib/spring-runner';
export {
    createCounterRoll,
    createRingDriver,
    createWormDriver,
    type CounterRollDriver,
    type IndicatorMove,
    type RingDriver,
    type RingDriverOptions,
    type WormDriver,
    type WormDriverOptions,
} from './lib/indicator-runners';
export { getSpringTransition, supportsLinearEasing } from './lib/spring-easing';
