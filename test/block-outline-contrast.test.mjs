// Every block outline an author sees keeps at least 3:1 (WCAG 1.4.11) against the ground it sits on, in every BarkUI
// skin, light and dark. Read from the sources: the block border and the selected edge in layout.css, the focus ring in
// BarkUI's base.css, each token resolved through the pinned tokens.css as light-dark() resolves it in that scheme.
// A resting block reserves a transparent edge. Block and canvas both fill --ui-background.
import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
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
  'hovered edge': token(LAYOUT, '&:hover {', /border-color: var\((--[\w-]+)\)/),
  'selected edge': token(LAYOUT, '[data-slot=agility-block][aria-selected=true] {', /border-color: var\((--[\w-]+)\)/),
  'keyboard focus ring': token(BASE, '[data-slot]:focus-visible,', /0 0 0 4px var\((--[\w-]+)\)/),
};

test('resting canvas and blocks reserve a transparent edge', () => {
  equal(token(LAYOUT, 'bp-agility :is([data-slot$=canvas], [data-slot=agility-block]) {',
    /border: 1px solid (\w+);/), 'transparent');
});

test('every skin is read, neutral first', () => {
  equal(SKINS[0], 'neutral');
  ok(SKINS.length >= 2, `skins: ${SKINS}`);
});

for (const scheme of ['light', 'dark']) {
  test(`block outlines keep 3:1 against the ground in ${scheme}`, () => {
    const low = [];
    for (const skin of SKINS) {
      const ground = colour('--ui-background', skin, scheme);
      for (const [what, name] of Object.entries(OUTLINES)) {
        const r = ratio(colour(name, skin, scheme), ground);
        if (r < 3) low.push(`${skin} ${what} (${name}): ${r.toFixed(2)}:1`);
      }
    }
    equal(low.join('\n'), '', `under 3:1 in ${scheme}`);
  });
}
