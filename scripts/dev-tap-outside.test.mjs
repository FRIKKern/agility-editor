// In Chrome on a phone: a finger's tap outside an open text saves the words written in it, on another block and at
// the top of the page, where only Undo, Redo and what is said stand meanwhile, and a caption's too. The bar says so
// while the author writes,
// and speaks of keys once they are used, also with the text open.
import { equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const text = 'The water comes from the harbour and is warmed by the old engine before it reaches the pool.';
/** @type {any[]} */ const blocks = ['b0', 'b1', 'b2'].map((id, i) => ({ id, type: 'paragraph', text,
  wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
blocks.push({ id: 'b3', type: 'figure', src: '/media/start-shape.png', alt: 'A boat', caption: 'By the pier.',
  wide: [4, 5, 5, 21], compact: [4, 1, 5, 9] });
const editor = query('bp-agility');

const HEAD = ['the top of the page', '[data-slot=agility-said]'];
for (const [id, was, where, selector] of [
  ['b1', text, 'another block', '[data-slot=agility-canvas] [data-block-id=b0]'],
  ['b1', text, ...HEAD], ['b3', 'By the pier.', ...HEAD]]) {
  test(`a tap on ${where} saves the open words of ${id}`, { timeout: 60000, skip: !findChrome() }, async t => {
    const tab = await lookTab(t, blocks), { view, open, evaluate, send, key } = tab;
    await view(390, 'light', 844);
    await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await open('/', `${editor}?.readOnly === false && !!${editor}.section`, 'light');
    equal(await evaluate("matchMedia('(hover: none)').matches"), true);
    await evaluate(`${editor}.focusBlock('${id}')`);
    await key('Enter');
    await until(() => evaluate("document.activeElement?.localName === 'textarea'"), Boolean);
    const NOTE = query('[data-slot=agility-key-note]');
    const hint = () => evaluate(`${NOTE}.dataset.said ?? ${NOTE}.textContent`);
    const tap = async (/** @type {{ x: number, y: number }} */ point) => {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    // It was opened with a key, on a phone: there is a keyboard, and the author is told which keys save.
    match(await hint(), /^(Esc|Enter)\b[^.]*\bsaves\b/);
    const described = () => evaluate("document.activeElement.getAttribute('aria-description')");
    match(await described(), /^(Esc|Enter)\b/);
    await tap(await evaluate(`(() => { const r = document.activeElement.getBoundingClientRect();
      return { x: r.left + 20, y: r.top + 10 }; })()`));
    await until(hint, words => words === 'Tap outside to save.');
    equal(await described(), 'Tap outside to save.');
    equal(await evaluate(`${NOTE}.textContent`), 'Tap outside to save.', 'and no keys beside it');
    await key('a');
    await evaluate('document.activeElement.setSelectionRange(1e6, 1e6)');
    await send('Input.insertText', { text: ' New words.' });
    await evaluate('scrollTo(0, 0)');
    const at = await evaluate(`(() => { const node = ${query(selector)}, r = node.getBoundingClientRect();
      const x = r.left + 20, y = r.top + Math.min(r.height / 2, 20);
      return node.contains(document.elementFromPoint(x, y)) ? { x, y } : null; })()`);
    ok(at, 'the finger can reach it');
    equal(await hint(), 'Tap outside to save.', 'a letter in a text may come from the screen');
    await tap(at);
    await until(() => evaluate(`fetch('/api/draft', { cache: 'no-store' }).then(r => r.json())
      .then(d => d.section.blocks.find(b => b.id === '${id}')).then(b => b.caption ?? b.text)`),
      saved => saved === was + ' New words.');
    equal(await evaluate("!!document.querySelector('[data-slot=agility-text]')"), false, 'the text is closed');
  });
}
