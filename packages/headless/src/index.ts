/**
 * Framework-free core logic for lightGallery. Nothing in this package may
 * import a framework or the DOM — the tsconfig excludes the DOM lib so
 * `window`/`document` do not typecheck here by construction.
 */

export {
    createGalleryState,
    galleryReducer,
    type CreateGalleryStateOptions,
    type GalleryAction,
    type GalleryState,
    type SlideDirection,
} from './state';

export {
    getSlideType,
    type GalleryItem,
    type ImageSources,
    type SlideType,
} from './items';

export { createEmitter, type TypedEmitter } from './emitter';
export {
    checkLicenseKey,
    LICENSE_KEY_PREFIX,
    resolveLicenseKey,
    setLicenseKey,
    takeLicenseNotice,
    TESTING_LICENSE_KEY,
    type LicenseNotice,
} from './license';

export {
    formatSlideAnnouncement,
    type SlideAnnouncementOptions,
} from './announce';

export {
    createHashDriver,
    createHistoryHashDriver,
    createNavigationHashDriver,
    type HashDriver,
    type HashDriverPreference,
    type HashHistoryWindow,
    type HashNavigationWindow,
    type NavigationLike,
} from './hash-driver';

export {
    coreSettingsDefaults,
    resolveSettings,
    type CaptionPosition,
    type GalleryDirection,
    type ResolvedGalleryDirection,
    type CoreSettings,
    type GalleryCoreStrings,
    type GalleryMode,
    type MobileSettings,
    type ResolveSettingsOptions,
    type UserSettings,
    type VirtualizationSettings,
    type MotionPreference,
    type ResolvedMotion,
    REMOVED_GALLERY_MODES,
    REDUCED_MOTION_PROFILE,
    applyMotionProfile,
    resolveGalleryMode,
    resolveMotion,
} from './settings';

export {
    getPreloadIndexes,
    getSlideIndexesInDom,
    getSlidePoolIndexes,
} from './preload';

export {
    FLICK_MIN_DISTANCE,
    FLICK_VELOCITY,
    RUBBER_BAND_STIFFNESS,
    SLIDE_EDGE_FRICTION,
    SWIPE_AXIS_THRESHOLD,
    VERTICAL_CLOSE_MIN_DRAG,
    VERTICAL_CLOSE_RATIO,
    VERTICAL_CLOSE_THRESHOLD,
    getEdgeFrictionedDelta,
    getHorizontalDragTransforms,
    getRubberBand,
    getSwipeAxis,
    getCaughtReleaseVerdict,
    getSwipeReleaseVerdict,
    DOUBLE_TAP_MS,
    DOUBLE_TAP_RADIUS,
    TAP_SLOP,
    completesDoubleTap,
    isDoubleTap,
    tapHasMoved,
    getVerticalDragEffects,
    removePointer,
    resolveSwipeTarget,
    shouldCloseOnVerticalDrag,
    upsertPointer,
    type HorizontalDragTransforms,
    type PointerRecord,
    type TapRecord,
    type CaughtReleaseInput,
    type CaughtReleaseVerdict,
    type SwipeAxis,
    type SwipeReleaseInput,
    type SwipeReleaseVerdict,
    type VerticalDragEffects,
    getCloseDragEffects,
    type CloseDragEffects,
} from './gestures';

export {
    CROSSFADE_DRAG_PARALLAX,
    CROSSFADE_DRAG_RANGE,
    DRAG_AWARE_MODES,
    getDragCommitDistance,
    getDragFrame,
    getDragMode,
    hasInnerFrame,
    hasShadeFrame,
    getEdgeShade,
    getStackShade,
    getWipeEdge,
    PARALLAX_INNER,
    STACK_COVERED_DRIFT,
    STACK_COVERED_SCALE,
    STACK_COVERED_OPACITY,
    STACK_SHADE_NEAR,
    STACK_SHADE_FAR,
    WIPE_COVERED_DRIFT,
    WIPE_COVERED_OPACITY,
    WIPE_EDGE_BAND,
    getSlideFrame,
    getCaptionFrame,
    CAPTION_RISE_PX,
    type CaptionFrame,
    type DragFrame,
    type DragSlideStyle,
} from './drag-modes';

export {
    CENTER_CLOSE_SCALE,
    fitImageSize,
    getCenterCloseTransform,
    formatOriginPose,
    getOriginTransform,
    isUsableOriginRect,
    parseImageSize,
    type ImageSize,
    type OriginTransformInput,
    type RectLike,
    getOriginPose,
    type OriginPose,
} from './origin';

