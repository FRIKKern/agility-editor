// Every block outline an author sees keeps at least 3:1 (WCAG 1.4.11) against the ground it sits on, in every BarkUI
// skin, light and dark. Read from the sources: the block border and the selected edge in layout.css, the focus ring in
// BarkUI's base.css, each token resolved through the pinned tokens.css as light-dark() resolves it in that scheme.
// A resting block reserves a transparent edge. The article paper supplies the ground on both surfaces.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LIVE_CSS } from '../scripts/lib/dev-live-page.mjs';
import { SITE_CSS } from '../src/canvas/page-css.js';
import { CANVAS_WORDS, CARD, ARTICLE_WORDS, METRIC, PAPER } from '../src/canvas/prose.js';
import { NEUTRAL_TYPE } from '../src/canvas/reader-type.js';
import { EDITOR_RULES, insetRules, readerRules } from '../test-support/line-rules.mjs';
import { colour, ratio, SKINS } from './bark-colour.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const BASE = read('../node_modules/@barkpark/barkui/css/base.css');
const LAYOUT = read('../src/chrome/layout.css');

/** The token `pattern`'s first capture names in `css`, after the rule that starts with `head`. */
function token(css, head, pattern) {
  const at = css.indexOf(head);
  ok(at >= 0, `no rule ${head}`);
  const found = css.slice(at, css.indexOf('}', at)).match(pattern);
  ok(found, `${head}: no ${pattern}`);
  return found[1];
}

const OUTLINES = {
  'selected edge': token(LAYOUT, '[data-slot=agility-block][aria-selected=true] {', /border-color: var\((--[\w-]+)\)/),
  'keyboard focus ring': token(BASE, '[data-slot]:focus-visible,', /0 0 0 4px var\((--[\w-]+)\)/),
};

test('resting canvas and blocks reserve a transparent edge', () => {
  equal(token(LAYOUT, 'bp-agility :is([data-slot$=canvas], [data-slot=agility-block]) {',
    /border: 1px solid (\w+);/), 'transparent');
});

// The line comes with the mouse on the block's handle, not on its words: it shows what the handle holds. It is a
// hint, and not the only sign of anything: the pointer is there. It is fainter on purpose, so that it isn't taken for a
// choice, and needn't reach 3:1. What is chosen, and the keyboard's ring, must.
test('the edge a handle gives its block is fainter than any that says something, and seen', () => {
  // The ring's own colour, let through to 15 %.
  equal(token(LAYOUT, '[data-grip]:hover)) {', /border-color: var\((--[\w-]+)\)/), '--ui-ring');
  const rings = read('../node_modules/@barkpark/barkui/tokens.css').match(/--bark-base-ring:.*/g);
  equal(rings.length, SKINS.length);
  for (const ring of rings) equal(ring.match(/ \/ 0\.15\)/g)?.length, 2, ring);
  for (const scheme of ['light', 'dark']) for (const skin of SKINS) {
    const ground = colour('--ui-background', skin, scheme), line = colour('--ui-ring-border', skin, scheme);
    const faint = ratio(ground.map((c, i) => c * 0.85 + line[i] * 0.15), ground);
    ok(faint > 1.1 && faint < 2, `${skin} ${scheme} ${faint}`);
  }
});

test('every skin is read, neutral first', () => {
  equal(SKINS[0], 'neutral');
  ok(SKINS.length >= 2, `skins: ${SKINS}`);
});

test('the article uses the same paper, serif, body scale, text inset and captions on both surfaces', () => {
  ok(CANVAS_WORDS.includes(ARTICLE_WORDS) && CANVAS_WORDS.includes(PAPER));
  ok(ARTICLE_WORDS.includes('font-family: Iowan Old Style, Charter, Georgia,'));
  equal(ARTICLE_WORDS.match(/font-size: [^;]+;/g)?.join(''),
    `font-size: var(--agility-type-body, ${NEUTRAL_TYPE.body});`);
  ok(ARTICLE_WORDS.includes('--cap: 0.85em/1.45 Iowan Old Style, Charter, Georgia,'));
  for (const css of [LIVE_CSS, SITE_CSS]) {
    ok(css.includes(ARTICLE_WORDS) && css.includes(PAPER));
    ok(css.includes('padding-block-start: clamp(2rem, 5vw, 5rem)'));
  }
  // The whole selector list, so one more kind of block in any of these rules fails.
  deepEqual(insetRules(LAYOUT), EDITOR_RULES);
  deepEqual(insetRules(LIVE_CSS), readerRules('main[data-live]'));
  deepEqual(insetRules(SITE_CSS), readerRules('[data-agility-page]'));
  for (const css of [LAYOUT, LIVE_CSS, SITE_CSS]) {
    ok(/figcaption \{[^}]*font:\s*var\(--cap\); color:\s*var\(--ink\)/.test(css));
  }
});

