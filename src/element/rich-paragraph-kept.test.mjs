// An old paragraph edited in place, against the real shared editor: what the author didn't change is stored as it was,
// a pasted address follows the rule of a typed one, and nothing in the open text opens a link by itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { paperPage, writer } from '../../test-support/paper-editor.mjs';
import { portableParagraph } from '../model/paragraph-runs.js';

const page = await paperPage(), { window, document } = page;
const { surface, settle, key, select, paste, type } = writer(page);
await page.answer();
const CTRL = { ctrlKey: true }, LOOSE = 'https://user:pass@example.org/a';
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const said = () => document.querySelector('[data-slot="agility-key-note"]')?.textContent;

async function mount(t, fields) {
  const el = /** @type {any} */ (document.createElement('bp-agility')), section = startPage();
  const p1 = section.blocks.find((block) => block.id === 'p1');
  delete p1.text;
  Object.assign(p1, fields);
  document.querySelector('main').append(el);
  t.after(() => el.remove());
  el.section = section;
  const start = structuredClone(el.section);
  el.focusBlock('p1');
  await key('Enter');
  const block = (id = 'p1') => el.section.blocks.find((b) => b.id === id);
  return { el, start, block, box: () => el.querySelector('[data-slot="agility-text"]') };
}

const LINK = { type: 'link', href: 'https://example.org/guide', title: 'The guide', rel: 'next' };
/** Keys no reader of ours knows, on the document, its paragraph, a piece of text and a mark. */
const stored = () => ({ version: 3, meta: { by: 'x' }, blocks: [{ type: 'paragraph', id: 'inner', align: 'end', content: [
  { type: 'text', text: 'Read ', id: 'r1' }, { type: 'text', text: 'the guide', marks: [LINK], attrs: { size: 2 } },
  { type: 'text', text: ' first, and then ' }, { type: 'text', text: 'rest', marks: [{ type: 'italic', _key: 'm' }] },
  { type: 'text', text: '.', _key: 'k5', note: null }] }] });

test('a word typed in an old paragraph changes that word and nothing else', async (t) => {
  for (const field of ['content', 'text']) {
    const { el, start, block } = await mount(t, { [field]: stored(), ...(field === 'content' && { text: null }) });
    await select(20);
    await type(' now');
    await key('Escape');
    const want = stored();
    want.blocks[0].content[2].text = ' first now, and then ';
    assert.deepEqual(block()[field], want);
    assert.deepEqual(Object.keys(block()).sort(), Object.keys(start.blocks.find((b) => b.id === 'p1')).sort());
    assert.ok(el.undo());
    assert.deepEqual(el.section, start, 'one Undo gives back every key');
    assert.ok(el.redo());
    assert.deepEqual(block()[field], want);
    el.remove();
  }
});

test('italic, a new address, a split and no formatting left keep the other keys', async (t) => {
  const italic = await mount(t, { content: stored() });
  await select(0, 4);
  await key('i', CTRL);
  await key('Escape');
  const want = stored(), [first, ...rest] = want.blocks[0].content;
  want.blocks[0].content = [{ ...first, text: 'Read', marks: [{ type: 'italic' }] }, { type: 'text', text: ' ' }, ...rest];
  assert.deepEqual(italic.block().content, want);
  italic.el.remove();

  const split = await mount(t, { content: stored() });
  await select(9);
  await key('Enter');
  await key('Escape');
  const paragraphs = split.el.section.blocks.filter((b) => b.type === 'paragraph');
  const all = paragraphs.flatMap((b) => b.content.blocks[0].content);
  assert.deepEqual({ ...paragraphs[0].content, blocks: 0 }, { ...stored(), blocks: 0 });
  assert.deepEqual(all.filter((run) => run.marks?.[0]?.href).map((run) => [run.text, run.marks, run.attrs]),
    [['the ', [LINK], { size: 2 }], ['guide', [LINK], { size: 2 }]].map(([text, ...more]) => [text.trim(), ...more]));
  assert.deepEqual(all.slice(-2), stored().blocks[0].content.slice(-2));
  split.el.remove();

  const plain = await mount(t, { content: stored() });
  await select(5, 14);
  plain.el.querySelector('bp-paper-canvas').toggleMark('link');
  await key('Escape');
  assert.deepEqual(plain.block().content.blocks[0].content[1], { type: 'text', text: 'the guide', marks: [],
    attrs: { size: 2 } });
});

