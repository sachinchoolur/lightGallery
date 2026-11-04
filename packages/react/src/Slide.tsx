import {
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type ReactElement,
    type ReactNode,
} from 'react';
import {
    SPINNER_DELAY_MS,
    awaitDecode,
    getArrival,
    getPreloadIndexes,
    getSlideType,
    type ImageSize,
} from '@lightgallery/headless';

import { CaptionContent } from './Caption';
import { cx } from './cx';
import {
    useGalleryActions,
    useGalleryInternal,
    useGallerySettings,
    useGalleryState,
} from './context';
import type { OriginAnimation } from './GalleryOutlet';
import { useEventCallback, useIsoLayoutEffect } from './hooks';
import { IframeSlide } from './IframeSlide';
import { ImageSlide, type SlidePlaceholder } from './ImageSlide';
import {
    resolvePluginSlideContent,
    usePluginContext,
    wrapSlideContent,
} from './plugins/runtime';
import type { GalleryItem } from './types';

export interface SlideProps {
    index: number;
    item: GalleryItem | undefined;
    isShown: boolean;
    position: 'prev' | 'next' | undefined;
    inProgress: boolean;
    originAnim: OriginAnimation | null;
}

/**
 * One `.lg-item`. Content mounts lazily (2.x parity): the current slide loads
 * immediately; neighbors within `preload` load once the current slide's media
 * completes; once loaded, a slide keeps its content for as long as it stays
 * in the DOM window. The vanilla CSS shows the loading spinner until
 * `lg-complete` lands.
 */
