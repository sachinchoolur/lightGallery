/**
 * Motion check: the smoothness gate.
 *
 * Drives the gallery in each of the four stacks in headless Chrome over
 * the DevTools protocol, on a phone-sized touch viewport at 4× CPU
 * throttling: open from a thumbnail, two touch swipes, a flick, a pull
 * past the edge, a swipe close. An in-page recorder measures every
 * animation frame inside each gesture window (frame gaps and the
 * `long-animation-frame` entries, with their forced style-and-layout
 * time).
 *
 * Fails when a frame inside a gesture or flight exceeds FRAME_BUDGET_MS.
 * Forced layout inside those frames is reported per gesture; it becomes
 * a limit once the gesture code measures once instead of per move.
 *
 * Vanilla runs from the static rig in scripts/motion-rig over dist/;
 * React, Vue and Angular from their Vite dev apps on free ports. Feel
 * still needs a device: this catches dropped frames, not springs.
 *
 *   node scripts/check-motion.mjs            # every stack
 *   node scripts/check-motion.mjs --only vanilla,react
 *   node scripts/check-motion.mjs --no-throttle
 *
 * Needs Chrome or Chromium; set CHROME_PATH when it is not in a usual place.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    findChrome,
    freePort,
    launchChrome,
    openTab,
    sleep,
} from './lib/chrome.mjs';
import { png } from './lib/png.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The frame budget inside a gesture or flight, ms (two 60 Hz frames). */
export const FRAME_BUDGET_MS = 33;
/**
 * One frame per window may exceed the budget up to this much: headless
 * scheduling under throttling jitters. A second one, or anything longer,
 * fails.
 */
export /** A release under a blocked main thread must keep this share of a clean one's progress. */
const BLOCKED_RELEASE_MIN_RATIO = 0.95;
const BLOCK_MS = 300;

const FRAME_HARD_MS = 50;
/** CPU slowdown applied to the page while it is driven. */
const CPU_THROTTLE = 4;
/** Phone-sized viewport, logical pixels. */
const VIEWPORT = { width: 390, height: 780 };

// `handoff`: the stack hands releases to the compositor, so a blocked
// main thread must not stall them (the "busy release" window).
const STACKS = [
    {
        id: 'vanilla',
        start: startVanillaRig,
        trigger: `document.querySelector('.grid a img')`,
        handoff: true,
    },
    {
        id: 'react',
        start: (port) => startDevApp('@lightgallery/react', port),
        trigger: `document.querySelector('main img, img')`,
        handoff: true,
    },
    {
        id: 'vue',
        start: (port) => startDevApp('@lightgallery/vue', port),
        trigger: `document.querySelector('main img, img')`,
        handoff: true,
    },
    {
        id: 'angular',
        start: (port) => startDevApp('@lightgallery/angular', port),
        trigger: `document.querySelector('main img, img')`,
        handoff: true,
    },
];

// ---------------------------------------------------------------------------
// Servers

function startVanillaRig(port) {
    const dist = path.join(root, 'dist');
    if (!fs.existsSync(path.join(dist, 'lightgallery.umd.js'))) {
        throw new Error('dist/ is missing: run `npm run build` first.');
    }
    const photos = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-motion-photos-'));
    const colours = [
        [52, 101, 164],
        [204, 102, 51],
        [78, 154, 6],
        [117, 80, 123],
    ];
    colours.forEach((colour, i) => {
        fs.writeFileSync(
            path.join(photos, `${i + 1}.png`),
            png(1600, 1067, colour),
        );
        fs.writeFileSync(
            path.join(photos, `${i + 1}-thumb.png`),
            png(400, 267, colour),
        );
    });
    const types = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.png': 'image/png',
        '.gif': 'image/gif',
        '.svg': 'image/svg+xml',
    };
    const roots = {
        '/dist/': dist,
        '/photos/': photos,
    };
    const server = http.createServer((request, response) => {
        const url = new URL(request.url, 'http://localhost');
        let file = null;
        for (const [prefix, dir] of Object.entries(roots)) {
            if (url.pathname.startsWith(prefix)) {
                file = path.join(dir, url.pathname.slice(prefix.length));
            }
        }
        if (!file)
            file = path.join(root, 'scripts', 'motion-rig', 'index.html');
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
            response.writeHead(404);
            response.end();
            return;
        }
        response.writeHead(200, {
            'content-type':
                types[path.extname(file)] || 'application/octet-stream',
        });
        fs.createReadStream(file).pipe(response);
    });
    return new Promise((resolve) => {
        server.listen(port, '127.0.0.1', () =>
            resolve({
                url: `http://127.0.0.1:${port}/`,
                stop: () => {
                    server.close();
                    fs.rmSync(photos, { recursive: true, force: true });
                },
            }),
        );
    });
}

