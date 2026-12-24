// In a real browser: the first caption an author writes on a picture, and first words that are refused, in an app that
// is asked about each step under contract 0.2. The app here merges the patch into the block, as Core does.
import { deepEqual, doesNotMatch, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const PICTURE = { id: 'pier', type: 'figure', src: '/favicon.svg' };
const BLOCKS = [{ id: 'title', type: 'heading', level: 1, heading: 'At the harbour', wide: [1, 5, 2, 21],
  compact: [1, 1, 2, 9] }, { ...PICTURE, wide: [2, 5, 8, 12], compact: [2, 1, 8, 9] },
  { id: 'said', type: 'quote', label: 'Older words', attribution: 'Ann', wide: [8, 5, 11, 21],
    compact: [8, 1, 11, 9] }];
const EDITOR = "document.querySelector('bp-agility')", BOX = "document.querySelector('[data-slot=agility-text]')";
/** What the author sees of the picture, what the app holds, and what the page says. */
const STATE = `(() => { const node = ${EDITOR}.querySelector('[data-block-id=pier]');
  return { stored: window.app, drawn: node.querySelector('figcaption')?.textContent.trim() ?? '',
    open: !!${BOX}, focus: node.contains(document.activeElement),
    wide: document.documentElement.scrollWidth <= innerWidth,
    box: ${BOX}?.value, sent: window.sent,
    said: [...document.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join(' ') }; })()`;
const APP = `(() => { const editor = ${EDITOR}; let rev = 1;
  window.app = structuredClone(editor.section.blocks[1]);
  window.sent = 0;
  editor.draftStore = undefined;
  editor.contract = '0.2';
  editor.accept = async (ops) => { for (const { id, patch } of JSON.parse(JSON.stringify(ops))) {
    window.sent++;
    if (id === 'pier') window.app = { ...window.app, ...patch }; }
    return { rev: String(++rev), field_revs: {} }; };
  editor.section = editor.section; })()`;

test('the first caption is stored under contract 0.2, and Undo takes it back; other first words stay in the box', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const tab = await lookTab(t, BLOCKS, process.env.AGILITY_CAPTURES, { mouse: true });
  const { view, open, evaluate, send, key, seed, capture } = tab;
  const state = (/** @type {(now: any) => unknown} */ when) => until(() => evaluate(STATE), (now) => now && when(now));
  for (const width of [390, 1440]) {
    await seed(BLOCKS);
    await view(width, 'light', 844);
    await open('/', `${EDITOR}?.readOnly === false`, 'light');
    await evaluate(APP);
    await evaluate(`${EDITOR}.focusBlock('pier')`);
    await key('Enter');
    await until(() => evaluate(`!!${BOX}`), Boolean);
    await send('Input.insertText', { text: 'The pier at dawn' });
    await capture(`caption-open-${width}`, '[data-block-id=pier]');
    await key('Escape');
    const written = await state((now) => !now.open);
    deepEqual(written.stored, { ...PICTURE, caption: 'The pier at dawn' });
    deepEqual([written.drawn, written.focus, written.wide], ['The pier at dawn', true, true], `${width}`);
    doesNotMatch(written.said, /not saved|Core/);
    await capture(`caption-stored-${width}`, '[data-block-id=pier]');
    ok(await evaluate(`${EDITOR}.undo()`));
    const undone = await state((now) => now.drawn === '');
    deepEqual(undone.stored, { ...PICTURE, caption: '' });
    ok(await evaluate(`${EDITOR}.redo()`));
    await state((now) => now.drawn === 'The pier at dawn');

    // The quote has its words under an older key. They are in the box, and what is written after them is refused.
    await evaluate(`${EDITOR}.focusBlock('said')`);
    await key('Enter');
    await until(() => evaluate(`!!${BOX}`), Boolean);
    await send('Input.insertText', { text: 'New words' });
    await key('Escape');
    const refused = await state((now) => /not saved/.test(now.said));
    deepEqual([refused.box, refused.sent, refused.wide], ['Older wordsNew words', 3, true], `${width}`);
    await capture(`quote-refused-${width}`, '[data-block-id=said]');
  }
});
