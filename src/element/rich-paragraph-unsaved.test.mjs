// An open paragraph says it holds unsaved words from the first change of any kind until they are saved or given up, and
// the editor is taken off the page when it closes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { paperPage, writer } from '../../test-support/paper-editor.mjs';

const page = await paperPage(), { window, document } = page;
const { settle, key, select, paste, type } = writer(page);
await page.answer();
const HREF = 'https://example.org/lamp';

async function mount(t) {
  const el = /** @type {any} */ (document.createElement('bp-agility')), section = startPage();
  section.blocks.find((block) => block.id === 'p1').text = 'A lamp here';
  document.querySelector('main').append(el);
  t.after(() => el.remove());
  el.section = section;
  el.focusBlock('p1');
  await key('Enter');
  const box = () => el.querySelector('bp-paper-canvas');
  const link = async (address) => {
    await select(2, 6);
    await key('k', { ctrlKey: true });
    const input = el.querySelector('[role="dialog"] input');
    input.value = address;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await settle();
  };
  return { el, box, link, unsaved: () => JSON.parse(box().getAttribute('data-agility-unsaved')) };
}

/** @type {[string, (link: (address: string) => Promise<void>) => Promise<unknown>][]} */ const changes = [
  ['typing', () => type('!')],
  ['italic', async () => { await select(2, 6); await key('i', { ctrlKey: true }); }],
  ['a paste', () => paste('<p>and <em>more</em></p>', 'and more')],
  ['a link', async (link) => { await link(HREF); await key('Enter'); }],
];
for (const [name, change] of changes) test(`${name} is unsaved until undone or saved`, async (t) => {
  const { el, box, link, unsaved } = await mount(t);
  assert.equal(unsaved(), false, 'opening changes nothing');
  await select(2, 6);
  assert.equal(unsaved(), false, 'selecting changes nothing');
  await select(11);
  await change(link);
  assert.equal(unsaved(), true);
  await key('z', { ctrlKey: true });
  assert.equal(unsaved(), false, 'taken back, nothing is left to lose');
  await key('z', { ctrlKey: true, shiftKey: true });
  assert.equal(unsaved(), true);
  await key('Escape');
  assert.equal(box(), null, 'the editor has left the page');
  assert.equal(el.querySelector('[data-agility-unsaved]'), null);
  assert.ok(el.undo(), 'and the words were saved');
});

test('an address in the link field is unsaved until it is cancelled', async (t) => {
  const { el, box, link, unsaved } = await mount(t);
  await link('h');
  assert.equal(unsaved(), true);
  await key('Escape');
  assert.equal(el.querySelector('[role="dialog"]'), null);
  assert.equal(unsaved(), false);
  await key('Escape');
  assert.equal(box(), null);
  assert.equal(el.undo(), false, 'nothing was written');
});

test('a refused save keeps the editor open with the words, still unsaved', async (t) => {
  const { el, box, unsaved } = await mount(t);
  await type('!');
  el.readOnly = true;
  await settle();
  await key('Escape');
  assert.ok(box(), 'the editor stays');
  assert.match(box().textContent, /A lamp here!/);
  assert.equal(unsaved(), true);
  el.readOnly = false;
  await settle();
  await key('Escape');
  assert.equal(box(), null);
  assert.equal(el.section.blocks.find((b) => b.id === 'p1').text, 'A lamp here!');
});

test('a refused save whose box a render took away says unsaved in the box that takes over', async (t) => {
  const { el, box, unsaved } = await mount(t);
  await type('!');
  const first = box();
  el.readOnly = true;
  el.frame = 'compact';
  await settle();
  assert.notEqual(box(), first);
  assert.match(box().textContent, /A lamp here!/);
  assert.equal(unsaved(), true, 'from the moment it opens');
});
