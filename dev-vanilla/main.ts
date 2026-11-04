import lightGallery from '../src/index';
import { startMotionLab } from './motion-lab';
import { ICON_SETS } from './icon-sets';
import { LightGallery } from '../src/lightgallery';
import Thumbnail from '../src/plugins/thumbnail/lg-thumbnail';
import Video from '../src/plugins/video/lg-video';
import Zoom from '../src/plugins/zoom/lg-zoom';
import Rotate from '../src/plugins/rotate/lg-rotate';
import Share from '../src/plugins/share/lg-share';
import Justified from '../src/plugins/justified/lg-justified';
import Autoplay from '../src/plugins/autoplay/lg-autoplay';
import Fullscreen from '../src/plugins/fullscreen/lg-fullscreen';
import Pager from '../src/plugins/pager/lg-pager';
import OriginCrop from '../src/plugins/originCrop/lg-origin-crop';
import type { GalleryMode } from '@lightgallery/headless';

// Styles compile from the scss sources so plugin CSS edits hot-reload
// too. The bundle covers fonts/theme/plugins/core; transitions ship
// separately (same split the react demo consumes from dist/css).
import '../src/scss/lightgallery-bundle.scss';
import '../src/scss/lg-transitions.scss';
// Opt-in RTL layer — the RTL scenario below exercises it.
import '../src/scss/lg-rtl.scss';
import '../src/scss/lg-justified.scss';

// Same images as packages/react/dev/main.tsx — every rig runs the same
// scenario matrix on the same slides so the four packages can be
// compared side by side on real devices.
const picsum = (id: number, w: number, h: number) =>
    `https://picsum.photos/id/${id}/${w}/${h}`;

// Rig-only responsive ladder: real w-descriptor srcset so device passes
// exercise the responsive-source selection math end to end.
const picsumSrcset = (id: number, w: number, h: number) =>
    [640, 960, 1280, 1600]
        .map(
            (tier) =>
                `${picsum(id, tier, Math.round((tier * h) / w))} ${tier}w`,
        )
        .join(', ');

/**
 * Portrait entries are deliberate: anything that measures the fitted
 * size per slide (actual-size zoom, the origin flight) only misbehaves
 * when the aspect ratio changes between slides.
 */
interface Source {
    id: number;
    title: string;
    portrait?: boolean;
}

const SOURCES: Source[] = [
    { id: 1015, title: 'River between mountains' },
    { id: 1016, title: 'Canyon walls' },
    { id: 1025, title: 'Pug portrait', portrait: true },
    { id: 1018, title: 'Snowy peak' },
    { id: 1019, title: 'Lakeside cliffs' },
    { id: 1027, title: 'Woman portrait', portrait: true },
    { id: 1039, title: 'Waterfall in the forest' },
    { id: 1043, title: 'Village at dusk' },
    { id: 1044, title: 'Foggy shore' },
    { id: 1051, title: 'Ridge line' },
];

/**
 * The motion reel's eight scenes (drawn in canvas, exported once to
 * `public/reel/`), so the demo opens on the same photos as the reel's
 * hero gallery; the thumbnails match its strip (64 × 48, 6 px apart).
 */
const REEL: { slug: string; name: string; w: number; h: number }[] = [
    { slug: 'ember-ridge', name: 'Ember Ridge', w: 1400, h: 933 },
    { slug: 'blue-hour-fjord', name: 'Blue Hour Fjord', w: 1400, h: 875 },
    { slug: 'saltpan-dawn', name: 'Saltpan Dawn', w: 1400, h: 788 },
    { slug: 'aurora-station', name: 'Aurora Station', w: 1050, h: 1400 },
    { slug: 'mist-valley', name: 'Mist Valley', w: 1400, h: 1050 },
    { slug: 'dune-sea', name: 'Dune Sea', w: 1400, h: 933 },
    { slug: 'glacier-noon', name: 'Glacier Noon', w: 1400, h: 933 },
    { slug: 'red-mesa', name: 'Red Mesa', w: 1400, h: 788 },
];

