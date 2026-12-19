// Prediction for /live: the fixed scale fails growth, then the neutral reader skin takes h1 from 32 to
// 40px and h2 from 24 to 30px. A frozen h1 still fails even when every individual row has enough contrast in size.
import { deepEqual, match, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { CHECKS } from './check.mjs';
import sample from './corpus/TYPE-1/scale.json' with { type: 'json' };
import plant from './plants/TYPE-1.json' with { type: 'json' };

const grade = CHECKS['fluid-type'];
test('TYPE-1 catches its plant for growth alone', () => {
  deepEqual(grade(sample), []);
  deepEqual(grade(plant), ['h1 grew less than 10%']);
});

test('TYPE-1 rejects missing widths, levels, probes, lines and large-text evidence', () => {
  for (const rows of [[], sample.rows.slice(1), sample.rows.toReversed()]) throws(() => grade({ rows }));
  const large = { root: 32, scroll: 320, boxes: [] };
  for (const change of [{ sizes: [] }, { probes: [] }, { longest: 0 }, { large }]) {
    const data = structuredClone(sample);
    Object.assign(data.rows[0], change);
    throws(() => grade(data));
  }
});

test('TYPE-1 catches each broken guarantee', () => {
  const catches = (edit, reason) => {
    const data = structuredClone(sample);
    edit(data.rows[2]);
    match(grade(data).join(), reason);
  };
  catches((r) => r.probes[4]++, /ignores its skin token/);
  catches((r) => r.sizes[0]--, /below 16px/);
  catches((r) => r.sizes[1]--, /below 1.1x/);
  catches((r) => r.sizes[3] = 24, /h2 shrank/);
  catches((r) => r.longest = 81, /line over 80/);
  catches((r) => r.large.boxes[0][5]++, /clipped/);
  catches((r) => r.large.boxes[1][2] = 80, /overlaps/);
  catches((r) => r.large.scroll++, /sideways/);
});
