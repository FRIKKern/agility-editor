// Lower bounds for regular article text in ten-thousandths of the preferred column.
// Keep SF separate so its optical advances do not shrink every other font's column.
import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { bodyFloor } from '../src/canvas/reader-body.js';
import { groupOf } from '../src/canvas/reader-kern.js';
import { measuredStyle } from '../src/canvas/reader-type.js';
import { labels } from '../test-support/type-law.mjs';
import { ordinary } from '../test-support/type-matrix.mjs';
import { replay } from '../test-support/type-metrics.mjs';
import { resolve } from '../test-support/type-proof.mjs';
import { units } from '../test-support/type-units.mjs';

const chars = Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32));
const regular = replay(units, labels).filter(face => face.style === 'regular');
const style = measuredStyle(ordinary);
for (const optical of [false, true]) {
  const faces = regular.filter(face => Boolean(face.optical) === optical).map(({ font }) => ({
    font, column: resolve(style, font.zero / font.em, false) * font.zero,
  }));
  const rows = [[0], [1, 2], [3]].map(groups => {
    const next = chars.filter(c => groups.includes(groupOf(c)));
    return chars.map(c => Math.floor(Math.min(...faces.map(({ font, column }) => {
      const advance = font.width(c) + Math.min(0, ...next.map(b => font.kern(c, b)));
      return 1e4 * advance / column;
    }))));
  });
  test('regular body floor follows all printable pairs, optical sizes ' + optical, () => {
    for (const [index, c] of chars.entries()) {
      for (const group of [0, 1, 2, 3]) {
        equal(bodyFloor(index, group, optical), rows[group === 3 ? 2 : group ? 1 : 0][index], c + group);
      }
    }
    equal(bodyFloor(-1, 3, optical), 0);
  });
}