/** Where each reel scene's drift goes (its sun, moon or horizon). */
const REEL_FOCAL: Record<string, string> = {
    'ember-ridge': '0.5,0.4',
    'blue-hour-fjord': '0.6,0.35',
    'saltpan-dawn': '0.5,0.3',
    'aurora-station': '0.5,0.3',
    'mist-valley': '0.45,0.55',
    'dune-sea': '0.65,0.4',
    'glacier-noon': '0.5,0.45',
    'red-mesa': '0.5,0.35',
};

const reelAnchor = (
    { slug, name, w, h }: (typeof REEL)[number],
    focal?: string,
) => `
    <a
        href="/reel/${slug}.jpg"
        data-lg-size="${w}-${h}"
        ${focal ? `data-focal-point="${focal}"` : ''}
        data-sub-html="<h4>${name}</h4><p>${w} × ${h} · drawn in canvas</p>"
    >
        <img src="/reel/${slug}-thumb.jpg" alt="${name}" />
    </a>`;

const imageAnchor = ({ id, title, portrait }: Source) => {
    const [w, h] = portrait ? [1067, 1600] : [1600, 1067];
    const [tw, th] = portrait ? [160, 240] : [240, 160];
    return `
    <a
        href="${picsum(id, w, h)}"
        data-srcset="${picsumSrcset(id, w, h)}"
        data-sizes="100vw"
        data-lg-size="${w}-${h}"
        data-sub-html="<h4>${title} <small>(#${id})</small></h4>"
    >
        <img src="${picsum(id, tw, th)}" alt="${title}" />
    </a>`;
};

// Video matrix for device passes: YouTube (endpoint poster), Vimeo +
// Wistia (posterless — the thumb-fallback facade) and a self-hosted
// HTML5 file, all materializing their player only on play.
const videoAnchors = [
    {
        href: '//www.youtube.com/watch?v=EIUJfXk3_3w',
        thumb: '//img.youtube.com/vi/EIUJfXk3_3w/1.jpg',
        title: 'YouTube — facade from the thumbnail endpoint',
    },
    {
        href: 'https://vimeo.com/112836958',
        thumb: picsum(1015, 240, 160),
        title: 'Vimeo — facade from the item thumb',
    },
    {
        href: 'https://sachinchoolur.wistia.com/medias/6tbe0u5g8n',
        thumb: picsum(1016, 240, 160),
        title: 'Wistia — facade from the item thumb',
    },
]
    .map(
        ({ href, thumb, title }) => `
    <a href="${href}" data-lg-size="1280-720" data-sub-html="<h4>${title}</h4>">
        <img src="${thumb}" alt="${title}" />
    </a>`,
    )
    .join('');

const html5VideoAnchor = `
    <a
        data-lg-size="1280-720"
        data-video='{"source": [{"src":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4", "type":"video/mp4"}], "attributes": {"preload": false, "controls": true}}'
        data-poster="${picsum(1043, 1280, 720)}"
        data-sub-html="<h4>HTML5 — self-hosted mp4</h4>"
    >
        <img src="${picsum(1043, 240, 160)}" alt="HTML5 video" />
    </a>`;

const dynamicItems = (count = 8) =>
    SOURCES.slice(0, count).map(({ id, title }, i) => ({
        src: picsum(id, 1600, 1067),
        thumb: picsum(id, 240, 160),
        subHtml: `<h4>Slide ${i + 1} — ${title}</h4>`,
    }));

const stressItems = Array.from({ length: 1000 }, (_, i) => ({
    src: `https://picsum.photos/seed/lg-${i}/1600/1067`,
    thumb: `https://picsum.photos/seed/lg-${i}/240/160`,
    subHtml: `<h4>Stress slide ${i + 1} / 1000</h4>`,
}));

/**
 * The device-test matrix. Every rig (vanilla/react/vue/angular) exposes
 * the same scenario ids behind the same hash routes, so a phone can be
 * deep-linked to e.g. #share on all four ports and the packages compared
 * on identical content. One scenario mounts at a time to keep the page
 * light on low-end devices.
 */
interface Scenario {
    id: string;
    title: string;
    note?: string;
    mount(host: HTMLElement): () => void;
}

// `?motion=reduced` (or full/auto) forces the motion setting on every
// grid scenario, to review the calm profile without an OS switch.
const motionOverride = new URLSearchParams(window.location.search).get(
    'motion',
) as 'auto' | 'full' | 'reduced' | null;

