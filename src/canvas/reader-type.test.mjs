// Compare the emitted CSS with literal SF Display 28 advances and the portable hmtx/GPOS replay.
// Mixed windows have different neighbours at each end. No browser paint, hinting or fallback font selection.
import { doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { labels } from '../../test-support/type-law.mjs';
import { replay } from '../../test-support/type-metrics.mjs';
import { ordinary } from '../../test-support/type-matrix.mjs';
import { length } from '../../test-support/type-proof.mjs';
import { units } from '../../test-support/type-units.mjs';
import { DISPLAY_COUNT, displayAdvance, displayGroup, displayZero } from './reader-display.js';
import { columnFloor } from './reader-floor.js';
import { groupOf, kerned } from './reader-kern.js';
import { measuredStyle } from './reader-type.js';

const files = replay(units, labels);
const display = files.filter(face => face.name === 'SF' && face.optical === 28);
const regular = display.find(face => face.style === 'regular').font;
const scale = 2048 / regular.em;

for (const [name, text, expected] of /** @type {const} */ ([
  ['rro', 'rro'.repeat(27), 62073],
  ['fc and fe', 'fc'.repeat(12) + 'fe'.repeat(28) + 'f', 63186],
  ['store with spaces', 'store '.repeat(14).slice(1, 82), 63106],
])) {
  test('mixed ' + name + ' excludes the 81st grapheme in SF Display 28 regular', () => {
    equal(text.length, 81);
    equal(regular.zero * scale, 1242);
    const advance = [...text].reduce((sum, c, i) =>
      sum + regular.width(c) + (i ? regular.kern(text[i - 1], c) : 0), 0);
    equal(advance * scale, expected);
    equal(measuredStyle(text.slice(0, 80)), '');
    for (const run of [text, 'W'.repeat(90) + text + 'W'.repeat(90)]) {
      const css = measuredStyle(run);
      doesNotMatch(css, /spacing/);
      const cap = length(css, regular, false) * scale;
      ok(cap > 0 && cap < expected, `${cap} must be below ${expected}`);
    }
  });
}

// Check each contribution, not just the sum for an alternating pair. If a precedes b, a's estimate
// must fit both its standalone width and its width with the adjustment for ab. This also covers a
// window ending on a even when the next glyph is in another line. Check both CSS width paths.
test('each printable pair is conservative in the fallback and calibrated columns', () => {
  equal(files.length, 50);
  equal(DISPLAY_COUNT, 4);
  const chars = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
  let checked = 0;
  for (const { name, optical, style, font } of files) {
    const eye = style === 'eyebrow';
    const face = ['regular', 'semibold', 'bold', 'italic'].indexOf(eye ? 'semibold' : style);
    const sf = name === 'SF' && optical === 28;
    const cap = length(measuredStyle(ordinary, '', eye ? 'eyebrow' : 'plain', style), font, eye);
    if (sf) equal(displayZero(face) * font.em, font.zero * 2048);
    for (const [glyph, a] of chars.entries()) {
      for (const b of chars) {
        const group = groupOf(b);
        const actual = font.width(a) + Math.min(0, font.kern(a, b));
        const estimate = sf ? displayAdvance(face, displayGroup(a, b, group), glyph) * font.em / 2048
          : kerned(face, group, glyph) * font.zero / 1000;
        const pair = `${name} ${optical} ${style} ${a + b}`;
        ok(estimate > 0 && estimate <= actual, pair);
        if (!eye || (a + b).toUpperCase() === a + b) {
          const floor = columnFloor(a, group, eye);
          ok(floor * cap <= 10000 * (actual + (eye ? 0.08 * font.em : 0)), 'calibrated ' + pair);
        }
        checked++;
      }
    }
  }
  equal(checked, 451250);
});

test('scan past a zero-width window to a later spacing glyph that requires a fallback', () => {
  const joined = '👩‍💻'.repeat(82);
  doesNotMatch(measuredStyle(joined), /font-family:/);
  match(measuredStyle(joined + '˝'), /^font-family: Noto Sans, Helvetica, sans-serif;/);
});
