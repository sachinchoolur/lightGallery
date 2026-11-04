/**
 * The motion lab: a dev-app overlay for judging motion frame by frame.
 * Enabled by `?motion=lab` in the page URL; otherwise `startMotionLab`
 * returns without touching anything. Never part of a package build.
 *
 * What it does:
 * - a time scale (1, 0.25, 0.1) applied to every spring runner through
 *   the headless hook, and to every CSS transition and animation on the
 *   page through the Web Animations playback rate, so JS springs and CSS
 *   curves slow down together;
 * - a HUD with the current slide's position in slide units (read from
 *   the slide's transform), its velocity in px/ms (from frame to frame),
 *   and the number of spring tracks in flight (from the frame observer).
 */
import {
    setMotionHandOff,
    setMotionTimeScale,
    setSpringObserver,
    type SpringFrameReport,
} from '@lightgallery/headless';

const SCALES = [1, 0.25, 0.1] as const;
const CSS_POLL_MS = 100;

export interface MotionLab {
    setScale(scale: number): void;
    stop(): void;
}

export function startMotionLab(): MotionLab | null {
    if (typeof window === 'undefined') {
        return null;
    }
    const params = new URLSearchParams(window.location.search);
    if (params.getAll('motion').indexOf('lab') === -1) {
        return null;
    }

    // `&handoff=0` steps every release frame by frame instead of handing
    // it to the compositor, for reading a release one frame at a time.
    if (params.get('handoff') === '0') {
        setMotionHandOff(false);
    }

    let scale = 1;
    let activeTracks = 0;
    let lastReportAt = 0;
    let lastX: number | null = null;
    let lastT = 0;
    let velocity = 0;
    let raf = 0;
    let cssTimer = 0;
    const seenAnimations = new WeakSet<Animation>();

    const hud = document.createElement('div');
    hud.id = 'lg-motion-lab';
    hud.setAttribute('aria-hidden', 'true');
    hud.style.cssText = [
        'position:fixed',
        'left:12px',
        'bottom:12px',
        'z-index:2147483647',
        'font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace',
        'color:#e8e8e8',
        'background:rgba(20,20,20,0.85)',
        'border:1px solid rgba(255,255,255,0.15)',
        'border-radius:8px',
        'padding:8px 10px',
        'min-width:200px',
        'pointer-events:auto',
        'user-select:none',
    ].join(';');
    const readout = document.createElement('pre');
    readout.style.cssText = 'margin:0 0 6px;white-space:pre';
    const buttons = document.createElement('div');
    buttons.style.cssText = 'display:flex;gap:6px';
    const buttonEls = SCALES.map((value) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = `×${value}`;
        button.style.cssText =
            'font:inherit;padding:2px 8px;border-radius:4px;border:1px solid #666;background:#222;color:#eee;cursor:pointer';
        button.addEventListener('click', () => setScale(value));
        buttons.appendChild(button);
        return button;
    });
    hud.appendChild(readout);
    hud.appendChild(buttons);
    document.body.appendChild(hud);

    const paintButtons = () => {
        buttonEls.forEach((button, i) => {
            const on = SCALES[i] === scale;
            button.style.background = on ? '#ff4500' : '#222';
            button.style.borderColor = on ? '#ff4500' : '#666';
        });
    };

    const applyCssScale = () => {
        if (typeof document.getAnimations !== 'function') {
            return;
        }
        document.getAnimations().forEach((animation) => {
            if (animation.playbackRate !== scale) {
                animation.playbackRate = scale;
            }
            seenAnimations.add(animation);
        });
    };

    const setScale = (value: number) => {
        scale = value;
        setMotionTimeScale(scale);
        applyCssScale();
        paintButtons();
    };

    setSpringObserver((report: SpringFrameReport) => {
        activeTracks = report.settled ? 0 : report.positions.length;
        lastReportAt = performance.now();
    });

    const currentSlide = (): HTMLElement | null =>
        document.querySelector<HTMLElement>('.lg-item.lg-current');

    const readPosition = (): { x: number; width: number } | null => {
        const slide = currentSlide();
        if (!slide) {
            return null;
        }
        const width = slide.offsetWidth || 1;
        const transform = getComputedStyle(slide).transform;
        let x = 0;
        if (transform && transform !== 'none') {
            const parts = transform.match(/matrix(?:3d)?\(([^)]+)\)/);
            if (parts) {
                const values = parts[1]!.split(',').map(Number);
                x = values.length === 16 ? values[12]! : values[4]!;
            }
        }
        return { x, width };
    };

    const tick = () => {
        const now = performance.now();
        const read = readPosition();
        let line1 = 'position  (no slide)';
        if (read) {
            if (lastX !== null && now > lastT) {
                // Real-time velocity in px/ms, so a slowed spring reads slow.
                velocity = (read.x - lastX) / (now - lastT);
            }
            lastX = read.x;
            lastT = now;
            const slideUnits = -read.x / read.width;
            line1 = `position  ${slideUnits.toFixed(
                3,
            )} slides  (${read.x.toFixed(1)} px)`;
        } else {
            lastX = null;
        }
        // A runner that stopped reporting is no longer in flight.
        if (now - lastReportAt > 100) {
            activeTracks = 0;
        }
        const dragging = !!document.querySelector('.lg-outer.lg-dragging');
        readout.textContent = [
            `motion lab  ×${scale}`,
            line1,
            `velocity  ${velocity.toFixed(3)} px/ms`,
            `springs   ${activeTracks} track${activeTracks === 1 ? '' : 's'}${
                dragging ? '  (dragging)' : ''
            }`,
        ].join('\n');
        raf = requestAnimationFrame(tick);
    };

    const requested = Number(params.get('scale'));
    setScale(
        SCALES.indexOf(requested as (typeof SCALES)[number]) !== -1
            ? requested
            : 1,
    );
    raf = requestAnimationFrame(tick);
    cssTimer = window.setInterval(applyCssScale, CSS_POLL_MS);

    return {
        setScale,
        stop() {
            cancelAnimationFrame(raf);
            clearInterval(cssTimer);
            setSpringObserver(undefined);
            setMotionTimeScale(1);
            hud.remove();
        },
    };
}
