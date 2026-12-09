import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../src/canvas/grid.js';
import { surfaceParity } from '../src/chrome/surface-parity-checks.js';
import { createM1Page } from '../src/model/m1-page.js';
import { renderTuiFrame, validateTuiFrame } from '../src/ops/tui-render.js';
import { startDevServer } from './dev.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const ACTION = '[data-slot="agility-action"]';

test('the canvas, live page and Terminal agree on usable action destinations', async (t) => {
  const server = await startDevServer(0);
  t.after(() => server.close());
  const { window } = new JSDOM('<main></main>');
  t.after(() => window.close());
  const canvas = window.document.querySelector('main');
  const section = createM1Page();
  const block = section.blocks.find(({ type }) => type === 'action');
  /** @type {Array<[unknown, string]>} */
  const cases = [
    ['#s1', '#s1'],
    ['/guide', '/guide'],
    ['/a%20b', '/a%20b'],
    ['https://example.test/guide?a=1&b=2', 'https://example.test/guide?a=1&b=2'],
    [' /guide ', ''],
    ['https:///x', ''],
    ['/a\x9btrail', ''],
    ['/a b', ''],
    ['//example.test/guide', ''],
    ['javascript:alert(1)', ''],
    ['#', ''],
    [undefined, ''],
  ];
  const parser = new window.DOMParser();
  for (const [href, destination] of cases) {
    block.href = href;
    const input = JSON.stringify(href) ?? 'undefined';
    const saved = await fetch(new URL('/api/draft', server.url), {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ section }),
    });
    equal(saved.status, 200, input);
    await saved.json();

    const live = await fetch(new URL('/live', server.url));
    ok(live.ok, input);
    const document = parser.parseFromString(await live.text(), 'text/html');
    renderCanvas(canvas, section, 'wide', { selected: [], lifted: null });
    for (const [name, root] of [['Canvas', canvas], ['Live page', document]]) {
      equal(root.querySelector(ACTION).getAttribute('href'), destination || '#', `${name}: ${input}`);
    }

    const { id } = block;
    const frame = renderTuiFrame([{ id, block }]);
    equal(/^[│┃] {3}→ /mu.test(frame), Boolean(destination), `Terminal: ${input}`);
    deepEqual(validateTuiFrame(frame, 80, { blocks: [{ id, destination }] }), [], `Terminal: ${input}`);
    deepEqual(surfaceParity({ id: section.id, type: 'section', blocks: [block] }).tui,
      { state: 'matches', differences: [] }, `Parity: ${input}`);
  }
});
