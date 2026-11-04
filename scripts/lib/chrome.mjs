/**
 * Headless Chrome over the DevTools protocol, shared by the consumer
 * check and the motion check: find a binary, launch it with a scratch
 * profile, open a tab with `send` / `evaluate` / `waitFor` / `key`.
 * Needs Chrome or Chromium; set CHROME_PATH when it is not in a usual
 * place.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function freePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.unref();
        server.on('error', reject);
        server.listen(0, () => {
            const { port } = server.address();
            server.close(() => resolve(port));
        });
    });
}

export function findChrome() {
    const candidates = [
        process.env.CHROME_PATH,
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        'google-chrome',
        'google-chrome-stable',
        'chromium',
        'chromium-browser',
    ].filter(Boolean);
    for (const candidate of candidates) {
        if (candidate.includes('/')) {
            if (fs.existsSync(candidate)) return candidate;
            continue;
        }
        const found = spawnSync('which', [candidate], { encoding: 'utf8' });
        if (found.status === 0 && found.stdout.trim())
            return found.stdout.trim();
    }
    return null;
}

export async function launchChrome(binary, profileDir) {
    const port = await freePort();
    const chrome = spawn(
        binary,
        [
            '--headless=new',
            `--remote-debugging-port=${port}`,
            `--user-data-dir=${profileDir}`,
            '--window-size=1280,900',
            '--no-first-run',
            '--no-default-browser-check',
            'about:blank',
        ],
        { stdio: 'ignore' },
    );
    for (let i = 0; i < 80; i++) {
        try {
            await fetch(`http://localhost:${port}/json/version`);
            return { port, close: () => chrome.kill() };
        } catch {
            await sleep(250);
        }
    }
    chrome.kill();
    throw new Error('Chrome did not start.');
}

export async function openTab(chromePort) {
    const target = await (
        await fetch(`http://localhost:${chromePort}/json/new?about:blank`, {
            method: 'PUT',
        })
    ).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
    });
    let seq = 0;
    const pending = new Map();
    const listeners = new Set();
    ws.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.id && pending.has(message.id)) {
            pending.get(message.id)(message);
            pending.delete(message.id);
            return;
        }
        for (const listener of listeners) listener(message);
    };
    const send = (method, params = {}) =>
        new Promise((resolve) => {
            const id = ++seq;
            pending.set(id, resolve);
            ws.send(JSON.stringify({ id, method, params }));
        });
    const evaluate = async (expression) => {
        const response = await send('Runtime.evaluate', {
            expression,
            returnByValue: true,
            awaitPromise: true,
        });
        const details = response.result?.exceptionDetails;
        if (details) {
            throw new Error(details.exception?.description || details.text);
        }
        return response.result?.result?.value;
    };
    const waitFor = async (expression, timeout = 10000) => {
        const end = Date.now() + timeout;
        while (Date.now() < end) {
            if (await evaluate(expression).catch(() => false)) return true;
            await sleep(100);
        }
        return false;
    };
    const key = async (name, code, text) => {
        const base = {
            key: name,
            code: name,
            windowsVirtualKeyCode: code,
            nativeVirtualKeyCode: code,
        };
        await send('Input.dispatchKeyEvent', {
            type: 'keyDown',
            ...base,
            ...(text ? { text } : {}),
        });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    };
    const close = () => {
        ws.close();
        return fetch(
            `http://localhost:${chromePort}/json/close/${target.id}`,
        ).catch(() => {});
    };
    return { send, evaluate, waitFor, key, close, listeners };
}