test('a paragraph with two texts keeps both: plain words can be written, and the author is told why', async (t) => {
  const content = { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bold', marks: [{ type: 'strong' }] }] }] };
  const { block, box, el } = await mount(t, { text: 'Plain', content });
  assert.equal(box().localName, 'textarea');
  assert.match(said(), /second stored text/);
  box().value = 'Plain words';
  box().dispatchEvent(new window.Event('input', { bubbles: true }));
  await key('i', CTRL);
  await key('Escape');
  assert.deepEqual([block().text, block().content], ['Plain words', content]);
  el.remove();
  const both = await mount(t, { text: stored(), content });
  assert.equal(both.box(), null);
  assert.match(said(), /cannot be edited here/);
  assert.deepEqual(both.el.section, both.start);
});

test('a pasted address follows the rule of a typed one, and no word is lost', async (t) => {
  for (const href of [LOOSE, 'https://example.org/%00', 'https://example.org/a&quot;b', '//example.org/a',
    'mailto:a@example.org?attach=/a', 'ftp://example.org/a', 'javascript:alert(1)']) {
    const { block, el } = await mount(t, { text: 'Read ' });
    await select(5);
    await paste(`<p>the <a href="${href}">plan</a> now</p>`, 'the plan now');
    await key('Escape');
    assert.deepEqual([block().text, block().content], ['Read the plan now', undefined], href);
    el.remove();
  }
  const { block } = await mount(t, { text: 'Read ' });
  await select(5);
  await paste('<p>the <a href="https://example.org/plan">plan</a></p>', 'the plan');
  await key('Escape');
  assert.deepEqual(block().content, portableParagraph([{ text: 'Read the ' },
    { text: 'plan', href: 'https://example.org/plan' }]));
});

test('an address stored before that rule stays when the paragraph is edited', async (t) => {
  const { block } = await mount(t, { content: portableParagraph([{ text: 'Read ' }, { text: 'this', href: LOOSE }]) });
  await select(0);
  await type('Now ');
  await key('Escape');
  assert.deepEqual(block().content, portableParagraph([{ text: 'Now Read ' }, { text: 'this', href: LOOSE }]));
});

test('no link in the open text opens an address', async (t) => {
  await mount(t, { content: stored() });
  const opened = t.mock.method(window, 'open', () => null), link = surface().querySelector('a');
  assert.ok(link);
  assert.equal(link.closest('bp-paper-canvas').getAttribute('link-preview'), 'off');
  link.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
  await wait(500);
  document.querySelector('.bp-link-preview__open')?.click();
  for (const init of [{}, { ctrlKey: true }, { metaKey: true }]) {
    link.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
  }
  assert.equal(opened.mock.callCount(), 0);
});

test('unsaved follows the editor at once, and a letter typed and taken away again leaves nothing unsaved', async (t) => {
  const { box } = await mount(t, { text: 'A lamp' });
  const unsaved = () => box().getAttribute('data-agility-unsaved');
  const { view } = box()._editor;
  // As the browser does it: the letter is on the page, its event is sent, and only then does the editor hear of it.
  const letter = async (/** @type {string} */ text) => {
    surface().dispatchEvent(new window.Event('input', { bubbles: true }));
    view.dispatch(view.state.tr.insertText(text));
    await null;
  };
  await select(6);
  view.dispatch(view.state.tr.insertText(' '));
  await letter('s');
  assert.equal(unsaved(), 'true', 'a letter after a space');
  const { from } = view.state.selection;
  view.dispatch(view.state.tr.delete(from - 2, from));
  await wait(450);
  assert.equal(box().textContent, 'A lamp');
  assert.equal(unsaved(), 'false', 'typed and taken away');
});