export {
    CSS_POSITION_CENTER,
    WHOLE_IMAGE,
    getOriginCropFlight,
    getOriginWindow,
    isWholeImage,
    parseBackgroundFit,
    parseCssPosition,
    parseCssUrl,
    parseObjectFit,
    type CssPosition,
    type CssPositionAxis,
    type FractionRect,
    type OriginCropFlight,
    type OriginCropFlightInput,
    type OriginWindow,
    type OriginWindowInput,
    type ThumbFit,
} from './origin-crop';

export {
    autoplayDefaultIcons,
    type LgIconName,
    commentDefaultIcons,
    coreDefaultIcons,
    fullscreenDefaultIcons,
    rotateDefaultIcons,
    shareDefaultIcons,
    thumbnailDefaultIcons,
    zoomDefaultIcons,
} from './icons';

export {
    VIMEO_PLAYER_SCRIPT_URL,
    WISTIA_PLAYER_SCRIPT_URL,
    getFacadePoster,
    getVideoInfo,
    getVimeoEmbedUrl,
    getWistiaEmbedUrl,
    getYouTubeEmbedUrl,
    getYouTubePosterUrl,
    isYouTubeNoCookie,
    param,
    paramsToObject,
    type PlayerParams,
    type VideoInfo,
} from './video-urls';

export {
    PINCH_OVER_FRICTION,
    PINCH_OVER_LIMIT,
    PINCH_UNDER_FRICTION,
    PINCH_UNDER_LIMIT,
    clampPan,
    clampPanToStage,
    clampScale,
    getActualSizeScale,
    getPanBounds,
    getPinchPan,
    getPinchScale,
    getPointZoomPan,
    getPointerDistance,
    rubberBandPanToStage,
    shouldCloseOnPinch,
    type PanBounds,
    type ZoomPan,
} from './zoom-math';

export {
    clampThumbTranslate,
    getActiveThumbTranslate,
    getElasticThumbTranslate,
    getScrubThumbIndex,
    getScrubThumbTranslate,
    getThumbCorridorWindow,
    getThumbTotalWidth,
    getThumbWindow,
    type ThumbPagerPosition,
    type ThumbWindow,
} from './thumb-math';
export {
    TOOLBAR_DEFAULT_PRIORITY,
    TOOLBAR_PINNED,
    consumeBackdropPress,
    getToolbarItemPriority,
    getToolbarOverflow,
    isToolbarEventPath,
    type MenuDismissEvent,
    type ToolbarOverflowInput,
    type ToolbarOverflowItem,
} from './toolbar-overflow';
export {
    getJustifiedLayout,
    getJustifiedRows,
    getRevealableItems,
    type JustifiedBox,
    type JustifiedLayout,
    type JustifiedLayoutOptions,
    type JustifiedReveal,
} from './justified-layout';

export {
    onTransitionSettle,
    type TransitionSettleEvent,
    type TransitionSettleTarget,
} from './transition';

export {
    DECODE_TIMEOUT_MS,
    OPEN_THUMB_WAIT_MS,
    whenImageHasPixels,
    awaitDecode,
    getActualSizeWidth,
    matchesMedia,
    parseSrcset,
    resolveImageSource,
    resolveSizes,
    type ResolvedImageSource,
    type SrcsetCandidate,
    type Viewport,
} from './responsive';

export {
    END_BUMP_VELOCITY,
    MOTION_SPRINGS,
    SETTLE_FACTOR_1PCT,
    getEndBumpVelocity,
    getMotionTimeScale,
    getNavSpring,
    getReleaseSpring,
    getSpringEasing,
    getSpringObserver,
    getSpringOvershoot,
    getSpringSettleTime,
    setMotionTimeScale,
    setSpringObserver,
    setMotionHandOff,
    getMotionHandOff,
    springToCubicBezier,
    springToLinear,
    type MotionSpring,
    type SpringFrameReport,
    type SpringObserver,
    type SpringEasing,
    type SpringLinearEasing,
    type SpringToken,
    CLOSE_THROW_END_SCALE,
    CLOSE_THROW_MIN_TRAVEL,
    FLIGHT_SHADOW,
    getCloseFlightDuration,
    getCloseFlightTracks,
    getFlightChromeEnterMs,
    getFlightProgress,
    getFlightShadowOpacity,
    getFlightStateAt,
    getBoxFlightTracks,
    getRefitPose,
    getRotateTracks,
    getRotateStateAt,
    formatRotateTransform,
    getZoomToggleTracks,
    getZoomStateAt,
    SCALE_REST,
    getRefitRect,
    getRefitTracks,
    isRefitNeeded,
    retargetRefit,
    REFIT_MIN_TRAVEL_PX,
    REFIT_MIN_SCALE_CHANGE,
    getOpenBoxStates,
    getOpenFlightDuration,
    getOpenFlightTracks,
    springTimeAt,
    type FlightBoxState,
    type RefitPose,
    type RotatePose,
    type RotateTracks,
    type RotateVelocity,
    type ZoomPose,
    type ZoomTracks,
    type ZoomVelocity,
    type RefitRect,
    type RefitTracks,
    type RefitVelocity,
    type CloseFlightInput,
    type CloseFlightTracks,
    type FlightTrack,
    type OpenFlightTracks,
} from './motion';