/** Grid-trigger scenario: inline anchors + a lightGallery over them. */
const gridScenario = (
    html: string,
    settings: Parameters<typeof lightGallery>[1],
    gridClass = 'demo-grid',
) => {
    return (host: HTMLElement): (() => void) => {
        const grid = document.createElement('div');
        grid.className = gridClass;
        grid.innerHTML = html;
        host.appendChild(grid);
        const instance = lightGallery(grid, {
            selector: 'a',
            ...settings,
            ...(motionOverride ? { motion: motionOverride } : {}),
        });
        (window as unknown as { lg: unknown }).lg = instance;
        return () => instance.destroy();
    };
};

/** Button-opened dynamic scenario. */
const buttonScenario = (
    label: string,
    make: () => LightGallery,
    openIndex = 0,
) => {
    return (host: HTMLElement): (() => void) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        host.appendChild(button);
        const instance = make();
        (window as unknown as { lg: unknown }).lg = instance;
        button.addEventListener('click', () => instance.openGallery(openIndex));
        return () => instance.destroy();
    };
};

/** Inline scenario: the gallery lives inside the page, never closes. */
const inlineScenario = (settings: Parameters<typeof lightGallery>[1]) => {
    return (host: HTMLElement): (() => void) => {
        const container = document.createElement('div');
        container.className = 'demo-inline';
        host.appendChild(container);
        const instance = lightGallery(container, {
            container,
            dynamic: true,
            dynamicEl: SOURCES.map(({ id, title, portrait }) => ({
                src: portrait ? picsum(id, 1067, 1600) : picsum(id, 1600, 1067),
                thumb: portrait ? picsum(id, 160, 240) : picsum(id, 240, 160),
                subHtml: `<h4>${title}</h4>`,
            })),
            addClass: 'lg-inline',
            closable: false,
            hash: false,
            ...settings,
        });
        (window as unknown as { lg: unknown }).lg = instance;
        instance.openGallery(0);
        return () => instance.destroy();
    };
};

/** Every transition mode, behind the picker of the transitions scenario. */
const TRANSITION_MODES: GalleryMode[] = [
    'lg-slide',
    'lg-fade',
    'lg-zoom-in',
    'lg-zoom-in-big',
    'lg-zoom-out',
    'lg-zoom-out-big',
    'lg-soft-zoom',
    'lg-scale-up',
    'lg-slide-skew',
    'lg-parallax',
    'lg-stack',
    'lg-wipe',
];

const dynamicHost = () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    return el;
};

