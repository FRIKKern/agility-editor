// Resolve the emitted CSS in an unconstrained box. Check each metric interval and the actual max-inline-size.
// Only the reader's grammar is supported. Hosted browser CI owns layout, CSS execution and real fallback.
import { equal, ok } from 'node:assert/strict';
import { measuredStyle } from '../src/canvas/reader-type.js';
import { ordinary } from './type-matrix.mjs';
import { pairs, repetitions } from './type-samples.mjs';
import { reference } from './type-wrap.mjs';

const term = / \+ (-?[\d.]+)ch \* max\(0, sign\(([\d.]+)em - abs\(1ch - ([\d.]+)em\)\)\)/g;

export function resolve(css, ratio, eyebrow) {
  ok(!/(?:letter|word)-spacing:/.test(css), 'unexpected spacing');
  equal(css.split('max-inline-size:').length, 2, 'expected a single cap');
  css = css.slice(css.indexOf('--agility-column:'));
  const base = /^--agility-column: calc\((\d+)ch/.exec(css);
  ok(base && css.split('--agility-column:').length === 2, 'missing or duplicate column');
  const terms = [...css.matchAll(term)];
  equal(css.split(';')[0], base[0] + terms.map(m => m[0]).join('') + ')', 'unrecognized column arithmetic');
  const choices = terms.filter(([, , tolerance, zero]) => Math.abs(+zero - ratio) < +tolerance);
  equal(choices.length, 1, 'ambiguous or missing zero advance for ' + ratio);
  const tail = css.slice(css.indexOf(';') + 2);
  const cap = eyebrow ? /^max-inline-size: calc\(var\(--agility-column, [\d.]+ch\) \+ 5em\);/
    : /^max-inline-size: var\(--agility-column, [\d.]+ch\);/;
  ok(cap.test(tail), 'missing or clamped column');
  return +base[1] + Number(choices[0][1]);
}

// Interpret only the length declarations emitted for a sample. Zero advances are never silently skipped.
export function length(css, font, eyebrow) {
  const { zero, em } = font;
  if (css.includes('--agility-column:')) return resolve(css, zero / em, eyebrow) * zero + (eyebrow ? 5 * em : 0);
  const size = /max-inline-size: ([^;]+);/.exec(css)?.[1];
  if (css.includes('inline-size: min(100%, 1.5ch);')) return 1.5 * zero;
  if (size === 'min(4ch, 5em)') return Math.min(4 * zero, 5 * em);
  if (size === '5em') return 5 * em;
  const match = (eyebrow ? /^calc\(([\d.]+)ch \+ 5em\)$/ : /^([\d.]+)ch$/).exec(size);
  ok(match, css);
  return +match[1] * zero + (eyebrow ? 5 * em : 0);
}

// Every printable ASCII pair except the one that collapses to a blank. Consider both phases, either
// kerning direction and odd/even lengths separately. A space at a break disappears from the painted line.
const cache = new Map();
function pairMaximum(font, style) {
  const eyebrow = style === 'eyebrow';
  if (!cache.has(eyebrow)) {
    const role = eyebrow ? 'eyebrow' : 'plain';
    const rows = pairs.filter(pair => pair !== '  ' && /^[ -~]{2}$/.test(pair)).map(pair => {
      const run = pair.repeat(repetitions);
      return [pair, measuredStyle(run, '', role, style), measuredStyle(run.slice(0, 81), '', role, style)];
    });
    equal(rows.length, 9024);
    cache.set(eyebrow, rows);
  }
  const alphabet = Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32));
  const widths = new Map(alphabet.map(c => [c, font.width(c) + (eyebrow ? 0.08 * font.em : 0)]));
  let max = 0, worst = '';
  for (const [pair, saved, short] of cache.get(eyebrow)) {
    const css = !eyebrow && saved.includes('--agility-column:')
      ? measuredStyle(pair.repeat(repetitions), '', 'plain', style) : saved;
    const [a, b] = eyebrow ? pair.toUpperCase() : pair;
    const ab = font.kern(a, b), ba = font.kern(b, a);
    const first = widths.get(a), second = widths.get(b), step = first + second + ab + ba;
    ok(step > 0);
    const cap = length(css, font, eyebrow);
    // A longer run can hide a looser 81-grapheme cap because the last follower changes.
    // Each ordered pair supplies its own starting phase. A leading space would collapse.
    if (a !== ' ') {
      const exact = !eyebrow && short.includes('--agility-column:')
        ? measuredStyle(pair.repeat(40) + pair[0], '', 'plain', style) : short;
      ok(length(exact, font, eyebrow) < 40 * step + first, style + ' ' + pair + ' fits 81');
    }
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
  const cap = resolve(css, font.zero / font.em, eyebrow);
  const actual = reference(font, ordinary, eyebrow)(cap);
  return { name, style, optical, cap, actual, pairs: pairMaximum(font, style) };
}
