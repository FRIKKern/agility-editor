// A host puts what it has saved back in the editor (docs/TEXT-OWNER.md, rules 2 and 4). It is an answer when it is the
// page as it is, or as the save was given it. Anything else is another page.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('<main tabindex="0"></main>', { pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, KeyboardEvent } = window;
const CSS = { escape: (/** @type {string} */ id) => id };
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, CSS });
document.hasFocus = () => true;
await import('../src/element/bp-agility.js');
const flush = () => new Promise((done) => setTimeout(done, 0));

/** An editor with a text open and some words in it that aren't in the page. @param {import('node:test').TestContext} t */
async function open(t, id = 'p1') {
  const el = /** @type {any} */ (document.createElement('bp-agility'));
  document.body.append(el);
  t.after(() => el.remove());
  el.values = { summary: 'Oil' };
  el.section = startPage();
  const patch = (/** @type {string} */ block, /** @type {object} */ set) =>
    assert.ok(el.apply({ op: 'patch-block', id: block, set }));
  const box = () => el.querySelector('[data-slot="agility-text"]');
  const write = async () => {
    el.focusBlock(id);
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await flush();
    box().value += ' more';
    box().setSelectionRange(3, 3);
    box().dispatchEvent(new Event('input', { bubbles: true }));
    return box();
  };
  const said = () => el.querySelector('[data-slot="agility-status"]')?.textContent ?? '';
  return { el, patch, box, write, said };
}

test('the page as it is, put back, changes nothing: the text, its caret and Undo stay', async (t) => {
  const { el, patch, box, write } = await open(t);
  patch('h1', { heading: 'Lamps' });
  const area = await write();
  el.section = el.section;
  el.section = { ...el.section, _rev: 'r2', field_revs: {} };
  el.values = { summary: 'Oil' };
  await flush();
  assert.ok(box() === area && area.isConnected, 'the same box');
  assert.equal(area.selectionStart, 3);
  area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.ok(el.undo());
  assert.ok(el.undo(), 'the step before is still there');
  assert.equal(el.section.blocks[0].heading, startPage().blocks[0].heading);
});

test('what a save was given, put back over newer steps, changes nothing', async (t) => {
  const { el, patch, box, write } = await open(t);
  patch('h1', { heading: 'Lamps' });
  el.setAttribute('draft-saving', 'save');
  const given = el.section;
  patch('h1', { heading: 'Lamps and oil' });
  const area = await write();
  el.removeAttribute('draft-saving');
  el.section = given;
  await flush();
  assert.equal(el.section.blocks[0].heading, 'Lamps and oil', 'the newer step stays');
  assert.ok(box() === area && area.isConnected);
});

test('another page takes everything, and says which words went', async (t) => {
  for (const change of [(/** @type {any} */ page) => { page.blocks[0].heading = 'Harbour'; },
    (/** @type {any} */ page) => { page.id = 'other'; }]) {
    const { el, write, box, said } = await open(t);
    const area = await write(), words = area.value, page = el.section;
    change(page);
    el.section = page;
    await flush();
    assert.ok(!box());
    assert.deepEqual(el.section, page);
    assert.ok(said().includes('the document was replaced') && said().includes(words.slice(-9)), said());
  }
});

test('an older version is another page once the author has gone on after the save', async (t) => {
  const { el, patch } = await open(t);
  el.setAttribute('draft-saving', 'save');
  const given = el.section;
  el.removeAttribute('draft-saving');
  patch('h1', { heading: 'Lamps' });
  el.section = given;
  assert.deepEqual(el.section, given, 'the host takes it back');
  assert.equal(el.undo(), false);
});

test('while the host says that it loads, also the same words are another page', async (t) => {
  const { el, patch } = await open(t);
  patch('h1', { heading: 'Lamps' });
  el.setAttribute('draft-saving', 'load');
  el.section = el.section;
  el.removeAttribute('draft-saving');
  assert.equal(el.undo(), false, 'Undo starts over');
});

test('Undo of a field’s value is a step, whatever a save was given', async (t) => {
  const { el } = await open(t);
  const step = (/** @type {string} */ value, /** @type {string} */ was) => ({ op: 'field-value', id: 'p1', name: 'summary',
    before: { value: was }, after: { value } });
  assert.ok(el.apply([{ op: 'set-block-binding', id: 'p1', field: 'summary' }, step('Wick', 'Oil')]));
  el.setAttribute('draft-saving', 'save');
  assert.ok(el.apply(step('Tea', 'Wick')));
  assert.ok(el.undo());
  assert.deepEqual(el.values, { summary: 'Wick' });
  assert.ok(el.undo());
  assert.deepEqual(el.values, { summary: 'Oil' });
});
