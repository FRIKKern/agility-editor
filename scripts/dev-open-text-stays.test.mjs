// In a real browser: an open text that the page is drawn again around. Its caret, what is marked, the browser's own
// Undo, a letter that is being composed and its place in the window are all the browser's, and would go if the text
// were taken out and put back (docs/TEXT-OWNER.md).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const LONG = 'The boats come in before six, and the nets are hung up to dry along the wall. '.repeat(6).trim();
const BLOCKS = ['title', ...Array.from({ length: 12 }, (_, i) => `p${i}`)].map((id, i) => ({
  id, ...(i ? { type: 'paragraph', text: LONG } : { type: 'heading', level: 1, heading: 'At the harbour' }),
  wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const EDITOR = "document.querySelector('bp-agility')", BOX = "document.querySelector('[data-slot=agility-text]')";
const STATE = `(() => { const box = ${BOX}; return box && { value: box.value, from: box.selectionStart,
  to: box.selectionEnd, focus: document.activeElement === box, same: box === window.box,
  top: Math.round(box.getBoundingClientRect().top) }; })()`;
const FRAMES = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))';

test('an open text keeps its caret, its own Undo, a composed letter and its place in the window', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { view, open, evaluate, send, key, seed } = await lookTab(t, BLOCKS, undefined, { mouse: true });
  for (const width of [390, 1440]) {
    await seed(BLOCKS); // each width has the page as it was
    await view(width, 'light', 844);
    await open('/', `${EDITOR}?.readOnly === false`, 'light');
    await evaluate(`${EDITOR}.focusBlock('p8')`);
    await key('Enter');
    await until(() => evaluate(`!!${BOX}`), Boolean);
    await evaluate(`(() => { window.box = ${BOX}; window.box.scrollIntoView({ block: 'center', behavior: 'instant' });
      window.box.setSelectionRange(4, 9); })()`);
    await evaluate(FRAMES);
    const apply = (/** @type {object} */ op) => evaluate(`${EDITOR}.apply(${JSON.stringify(op)}, 'Changed')`);
    const was = await evaluate(STATE);
    deepEqual([was.from, was.to, was.focus], [4, 9, true]);
    // Over it: one block more, one block less, and one with fewer words.
    for (const op of [{ op: 'insert-after', afterId: 'p2', block: { type: 'paragraph', id: 'new', text: LONG } },
      { op: 'remove-block', id: 'p1' }, { op: 'patch-block', id: 'p3', set: { text: 'Short.' } }]) {
      ok(await apply(op), `${width} ${op.op}`);
      await evaluate(FRAMES);
      const now = await evaluate(STATE);
      ok(Math.abs(now.top - was.top) <= 1, `${width} ${op.op}: from ${was.top} to ${now.top}`);
      deepEqual({ ...now, top: was.top }, was, `${width} ${op.op}`);
    }
    // A letter being composed: the browser drops it from an element that is moved.
    await evaluate('window.box.setSelectionRange(0, 0)');
    await send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
    ok(await apply({ op: 'patch-block', id: 'p4', set: { text: 'Shorter.' } }));
    await evaluate(FRAMES);
    equal((await evaluate(STATE)).value, `に${LONG}`);
    await send('Input.insertText', { text: '日本' });
    await until(() => evaluate(`${EDITOR}.querySelector('[data-block-id=p4]').textContent.includes('Shorter.')`),
      Boolean);
    const composed = await evaluate(STATE);
    deepEqual([composed.value, composed.from, composed.same, composed.focus], [`日本${LONG}`, 2, true, true]);
    // The browser's own Undo knows what was written before the page was drawn again.
    await evaluate(`document.execCommand('undo')`);
    ok((await evaluate(STATE)).value.length < composed.value.length, `${width}: the browser takes back its own step`);
  }
});
