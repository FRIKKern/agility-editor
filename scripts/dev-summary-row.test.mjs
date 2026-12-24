// The check's result keeps its row through Check page, in headless Chrome against the dev server at 390, 768, 1000,
// 1024 and 1280, light and dark: on a page with a problem on Web it grows from "Not checked yet" to its counts, and
// neither the canvas nor More beside it moves. The surface switch's status line is read out only. With CI_FONT=1 on a
// Mac it runs with CI's wider text (CONTRIBUTING.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const WIDTHS = [390, 768, 1000, 1024, 1280];
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const SUMMARY = q('[data-slot=agility-surface-parity]');
const STATUS = q('[data-slot=agility-surface-status]');
const DRAWN = q('.top [data-slot=agility-found]');
const ROW = `(() => {
  const status = ${STATUS}.getBoundingClientRect(), summary = ${SUMMARY}.getBoundingClientRect();
  return { canvas: ${q('[data-slot=agility-canvas]')}.getBoundingClientRect().top,
    summary: ${SUMMARY}.innerText.replace(/\\s+/g, ' ').trim(),
    drawn: ${DRAWN}.innerText, cut: ${DRAWN}.scrollWidth > ${DRAWN}.clientWidth,
    more: ${q('#more button')}.getBoundingClientRect().left,
    unseen: status.width <= 1, high: ${DRAWN}.getBoundingClientRect().height };
})()`;

test('Check page never moves the canvas: the summary keeps its row as its counts arrive',
  { skip: !findChrome(), timeout: 300000 }, async (t) => {
    const port = await freePort();
    assert.ok(port > 18000 && port !== 8792 && port !== 8793, `port ${port}`);
    const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    const draftUrl = new URL('/api/draft', server.url);
    const start = await fetch(draftUrl).then((response) => response.json());
    // A link to a missing link target: a problem on Web, and in Email a difference from Web.
    const section = structuredClone(start.section);
    section.blocks.find((/** @type {any} */ block) => block.type === 'action').href = '#nowhere';
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send, click } = tab;
    const until = async (/** @type {string} */ condition, /** @type {string} */ what) => {
      for (let i = 0; i < 600; i++) {
        if (await evaluate(condition).catch(() => false)) return;
        await pause(50);
      }
      assert.fail(`Timed out: ${what}`);
    };
    const settle = () => evaluate(`document.fonts.ready.then(() => new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done))))`);

    for (const width of WIDTHS) {
      for (const scheme of ['light', 'dark']) {
        const at = `${width} ${scheme}`;
        const put = await fetch(draftUrl, { method: 'PUT', body: JSON.stringify({ section, fields: [] }) });
        assert.equal(put.status, 200, await put.text());
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
        assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
        await until(`document.readyState === 'complete' && ${q('bp-agility')}?.readOnly === false
          && !${q('#check')}.hasAttribute('disabled') && !${SUMMARY}?.hasAttribute('aria-busy')`, `${at} ready`);
        await settle();
        const before = await evaluate(ROW);
        assert.equal(before.summary, 'Not checked yet', at);
        if (width >= 1000) {
          assert.deepEqual([before.drawn, before.cut], ['Not checked yet', false], `${at}: whole, on one line`);
        }
        assert.equal(await evaluate(`${STATUS}.textContent`), 'Showing the Web page.', at);

        await click('#check [data-slot=button]');
        await until(`!['Not checked yet', 'Checking'].includes(${q('#proof-state')}.textContent)`,
          `${at} the check ends`);
        await until(`!${SUMMARY}.hasAttribute('aria-busy') && ${SUMMARY}.innerText.includes('Terminal')`,
          `${at} the counts`);
        await evaluate('scrollTo(0, 0)');
        await settle();
        const after = await evaluate(ROW);
        assert.match(after.summary,
          /^1 problem on Web · Email: 1 difference from Web · Terminal: \d+$/, at);
        assert.equal(after.canvas, before.canvas, `${at}: the counts move nothing ${JSON.stringify([before, after])}`);
        assert.equal(after.more, before.more, `${at}: More stays under the pointer`);
        assert.ok(before.unseen && after.unseen, `${at}: the status line is only read out`);
        if (width >= 1000) assert.doesNotMatch(after.drawn, /·\s*(\n|$)/, `${at}: no dot is left at a line's end`);
        assert.ok(after.high <= 36, `${at}: the counts stay in the buttons' row, ${after.high} px`);
      }
    }
  });
