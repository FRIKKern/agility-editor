// In Chrome on a phone: a finger's tap outside an open text saves the words written in it, on another block and on
// the page's own head. The page says nothing of it.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const text = 'The water comes from the harbour and is warmed by the old engine before it reaches the pool.';
const blocks = ['b0', 'b1', 'b2'].map((id, i) => ({ id, type: 'paragraph', text,
  wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const editor = query('bp-agility');

for (const [where, selector] of [['another block', '[data-slot=agility-canvas] [data-block-id=b0]'],
  ['the head of the page', 'header h1']]) {
  test(`a tap on ${where} saves the open words`, { timeout: 60000, skip: !findChrome() }, async t => {
    const tab = await lookTab(t, blocks), { view, open, evaluate, send, key } = tab;
    await view(390, 'light', 844);
    await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await open('/', `${editor}?.readOnly === false && !!${editor}.section`, 'light');
    equal(await evaluate("matchMedia('(hover: none)').matches"), true);
    await evaluate(`${editor}.focusBlock('b1')`);
    await key('Enter');
    await until(() => evaluate("document.activeElement?.localName === 'textarea'"), Boolean);
    await send('Input.insertText', { text: ' New words.' });
    await evaluate('scrollTo(0, 0)');
    const at = await evaluate(`(() => { const node = ${query(selector)}, r = node.getBoundingClientRect();
      const x = r.left + 20, y = r.top + Math.min(r.height / 2, 20);
      return node.contains(document.elementFromPoint(x, y)) ? { x, y } : null; })()`);
    ok(at, 'the finger can reach it');
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await until(() => evaluate(`fetch('/api/draft', { cache: 'no-store' }).then(r => r.json())
      .then(d => d.section.blocks[1].text)`), saved => saved === text + ' New words.');
    equal(await evaluate("!!document.querySelector('[data-slot=agility-text]')"), false, 'the text is closed');
  });
}
