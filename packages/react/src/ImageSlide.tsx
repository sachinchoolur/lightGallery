import type { ReactElement } from 'react';
import type { ImageSize } from '@lightgallery/headless';

import type { GalleryItem } from './types';

/** A loading slide's placeholder: the thumbnail and the photo's box. */
export interface SlidePlaceholder {
    src: string;
    box: ImageSize;
}

export interface ImageSlideProps {
    item: GalleryItem;
    index: number;
    /** First-slide dummy (2.x): the thumb that flies while `src` loads. */
    dummySrc?: string | null;
    /** Box the dummy flies at: the fitted image size, capped at natural. */
    dummySize?: ImageSize | null;
    /** Where the dummy's box sits, relative to the image centre (px). */
    dummyOffset?: { x: number; y: number } | null;
    /** Hold back the real `<img>` while the origin flight runs (2.x). */
    deferSrc?: boolean;
    /**
     * Sharpen on load: the thumbnail, blurred and cover-cropped into the
     * photo's box, under the photo while it loads.
     */
    placeholder?: SlidePlaceholder | null;
    onLoad: () => void;
    onError: () => void;
}

/**
 * Default image renderer: `<picture class="lg-img-wrap">` with optional
 * `<source>` entries and the `lg-object lg-image` img — the same DOM the
 * vanilla core produces, so `lightgallery/css` styles it unchanged.
 */
export function ImageSlide({
    item,
    index,
    dummySrc,
    dummySize,
    dummyOffset,
    deferSrc,
    placeholder,
    onLoad,
    onError,
}: ImageSlideProps): ReactElement {
    const dummyTransform = dummyOffset
        ? `translate(calc(-50% + ${dummyOffset.x}px), calc(-50% + ${dummyOffset.y}px))`
        : 'translate(-50%, -50%)';
    return (
        <picture className="lg-img-wrap">
            {placeholder && (
                <span
                    className="lg-placeholder-box"
                    aria-hidden="true"
                    data-index={index}
                    // Sized like the dummy image: the photo's fitted box,
                    // centred by its own half size.
                    style={{
                        width: `${placeholder.box.width}px`,
                        height: `${placeholder.box.height}px`,
                        marginLeft: `-${placeholder.box.width / 2}px`,
                        marginTop: `-${placeholder.box.height / 2}px`,
                    }}
                >
                    <img
                        className="lg-placeholder"
                        src={placeholder.src}
                        alt=""
                        draggable={false}
                    />
                </span>
            )}
            {!deferSrc &&
                item.sources?.map((source, sourceIndex) => (
                    <source
                        key={sourceIndex}
                        media={source.media}
                        srcSet={source.srcset}
                        sizes={source.sizes}
                        type={source.type}
                    />
                ))}
            {!deferSrc && (
                <img
                    className="lg-object lg-image"
                    data-index={index}
                    src={item.src}
                    srcSet={item.srcset}
                    sizes={item.sizes}
                    alt={item.alt ?? ''}
                    onLoad={onLoad}
                    onError={onError}
                    // Native image dragging would swallow the swipe gesture.
                    draggable={false}
                    onDragStart={(event) => event.preventDefault()}
                />
            )}
            {dummySrc && (
                <img
                    className="lg-dummy-img"
                    src={dummySrc}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    // v2 sizes the dummy to the fitted image box, which is
                    // capped at the natural size. Filling the whole wrap
                    // instead stretches the thumb of an image smaller than
                    // the stage up to stage size, then snaps it down when
                    // the real image replaces it.
                    style={
                        dummySize
                            ? {
                                  width: `${dummySize.width}px`,
                                  height: `${dummySize.height}px`,
                                  transform: dummyTransform,
                              }
                            : {
                                  width: '100%',
                                  height: '100%',
                                  objectFit: 'contain',
                                  transform: 'translate(-50%, -50%)',
                              }
                    }
                />
            )}
        </picture>
    );
}