const SCENARIOS: Scenario[] = [
    {
        id: 'reel',
        title: 'Reel',
        note: "The motion reel's scenes and thumbnail strip, for comparing against it.",
        mount: gridScenario(REEL.map(reelAnchor).join(''), {
            plugins: [Thumbnail, Zoom],
            thumbWidth: 64,
            thumbHeight: '48px',
            thumbMargin: 6,
        }),
    },
    {
        id: 'autoplay',
        title: 'Autoplay',
        note: 'Slideshow with Ken Burns: each photo drifts toward its focal point through the dwell; a drag eases it back.',
        mount: gridScenario(
            REEL.map((scene) => reelAnchor(scene, REEL_FOCAL[scene.slug])).join(
                '',
            ),
            {
                plugins: [Thumbnail, Autoplay],
                slideShowAutoplay: true,
                slideShowInterval: 3000,
                kenBurns: true,
                thumbWidth: 64,
                thumbHeight: '48px',
                thumbMargin: 6,
            },
        ),
    },
    {
        id: 'images',
        title: 'Images',
        note: 'Plain grid — thumbnails + zoom defaults, srcset ladder.',
        mount: gridScenario(SOURCES.map(imageAnchor).join(''), {
            plugins: [Thumbnail, Zoom],
        }),
    },
    {
        id: 'origin-crop',
        title: 'Origin crop',
        note: 'Same grid with the originCrop plugin: cover-cropped tiles fly from their crop.',
        mount: gridScenario(SOURCES.map(imageAnchor).join(''), {
            plugins: [Thumbnail, Zoom, OriginCrop],
        }),
    },
    {
        id: 'thumbnails',
        title: 'Thumbnails',
        note: 'Static strip + toggle button (animateThumb off, allowMediaOverlap).',
        mount: gridScenario(SOURCES.map(imageAnchor).join(''), {
            plugins: [Thumbnail],
            animateThumb: false,
            allowMediaOverlap: true,
            toggleThumb: true,
        }),
    },
    {
        id: 'scrub',
        title: 'Thumb scrub',
        note: 'scrubThumbnails — drag the strip and the main slide follows instantly; needs the strip to overflow (phone/narrow window).',
        mount: gridScenario(SOURCES.map(imageAnchor).join(''), {
            plugins: [Thumbnail],
            scrubThumbnails: true,
        }),
    },
    {
        id: 'zoom',
        title: 'Zoom',
        note: 'actualSize + infiniteZoom + icons — pinch, double-tap, drag.',
        mount: gridScenario(SOURCES.map(imageAnchor).join(''), {
            plugins: [Zoom, Thumbnail],
            showZoomInOutIcons: true,
            actualSize: true,
            infiniteZoom: true,
        }),
    },
    {
        id: 'transitions',
        title: 'Transitions',
        note: 'Every mode behind a picker; all of them follow the finger on swipe and drag.',
        mount: (host) => {
            const controls = document.createElement('div');
            controls.className = 'demo-controls';
            const select = document.createElement('select');
            TRANSITION_MODES.forEach((mode) => {
                const option = document.createElement('option');
                option.value = mode;
                option.textContent = mode;
                select.appendChild(option);
            });
            controls.append('mode ', select);
            const grid = document.createElement('div');
            grid.className = 'demo-grid';
            host.append(controls, grid);
            let instance: LightGallery | undefined;
            const mountMode = (mode: GalleryMode) => {
                instance?.destroy();
                grid.innerHTML = SOURCES.map(imageAnchor).join('');
                instance = lightGallery(grid, {
                    selector: 'a',
                    plugins: [Thumbnail, Zoom],
                    mode,
                });
                (window as unknown as { lg: unknown }).lg = instance;
            };
            select.addEventListener('change', () =>
                mountMode(select.value as GalleryMode),
            );
            mountMode(TRANSITION_MODES[0]!);
            return () => instance?.destroy();
        },
    },
    {
        id: 'icons',
        title: 'Icon sets',
        note: 'Candidate icon sets over the full chrome via settings.icons — glyphs a set lacks fall back to the built-ins (visible as style mismatches).',
        mount: (host) => {
            const picker = document.createElement('div');
            picker.style.cssText =
                'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;';
            const grid = document.createElement('div');
            grid.className = 'demo-grid';
            grid.innerHTML = SOURCES.map(imageAnchor).join('');
            host.append(picker, grid);
            let instance: LightGallery | undefined;
            const mountSet = (name: string) => {
                instance?.destroy();
                grid.innerHTML = SOURCES.map(imageAnchor).join('');
                instance = lightGallery(grid, {
                    selector: 'a',
                    plugins: [
                        Thumbnail,
                        Zoom,
                        Rotate,
                        Share,
                        Autoplay,
                        Fullscreen,
                    ],
                    showZoomInOutIcons: true,
                    actualSize: true,
                    icons: name === 'original' ? {} : ICON_SETS[name],
                });
                (window as unknown as { lg: unknown }).lg = instance;
                picker.querySelectorAll('button').forEach((b) => {
                    b.style.fontWeight = b.dataset.set === name ? '700' : '400';
                });
            };
            ['original', ...Object.keys(ICON_SETS)].forEach((name) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent =
                    name === 'original' ? 'original (built-in)' : name;
                button.dataset.set = name;
                button.addEventListener('click', () => mountSet(name));
                picker.appendChild(button);
            });
            mountSet('original');
            return () => instance?.destroy();
        },
    },
    {
        id: 'video',
        title: 'Video',
        note: 'YouTube / Vimeo / Wistia facades + HTML5 mp4; autoplayFirstVideo off.',
        mount: gridScenario(videoAnchors + html5VideoAnchor, {
            plugins: [Video, Thumbnail],
            autoplayFirstVideo: false,
        }),
    },
    {
        id: 'share',
        title: 'Share',
        note: 'preferNativeShare — expect the system share sheet on devices.',
        mount: gridScenario(SOURCES.slice(0, 5).map(imageAnchor).join(''), {
            plugins: [Share, Thumbnail],
            preferNativeShare: true,
        }),
    },
    {
        id: 'dynamic-origin',
        title: 'Dynamic, zoom from origin',
        note: 'Dynamic mode with lgSize on each item; every cover opens the gallery with itself as the origin element.',
        mount: (host) => {
            const grid = document.createElement('div');
            grid.className = 'demo-grid';
            const sources = SOURCES.slice(0, 6);
            grid.innerHTML = sources
                .map(
                    ({ id, title, portrait }, i) => `
    <img data-index="${i}" src="${
                        portrait ? picsum(id, 160, 240) : picsum(id, 240, 160)
                    }" alt="${title}" style="cursor: pointer" />`,
                )
                .join('');
            host.appendChild(grid);
            const instance = lightGallery(dynamicHost(), {
                dynamic: true,
                dynamicEl: sources.map(({ id, title, portrait }) => ({
                    src: portrait
                        ? picsum(id, 1067, 1600)
                        : picsum(id, 1600, 1067),
                    thumb: portrait
                        ? picsum(id, 160, 240)
                        : picsum(id, 240, 160),
                    lgSize: portrait ? '1067-1600' : '1600-1067',
                    subHtml: `<h4>${title}</h4>`,
                })),
                plugins: [Thumbnail, Zoom],
            });
            (window as unknown as { lg: unknown }).lg = instance;
            grid.addEventListener('click', (event) => {
                const cover = (event.target as HTMLElement).closest('img');
                if (!cover) return;
                instance.openGallery(Number(cover.dataset.index), cover);
            });
            return () => instance.destroy();
        },
    },
    {
        id: 'dynamic',
        title: 'Dynamic',
        note: 'Dynamic mode — button open, add/remove slides via refresh().',
        mount: (host) => {
            const controls = document.createElement('div');
            controls.className = 'demo-controls';
            controls.innerHTML = `
                <button type="button" data-open>open gallery</button>
                <button type="button" data-add>add slide</button>
                <button type="button" data-remove>remove slide</button>
                <span data-count></span>`;
            host.appendChild(controls);
            let slides = dynamicItems(4);
            const target = dynamicHost();
            const instance = lightGallery(target, {
                dynamic: true,
                dynamicEl: slides,
                plugins: [Thumbnail, Zoom],
            });
            (window as unknown as { lg: unknown }).lg = instance;
            const count = controls.querySelector('[data-count]')!;
            const sync = () => {
                count.textContent = `${slides.length} slides`;
            };
            sync();
            controls
                .querySelector('[data-open]')!
                .addEventListener('click', () => instance.openGallery(0));
            controls
                .querySelector('[data-add]')!
                .addEventListener('click', () => {
                    slides = dynamicItems(
                        Math.min(slides.length + 1, SOURCES.length),
                    );
                    instance.refresh(slides);
                    sync();
                });
            controls
                .querySelector('[data-remove]')!
                .addEventListener('click', () => {
                    slides = dynamicItems(Math.max(slides.length - 1, 1));
                    instance.refresh(slides);
                    sync();
                });
            return () => {
                instance.destroy();
                target.remove();
            };
        },
    },
    {
        id: 'virtualization',
        title: 'Virtualization',
        note: '1,000 dynamic slides; slide pool 7, windowed strip of iOS-size scrub thumbs.',
        mount: (host) => {
            const open0 = document.createElement('button');
            open0.type = 'button';
            open0.textContent = 'open 1,000-item gallery';
            const open500 = document.createElement('button');
            open500.type = 'button';
            open500.textContent = 'open at #500';
            open500.style.marginLeft = '12px';
            host.append(open0, open500);
            const target = dynamicHost();
            const instance = lightGallery(target, {
                dynamic: true,
                dynamicEl: stressItems,
                plugins: [Thumbnail],
                virtualization: { slides: 7, thumbs: 'auto' },
                // iOS-filmstrip-sized thumbs + scrub over 1,000 slides.
                scrubThumbnails: true,
                thumbWidth: 28,
                thumbHeight: '42px',
                thumbMargin: 2,
            });
            (window as unknown as { lg: unknown }).lg = instance;
            open0.addEventListener('click', () => instance.openGallery(0));
            open500.addEventListener('click', () => instance.openGallery(500));
            return () => {
                instance.destroy();
                target.remove();
            };
        },
    },
    {
        id: 'justified',
        title: 'Justified',
        note: 'Justified trigger rows — resize/rotate the device to re-flow.',
        mount: gridScenario(
            SOURCES.map(imageAnchor).join(''),
            {
                plugins: [Justified, Thumbnail, Zoom],
                justifiedRowHeight: 140,
                justifiedGap: 8,
            },
            // The class in the markup keeps the grid hidden until the
            // layout runs, as a server-rendered page would ship it.
            'demo-grid lg-justified',
        ),
    },
    {
        id: 'inline',
        title: 'Inline',
        note: 'Inline container, closable:false — a vertical drag must not move the slide (the gallery cannot close).',
        mount: inlineScenario({ plugins: [Thumbnail, Zoom] }),
    },
    {
        id: 'rtl',
        title: 'RTL',
        note: 'direction: rtl — arrows/keys/swipe mirror, chrome flips.',
        mount: buttonScenario('open RTL gallery (direction: rtl)', () =>
            lightGallery(dynamicHost(), {
                dynamic: true,
                dynamicEl: SOURCES.slice(0, 5).map(({ id, title }, i) => ({
                    src: picsum(id, 1600, 1067),
                    thumb: picsum(id, 240, 160),
                    subHtml: `<h4>شريحة ${i + 1} — ${title}</h4>`,
                })),
                direction: 'rtl',
                plugins: [Thumbnail, Zoom],
            }),
        ),
    },
    {
        id: 'kitchen-sink',
        title: 'Kitchen sink',
        note: 'Images + videos, most plugins at once.',
        mount: gridScenario(SOURCES.map(imageAnchor).join('') + videoAnchors, {
            plugins: [
                Thumbnail,
                Zoom,
                Video,
                Rotate,
                Share,
                Autoplay,
                Fullscreen,
                Pager,
            ],
            showZoomInOutIcons: true,
            actualSize: true,
        }),
    },
];

