// Compare each stored passage and sweep case with the same run on 951a7fc1.
// The content cap is independent of padding. Check the cell's padding formula too.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { measureWidth } from '../src/canvas/reader-type.js';
import { limits } from '../test-support/type-limits-951a7fc1.mjs';
import { pairs, repetitions, unicodeTexts } from '../test-support/type-samples.mjs';
import { ordinary } from '../test-support/type-matrix.mjs';

// Zero advances in em for regular, semibold, bold and italic at 16 and 32px.
// Equal ratios share a probe. The coefficient comparison below also covers intermediate sizes.
const faces = {
  'System UI': [.62988, .66634, .68457, .60645, .63932, .65576, .62744],
  Verdana: [.63574, .71094],
  Arial: [.55615],
  Helvetica: [.55615],
  'DejaVu Sans': [.63623, .6958],
  'Liberation Sans': [.55615],
  'Liberation Serif': [.5],
  'Noto Sans': [.572, .551],
  'Noto Serif': [.559],
};

const padding = ' + 2 * var(--live-cell-padding) + 2px)';
function content(css, role) {
  if (!css || role !== 'cell') return css;
  ok(css.startsWith('calc(') && css.endsWith(padding), css);
  return css.slice(5, -padding.length);
}

function compare(css, old, eyebrow, where) {
  if (old === -1) return equal(css, '', where);
  if (css === 'min(4ch, 5em)') return ok(old === 0 || old >= 4, where);
  if (css === '5em') return ok(old === 0 || eyebrow, where);
  const match = (eyebrow ? /^calc\(([\d.]+)ch \+ 5em\)$/ : /^([\d.]+)ch$/).exec(css);
  ok(match, where + ' unexpected cap ' + css);
  const ch = Number(match[1]);
  ok(ch > 0 && ch <= old, where + ' ' + ch + 'ch vs ' + old + 'ch');
}

test('no face or style widens the passage or sweep beyond 951a7fc1', (t) => {
  const texts = [ordinary, ...pairs.map(pair => pair.repeat(repetitions)), ...unicodeTexts];
  equal(texts.length, 15645);
  equal(limits.length, 2 * texts.length);
  for (const role of /** @type {const} */ (['plain', 'inline', 'padded', 'cell', 'eyebrow'])) {
    const eyebrow = role === 'eyebrow';
    let tighter = 0;
    for (const [i, text] of texts.entries()) {
      const old = limits[i + (eyebrow ? texts.length : 0)] / 2 - 1;
      const cap = content(measureWidth(text, role), role);
      const where = role + ' ' + i + ' ' + JSON.stringify(text.slice(0, 6));
      compare(cap, old, eyebrow, where);
      if (!cap) continue; // The all-collapsible-space pair has no painted line in either revision.
      const ch = parseFloat(cap.replace('calc(', ''));
      const tracking = eyebrow ? 5 : 0;
      let reduced = false;
      for (const [name, zeros] of Object.entries(faces)) {
        for (const zero of zeros) {
          const before = old ? old * zero + tracking : 5;
          const after = cap === '5em' ? 5 : cap.startsWith('min(') ? Math.min(4 * zero, 5) : ch * zero + tracking;
          if (!(after <= before)) throw new Error([where, name, zero, after, before].join(' '));
          reduced ||= after < before;
        }
      }
      if (reduced) tighter++;
    }
    t.diagnostic(role + ': ' + tighter + ' tighter, ' + (texts.length - tighter) + ' unchanged');
  }
});
