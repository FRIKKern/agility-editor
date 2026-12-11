// Every block outline an author sees keeps at least 3:1 (WCAG 1.4.11) against the ground it sits on, in every BarkUI
// skin, light and dark. Read from the sources: the block border and the selected edge in layout.css, the focus ring in
// BarkUI's base.css, each token resolved through the pinned tokens.css as light-dark() resolves it in that scheme.
// A block has no hover style, so a hovered block shows its resting border. Block and canvas both fill --ui-background.
import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const TOKENS = read('../node_modules/@barkpark/barkui/tokens.css');
const BASE = read('../node_modules/@barkpark/barkui/css/base.css');
const LAYOUT = read('../src/chrome/layout.css');

/** The declarations of every tokens.css rule whose selector list names `selector`, in source order. */
const declarations = (selector) => [...TOKENS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter(([, sel]) => sel.split(',').map((s) => s.trim()).includes(selector))
  .flatMap(([, , body]) => [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));

/** Splits `a, b` at its top-level comma. */
function pair(args) {
  let depth = 0;
  for (let i = 0; i < args.length; i++) {
    depth += args[i] === '(' ? 1 : args[i] === ')' ? -1 : 0;
    if (args[i] === ',' && depth === 0) return [args.slice(0, i).trim(), args.slice(i + 1).trim()];
  }
  throw new Error(`no pair in ${args}`);
}

/** A token's sRGB channels (0–1) in `skin` and `scheme`. */
function colour(name, skin, scheme) {
  const vars = new Map([...declarations(':root'), ...declarations(`[data-skin="${skin}"]`),
    ...declarations('[data-skin]')]);
  let value = `var(${name})`;
  for (let guard = 0; guard < 20; guard++) {
    const v = value.match(/^var\((--[\w-]+)\)$/);
    const ld = value.match(/^light-dark\((.*)\)$/);
    if (v) value = vars.get(v[1]) ?? '';
    else if (ld) value = pair(ld[1])[scheme === 'light' ? 0 : 1];
    else break;
  }
  const hsl = value.match(/^hsl\(([\d.]+) ([\d.]+)% ([\d.]+)%\)$/);
  ok(hsl, `${skin} ${scheme} ${name}: an opaque hsl(), not ${value}`);
  const [h, s, l] = [Number(hsl[1]), Number(hsl[2]) / 100, Number(hsl[3]) / 100];
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** The token `pattern`'s first capture names in `css`, after the rule that starts with `head`. */
function token(css, head, pattern) {
  const at = css.indexOf(head);
  ok(at >= 0, `no rule ${head}`);
  const found = css.slice(at, css.indexOf('}', at)).match(pattern);
  ok(found, `${head}: no ${pattern}`);
  return found[1];
}

const OUTLINES = {
  'resting and hovered border': token(LAYOUT, 'bp-agility :is([data-slot$=canvas], [data-slot=agility-block]) {',
    /border: 1px solid var\((--[\w-]+)\)/),
  'selected edge': token(LAYOUT, '[data-slot=agility-block][aria-selected=true] {', /border-color: var\((--[\w-]+)\)/),
  'keyboard focus ring': token(BASE, '[data-slot]:focus-visible,', /0 0 0 4px var\((--[\w-]+)\)/),
};
const SKINS = [...new Set([...TOKENS.matchAll(/\[data-skin="([\w-]+)"\]/g)].map((m) => m[1]))];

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
