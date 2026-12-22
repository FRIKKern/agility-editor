// Scout 20, owner's call 2. At 320 px and 200 % text Document field showed "Summary" as "Summ / ary": the word had
// less room than its own width. Now a field's name breaks only where it can't fit a line on its own: "Summary" shows
// whole at 320 and 390 px with 200 % text, and a name longer than the line still wraps inside the field, nothing
// sideways. With focus on the field, its ring shows. Light and dark.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { EDITOR, devLooks } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @type {[number, string, 'light' | 'dark', number][]} */
const LOOKS = [[320, 'compact', 'light', 32], [320, 'compact', 'dark', 32], [390, 'compact', 'light', 32],
  [390, 'compact', 'dark', 32]];
const LONG = 'Customerreferencenumberforinvoices';
const FIELDS = [{ name: 'summary', title: 'Summary', type: 'string' }, { name: 'ref', title: LONG, type: 'string' }];
const TRIGGER = '#field-binding [data-slot=select-trigger]';
// The chosen name: its words, its lines, and whether it stays inside the field and the window.
const NAME = `(() => {
  const trigger = document.querySelector('${TRIGGER}'), value = trigger.querySelector('ui-select-value');
  const box = value.getBoundingClientRect(), field = trigger.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(value);
  const lines = new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size;
  return { text: value.textContent, lines, inside: box.right <= field.right + 0.5 && field.right <= innerWidth,
    clipped: trigger.scrollWidth > trigger.clientWidth };
})()`;

test('a field name breaks only where it cannot fit a line', { skip: !findChrome(), timeout: 240000 }, async (t) => {
  const tab = await devLooks(t);
  const { evaluate, open, wait, still, shot, sideways, send, server, key } = tab;
  const blocks = createM1Page().blocks.map((b) => (b.id === 'p1' ? { ...b, binding: { field: 'summary' } } : b));
  const body = JSON.stringify({ section: { ...createM1Page(), blocks }, fields: FIELDS });
  for (const at of LOOKS) {
    const [width, frame, scheme] = at;
    await t.test(`${width}-200-${scheme}`, async () => {
      await open(at);
      assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
      await evaluate('window.before = true');
      await send('Page.reload');
      await wait(`!window.before && document.readyState === 'complete' && ${EDITOR}?.readOnly === false
        && ${EDITOR}.frame === '${frame}' && !!customElements.get('ui-select')`);
      await evaluate(`document.fonts.ready.then(() => (${EDITOR}.select(['p1']), true))`);
      await wait(`document.querySelector('${TRIGGER} ui-select-value')?.textContent === 'Summary'`);
      await evaluate(`document.querySelector('${TRIGGER}').scrollIntoView({ block: 'center' })`);
      await still();
      const summary = await evaluate(NAME);
      t.diagnostic(`Summary: ${JSON.stringify(summary)}`);
      assert.deepEqual(summary, { text: 'Summary', lines: 1, inside: true, clipped: false }, 'Summary shows whole');
      await shot('field-summary');
      // The long name, picked from the list: it wraps inside the field.
      await evaluate(`(() => { const select = document.querySelector('#field-binding ui-select');
        select.value = 'ref'; select.dispatchEvent(new Event('valuechange')); return true; })()`);
      await wait(`document.querySelector('${TRIGGER} ui-select-value')?.textContent === '${LONG}'`);
      await still();
      const long = await evaluate(NAME);
      t.diagnostic(`long: ${JSON.stringify(long)}`);
      assert.ok(long.lines > 1 && long.inside && !long.clipped, `the long name wraps inside: ${JSON.stringify(long)}`);
      assert.equal(await sideways(), true, 'no sideways page');
      await shot('field-long');
      // By keys: Tab from the line that names the field, past the box for its words.
      await evaluate(`(document.querySelector('[data-slot=agility-current-binding]').focus(), true)`);
      await key('Tab');
      assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), 'Words in Summary');
      await key('Tab');
      await still();
      const ring = await evaluate(`(() => { const el = document.querySelector('${TRIGGER}'), style =
        getComputedStyle(el); return el.matches(':focus-visible')
        && (style.outlineStyle !== 'none' || style.boxShadow !== 'none'); })()`);
      assert.equal(ring, true, 'focus on Document field shows its ring');
      await shot('field-focus');
    });
  }
});