for (const scheme of ['light', 'dark']) {
  const paper = skin => scheme === 'light' ? colour('--ui-background', 'ember', 'light')
    .map(c => Math.round(c * 255) / 255) : colour('--ui-background', skin, 'dark');
  test(`callouts and metrics stay distinct from the article paper in ${scheme}`, () => {
    for (const style of [CARD, METRIC]) {
      const name = /background: var\((--[\w-]+),/.exec(style)?.[1];
      ok(name);
      const tint = colour(name, 'neutral', scheme);
      ok(ratio(tint, paper('neutral')) >= 1.08);
      ok(ratio(tint, colour('--ui-foreground', 'neutral', scheme)) >= 7);
    }
  });
  test(`the article ink and caption keep 7:1 in ${scheme}`, () => {
    ok(PAPER.includes('var(--agility-paper-light, var(--ui-background))'));
    ok(PAPER.endsWith(', var(--ui-background)))'));
    const ink = /--ink: var\((--[\w-]+)/.exec(ARTICLE_WORDS)[1];
    for (const skin of SKINS) {
      for (const name of ['--ui-foreground', ink]) {
        ok(ratio(colour(name, skin, scheme), paper(skin)) >= 7, skin + ' ' + name);
      }
    }
  });
  test(`block outlines keep 3:1 against the ground in ${scheme}`, () => {
    const low = [];
    for (const skin of SKINS) {
      const ground = paper(skin);
      for (const [what, name] of Object.entries(OUTLINES)) {
        const r = ratio(colour(name, skin, scheme), ground);
        if (r < 3) low.push(`${skin} ${what} (${name}): ${r.toFixed(2)}:1`);
      }
    }
    equal(low.join('\n'), '', `under 3:1 in ${scheme}`);
  });
}

const BUTTON = 'a[data-slot=agility-action]';
const surfaces = [
  ['canvas', LAYOUT, 'bp-agility'],
  ['live', LIVE_CSS, 'main[data-live]'],
  ['site', SITE_CSS, '[data-agility-page]'],
];

for (const [name, css, scope] of surfaces) {
  test(name + ' keeps the skin primary pair on pages without article mode', () => {
    const ordinary = scope + ' ' + BUTTON + ' {';
    equal(token(css, ordinary, /background:\s*var\((--[\w-]+)\)/), '--ui-primary');
    equal(token(css, ordinary, /color:\s*var\((--[\w-]+)\)/), '--ui-primary-foreground');
  });
  test(name + ' article buttons keep 7:1 in every skin and scheme', () => {
    const article = scope + ' [data-article] ' + BUTTON;
    const face = token(css, article, /background:\s*var\((--[\w-]+)\)/);
    const words = token(css, article, /color:\s*var\((--[\w-]+)\)/);
    for (const scheme of ['light', 'dark']) {
      for (const skin of SKINS) {
        const contrast = ratio(colour(face, skin, scheme), colour(words, skin, scheme));
        ok(contrast >= 7, skin + ' ' + scheme + ' ' + contrast.toFixed(2));
      }
    }
  });
}

test('an embed with only page tokens inherits ink on paper until a button palette is available', () => {
  const page = new Map([['--ui-background', 'white'], ['--ui-foreground', 'ink']]);
  const rule = 'bp-agility [data-article] ' + BUTTON;
  const colourOf = (pattern, fallback) => page.get(token(LAYOUT, rule, pattern)) ?? fallback;
  const words = colourOf(/color:\s*var\((--[\w-]+)\)/, 'ink');
  const fill = colourOf(/background:\s*var\((--[\w-]+)\)/, 'transparent');
  equal(words, 'ink');
  equal(fill, 'transparent');
});