async function startDevApp(filter, port) {
    const child = spawn(
        'pnpm',
        ['--filter', filter, 'dev', '--port', String(port), '--strictPort'],
        {
            cwd: root,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env, BROWSER: 'none' },
        },
    );
    let log = '';
    child.stdout.on('data', (chunk) => (log += chunk));
    child.stderr.on('data', (chunk) => (log += chunk));
    const url = `http://127.0.0.1:${port}/`;
    for (let i = 0; i < 240; i++) {
        try {
            const response = await fetch(url);
            if (response.ok) {
                return {
                    url,
                    stop: () => child.kill('SIGTERM'),
                    log: () => log,
                };
            }
        } catch {
            // not up yet
        }
        if (child.exitCode !== null) break;
        await sleep(250);
    }
    child.kill('SIGTERM');
    throw new Error(
        `${filter} dev server did not start on ${port}:\n${log.slice(-2000)}`,
    );
}

// ---------------------------------------------------------------------------
// In-page recorder

/**
 * Installed once per page. `__lgMotion.begin(name)` opens a window,
 * `__lgMotion.end()` closes it and returns its frames: every rAF gap
 * and the long-animation-frame entries that overlapped it.
 */
const RECORDER = `(() => {
    if (window.__lgMotion) return true;
    const loafs = [];
    if (typeof PerformanceObserver !== 'undefined') {
        try {
            new PerformanceObserver((list) => {
                for (const e of list.getEntries()) {
                    loafs.push({
                        start: e.startTime,
                        duration: e.duration,
                        blocking: e.blockingDuration,
                        layout: (e.scripts || []).reduce((sum, s) => sum + (s.forcedStyleAndLayoutDuration || 0), 0),
                    });
                }
            }).observe({ type: 'long-animation-frame', buffered: true });
        } catch (err) { /* older Chrome: gaps only */ }
    }
    let window_ = null;
    const tick = (t) => {
        if (!window_) return;
        if (window_.last !== null) window_.gaps.push(t - window_.last);
        window_.last = t;
        requestAnimationFrame(tick);
    };
    window.__lgMotion = {
        // Arm the next release: at the lift, block the main thread for
        // blockMs (0: wait that long instead), then on the next frame read
        // how far the slide that was current at the lift has travelled.
        armRelease(blockMs) {
            const el = document.querySelector('.lg-item.lg-current');
            const tx = () => {
                const m = /matrix\\(([^)]+)\\)/.exec(getComputedStyle(el).transform);
                return m ? parseFloat(m[1].split(',')[4]) : 0;
            };
            window.__lgMotion.release = null;
            const onLift = () => {
                window.removeEventListener('pointerup', onLift);
                window.removeEventListener('touchend', onLift);
                const lift = performance.now();
                // A handed-off animation starts on the frame after it is
                // created, so the block begins one full frame after the
                // release (app work after a release lands there too: an
                // afterSlide handler, a framework commit, a decode).
                const twoFrames = (fn) =>
                    requestAnimationFrame(() => requestAnimationFrame(fn));
                setTimeout(() => twoFrames(() => {
                    // The first frame after a long task still carries
                    // the timeline from before it (Chrome); the second
                    // frame sees where the compositor really is.
                    const read = () => twoFrames(() => {
                        window.__lgMotion.release = {
                            blockMs,
                            elapsed: Math.round(performance.now() - lift),
                            tx: Math.round(tx()),
                        };
                    });
                    if (blockMs) {
                        const t0 = performance.now();
                        while (performance.now() - t0 < blockMs) { /* busy */ }
                        read();
                    } else {
                        setTimeout(read, ${BLOCK_MS});
                    }
                }), 0);
            };
            window.addEventListener('pointerup', onLift);
            window.addEventListener('touchend', onLift);
        },
        begin(name) {
            window_ = { name, start: performance.now(), last: null, gaps: [] };
            requestAnimationFrame(tick);
        },
        end() {
            const w = window_;
            window_ = null;
            if (!w) return null;
            const stop = performance.now();
            const inside = loafs.filter((e) => e.start + e.duration > w.start && e.start < stop);
            return {
                name: w.name,
                duration: Math.round(stop - w.start),
                frames: w.gaps.length,
                longest: w.gaps.length ? Math.round(Math.max(...w.gaps) * 10) / 10 : 0,
                over: w.gaps.filter((g) => g > ${FRAME_BUDGET_MS}).length,
                hard: w.gaps.filter((g) => g > ${FRAME_HARD_MS}).length,
                loaf: inside.length,
                loafLongest: inside.length ? Math.round(Math.max(...inside.map((e) => e.duration))) : 0,
                layoutMs: Math.round(inside.reduce((s, e) => s + e.layout, 0) * 10) / 10,
            };
        },
    };
    return true;
})()`;

