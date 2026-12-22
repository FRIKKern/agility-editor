// Leaving the page while a paragraph is open in the shared editor: `app.typing` and `app.unsaved` follow every kind of
// change, and Paper, the example app, warns and never says "Saved" while words are open.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { paperPage, writer } from '../test-support/paper-editor.mjs';
import { leaving } from '../test-support/save-answers.mjs';

const page = await paperPage(), { window, document } = page;
const { settle, key, select, paste, type } = writer(page);
await page.answer();
const { mountAgilityEditor } = await import('../src/element/sdk.js');
const box = () => document.querySelector('bp-paper-canvas');

async function open(editor, id = 'p1') {
  assert.ok(editor.focusBlock(id));
  await key('Enter');
  assert.ok(box(), 'the shared editor is open');
}
/** Types an address for the third to the sixth character, without taking it. */
async function address() {
  await select(2, 6);
  await key('k', { ctrlKey: true });
  const input = document.querySelector('[role="dialog"] input');
  input.value = 'https://example.org';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  await settle();
}
/** @type {[string, () => Promise<unknown>][]} */ const changes = [
  ['typing', () => type('!')],
  ['italic', async () => { await select(2, 6); await key('i', { ctrlKey: true }); }],
  ['a paste', () => paste('<p>and <em>more</em></p>', 'and more')],
  ['a link', async () => { await address(); await key('Enter'); }],
];

async function mount(t) {
  const section = startPage();
  section.blocks.find((block) => block.id === 'p1').text = 'A lamp here';
  const app = await mountAgilityEditor(document.querySelector('main'), { section });
  t.after(app.destroy);
  const states = () => [app.typing, app.unsaved, app.dirty];
  await open(app.editor);
  assert.deepEqual(states(), [false, false, false], 'opening changes nothing');
  return { app, states };
}

for (const [name, change] of changes) test(`${name} counts from the first change until undone or kept`, async (t) => {
  const { app, states } = await mount(t);
  await change();
  assert.deepEqual(states(), [true, true, false]);
  await key('z', { ctrlKey: true });
  assert.deepEqual(states(), [false, false, false], 'undone to the start');
  await key('z', { ctrlKey: true, shiftKey: true });
  assert.deepEqual(states(), [true, true, false]);
  await key('Escape');
  assert.equal(box(), null);
  assert.deepEqual(states(), [false, true, true], 'now an edit of the page, not yet saved');
  await app.save();
  assert.deepEqual(states(), [false, false, false]);
});

test('an address being typed counts until it is cancelled', async (t) => {
  const { states } = await mount(t);
  await address();
  assert.deepEqual(states(), [true, true, false]);
  await key('Escape');
  assert.deepEqual(states(), [false, false, false]);
  await key('Escape');
  assert.deepEqual([box(), ...states()], [null, false, false, false]);
});

test('refused words still count, in the same box and in the one that takes over', async (t) => {
  const { app, states } = await mount(t);
  await type('!');
  app.editor.readOnly = true;
  await key('Escape');
  const first = box();
  assert.ok(first);
  assert.deepEqual(states(), [true, true, false]);
  app.editor.frame = 'compact';
  await settle();
  assert.ok(box() && box() !== first, 'a render put a new box in place');
  assert.deepEqual(states(), [true, true, false]);
  app.editor.readOnly = false;
  box().focusSelection();
  await key('Escape');
  assert.deepEqual([box(), ...states()], [null, false, true, true]);
});

test('Paper warns before leaving and never says Saved while words are open', async (t) => {
  const html = readFileSync(new URL('../examples/paper-consumer/index.html', import.meta.url), 'utf8');
  const before = document.body;
  document.body = document.importNode(new window.DOMParser().parseFromString(html, 'text/html').body, true);
  t.after(() => { document.body = before; });
  const leave = leaving(window, t);
  t.mock.method(globalThis, 'fetch', async () => Response.json(null)); // no draft configured: Paper saves in memory
  const example = '../examples/paper-consumer/app.js'; // JavaScript without types, as paper-app.mjs imports it
  await import(example);
  const status = document.querySelector('#status'), editor = document.querySelector('bp-agility');
  assert.equal(status.dataset.state, 'ready', status.textContent);
  /** @type {string[]} */ const said = [];
  const observer = new window.MutationObserver(() => said.push(status.textContent));
  observer.observe(status, { childList: true, characterData: true, subtree: true });
  t.after(() => observer.disconnect());
  await open(editor, 'summary');
  assert.equal(leave(), false);
  /** @type {typeof changes} */ const all = [...changes.slice(1), ['an address', address], changes[0]];
  for (const [name, change] of all) {
    await change();
    assert.equal(leave(), true, name);
    // Another edit of the page is saved meanwhile. The page is not all saved for that.
    editor.dispatchEvent(new window.CustomEvent('bp-agility:ops', { detail: {} }));
    document.querySelector('#save').click();
    await settle();
    assert.match(status.textContent, /Unsaved changes/, name);
    assert.equal(leave(), true, `${name}, after a save`);
    if (name === 'an address') await key('Escape');
  }
  assert.deepEqual(said.filter((text) => text.includes('Saved')), []);
  await key('Escape');
  assert.equal(box(), null);
  assert.equal(leave(), true, 'kept in the page, not saved yet');
  for (let i = 0; i < 40 && !status.textContent.includes('Saved'); i++) await settle();
  assert.match(status.textContent, /Saved/);
  assert.equal(leave(), false);
});
