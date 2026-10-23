import { LightGallery, LightGalleryItem } from '@lightgallery/react';
import Thumbnail from '@lightgallery/react/plugins/thumbnail';
import Zoom from '@lightgallery/react/plugins/zoom';

import type { Photo } from '../photos';

export default function Gallery({ photos }: { photos: Photo[] }) {
    return (
        <LightGallery plugins={[Thumbnail, Zoom]}>
            <div className="gallery">
                {photos.map((photo) => (
                    <LightGalleryItem
                        key={photo.src}
                        item={photo}
                        href={photo.src}
                    >
                        <img
                            src={photo.thumb}
                            alt={photo.alt}
                            width={360}
                            height={240}
                        />
                    </LightGalleryItem>
                ))}
            </div>
        </LightGallery>
    );
}