export {
    CHROME_CHOREOGRAPHY,
    OPEN_FLIGHT_EASING,
    getChromeTiming,
    type ChromeTiming,
} from './chrome';
export {
    bezierTimeAt,
    cssEasingTimeAt,
    parseCssEasing,
    type CubicBezier,
} from './easing';
export {
    CACHED_LOAD_MS,
    PLACEHOLDER_BLUR,
    SPINNER_DELAY_MS,
    getArrival,
    getPlaceholderBox,
    type Arrival,
} from './loading';
export {
    COUNTER_ROW_EM,
    FOLLOWER_MAX_STEP_MS,
    FOLLOWER_REST,
    INDICATOR_RING,
    PAGER_DOT_PX,
    createFollower,
    getCounterRoll,
    getCounterRollTransform,
    getIndicatorPosition,
    getPagerWorm,
    getRingFrame,
    getRingParts,
    getThumbLeft,
    getWormParts,
    isIndicatorGlide,
    type CounterRoll,
    type Follower,
    type IndicatorParts,
    type IndicatorTravel,
    type PagerWorm,
    type RingFrame,
} from './indicators';

export {
    POSITION_GLIDE,
    createPosition,
    indexAtPosition,
    type Position,
    type PositionOptions,
    type PositionPhase,
    type PositionState,
    type PositionStep,
} from './position';

export {
    DECELERATION_RATE,
    SPRING_BOUNCE_DAMPING,
    SPRING_NATURAL_FREQUENCY,
    SPRING_SETTLE_DAMPING,
    isSpringSettled,
    project,
    stepSpring,
    sampleRelease,
    sampleStepAt,
    springStateAt,
    type SpringSamples,
    type SampleReleaseOptions,
    type SpringConfig,
    type SpringState,
} from './spring';

export {
    VELOCITY_WINDOW_MS,
    getWindowedVelocity,
    pushVelocitySample,
    type Velocity,
    type VelocitySample,
} from './velocity';

export {
    ROTATE_FLICK_DECELERATION,
    ROTATE_FLICK_MAX_DEGREES,
    ROTATE_LOCK_DEGREES,
    getPointerAngle,
    getRotateSnap,
    getTwistDelta,
    getTwoFingerPan,
    moveTwist,
    startTwist,
    unwrapAngle,
    type RotateGesture,
    type TwistState,
} from './rotate-gesture';

export {
    applyZoom,
    flipHorizontal,
    flipVertical,
    getActualSizeButtonClass,
    getRotateFitScale,
    getRotateTransform,
    getRotatedVisualSize,
    getRotatedVisualSizeFor,
    isOrientationSwapped,
    initialAutoplaySlice,
    initialRotateSlice,
    initialZoomSlice,
    rotateLeft,
    rotateRight,
    type AutoplaySlice,
    type RotateSlice,
    type ZoomSlice,
} from './plugin-slices';

export {
    canNativeShare,
    getFacebookShareLink,
    getPinterestShareLink,
    getSharePayload,
    getTwitterShareLink,
    getXShareLink,
    type NativeShareNavigator,
    type ShareItemFields,
    type SharePayload,
} from './share-urls';

/**
 * Clamp a slide index into the valid range for a gallery of `length` slides.
 * With `loop`, out-of-range indexes wrap around; without it they clamp to the
 * nearest bound. An empty gallery always resolves to 0.
 */
export function clampIndex(
    index: number,
    length: number,
    loop: boolean,
): number {
    if (length <= 0) {
        return 0;
    }
    if (loop) {
        return ((index % length) + length) % length;
    }
    return Math.min(Math.max(index, 0), length - 1);
}

export {
    KEN_BURNS_SCALE,
    FOCAL_CENTRE,
    parseFocalPoint,
    getKenBurnsOrigin,
    getKenBurnsScale,
    getKenBurnsExit,
    getKenBurnsTransform,
    type FocalPoint,
    type KenBurnsExit,
} from './ken-burns';
