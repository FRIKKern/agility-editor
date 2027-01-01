// A tall Proof can entirely leave the window when its answer scrolls in. Measure the visible part after Enter,
// including the result's lower outline and the start of the answer. The real check shares the editor's Chrome.
import { equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { EDITOR, keyboard } from '../test-support/dev-editor-tab.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { SHOW_RESULT } from '../test-support/show-result.mjs';
import { prove } from './dev.mjs';
import { CHECK, PAINT, PUBLISH, is } from './lib/keyboard-journey.mjs';
import { startPage } from './lib/start-page.mjs';

const CAPTURES = process.env.AGILITY_EVIDENCE_DIR;
const HERE = `[data-slot=agility-publish-here] ${PUBLISH}`;
const READ = `(() => {
  const status = document.getElementById('proof-status'), next = document.getElementById('proof-next');
  const r = status.getBoundingClientRect(), n = next.getBoundingClientRect(), style = getComputedStyle(status);
  // Below the row at the top, and what the page says there.
  const row = Math.max(...[...document.querySelectorAll('.top, [data-hang]')]
    .map(n => n.getBoundingClientRect().bottom));
  const top = Math.max(0, row, r.top), band = Math.max(0, Math.min(r.bottom, innerHeight) - top);
  const hits = [0.2, 0.5, 0.8].filter(part => {
    const y = band ? top + part * band : r.top + part * r.height;
    return status.contains(document.elementFromPoint(r.left + r.width / 2, y));
  }).length;
  const edge = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
  const ring = status.matches(':focus-visible') && style.outlineStyle === 'solid' && style.outlineWidth === '2px'
    && r.bottom > 0 && r.bottom + edge <= innerHeight && r.left >= edge && r.right + edge <= innerWidth;
  const first = n.top + Math.min(12, n.height / 2);
  const answer = n.top >= 0 && n.bottom > n.top && first < innerHeight
    && next.contains(document.elementFromPoint(n.left + n.width / 2, first));
  return { focus: document.activeElement.id, status: [r.top, r.bottom], next: [n.top, n.bottom],
    band, hits, ring, answer };
})()`;

// One test for each theme: together they took most of the 90 seconds on a slow machine.
const IN_VIEW = 'Publish request keeps the focused result and the start of its answer in view';
for (const theme of ['light', 'dark']) test(`${IN_VIEW}, ${theme}`, { timeout: 90000 }, async (t) => {
  const { blocks, layout: { frames } } = startPage();
  const page = blocks.map(block => ({
    ...block, wide: frames.wide.places[block.id].area, compact: frames.compact.places[block.id].area,
  }));
  const tab = await lookTab(t, page, CAPTURES, { prove });
  const { evaluate, send } = tab, { press } = keyboard(tab);
  const check = async (state) => {
    await tab.open('/', `${EDITOR}?.readOnly === false`, theme);
    await evaluate('document.fonts.ready.then(() => true)');
    await evaluate(`${query(CHECK)}.focus()`);
    await press('Enter');
    await until(() => evaluate(`${query('#proof-state')}.textContent`), text => state.test(text));
    await evaluate(PAINT);
    ok(await evaluate(SHOW_RESULT), 'Show result goes to it');
    await evaluate(PAINT);
    ok(await evaluate(is('#proof-status:focus-visible')), 'the result has the focus, with its ring');
    equal((await evaluate(READ)).hits, 3, 'the result is uncovered');
    ok(await evaluate(`${query('#proof-next')}.hidden`), 'Check page alone has no confirmation');
  };
  const results = [];
  for (const [width, height] of [[320, 568], [390, 844], [1440, 900]]) {
    await tab.view(width, theme, height);
    for (const text of [32, 16]) {
      await send('Page.setFontSizes', { fontSizes: { standard: text, fixed: text * 13 / 16 } });
      await check(/^Clean on Web/);
      await press('Tab');
      ok(await evaluate(is(HERE)), 'one Tab reaches Publish request');
      await press('Enter');
      await until(() => evaluate(`${query('#proof-next')}.textContent`), words => /ready to publish/.test(words));
      await evaluate(PAINT);
      const at = `${width}×${height} ${theme} ${text / 16 * 100}%`;
      const result = await evaluate(READ);
      t.diagnostic(`${at} ${JSON.stringify(result)}`);
      results.push({ at, result });
      if (CAPTURES) {
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(CAPTURES, `publish-${width}-${text}-${theme}.png`), Buffer.from(data, 'base64'));
      }
    }
  }
  await tab.view(320, theme, 568);
  await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  await tab.seed(page.map(block => block.type === 'heading' ? { ...block, level: 3 } : block));
  await check(/^Blocked$/);
  equal(await evaluate(`${query(PUBLISH)}.getAttribute('aria-disabled')`), 'true');
  await tab.seed([]);
  await check(/^Nothing to check/);
  equal(await evaluate(`${query('[data-slot=agility-publish] small')}.textContent`),
    'No blocks yet. Use Start again below.');
  equal(await evaluate(`${query(PUBLISH)}.getAttribute('aria-disabled')`), 'true');
  equal(results.length, 6);
  for (const { at, result } of results) {
    equal(result.focus, 'proof-status', at);
    ok(result.band >= 48, `${at} shows a band of the focused result`);
    equal(result.hits, 3, `${at} the visible band is uncovered`);
    ok(result.ring, `${at} includes the lower focus outline`);
    ok(result.answer, `${at} shows the start of the answer`);
  }
});