const STATE = `({
    open: !!document.querySelector('.lg-container.lg-show'),
    current: (() => { const c = document.querySelector('.lg-item.lg-current'); return c ? c.style.transform : null; })(),
    counter: document.querySelector('.lg-counter-current')?.textContent ?? null,
})`;

// ---------------------------------------------------------------------------
// Gestures

async function touch(tab, type, points) {
    await tab.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map(([x, y]) => ({ x, y })),
    });
}

/** A touch drag along `path` (viewport px) with `stepMs` between samples. */
async function drag(tab, path, stepMs = 14) {
    await touch(tab, 'touchStart', [path[0]]);
    for (const point of path.slice(1)) {
        await sleep(stepMs);
        await touch(tab, 'touchMove', [point]);
    }
    await touch(tab, 'touchEnd', []);
}

const line = (x0, y0, x1, y1, steps) =>
    Array.from({ length: steps + 1 }, (_, i) => [
        x0 + ((x1 - x0) * i) / steps,
        y0 + ((y1 - y0) * i) / steps,
    ]);

async function measure(tab, name, action, settleMs) {
    await tab.evaluate(`window.__lgMotion.begin(${JSON.stringify(name)})`);
    await action();
    await sleep(settleMs);
    return tab.evaluate('window.__lgMotion.end()');
}

