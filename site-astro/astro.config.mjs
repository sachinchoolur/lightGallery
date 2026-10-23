import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';
import rehypeAutolinkHeadings from 'rehype-autolink-headings';
import rehypeTableWrap from './src/lib/rehype-table-wrap.mjs';

import { withLastmod } from './src/lib/lastmod.mjs';

// https://astro.build/config
export default defineConfig({
    site: 'https://www.lightgalleryjs.com',
    // The Hugo site serves every page under a trailing slash; URL parity
    // is a hard requirement of the migration.
    trailingSlash: 'always',
    // Until the Hugo retirement swap, the 61 MB static tree stays in
    // site/static and is shared by both builds instead of duplicated.
    publicDir: '../site/static',
    // The current version always lives at the bare /docs/<slug>/ URL. The
    // framework and feature pages spent a short while under /docs/v3/;
    // these keep any link that was shared in the meantime working.
    redirects: {
        // Pages the Hugo site had in its sitemap that the relaunch dropped or
        // renamed. Static stubs (noindex + canonical) so old links and
        // search results keep landing somewhere useful.
        '/blog/7-best-react-image-gallery-libraries/':
            '/blog/7-best-react-image-gallery-components/',
        '/blog/top-6-javascript-lightbox-galleries./':
            '/blog/top-6-best-javascript-lightbox-galleries/',
        '/demos/comment-box/': '/docs/settings/#comment-box-plugin',
        '/docs/custom-work/': '/license/',
        '/download-youtube-thumbnails/': '/',
        '/libstracker/': '/',
        '/docs/lg-query/': '/docs/creating-plugins/',
        '/docs/v3/': '/docs/getting-started/',
        '/docs/v3/react/': '/docs/react/',
        '/docs/v3/vue/': '/docs/vue/',
        '/docs/v3/angular/': '/docs/angular/',
        '/docs/v3/headless/': '/docs/headless/',
        '/docs/v3/justified-layout/': '/docs/justified-layout/',
        '/docs/v3/localization-rtl/': '/docs/localization-rtl/',
        '/docs/v3/virtualization/': '/docs/virtualization/',
        '/docs/v3/video-facades/': '/docs/video-facades/',
        '/docs/v3/accessibility/': '/docs/accessibility/',
        '/docs/v3/web-share/': '/docs/web-share/',
        '/docs/v3/hash-drivers/': '/docs/hash-drivers/',
        '/docs/v3/responsive-loading/': '/docs/responsive-loading/',
    },
    // Quick tunnels for device testing; the preview server refuses
    // unknown hosts otherwise.
    server: { allowedHosts: ['.trycloudflare.com'] },
    integrations: [
        mdx(),
        react(),
        // The sandbox hand-off pages (noindex) stay out of the sitemap;
        // every content-backed URL carries its last git commit date.
        sitemap({
            filter: (page) => !page.includes('/sandbox/'),
            serialize: withLastmod,
        }),
    ],
    markdown: {
        rehypePlugins: [
            [
                // Same markup the Hugo `headline-hash` partial appended:
                // <a href="#id" class="anchor" aria-hidden="true">#</a>
                rehypeAutolinkHeadings,
                {
                    behavior: 'append',
                    content: { type: 'text', value: '#' },
                    properties: { className: 'anchor', ariaHidden: 'true' },
                },
            ],
            // Scroll container around markdown tables, <wbr> in paths.
            rehypeTableWrap,
        ],
    },
    vite: {
        // `astro check` and `astro sync` run Vite with NODE_ENV=production,
        // so the React they pre-bundle into the dependency cache is the
        // production build. A dev server sharing that cache then serves it
        // under the development JSX transform and every React island fails
        // to hydrate ("jsxDEV is not a function"). Production-mode runs get
        // their own cache so they never overwrite the dev server's.
        cacheDir:
            process.env.NODE_ENV === 'production'
                ? 'node_modules/.vite-prod'
                : 'node_modules/.vite',
        // The sandbox projects are read as text (`?raw`) and handed to
        // StackBlitz; nothing in them is compiled here. Without this, Vite
        // would still run its TypeScript transform on their `.ts` files and
        // parse the nearest tsconfig.json, which for the Nuxt template
        // references files only `nuxt prepare` generates.
        esbuild: { exclude: [/\/sandboxes\//] },
        css: {
            preprocessorOptions: {
                scss: {
                    // Bootstrap 5.0-beta1 (pinned for pixel parity)
                    // predates modern Sass syntax.
                    quietDeps: true,
                    silenceDeprecations: [
                        'import',
                        'global-builtin',
                        'slash-div',
                        'color-functions',
                        'mixed-decls',
                    ],
                },
            },
        },
    },
});
