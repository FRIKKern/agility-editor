// STRESS-1 at 320 window pixels. Prediction: all five cases hold on both /live pages.
// The law's recorded corpus and its 12px clipping plant run alongside fresh Chrome measurements.
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { PAGE } from '../feel/checks/page.mjs';
import { journeyTab } from '../test-support/journey-tab.mjs';
import { stressReadings } from '../test-support/reader-stress.mjs';
import { findChrome } from './lib/chrome.mjs';

const holds = PAGE['stress-holds'];

test('STRESS-1 on /live at 320px with pinned and derived compact rows', { timeout: 240000 }, async (t) => {
  ok(findChrome(), 'STRESS-1 requires Chrome');
  const readings = await stressReadings(t, await journeyTab(t), 16);
  for (const { id, cases } of readings) deepEqual(holds({ cases }), [], id);
});