async function driveStack(tab, stack, url) {
    const results = [];
    await tab.send('Page.navigate', { url });
    const ready = await tab.waitFor(`!!${stack.trigger}`, 30000);
    if (!ready) throw new Error(`${stack.id}: no trigger found at ${url}`);
    await sleep(500);
    await tab.evaluate(RECORDER);
    const cx = VIEWPORT.width / 2;
    const cy = VIEWPORT.height / 2;

    // Open from the first thumbnail: the origin flight, measured from
    // the moment the lightbox is mounted (the mount itself is a render,
    // not motion).
    await tab.evaluate(`${stack.trigger}.click()`);
    await tab.waitFor(
        `!!document.querySelector('.lg-container.lg-show')`,
        5000,
    );
    results.push(await measure(tab, 'open', async () => {}, 900));
    await tab.waitFor(
        `(() => { const img = document.querySelector('.lg-item.lg-current img.lg-object'); return !!img && img.complete; })()`,
        5000,
    );
    await sleep(300);

    // A press: the arrow flies the slides on the navigation spring.
    results.push(
        await measure(
            tab,
            'press',
            async () => {
                await tab.evaluate(
                    `document.querySelector('.lg-next')?.click()`,
                );
            },
            900,
        ),
    );
    // A catch: the finger lands mid-flight and drags the slides back.
    results.push(
        await measure(
            tab,
            'catch',
            async () => {
                await tab.evaluate(
                    `document.querySelector('.lg-next')?.click()`,
                );
                await sleep(220);
                await drag(tab, line(cx - 60, cy, cx + 160, cy, 10), 12);
            },
            1100,
        ),
    );
    // Two slow swipes to the next slide.
    for (let i = 0; i < 2; i++) {
        results.push(
            await measure(
                tab,
                `swipe ${i + 1}`,
                () => drag(tab, line(cx + 120, cy, cx - 140, cy, 12)),
                900,
            ),
        );
    }
    // A flick back.
    results.push(
        await measure(
            tab,
            'flick',
            () => drag(tab, line(cx - 60, cy, cx + 140, cy, 4), 10),
            900,
        ),
    );
    // Pull past the first slide's edge (no loop) and let go.
    results.push(
        await measure(
            tab,
            'edge pull',
            async () => {
                await tab.evaluate(
                    `document.querySelector('.lg-prev')?.click()`,
                );
                await sleep(700);
                await tab.evaluate(
                    `document.querySelector('.lg-prev')?.click()`,
                );
                await sleep(700);
                await drag(tab, line(cx - 100, cy, cx + 200, cy, 12));
            },
            900,
        ),
    );
    // A release under a blocked main thread: a clean swipe for reference,
    // then one whose lift is followed by a ${BLOCK_MS} ms busy loop. How far
    // the slide got by the next frame tells whether the compositor or the
    // main thread carries the motion.
    const releaseProgress = async (blockMs) => {
        await tab.evaluate(`window.__lgMotion.armRelease(${blockMs})`);
        await drag(tab, line(cx + 120, cy, cx - 140, cy, 12));
        await sleep(1100);
        return tab.evaluate('window.__lgMotion.release');
    };
    const clean = await releaseProgress(0);
    const blocked = await releaseProgress(BLOCK_MS);
    const ratio =
        clean && blocked && clean.tx !== 0
            ? Math.abs(blocked.tx) / Math.abs(clean.tx)
            : 0;
    results.push({
        name: 'busy release',
        ratio: Math.round(ratio * 100) / 100,
        clean,
        blocked,
        handoff: !!stack.handoff,
    });
    // Swipe down to close: the fling to the thumbnail.
    results.push(
        await measure(
            tab,
            'swipe close',
            () => drag(tab, line(cx, cy - 120, cx + 40, cy + 240, 10), 12),
            1200,
        ),
    );
    const state = await tab.evaluate(STATE);
    return { results, closed: !state.open };
}

// ---------------------------------------------------------------------------
// Main

function parseArgs(argv) {
    const options = { only: null, throttle: true };
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--only') options.only = argv[++i].split(',');
        if (argv[i] === '--no-throttle') options.throttle = false;
    }
    return options;
}

