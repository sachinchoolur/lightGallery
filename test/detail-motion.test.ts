/**
 * The small motions of the controls, which every stack ships in the
 * stylesheet: a pressed icon dips, a disabled arrow dims, the share
 * menu scales from its button, the facade's swap is one crossfade.
 * Compiled from the SCSS and read as text; the lint next door checks
 * that nothing animates layout.
 */
import '@testing-library/jest-dom';

// ts-jest compiles with the DOM-only root tsconfig (`types: []`) —
// declare the node bits instead of adding @types/node to the program.
declare const require: (id: string) => {
    join(...parts: string[]): string;
    compile(p: string, options: { loadPaths: string[] }): { css: string };
};
declare const __dirname: string;
// eslint-disable-next-line @typescript-eslint/no-var-requires
const path = require('path');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const sass = require('sass');

const SCSS_DIR = path.join(__dirname, '..', 'src', 'scss');

function compile(file: string): string {
    const { css } = sass.compile(path.join(SCSS_DIR, file), {
        loadPaths: [SCSS_DIR],
    });
    return css.replace(/\s+/g, ' ');
}

/** The declarations of the first rule whose selector list contains `selector`. */
function rule(css: string, selector: string): string {
    const start = css.indexOf(selector);
    expect(start).toBeGreaterThanOrEqual(0);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    return css.slice(open + 1, close);
}

describe('control details', () => {
    const core = compile('lightgallery.scss');

    it('dips a pressed icon to 0.92 on the snap spring, not under reduced motion', () => {
        const dip = rule(
            core,
            '.lg-outer:not(.lg-motion-reduced) .lg-icon:active:not(.disabled) svg',
        );
        expect(dip).toContain('scale(0.92)');
        const ease = rule(core, '.lg-icon svg,');
        expect(ease).toMatch(/transition: transform var\(--lg-chrome-duration/);
    });

    it('dims a disabled arrow to 0.35 instead of hiding it', () => {
        expect(rule(core, '.lg-show-in .lg-prev.disabled')).toContain(
            'opacity: 0.35',
        );
        expect(core).not.toMatch(/\.disabled \{[^}]*opacity: 0 !important/);
    });

    it('drops the entrance delay once the gallery is visible', () => {
        expect(
            rule(core, '.lg-show-in .lg-outer.lg-visible .lg-prev'),
        ).toContain('transition-delay: 0ms');
    });

    it('scales the share menu from its button corner on the snap spring', () => {
        const share = compile('lg-share.scss');
        const menu = rule(share, '.lg-outer .lg-dropdown {');
        expect(menu).toContain('transform-origin: 100% 0');
        expect(menu).toContain('transform: scale(0.96)');
        expect(menu).toMatch(/transition: transform var\(--lg-chrome-duration/);
        expect(menu).not.toContain('translate3d');
        expect(rule(share, '.lg-dropdown-active .lg-dropdown')).toContain(
            'transform: scale(1)',
        );
        expect(
            rule(share, '.lg-motion-reduced .lg-outer .lg-dropdown'),
        ).toContain('transform: none');
    });

    it('crossfades the poster into the player and grows the play button', () => {
        const video = compile('lg-video.scss');
        expect(rule(video, '.lg-outer .lg-has-video .lg-video-poster')).toMatch(
            /transition: opacity var\(--lg-chrome-duration/,
        );
        expect(rule(video, '.lg-outer .lg-has-video .lg-video-object')).toMatch(
            /transition: opacity var\(--lg-chrome-duration/,
        );
        expect(
            rule(video, '} .lg-video-loaded .lg-video-play-button {'),
        ).toContain('scale(1.15)');
        expect(
            rule(
                video,
                '.lg-motion-reduced .lg-video-loaded .lg-video-play-button',
            ),
        ).toContain('transform: translate(-50%, -50%)');
    });

    it('keeps a mirrored custom arrow mirrored while pressed, and the menu origin on the left, under rtl', () => {
        const rtl = compile('lg-rtl.scss');
        expect(rule(rtl, '.lg-prev.lg-icon-custom:active svg')).toContain(
            'scaleX(-1) scale(0.92)',
        );
        expect(rule(rtl, '.lg-outer .lg-dropdown')).toContain(
            'transform-origin: 0 0',
        );
    });
});
