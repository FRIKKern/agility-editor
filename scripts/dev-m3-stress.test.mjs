// STRESS-1 at 320 window pixels. Prediction: all five cases hold on both /live pages.
// The law's recorded corpus and its 12px clipping plant run alongside fresh Chrome measurements.
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PAGE } from '../feel/checks/page.mjs';
import { journeyTab } from '../test-support/journey-tab.mjs';
import { stressReadings } from '../test-support/reader-stress.mjs';
import { findChrome } from './lib/chrome.mjs';

const holds = PAGE['stress-holds'];
const read = (path) => JSON.parse(readFileSync(new URL('../feel/' + path, import.meta.url), 'utf8'));

test('STRESS-1 holds on every recording and rejects missing evidence and the clipped heading', () => {
  const law = read('laws.json').find(({ id }) => id === 'STRESS-1');
  equal(law.check, 'stress-holds');
  equal(law.threshold, 0);
  const dir = 'corpus/STRESS-1/';
  const files = readdirSync(new URL('../feel/' + dir, import.meta.url)).filter((f) => f.endsWith('.json'));
  ok(files.length, 'no STRESS-1 recordings');
  for (const file of files) deepEqual(holds(read(dir + file)), [], file);
  throws(() => holds({ cases: [] }), /no cases/);
  deepEqual(holds(read('plants/STRESS-1.json')), ['case heading-3x: h1 is clipped']);
});

test('STRESS-1 on /live at 320px with pinned and derived compact rows', { timeout: 240000 }, async (t) => {
  ok(findChrome(), 'STRESS-1 requires Chrome');
  const readings = await stressReadings(t, await journeyTab(t), 16);
  for (const { id, cases } of readings) deepEqual(holds({ cases }), [], id);
});
