export default defineNuxtConfig({
    compatibilityDate: '2025-07-15',
    // The project files live under src/, next to the sample photos.
    srcDir: 'src/',
    devtools: { enabled: false },
    telemetry: false,
    app: {
        head: {
            title: 'lightGallery Nuxt example',
            htmlAttrs: { lang: 'en' },
        },
    },
    // The lightbox CSS ships in the `lightgallery` package and is imported
    // once, globally; the Vue package renders no styles of its own.
    css: [
        'lightgallery/css/lightgallery.css',
        'lightgallery/css/lg-thumbnail.css',
        'lightgallery/css/lg-zoom.css',
        '~/demo.css',
    ],
});
