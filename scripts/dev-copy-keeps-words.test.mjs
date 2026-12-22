// Copy my edit in a real Chrome, over the browser's own clipboard: after someone else's version, every word that is on
// the canvas is in the copy, whatever kind of block it stands in and however it is formatted.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { openConflictTab } from '../test-support/conflict-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const HREF = 'https://example.org/tides', COPY = '#copy-edit [data-slot=button]';
const rich = (/** @type {string} */ words) => portableParagraph([{ text: `${words} ` },
  { text: 'softly', italic: true }, { text: ' said', href: HREF }]);
const BLOCKS = [
  { id: 'formatted', type: 'paragraph', content: rich('Harbour') },
  { id: 'heading', type: 'heading', level: 2, heading: 'Lighthouse' },
  { id: 'list', type: 'list', ordered: true, items: ['Rope', { text: 'Lamp', children: [
    { type: 'list', items: ['Wick'] }] }] },
  { id: 'quote', type: 'quote', text: rich('Captain'), attribution: 'Ann' },
  { id: 'callout', type: 'callout', title: 'Tickets', content: rich('Ferry') },
  { id: 'form', type: 'form', title: 'Signup', intro: 'Join us', questions: [{ label: 'Name' }], submit: 'Send' },
  { id: 'table', type: 'table', rows: [['Monday', 'Nine'], ['Tuesday', 'Ten']] },
  { id: 'go', type: 'action', label: 'Timetable', href: '/times' },
];
/** The words on the canvas, but not what a preview says of itself. */
const SCREEN = `[...document.querySelectorAll('[data-slot=agility-canvas] [data-block-id]')].map((block) => {
  const seen = block.cloneNode(true);
  document.body.append(seen);
  seen.querySelectorAll('[id$=note], [data-resize]').forEach((part) => part.remove());
  const words = seen.innerText;
  seen.remove();
  return words; }).join(' ')`;
const tokens = (/** @type {string} */ text) => text.match(/[\p{L}\p{N}]+/gu) ?? [];

test('every word on the canvas is in the copy, and one changed paragraph comes alone', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { evaluate, wait, note, click, elsewhere } = await openConflictTab(t, 1440, 'light', 16);
  const apply = (/** @type {object} */ op) => evaluate(`editor.apply(${JSON.stringify(op)})`);
  const copy = async () => {
    await evaluate(`navigator.clipboard.writeText('')`);
    await click(COPY);
    await wait(`document.querySelector('[data-slot=agility-conflict] [role=status]').textContent !== ''`);
    return evaluate('navigator.clipboard.readText()');
  };
  await elsewhere();
  assert.equal(await apply({ op: 'paragraph-content', id: 'p1', set: { content: rich('Pier') } }), true);
  await wait(`editor.getAttribute('draft-unsaved') === 'conflict' && !editor.readOnly`);
  assert.equal(await copy(), `Pier softly said (${HREF})`);
  assert.equal(await note(), 'Copied.');

  assert.equal(await apply(BLOCKS.map((block, i) => ({ op: 'insert-after', block,
    afterId: i ? BLOCKS[i - 1].id : 'p1' }))), true);
  await wait(`!!document.querySelector('[data-block-id=go]')`);
  const copied = await copy(), screen = tokens(await evaluate(SCREEN)), has = new Set(tokens(copied));
  t.diagnostic(copied);
  assert.ok(screen.length > 40, `${screen.length} words on the screen`);
  assert.deepEqual(screen.filter((word) => !has.has(word)), [], 'no word is left behind');
  for (const line of ['Rope', 'Lamp', 'Wick', `Harbour softly said (${HREF})`, 'Timetable (/times)'])
    assert.ok(copied.split('\n').includes(line), `a line of its own: ${line}`);
  assert.equal(await note(), 'Copied.');
});
