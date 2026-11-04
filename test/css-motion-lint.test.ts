/**
 * The motion budget for the stylesheets: nothing animates a layout
 * property. A transition or a keyframe on left, top, width, height,
 * margin or padding (or `all`, which covers them) runs layout on every
 * frame; the gallery moves on transform and opacity only. Compiled
 * CSS is scanned, so mixins and includes cannot hide one.
 */
import '@testing-library/jest-dom';

// ts-jest compiles with the DOM-only root tsconfig (`types: []`) —
// declare the node bits instead of adding @types/node to the program.
declare const require: (id: string) => {
    readdirSync(p: string): string[];
    join(...parts: string[]): string;
    compile(p: string, options: { loadPaths: string[] }): { css: string };
};
declare const __dirname: string;
// eslint-disable-next-line @typescript-eslint/no-var-requires
const fs = require('fs');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const path = require('path');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const sass = require('sass');

const SCSS_DIR = path.join(__dirname, '..', 'src', 'scss');

const LAYOUT_PROPERTIES = new Set([
    'all',
    'left',
    'top',
    'right',
    'bottom',
    'inset',
    'width',
    'height',
    'min-width',
    'min-height',
    'max-width',
    'max-height',
    'margin',
    'padding',
]);

function isLayoutProperty(property: string): boolean {
    const name = property.trim().toLowerCase();
    return (
        LAYOUT_PROPERTIES.has(name) ||
        name.startsWith('margin-') ||
        name.startsWith('padding-')
    );
}

export interface MotionFinding {
    /** `keyframes` for a keyframe block, `transition` for a rule. */
    kind: 'keyframes' | 'transition';
    /** The keyframe name or the rule's selector. */
    where: string;
    property: string;
}

/** Split on commas that sit outside parentheses (cubic-bezier, var()). */
function splitTopLevel(value: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let current = '';
    for (const ch of value) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) {
            parts.push(current);
            current = '';
        } else {
            current += ch;
        }
    }
    parts.push(current);
    return parts.map((p) => p.trim()).filter(Boolean);
}

function declarations(block: string): Array<[string, string]> {
    return block
        .split(';')
        .map((d) => d.trim())
        .filter((d) => d.includes(':'))
        .map((d) => {
            const i = d.indexOf(':');
            return [d.slice(0, i).trim(), d.slice(i + 1).trim()];
        });
}

/** Scan compiled CSS for transitions and keyframes on layout properties. */
export function findLayoutMotion(css: string): MotionFinding[] {
    const findings: MotionFinding[] = [];
    let text = css.replace(/\/\*[\s\S]*?\*\//g, '');

    // Keyframe blocks first: cut each one out after scanning it.
    const keyframesRe = /@(?:-webkit-)?keyframes\s+([\w-]+)\s*\{/g;
    let match: RegExpExecArray | null;
    while ((match = keyframesRe.exec(text))) {
        const name = match[1]!;
        let depth = 1;
        let i = keyframesRe.lastIndex;
        while (i < text.length && depth > 0) {
            if (text[i] === '{') depth++;
            if (text[i] === '}') depth--;
            i++;
        }
        const body = text.slice(keyframesRe.lastIndex, i - 1);
        for (const frame of body.match(/\{[^{}]*\}/g) ?? []) {
            for (const [property] of declarations(frame.slice(1, -1))) {
                if (isLayoutProperty(property)) {
                    findings.push({ kind: 'keyframes', where: name, property });
                }
            }
        }
        text = text.slice(0, match.index) + text.slice(i);
        keyframesRe.lastIndex = match.index;
    }

    // Every innermost rule block: the selector is whatever precedes it.
    const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
    while ((match = ruleRe.exec(text))) {
        const selector = match[1]!
            .trim()
            .split(/\s*[{}]\s*/)
            .pop()!
            .trim();
        for (const [property, value] of declarations(match[2]!)) {
            const name = property.toLowerCase();
            if (name !== 'transition' && name !== 'transition-property') {
                continue;
            }
            for (const item of splitTopLevel(value)) {
                const transitioned = item.split(/\s+/)[0]!;
                if (isLayoutProperty(transitioned)) {
                    findings.push({
                        kind: 'transition',
                        where: selector,
                        property: transitioned,
                    });
                }
            }
        }
    }
    return findings;
}

const entries: string[] = fs
    .readdirSync(SCSS_DIR)
    .filter((file: string) => file.endsWith('.scss') && !file.startsWith('_'));

describe('stylesheets animate transform and opacity only', () => {
    it('scans every stylesheet entry', () => {
        expect(entries.length).toBeGreaterThan(10);
    });

    it.each(entries)(
        '%s has no transition or keyframe on a layout property',
        (file) => {
            const { css } = sass.compile(path.join(SCSS_DIR, file), {
                loadPaths: [SCSS_DIR],
            });
            expect(findLayoutMotion(css)).toEqual([]);
        },
    );

    it('would have failed on the old slide-end bump and on a transitioned size', () => {
        const old = `
            @keyframes lg-right-end { 0% { left: 0; } 50% { left: -30px; } 100% { left: 0; } }
            .lg-outer.lg-right-end .lg-object { animation: lg-right-end 0.3s; position: relative; }
            .lg-thumb { transition: width 0.3s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.2s; }
            .lg-item { transition-property: transform, opacity; }
            .lg-bar { transition: all 0.2s; }
        `;
        expect(findLayoutMotion(old)).toEqual([
            { kind: 'keyframes', where: 'lg-right-end', property: 'left' },
            { kind: 'keyframes', where: 'lg-right-end', property: 'left' },
            { kind: 'keyframes', where: 'lg-right-end', property: 'left' },
            { kind: 'transition', where: '.lg-thumb', property: 'width' },
            { kind: 'transition', where: '.lg-bar', property: 'all' },
        ]);
    });

    it('accepts transform, opacity and timing functions with commas', () => {
        const fine = `
            .a { transition: transform 1s cubic-bezier(0.175, 0.885, 0.32, 1.275) 0s, opacity 0.25s; }
            @keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }
            @media (max-width: 600px) { .b { transition: opacity 0.1s; width: 10px; } }
        `;
        expect(findLayoutMotion(fine)).toEqual([]);
    });
});
