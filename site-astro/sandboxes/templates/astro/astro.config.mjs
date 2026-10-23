// @ts-check
import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

export default defineConfig({
    // Only react.astro needs the integration; index.astro is plain Astro
    // with the vanilla package.
    integrations: [react()],
});
