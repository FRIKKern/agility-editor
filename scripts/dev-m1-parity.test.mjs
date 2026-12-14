// M1, criterion 5: the live page equals the canvas within 1px at 5 widths. In headless Chrome against the dev server
// (startDevServer(0)), with parity as docs/SEAMS.md defines it: Check page (POST /api/proof) measures the real /live
// and the canvas the editor at / draws (its own src/canvas/grid.js), both with the published stylesheet, at the
// judge's five widths, and the judge compares every block's box. The M1 page (createM1Page) must pass with all four
// blocks measured on both surfaces at every width: a missing block, a missing width or an empty measurement fails.
// No Chrome is a failure, not a skip.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { FRAMES } from '../judge/browser/measure.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { prove, startDevServer } from './dev.mjs';
import { freePort, startTestChrome } from './lib/chrome.mjs';

const BLOCKS = ['h1', 'p1', 'img', 'a1'];
const WIDTHS = [320, 480, 768, 1280, 1440];

test('the real /live equals the editor canvas within 1px at 5 widths on the M1 page', {
  timeout: 240000,
}, async (t) => {
  deepEqual(FRAMES.map(({ w }) => w), WIDTHS, 'the judge measures the five widths');
  const port = await freePort();
  const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
  t.after(() => server.close());
  ok(await startTestChrome(t, port), 'Chrome started');
  const origin = new URL(server.url).origin;
  const api = async (path, init = {}) => (await fetch(`${origin}${path}`, init)).json();

  const draft = await api('/api/draft', { method: 'PUT', body: JSON.stringify({ section: createM1Page() }) });
  deepEqual(draft.section, createM1Page());
  const live = await fetch(`${origin}/live`);
  equal(live.headers.get('etag'), `"${draft.rev}"`);
  const html = await live.text();
  for (const id of BLOCKS) ok(html.includes(`data-block="${id}"`), `/live draws ${id}`);

  const { bundle, findings } = await api('/api/proof', { method: 'POST' });
  equal(bundle.rev, draft.rev);
  deepEqual(findings.filter(({ law }) => law === 'incomplete'), [], 'both surfaces measured in full');
  deepEqual(bundle.laws.filter(({ status }) => status !== 'pass'), []);
  deepEqual(bundle.reading_order, BLOCKS);

  // One diff per width, each comparing every block's box on both surfaces (the judge needs a complete pair).
  const drift = bundle.diffs.map(({ width, changed_px }) => [width, changed_px]);
  t.diagnostic(`changed_px by width: ${JSON.stringify(drift)}`);
  deepEqual(bundle.diffs.map(({ width }) => width).sort((a, b) => a - b), WIDTHS);
  let compared = 0;
  for (const { name, w } of FRAMES) {
    const boxes = bundle.boxes[name]?.[w] ?? [];
    deepEqual(boxes.map(({ block }) => block), BLOCKS, `${w}px: every block measured on /live`);
    compared += boxes.length;
  }
  ok(compared >= BLOCKS.length * WIDTHS.length, `${compared} boxes compared`);
  for (const [width, px] of drift) ok(Number.isFinite(px) && px <= 1, `${width}px: ${px}px apart`);
  equal(bundle.status, 'pass');
});
