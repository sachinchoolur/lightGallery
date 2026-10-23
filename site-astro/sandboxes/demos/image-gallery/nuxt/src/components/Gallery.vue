<script setup lang="ts">
import { LightGallery, LgItem } from '@lightgallery/vue';
import Thumbnail from '@lightgallery/vue/plugins/thumbnail';
import Zoom from '@lightgallery/vue/plugins/zoom';

import type { Photo } from '~/photos';

defineProps<{ photos: Photo[] }>();

const plugins = [Thumbnail, Zoom];
</script>

<template>
    <!-- The grid server-renders; the lightbox overlay mounts on the client,
         so no <ClientOnly> wrapper is needed. -->
    <LightGallery :plugins="plugins">
        <div class="gallery">
            <LgItem v-for="photo of photos" :key="photo.src" :item="photo">
                <img
                    :src="photo.thumb"
                    :alt="photo.alt"
                    width="360"
                    height="240"
                />
            </LgItem>
        </div>
    </LightGallery>
</template>
