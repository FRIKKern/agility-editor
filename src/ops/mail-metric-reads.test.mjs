import assert from 'node:assert/strict';
import test from 'node:test';
import * as metric from './mail-metric.js';

/** Send runtime input through the boundary even when it fails the declared types. */
const { calloutFits, FIGURE, METRIC_CELL } = /** @type {any} */ (metric);

// A metric's note as the callout pattern matches it: its words, then the title in them.
const metricNote = () => [`<p${FIGURE}><strong>48%`, '48%'];
const plainNote = () => ['<p><strong>Harbour notes', 'Harbour notes'];

test('calloutFits still reads a matched note as before', () => {
  assert.equal(calloutFits(metricNote(), METRIC_CELL), true, 'a figure in a metric cell');
  assert.equal(calloutFits(plainNote(), ''), true, 'a plain title in a plain cell');
  assert.equal(calloutFits(metricNote(), ''), false, 'a figure in a plain cell');
  assert.equal(calloutFits(plainNote(), METRIC_CELL), false, 'a plain title in a metric cell');
  assert.equal(calloutFits(['<p>', undefined], METRIC_CELL), true, 'no title');
  assert.equal(calloutFits(['<p><strong>&nbsp;', '&nbsp;'], ''), false, 'a title with no visible words');
  const exec = new RegExp(`(?:${metric.TITLE}([^<]*)</strong>)?`).exec(`<p${FIGURE}><strong>48%</strong>`);
  assert.equal(calloutFits(exec, METRIC_CELL), true, 'a real match');
});
