// The shared editor's own aids are off in a paragraph: its shortcuts go on to the page, and its note about a refused
// paste is said where the page says everything else. The real editor, on a page without layout.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { paperPage, writer } from '../../test-support/paper-editor.mjs';
import { portableParagraph } from '../model/paragraph-runs.js';

const page = await paperPage(), { document } = page;
const { surface, key, select, paste } = writer(page);
const GUIDE = [{ text: 'Read ' }, { text: 'the guide', italic: true, href: 'https://example.org/guide' }];
await page.answer();

/** @param {import('node:test').TestContext} t @param {object} words */
function mount(t, words) {
  const el = /** @type {any} */ (document.createElement('bp-agility')), batches = [], section = startPage();
  const p1 = section.blocks.find((block) => block.id === 'p1');
  delete p1.text;
  Object.assign(p1, words);
  el.addEventListener('bp-agility:ops', (ev) => batches.push(ev.detail.ops));
  document.querySelector('main').append(el);
  t.after(() => el.remove());
  el.section = section;
  assert.ok(el.focusBlock('p1'));
  return { el, batches, start: structuredClone(el.section) };
}

test('a paste of cells with a picture changes nothing, and a note over the page says so', async (t) => {
  const { el, start, batches } = mount(t, { text: 'One' });
  await key('Enter');
  const note = () => /** @type {HTMLElement} */ (el.querySelector('[data-slot=agility-key-note]'));
  await paste('<table><tr><td>North</td><td>12</td></tr></table>', 'North\t12',
    [new page.window.File(['x'], 'a.png', { type: 'image/png' })]);
  assert.match(note().textContent, /^Nothing was pasted\./);
  assert.equal(note().getAttribute('role'), 'status');
  assert.equal(document.querySelector('[data-bp-paste-notice]').style.display, 'none', 'the paragraph clips its own');
  assert.equal(surface().textContent, 'One');
  await key('Escape');
  assert.equal(note().textContent, '', 'it goes with the box');
  assert.deepEqual([el.section, batches], [start, []]);
});

test('keys of the editor\'s own aids go on to the page, and keys for other blocks do nothing', async (t) => {
  const { el, start, batches } = mount(t, { content: portableParagraph(GUIDE) }), seen = [];
  await key('Enter');
  await select(8);
  const listen = (ev) => seen.push(ev.key);
  document.addEventListener('keydown', listen);
  t.after(() => document.removeEventListener('keydown', listen));
  const ctrlKey = true, shiftKey = true, altKey = true, before = surface().cloneNode(true);
  for (const [name, more] of /** @type {const} */ ([['p', {}], ['d', {}], ['m', { shiftKey }],
    ['ArrowUp', { shiftKey }], ['ArrowDown', { shiftKey }]])) {
    assert.equal((await key(name, { ctrlKey, ...more })).defaultPrevented, false, name);
  }
  assert.deepEqual(seen.splice(0), ['p', 'd', 'm', 'ArrowUp', 'ArrowDown']);
  for (const [name, more] of /** @type {const} */ ([['1', { altKey }], ['8', { shiftKey }], ['b', {}], ['e', {}]])) {
    await key(name, { ctrlKey, ...more });
  }
  assert.deepEqual(seen, []);
  assert.ok(surface().isEqualNode(before), 'the words are as they were');
  await key('Escape');
  assert.deepEqual([el.section, batches], [start, []]);
});