// ── Hash-routed scenario shell (shared shape across the four rigs) ──────

// `?motion=lab`: slow motion and a HUD over any scenario.
startMotionLab();

const root = document.getElementById('gallery')!;
root.innerHTML = `
    <nav class="scenario-nav"></nav>
    <p class="scenario-note"></p>
    <div class="scenario-host"></div>`;
const nav = root.querySelector<HTMLElement>('.scenario-nav')!;
const note = root.querySelector<HTMLElement>('.scenario-note')!;
const hostEl = root.querySelector<HTMLElement>('.scenario-host')!;

nav.innerHTML = SCENARIOS.map(
    (scenario) => `<a href="#${scenario.id}">${scenario.title}</a>`,
).join('');

const style = document.createElement('style');
style.textContent = `
    .scenario-nav { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 12px 0; }
    .scenario-nav a { text-decoration: none; }
    .scenario-nav a.active { font-weight: 700; text-decoration: underline; }
    .scenario-note { color: #667; margin: 0 0 12px; }
    .demo-controls { display: flex; gap: 8px; align-items: center; margin-bottom: 12px; }`;
document.head.appendChild(style);

let teardown: (() => void) | undefined;
let currentId: string | undefined;

function render() {
    const id = window.location.hash.replace(/^#/, '') || SCENARIOS[0].id;
    const scenario = SCENARIOS.find((entry) => entry.id === id);
    // Unknown hashes belong to the galleries themselves (the Hash plugin
    // writes #lg=… deep links) — never tear a scenario down over one.
    if (!scenario) {
        if (!currentId) renderScenario(SCENARIOS[0]);
        return;
    }
    renderScenario(scenario);
}

function renderScenario(scenario: Scenario) {
    if (scenario.id === currentId) return;
    currentId = scenario.id;
    teardown?.();
    hostEl.innerHTML = '';
    note.textContent = scenario.note ?? '';
    nav.querySelectorAll('a').forEach((a) =>
        a.classList.toggle('active', a.hash === `#${scenario.id}`),
    );
    teardown = scenario.mount(hostEl);
}

window.addEventListener('hashchange', render);
render();
