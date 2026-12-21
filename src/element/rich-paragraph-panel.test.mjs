// The panel beside the canvas and the words on the page never disagree, and neither writes older words over newer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { paperPage, writer } from '../../test-support/paper-editor.mjs';
import { mountBlockInspector } from '../chrome/block-inspector-row.js';
import { portableParagraph } from '../model/paragraph-runs.js';

const page = await paperPage(), { window, document } = page;
const { surface, settle, key, select, type } = writer(page);
await page.answer();

function mount(t, words) {
  const main = document.querySelector('main'), section = startPage();
  const el = /** @type {any} */ (document.createElement('bp-agility')), aside = document.createElement('aside');
  const p1 = section.blocks.find((block) => block.id === 'p1');
  delete p1.text;
  Object.assign(p1, typeof words === 'string' ? { text: words } : words);
  main.append(el, aside);
  t.after(() => main.replaceChildren());
  el.section = section;
  mountBlockInspector(/** @type {any} */ ({ doc: document, editor: el, details: main, inspector: aside, nav: main,
    getDraft: () => ({ rev: '1' }), isBusy: () => false, onBusy: () => {}, setFields: () => {} }));
  el.focusBlock('p1');
  const field = /** @type {any} */ (aside.querySelector('[name="text"]'));
  const apply = aside.querySelector('ui-button[aria-label="Apply"]');
  const block = () => el.section.blocks.find((b) => b.id === 'p1');
  const open = async () => {
    el.focusBlock('p1');
    el.querySelector('[data-block-id="p1"]').focus();
    await key('Enter');
    assert.ok(surface(), 'the editor is open');
  };
  const press = async () => { apply.querySelector('[data-slot="button"]').click(); await settle(); };
  return { el, aside, field, apply, block, open, press };
}
test('the panel shows the page\'s words as soon as an edit is saved, plain or formatted', async (t) => {
  const { field, open, block } = mount(t, 'One two');
  assert.equal(field.value, 'One two');
  await open();
  await type(' three');
  await key('Escape');
  assert.equal(field.value, 'One two three');
  await open();
  await select(0, 3);
  await key('i', { ctrlKey: true });
  await type('Ten');
  await key('Escape');
  assert.ok(block().content);
  // The panel's read-only view of formatted text ends in a space, on main too.
  assert.equal(field.value.trim(), 'Ten two three');
});

test('while the text is open, Apply is off and cannot write the older words back', async (t) => {
  const { el, apply, field, open, press, block } = mount(t, 'One two');
  await open();
  await type(' three');
  assert.ok(apply.hasAttribute('disabled'));
  await press();
  assert.equal(field.value, block().text);
  await key('Escape');
  assert.equal(block().text, 'One two three');
  assert.equal(field.value, 'One two three');
  assert.ok(el.undo());
  assert.equal(el.undo(), false, 'only the writer\'s own edit was a step');
});

test('going to the panel saves the open text first, and going back opens the newest', async (t) => {
  const { el, field, open, block } = mount(t, 'One two');
  await open();
  await type(' three');
  field.focus();
  await settle();
  assert.equal(block().text, 'One two three');
  assert.equal(field.value, 'One two three');
  assert.equal(surface(), null);
  field.value = 'From the panel';
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  el.querySelector('[data-block-id="p1"]').focus();
  await settle();
  assert.equal(block().text, 'From the panel');
  await open();
  assert.equal(surface().textContent, 'From the panel');
});

test('the panel shows a formatted paragraph\'s words read-only, and Apply never drops the formatting', async (t) => {
  const content = portableParagraph([{ text: 'Read ' }, { text: 'this', italic: true, href: '#top' }]);
  const { aside, field, apply, press, block, el } = mount(t, { content });
  assert.equal(field.value.trim(), 'Read this');
  assert.ok(field.readOnly);
  assert.match(aside.querySelector('[data-block-type]:not([hidden])').textContent, /Rich text is view-only here/);
  field.value = 'Plain now';
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.ok(apply.hasAttribute('disabled'));
  await press();
  assert.deepEqual(block().content, content);
  assert.equal(el.undo(), false);
});
