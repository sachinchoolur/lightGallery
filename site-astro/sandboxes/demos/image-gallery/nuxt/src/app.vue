<script setup lang="ts">
import { photos } from '~/photos';
</script>

<template>
    <main>
        <h1>lightGallery image gallery</h1>
        <!-- Server-rendered: the grid is in the HTML before any JavaScript runs. -->
        <Gallery :photos="photos" />
    </main>
</template>