export async function checkMotion({ only = null, throttle = true } = {}) {
    const binary = findChrome();
    if (!binary) {
        throw new Error('Chrome not found; set CHROME_PATH.');
    }
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-motion-chrome-'));
    const chrome = await launchChrome(binary, profile);
    const stacks = STACKS.filter((s) => !only || only.includes(s.id));
    const report = [];
    let failed = false;
    try {
        for (const stack of stacks) {
            const port = await freePort();
            let server = null;
            try {
                server = await stack.start(port);
                const tab = await openTab(chrome.port);
                try {
                    await tab.send('Emulation.setDeviceMetricsOverride', {
                        ...VIEWPORT,
                        deviceScaleFactor: 2,
                        mobile: true,
                    });
                    await tab.send('Emulation.setTouchEmulationEnabled', {
                        enabled: true,
                        maxTouchPoints: 5,
                    });
                    await tab.send('Emulation.setEmitTouchEventsForMouse', {
                        enabled: false,
                    });
                    if (throttle) {
                        await tab.send('Emulation.setCPUThrottlingRate', {
                            rate: CPU_THROTTLE,
                        });
                    }
                    const { results, closed } = await driveStack(
                        tab,
                        stack,
                        server.url,
                    );
                    const bad = results.filter(
                        (r) =>
                            r &&
                            (r.ratio !== undefined
                                ? r.handoff &&
                                  r.ratio < BLOCKED_RELEASE_MIN_RATIO
                                : r.hard > 0 || r.over > 1),
                    );
                    const ok = bad.length === 0 && closed;
                    failed ||= !ok;
                    report.push({ stack: stack.id, ok, closed, results });
                } finally {
                    await tab.close();
                }
            } catch (error) {
                failed = true;
                report.push({
                    stack: stack.id,
                    ok: false,
                    error: String(error.message || error),
                });
            } finally {
                server?.stop();
            }
        }
    } finally {
        chrome.close();
        // Chrome is still flushing its profile as it exits.
        await sleep(300);
        try {
            fs.rmSync(profile, {
                recursive: true,
                force: true,
                maxRetries: 10,
                retryDelay: 200,
            });
        } catch {
            // a leftover scratch profile is not a failure
        }
    }
    return { ok: !failed, report };
}

function printReport({ ok, report }, throttle) {
    console.log(
        `motion check: ${
            throttle ? `${CPU_THROTTLE}× CPU throttling` : 'no throttling'
        }, ` +
            `${VIEWPORT.width}×${VIEWPORT.height} touch, frame budget ${FRAME_BUDGET_MS} ms ` +
            `(one frame up to ${FRAME_HARD_MS} ms tolerated per window)`,
    );
    for (const entry of report) {
        if (entry.error) {
            console.log(`  x ${entry.stack}: ${entry.error}`);
            continue;
        }
        console.log(
            `  ${entry.ok ? '✓' : 'x'} ${entry.stack}${
                entry.closed ? '' : ' (did not close)'
            }`,
        );
        for (const r of entry.results) {
            if (!r) continue;
            if (r.ratio !== undefined) {
                const verdict = !r.handoff
                    ? ' (not handed off yet: informational)'
                    : r.ratio < BLOCKED_RELEASE_MIN_RATIO
                    ? ' <-- stalled by the main thread'
                    : '';
                console.log(
                    `      ${r.name.padEnd(12)} progress ${Math.round(
                        r.ratio * 100,
                    )}% of a clean release under a ${BLOCK_MS} ms block  ` +
                        `(${r.blocked?.tx ?? '?'} px at ${
                            r.blocked?.elapsed ?? '?'
                        } ms vs ${r.clean?.tx ?? '?'} px at ${
                            r.clean?.elapsed ?? '?'
                        } ms)${verdict}`,
                );
                continue;
            }
            const flag =
                r.hard > 0 || r.over > 1
                    ? ' <-- over budget'
                    : r.over === 1
                    ? ' (one frame over, tolerated)'
                    : '';
            console.log(
                `      ${r.name.padEnd(12)} frames ${String(r.frames).padStart(
                    3,
                )}  longest ${String(r.longest).padStart(6)} ms  ` +
                    `over ${r.over}  long-frames ${r.loaf} (max ${r.loafLongest} ms)  forced layout ${r.layoutMs} ms${flag}`,
            );
        }
    }
    console.log(ok ? 'Motion check passed.' : 'Motion check failed.');
}

if (
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    const options = parseArgs(process.argv.slice(2));
    checkMotion(options)
        .then((outcome) => {
            printReport(outcome, options.throttle);
            process.exit(outcome.ok ? 0 : 1);
        })
        .catch((error) => {
            console.error(error);
            process.exit(1);
        });
}