export function Slide({
    index,
    item,
    isShown,
    position,
    inProgress,
    originAnim,
}: SlideProps): ReactElement {
    const state = useGalleryState();
    const settings = useGallerySettings();
    const actions = useGalleryActions();
    const internal = useGalleryInternal();

    const [error, setError] = useState(false);

    const isCurrent = state.currentIndex === index;
    const completed = state.loadedSlides.has(index) || error;
    const currentLoaded = state.loadedSlides.has(state.currentIndex);
    const inPreloadRange = useMemo(
        () =>
            getPreloadIndexes(
                state.currentIndex,
                settings.preload,
                state.slidesCount,
            ).indexOf(index) !== -1,
        [state.currentIndex, settings.preload, state.slidesCount, index],
    );
    const stickyLoadRef = useRef(false);
    // Sticky content survives `state.open` flipping false at close-START:
    // the close flight animates this slide back to the thumbnail, and an
    // `open`-gated unmount would fly an EMPTY item (invisible close).
    // Teardown belongs to the item's own unmount once the close settles
    // (Slides `cleared`) — the moment 2.x empties `$inner`.
    const shouldLoad =
        stickyLoadRef.current ||
        (state.open && (isCurrent || (currentLoaded && inPreloadRange)));
    if (shouldLoad) {
        stickyLoadRef.current = true;
    }

    // 2.x afterAppendSlide: fired once when the slide's content mounts.
    const appendedRef = useRef(false);
    useEffect(() => {
        if (shouldLoad && !appendedRef.current) {
            appendedRef.current = true;
            internal.emit('onAfterAppendSlide', { index });
            if (settings.captionPosition === 'slide') {
                internal.emit('onAfterAppendSubHtml', { index });
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [shouldLoad]);

    const slideType = item ? getSlideType(item) : 'image';

    // Sharpen on load (vanilla `getPlaceholderContent` / `startLoadClock`
    // / `arrive`): a loading image slide shows its thumbnail, blurred, in
    // the photo's box; the spinner waits; a photo that took longer than a
    // frame fades in over the placeholder, which leaves after the fade.
    const [placeholder, setPlaceholder] = useState<SlidePlaceholder | null>(
        null,
    );
    const [loading, setLoading] = useState(false);
    const [arriving, setArriving] = useState(false);
    const slideRef = useRef<HTMLDivElement>(null);
    const appendedAtRef = useRef(0);
    const placeholderArmedRef = useRef(false);
    const arriveTimerRef = useRef<number | undefined>(undefined);
    // Armed with the content, in a layout effect so the placeholder is in
    // the slide's first painted frame. A slide opened with an origin flight
    // flies its dummy instead; without a thumbnail or a size there is
    // nothing to show (a square thumb stretched into a 3:2 box would pop).
    useIsoLayoutEffect(() => {
        if (!shouldLoad || placeholderArmedRef.current) {
            return;
        }
        placeholderArmedRef.current = true;
        appendedAtRef.current = Date.now();
        if (originAnim || completed || slideType !== 'image' || !item) {
            return;
        }
        const src = internal.getDummySrc(index);
        // On a mount commit the outer's ref is not attached yet (a parent's
        // ref follows its children's layout effects): hand it the outer.
        const box = src
            ? internal.placeholderBoxRef.current(
                  index,
                  slideRef.current?.closest<HTMLElement>('.lg-outer'),
              )
            : null;
        if (src && box) {
            setPlaceholder({ src, box });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [shouldLoad]);
    // The spinner shows only once a load has taken a while.
    useEffect(() => {
        if (!shouldLoad || completed) {
            setLoading(false);
            return;
        }
        const timer = window.setTimeout(
            () => setLoading(true),
            SPINNER_DELAY_MS,
        );
        return () => window.clearTimeout(timer);
    }, [shouldLoad, completed]);
    // The box follows the stage, like the dummy image.
    const hasPlaceholder = placeholder !== null;
    useEffect(() => {
        if (!hasPlaceholder) {
            return;
        }
        const onResize = () => {
            const box = internal.placeholderBoxRef.current(index);
            if (box) {
                setPlaceholder((current) => current && { ...current, box });
            }
        };
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasPlaceholder]);
    useEffect(() => () => window.clearTimeout(arriveTimerRef.current), []);
    // The photo has landed: a cached one (within a frame of the append)
    // shows at once; a slow one fades in on the snap spring and the
    // placeholder leaves once the fade is over.
    const arrive = useEventCallback(() => {
        if (!placeholder) {
            return;
        }
        const arrival = getArrival(
            appendedAtRef.current,
            Date.now(),
            settings.motion,
        );
        if (!arrival.fade) {
            setPlaceholder(null);
            return;
        }
        setArriving(true);
        window.clearTimeout(arriveTimerRef.current);
        arriveTimerRef.current = window.setTimeout(() => {
            setPlaceholder(null);
            setArriving(false);
        }, arrival.durationMs + 50);
    });

    const handleLoad = useEventCallback(
        (event?: { currentTarget?: EventTarget | null }) => {
            if (state.loadedSlides.has(index)) {
                return;
            }
            const isFirstSlide = !state.galleryOn;
            const complete = () => {
                arrive();
                actions.dispatch({ type: 'SLIDE_LOADED', index });
                internal.emit('onSlideItemLoad', {
                    index,
                    delay: loadDelay(isFirstSlide),
                    isFirstSlide,
                });
                if (isCurrent) {
                    // The photo has its size now: where it rests.
                    internal.gestureSeam.recordRest?.();
                }
            };
            const proceed = () => {
                if (unmountedRef.current) {
                    return;
                }
                // While the zoom-from-origin flight is animating THIS
                // slide, hold the completion: the class/state flip
                // rewrites the flying element's attributes
                // mid-transition, which Safari answers by restarting the
                // transition (visible flicker whenever a cached image
                // loads instantly — e.g. reopening on the same slide).
                // v2 is immune because it flies an isolated dummy image.
                if (isFirstSlide && internal.zoomOriginOpenRef.current) {
                    loadSettleRef.current = window.setTimeout(
                        complete,
                        settings.startAnimationDuration + 120,
                    );
                    return;
                }
                complete();
            };
            // Decode gate: `lg-complete` flips only once the browser can
            // paint the FULL image — a loaded-but-undecoded flip paints
            // partially on slow devices. Synchronous when `decode()` is
            // unavailable (the load event already fired); the timeout
            // fallback keeps a stalling decode from stranding the
            // spinner.
            const target = event?.currentTarget;
            if (
                target instanceof HTMLImageElement &&
                typeof target.decode === 'function'
            ) {
                void awaitDecode(target).then(proceed);
                return;
            }
            proceed();
        },
    );
    const unmountedRef = useRef(false);
    useEffect(() => {
        // Reset on mount, not just set on unmount: StrictMode's
        // mount→cleanup→remount cycle would otherwise leave the flag
        // stuck true and silently swallow every completion.
        unmountedRef.current = false;
        return () => {
            unmountedRef.current = true;
        };
    }, []);
    const loadSettleRef = useRef<number | undefined>(undefined);
    useEffect(() => () => window.clearTimeout(loadSettleRef.current), []);
    const loadDelay = (isFirstSlide: boolean): number =>
        isFirstSlide
            ? (settings.zoomFromOrigin
                  ? settings.startAnimationDuration
                  : settings.backdropDuration) + 10
            : 0;
    const handleError = useEventCallback(() => {
        if (state.loadedSlides.has(index)) {
            return;
        }
        const isFirstSlide = !state.galleryOn;
        // A failed load settles the slide too (2.x fires slideItemLoad on
        // error): the error message is on screen, neighbours may preload
        // and the slideshow moves on instead of waiting forever.
        const complete = () => {
            if (unmountedRef.current) {
                return;
            }
            setError(true);
            setPlaceholder(null);
            setArriving(false);
            actions.dispatch({ type: 'SLIDE_ERROR', index });
            internal.emit('onSlideItemLoad', {
                index,
                delay: loadDelay(isFirstSlide),
                isFirstSlide,
            });
        };
        // Same hold as a load: swapping the flying element's content
        // mid-flight restarts the transition in Safari.
        if (isFirstSlide && internal.zoomOriginOpenRef.current) {
            loadSettleRef.current = window.setTimeout(
                complete,
                settings.startAnimationDuration + 120,
            );
            return;
        }
        complete();
    });

    let style: CSSProperties | undefined;
    let originClasses: string | false = false;
    if (originAnim) {
        if (originAnim.stage === 'init') {
            style = {
                transform: originAnim.transform,
                // The origin transform must LAND, never animate: measuring
                // (computeOrigin) forces a recalc that baselines the item
                // at identity, and the `:not(.lg-start-end-progress)`
                // inherit rule would transition identity → origin — a
                // visible fullscreen→thumbnail shrink before the flight.
                // (v2 batches transform + flight classes into one style
                // change event, so it never trips this.)
                transitionProperty: 'none',
            };
        } else if (originAnim.fling || originAnim.spring) {
            // The gesture hook writes the flight's transform inline each
            // frame: render no transform of our own and no transition.
            style = { transitionProperty: 'none' };
            originClasses = 'lg-start-end-progress';
        } else {
            style = {
                transform:
                    originAnim.stage === 'run' && !originAnim.closing
                        ? 'translate3d(0, 0, 0)'
                        : originAnim.transform,
                transitionDuration: `${settings.startAnimationDuration}ms`,
            };
            originClasses = originAnim.closing
                ? 'lg-start-end-progress'
                : 'lg-start-progress lg-start-end-progress';
        }
    }

    const pluginCtx = usePluginContext();

    // 2.x first-slide dummy (`getDummyImageContent`): while the
    // zoom-from-origin flight runs, the trigger's already-decoded
    // thumbnail flies enlarged in place of the still-loading image; the
    // real image loads beneath it and the dummy drops shortly after the
    // load settles (`loadContentOnFirstSlideLoad`). Layout effect: the
    // dummy must be in the flight's FIRST painted frame.
    const [dummySrc, setDummySrc] = useState<string | null>(null);
    const [dummySize, setDummySize] = useState<ImageSize | null>(null);
    const [dummyOffset, setDummyOffset] = useState<{
        x: number;
        y: number;
    } | null>(null);
    const dummyDoneRef = useRef(false);
    useIsoLayoutEffect(() => {
        if (
            dummyDoneRef.current ||
            dummySrc ||
            !originAnim ||
            originAnim.closing ||
            completed ||
            slideType !== 'image'
        ) {
            return;
        }
        const src = originAnim.dummySrc ?? internal.getDummySrc(index);
        if (src) {
            setDummySrc(src);
            // The flight's dummy is the thumbnail on screen (2.x): the
            // placeholder underneath would be the same pixels twice.
            setPlaceholder(null);
            // A plugin's flight may cover only a region of the image with
            // the dummy (origin crop's pre-cropped thumbnail files).
            const { imageSize, region } = originAnim;
            if (imageSize && region) {
                setDummySize({
                    width: imageSize.width * region.width,
                    height: imageSize.height * region.height,
                });
                setDummyOffset({
                    x: imageSize.width * (region.x + region.width / 2 - 0.5),
                    y: imageSize.height * (region.y + region.height / 2 - 0.5),
                });
            } else {
                setDummySize(imageSize ?? null);
                setDummyOffset(null);
            }
        } else {
            dummyDoneRef.current = true;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [originAnim]);
    useEffect(() => {
        if (!dummySrc || !completed) {
            return;
        }
        const timeout = window.setTimeout(() => {
            dummyDoneRef.current = true;
            setDummySrc(null);
        }, 300);
        return () => window.clearTimeout(timeout);
    }, [dummySrc, completed]);
    useEffect(() => {
        if (!dummySrc) {
            return;
        }
        internal.layout.setOuterClass('lg-first-slide-loading', true);
        return () =>
            internal.layout.setOuterClass('lg-first-slide-loading', false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dummySrc]);

    let content: ReactNode = null;
    if (shouldLoad && item && !error) {
        // Plugin slide renderers win (video plugin); undefined passes
        // through to the built-in renderers.
        content = resolvePluginSlideContent(
            internal.plugins,
            item,
            index,
            pluginCtx,
        );
        if (content === undefined) {
            if (slideType === 'image') {
                content = (
                    <ImageSlide
                        item={item}
                        index={index}
                        dummySrc={dummySrc}
                        dummySize={dummySize}
                        dummyOffset={dummyOffset}
                        placeholder={dummySrc ? null : placeholder}
                        // v2 appends the real image only once the flight
                        // lands (startAnimationDuration + 100): its fetch
                        // and decode must never jank the flight's frames.
                        deferSrc={
                            !!dummySrc && !!originAnim && !originAnim.closing
                        }
                        onLoad={handleLoad}
                        onError={handleError}
                    />
                );
            } else if (slideType === 'iframe') {
                content = (
                    <IframeSlide
                        item={item}
                        index={index}
                        onLoad={handleLoad}
                    />
                );
            } else {
                // Video items render nothing without the video plugin.
                content = null;
            }
        }
        content = wrapSlideContent(internal.plugins, content, {
            item,
            index,
            isCurrent,
        });
    }

    return (
        <div
            ref={slideRef}
            className={cx(
                'lg-item',
                isShown && 'lg-current',
                position === 'prev' && 'lg-prev-slide',
                position === 'next' && 'lg-next-slide',
                inProgress && 'lg-slide-progress',
                shouldLoad && 'lg-loaded',
                completed && 'lg-complete lg-complete_',
                dummySrc && 'lg-first-slide',
                placeholder && !dummySrc && 'lg-has-placeholder',
                arriving && 'lg-arrive',
                loading && 'lg-loading',
                originClasses,
            )}
            style={style}
        >
            {content}
            {originAnim?.spring && originAnim.imageSize && (
                // The shadow under a flying photo, sized like the photo's
                // box; the gesture hook writes its opacity per frame.
                <span
                    className="lg-flight-shadow"
                    aria-hidden="true"
                    style={{
                        width: `${originAnim.imageSize.width}px`,
                        height: `${originAnim.imageSize.height}px`,
                        marginLeft: `-${originAnim.imageSize.width / 2}px`,
                        marginTop: `-${originAnim.imageSize.height / 2}px`,
                    }}
                />
            )}
            {error && (
                <span className="lg-error-msg">
                    {settings.strings.mediaLoadingFailed}
                </span>
            )}
            {settings.captionPosition === 'slide' && shouldLoad && item && (
                <div className="lg-sub-html">
                    <CaptionContent item={item} index={index} />
                </div>
            )}
        </div>
    );
}
