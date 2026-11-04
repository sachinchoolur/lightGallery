/**
 * Feel lab: the built vanilla package and the published release on one
 * page, for judging gestures on real devices. Open it on a phone, do the
 * same swipe, flick, pinch, pan or close on A and B, and the page scores
 * each gesture (finger tracking, release delay, settle time, dropped
 * frames) while keeping which side is which hidden until you reveal it.
 *
 *   node scripts/feel-lab.mjs                 # http://localhost:4333/
 *   node scripts/feel-lab.mjs --tunnel        # plus a public trycloudflare URL
 *   node scripts/feel-lab.mjs --old <dir|url> # compare against another build
 *   node scripts/feel-lab.mjs --mode parallax # pass a setting to both builds
 *
 * Every scored gesture is also posted back and saved as JSON under
 * --out (default: a temp folder, printed at start), with the raw
 * per-frame samples, so runs from several phones can be compared later.
 *
 * Needs `npm run build` first; the old build comes from the CDN unless
 * --old names a local dist folder.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lab = path.join(root, 'scripts', 'feel-lab');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};
const port = Number(opt('--port', 4333));
const tunnel = args.includes('--tunnel');
const oldBuild = opt(
    '--old',
    'https://cdn.jsdelivr.net/npm/lightgallery@3.0.0',
);
const outDir = opt(
    '--out',
    fs.mkdtempSync(path.join(os.tmpdir(), 'lg-feel-lab-')),
);
const settings = {};
for (const key of ['mode', 'speed', 'easing', 'motion']) {
    const value = opt(`--${key}`, null);
    if (value !== null)
        settings[key] = Number.isNaN(Number(value)) ? value : Number(value);
}

const dist = path.join(root, 'dist');
if (!fs.existsSync(path.join(dist, 'lightgallery.umd.js'))) {
    console.error('dist/ is missing: run `npm run build` first.');
    process.exit(1);
}
const oldIsLocal = !/^https?:/.test(oldBuild);
const config = {
    builds: { old: oldIsLocal ? '/old' : oldBuild, new: '/dist' },
    labels: {
        old: oldIsLocal
            ? `old (${path.basename(path.resolve(oldBuild))})`
            : 'lightgallery 3.0.0',
        new: 'working tree',
    },
    settings,
    blind: true,
};
const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.map': 'application/json',
};
const roots = {
    '/dist/': dist,
    '/reel/': path.join(root, 'dev-vanilla', 'public', 'reel'),
    ...(oldIsLocal ? { '/old/': path.resolve(oldBuild) } : {}),
};
fs.mkdirSync(outDir, { recursive: true });
let saved = 0;

const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (request.method === 'POST' && url.pathname === '/results') {
        let body = '';
        request.on('data', (chunk) => (body += chunk));
        request.on('end', () => {
            try {
                const entry = JSON.parse(body);
                const file = path.join(
                    outDir,
                    `${entry.at}-${entry.side}-${entry.result.name.replace(
                        /\W+/g,
                        '-',
                    )}.json`,
                );
                fs.writeFileSync(file, JSON.stringify(entry));
                saved++;
                const r = entry.result;
                console.log(
                    `${entry.side} (${entry.label})  ${r.name.padEnd(
                        14,
                    )} lift→move ${String(r.releaseDelay ?? '-').padStart(
                        4,
                    )} ms  settle ${String(r.settleAfterUp ?? '-').padStart(
                        4,
                    )} ms  track ${r.track ? r.track.meanErr : '-'}  dropped ${
                        r.dropped
                    }/${r.frames}  longest ${r.longest} ms  jolt ${
                        r.jolt ?? '-'
                    }`,
                );
                response.writeHead(204);
            } catch (error) {
                response.writeHead(400);
            }
            response.end();
        });
        return;
    }
    if (url.pathname === '/config.json') {
        response.writeHead(200, {
            'content-type': types['.json'],
            'cache-control': 'no-store',
        });
        response.end(JSON.stringify(config));
        return;
    }
    let file = null;
    for (const [prefix, dir] of Object.entries(roots)) {
        if (url.pathname.startsWith(prefix))
            file = path.join(dir, url.pathname.slice(prefix.length));
    }
    if (!file)
        file = path.join(
            lab,
            url.pathname === '/' ? 'index.html' : url.pathname.slice(1),
        );
    if (
        !file.startsWith(lab) &&
        !Object.values(roots).some((dir) => file.startsWith(dir))
    ) {
        response.writeHead(403);
        response.end();
        return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        response.writeHead(404);
        response.end();
        return;
    }
    response.writeHead(200, {
        'content-type': types[path.extname(file)] || 'application/octet-stream',
        'cache-control': 'no-store',
    });
    fs.createReadStream(file).pipe(response);
});

// a busy port (another lab, a preview) moves to the next one
let attempts = 0;
server.on('error', (error) => {
    if (error.code === 'EADDRINUSE' && attempts++ < 10) {
        console.log(`port ${bound} is busy, trying ${bound + 1}`);
        bound += 1;
        server.listen(bound, '0.0.0.0');
        return;
    }
    throw error;
});
let bound = port;
server.listen(bound, '0.0.0.0', () => {
    const lan = Object.values(os.networkInterfaces())
        .flat()
        .find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
    console.log(
        `feel lab: http://localhost:${bound}/${
            lan ? `  (same Wi-Fi: http://${lan}:${bound}/)` : ''
        }`,
    );
    console.log(`old: ${config.builds.old}   new: dist/   results: ${outDir}`);
    if (tunnel) {
        const cf = spawn(
            'cloudflared',
            ['tunnel', '--url', `http://localhost:${bound}`],
            { stdio: ['ignore', 'pipe', 'pipe'] },
        );
        const seen = new Set();
        const scan = (chunk) => {
            const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(
                String(chunk),
            );
            if (m && !seen.has(m[0])) {
                seen.add(m[0]);
                console.log(`public: ${m[0]}/  (open this on the phones)`);
            }
        };
        cf.stdout.on('data', scan);
        cf.stderr.on('data', scan);
        cf.on('error', (error) =>
            console.error(
                `cloudflared: ${error.message} (brew install cloudflared)`,
            ),
        );
        process.on('exit', () => cf.kill());
    }
});
process.on('SIGINT', () => {
    console.log(
        `\n${saved} gesture${saved === 1 ? '' : 's'} saved in ${outDir}`,
    );
    process.exit(0);
});
