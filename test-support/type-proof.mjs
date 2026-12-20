// Read the emitted declarations independently of the calibration table. Resolve their limited CSS grammar
// in font units, assuming a wide container. The minimum includes the actual max-inline-size, never just the
// preferred width. This is not a browser parser or a layout test. CI checks the resulting painted boxes.
import { equal, ok } from 'node:assert/strict';
import { measuredStyle, measureWidth } from '../src/canvas/reader-type.js';
import { ordinary } from './type-matrix.mjs';
import { pairs, repetitions } from './type-samples.mjs';
import { reference } from './type-wrap.mjs';

const rule = /style\(abs\(1ch - ([\d.]+)em\) < ([\d.]+)em\): min\(100%, ([\d.]+)ch( \+ 5em)?\)/g;

export function resolve(css, ratio, eyebrow) {
  const choices = [...css.matchAll(rule)].filter(([, zero, tolerance]) => Math.abs(+zero - ratio) < +tolerance);
  equal(choices.length, 1, 'ambiguous or missing zero advance for ' + ratio);
  equal(Boolean(choices[0][4]), eyebrow);
  const cap = (eyebrow ? /max-inline-size: calc\(([\d.]+)ch \+ 5em\);/ : /max-inline-size: ([\d.]+)ch;/).exec(css);
  ok(cap, 'missing window limit');
  const preferred = Number(choices[0][3]), ceiling = Number(cap[1]);
  return { preferred, ceiling, effective: Math.min(preferred, ceiling) };
}

// Every ordered printable ASCII pair except the one that collapses to a blank. Do not assume that AB
// and BA have the same kerning. A substring can start on either letter. A space at a break can disappear,
// so count only substrings with visible ends. Non-ASCII and fallback-font sweeps belong to hosted CI.
function samples() {
  const rows = [];
  for (const pair of pairs) {
    if (pair === '  ' || !/^[ -~]{2}$/.test(pair)) continue;
    const run = pair.repeat(repetitions);
    const plain = /^([\d.]+)ch$/.exec(measureWidth(run));
    const eye = /^calc\(([\d.]+)ch \+ 5em\)$/.exec(measureWidth(run, 'eyebrow'));
    ok(plain && eye, pair);
    rows.push({ pair, plain: +plain[1], upper: +eye[1] });
  }
  equal(rows.length, 9024);
  return rows;
}

let runs;

function pairMaximum(font, eyebrow) {
  const alphabet = Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32));
  const widths = new Map(alphabet.map(c => [c, font.width(c) + (eyebrow ? 0.08 * font.em : 0)]));
  let max = 0, worst = '';
  for (const { pair, plain, upper } of runs ??= samples()) {
    const [a, b] = eyebrow ? pair.toUpperCase() : pair;
    const ab = font.kern(a, b), ba = font.kern(b, a);
    const first = widths.get(a), second = widths.get(b), step = first + second + ab + ba;
    ok(step > 0);
    // Only space-containing runs can use a preferred measure. Using just the window cap is conservative.
    const cap = (eyebrow ? upper : plain) * font.zero + (eyebrow ? 5 * font.em : 0);
    const edge = Math.min(a === ' ' ? Infinity : first, b === ' ' ? Infinity : second);
    const odd = 1 + 2 * Math.floor((cap - edge) / step);
    const even = a === ' ' || b === ' ' ? 0 : 2 * Math.floor((cap + Math.max(ab, ba)) / step);
    const count = Math.max(odd, even);
    if (count > max) { max = count; worst = pair; }
  }
  return { max, worst };
}

export function probe({ name, style, font, optical }) {
  const eyebrow = style === 'eyebrow';
  const css = measuredStyle(ordinary, '', eyebrow ? 'eyebrow' : 'plain', style);
  const { preferred, ceiling, effective } = resolve(css, font.zero / font.em, eyebrow);
  const measure = reference(font, ordinary, eyebrow);
  const pairs = pairMaximum(font, eyebrow);
  return { name, style, optical, preferred, ceiling, effective, target: measure(preferred), actual: measure(effective),
    pairs };
}
