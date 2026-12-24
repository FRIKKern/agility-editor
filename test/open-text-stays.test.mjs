// An open text stays open, with its words, its caret and what is marked, when something else draws the page again: on
// Agility's own page and in an app. Its element is never taken out, since a browser would then drop the caret and a
// letter that is being composed. test/every-letter.test.mjs counts the letters.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fieldChange, KINDS, pageOfTexts, TEXTS } from '../test-support/every-kind-of-text.mjs';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document;
const blockOf = (/** @type {any} */ editor, /** @type {string} */ id) => editor.querySelector(`[data-block-id="${id}"]`);
const textOf = (/** @type {any} */ editor, /** @type {string} */ id) =>
  blockOf(editor, id).querySelector('[data-slot=agility-text]');
const drawnIds = (/** @type {any} */ editor) =>
  [...editor.querySelectorAll('[data-slot=agility-block]')].map((node) => node.dataset.blockId);
const ids = (/** @type {any} */ editor) => editor.section.blocks.map((/** @type {any} */ { id }) => id);
const places = (/** @type {any} */ editor, /** @type {string} */ id) => editor.section.layout.frames.wide.places[id];

/** What others do to the page while a text is open in block `id`. `far` is a block that isn't beside it.
 * @type {Record<string, (editor: any, id: string) => unknown>} */
const OTHERS = {
  'a save’s answer renames a field': (editor) => { editor.fields = [{ ...editor.fields[0], title: 'Lead' }]; },
  'a field gets another value': (editor) => editor.apply(fieldChange(editor, 'Other'), 'Edited a field'),
  'the host gives new values': (editor) => { editor.values = { ingress: 'New' }; },
  'another block gets new words': (editor, id) => {
    const [other, set] = id === 'q1' ? ['h2', { heading: 'Changed' }] : ['q1', { text: 'Changed' }];
    return editor.apply({ op: 'patch-block', id: other, set }, 'Changed');
  },
  'a block is put in before it': (editor, id) => {
    const at = ids(editor).indexOf(id);
    if (at) return put(editor, ids(editor)[at - 1]);
    return put(editor, id) && editor.apply({ op: 'move-block', id: 'new', to: 0 }, 'Moved');
  },
  'a block is put in after it': (editor, id) => put(editor, id),
  'the block after it is taken away': (editor, id) =>
    editor.apply({ op: 'remove-block', id: ids(editor)[ids(editor).indexOf(id) + 1] }, 'Deleted'),
  'the block before it is taken away': (editor, id) => {
    const at = ids(editor).indexOf(id);
    return editor.apply({ op: 'remove-block', id: ids(editor)[at - 1] }, 'Deleted');
  },
  'the page’s last block comes first': (editor) => editor.apply({ op: 'move-block', id: 'd1', to: 0 }, 'Moved'),
  'its own block goes last': (editor, id) =>
    editor.apply({ op: 'move-block', id, to: ids(editor).length - 1 }, 'Moved'),
  'its own block gets another place': (editor, id) => {
    const { area: [top, left, bottom, right] } = places(editor, id);
    return editor.apply({ op: 'place', frame: 'wide', id, area: [top + 60, left, bottom + 60, right - 1] }, 'Moved');
  },
};
/** @param {any} editor @param {string} afterId */
const put = (editor, afterId) => editor.apply({ op: 'insert-after', afterId,
  block: { type: 'paragraph', id: 'new', text: 'From somebody else' } }, 'Added');

/** A part of the page as text: a line for each element, with what it is dressed in, in any order.
 * @param {any} node @returns {string} */
const look = (node) => node.nodeType === 3 ? node.data : [
  [node.localName, ...[...node.attributes].map(({ name, value }) =>
    name !== 'style' ? `${name}=${value}` : value.split(/;\s*/).filter(Boolean).sort().join(';')).filter(Boolean).sort()].join(' '),
  ...[...node.childNodes].map(look)].join('\n');

/** Sees whether the text is taken out, or loses the focus, from now on. @param {any} editor @param {HTMLElement} box */
function watch(editor, box) {
  let out = 0, blurred = 0;
  const observer = new view.MutationObserver((/** @type {any[]} */ all) => {
    for (const { removedNodes } of all) if ([...removedNodes].some((node) => node.contains(box))) out++;
  });
  observer.observe(editor, { childList: true, subtree: true });
  box.addEventListener('blur', () => { blurred++; });
  return async () => { await quiet(); return { out, blurred }; };
}

for (const kind of KINDS) for (const [what, change] of Object.entries(OTHERS)) {
  if (kind === 'title' && what === 'the block before it is taken away') continue; // none stands before it
  test(`${kind}: ${what}`, async (t) => {
    const me = await own(t, [], pageOfTexts()), { editor } = me, id = TEXTS[kind];
    await me.open(id);
    const box = me.box();
    assert.ok(box === textOf(editor, id), 'its text is open');
    box.setSelectionRange(box.value.length, box.value.length);
    await me.type('abc');
    box.setSelectionRange(1, 3);
    const seen = watch(editor, box), { value } = box;
    assert.notEqual(change(editor, id), false, 'the change is taken');
    assert.deepEqual(await seen(), { out: 0, blurred: 0 });
    assert.ok(box.isConnected && doc.activeElement === box, 'the author is still in the same text');
    assert.deepEqual([box.value, box.selectionStart, box.selectionEnd], [value, 1, 3]);
    assert.deepEqual(drawnIds(editor), ids(editor), 'the blocks stand in the page’s order');
    const stops = [...editor.querySelectorAll('[data-slot=agility-block][tabindex="0"]')];
    assert.deepEqual(stops.map((node) => node.dataset.blockId), [id], 'Tab comes to the block the author is in');
    await me.type('d');
    const now = value.slice(0, 1) + 'd' + value.slice(3);
    assert.equal(box.value, now);
    await me.key('Escape');
    assert.ok(JSON.stringify(editor.section.blocks.find((/** @type {any} */ at) => at.id === id)).includes(now));
    assert.equal(editor.querySelectorAll('[data-slot=agility-text]').length, 0);
  });

  test(`${kind}: ${what}, and all but the text is as if it were drawn anew`, async (t) => {
    const me = await own(t, [], pageOfTexts()), { editor } = me, id = TEXTS[kind];
    await me.open(id);
    change(editor, id);
    await quiet();
    await me.key('Escape'); // nothing was written, so nothing is drawn
    const page = () => look(editor.querySelector('[data-slot=agility-canvas]'));
    const kept = page();
    editor.refreshValues();
    assert.deepEqual(kept.split('\n'), page().split('\n'));
  });
}

for (const id of ['img', 'a1', 'h2']) {
  test(`a new paragraph below ${id} stays when the block over it is changed`, async (t) => {
    const me = await own(t, [], pageOfTexts()), { editor } = me;
    await me.open(id);
    await me.key('Enter');
    await me.type('New');
    const box = me.box(), seen = watch(editor, box), next = ids(editor)[ids(editor).indexOf(id) + 1];
    assert.ok('draft' in box.dataset, 'it has no block yet');
    const set = { img: { caption: 'Other' }, a1: { label: 'Other' }, h2: { heading: 'Other' } }[id];
    assert.ok(editor.apply({ op: 'patch-block', id, set }, 'Changed'));
    assert.ok(put(editor, 'p1'));
    assert.deepEqual(await seen(), { out: 0, blurred: 0 });
    assert.ok(blockOf(editor, id).firstElementChild.textContent.includes('Other'));
    await me.type('er');
    await me.key('Escape');
    const { blocks } = editor.section, at = blocks.findIndex((/** @type {any} */ each) => each.id === id);
    assert.deepEqual([blocks[at + 1].text, blocks[at + 2].id], ['Newer', next], 'and lands right below it');
  });
}

for (const [where, way] of Object.entries(WAYS)) {
  test(`${where}: a new paragraph with no block of its own yet stays too`, async (t) => {
    const me = await way(t), { editor } = me;
    await me.open('h1');
    await me.key('Enter');
    await me.type('New');
    const box = me.box(), seen = watch(editor, box);
    editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Changed' } }, 'Changed');
    // The paragraph it stands under gets other words: its own aren't touched.
    editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Another start' } }, 'Changed');
    assert.deepEqual(await seen(), { out: 0, blurred: 0 });
    assert.equal(blockOf(editor, 'h1').firstElementChild.textContent, 'Another start');
    await me.type('er');
    await me.key('Escape');
    assert.deepEqual(editor.section.blocks.map((/** @type {any} */ { text }) => text),
      ['Another start', 'Newer', 'Changed']);
  });

  test(`${where}: a letter that is being composed is never disturbed`, async (t) => {
    const me = await way(t), { editor } = me;
    await me.open('h1');
    const box = me.box(), seen = watch(editor, box);
    const compose = (/** @type {string} */ type) => box.dispatchEvent(new view.Event(type, { bubbles: true }));
    compose('compositionstart');
    box.setRangeText('´', 5, 5, 'end');
    editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Changed' } }, 'Changed');
    await quiet();
    assert.ok(box.isConnected && box.value === 'Draft´');
    box.setRangeText('é', 5, 6, 'end');
    compose('input');
    compose('compositionend');
    await new Promise((done) => { setTimeout(done, 5); });
    assert.deepEqual(await seen(), { out: 0, blurred: 0 });
    assert.equal(blockOf(editor, 'p1').textContent.includes('Changed'), true, 'the change is drawn afterwards');
    await me.type('!');
    await me.key('Escape');
    assert.equal(editor.section.blocks[0].text, 'Drafté!');
  });
}

test('after the page is drawn again, Enter splits, Backspace deletes and Undo works as before', async (t) => {
  const me = await own(t), { editor } = me, texts = () => me.words();
  const redraw = async () => {
    editor.apply({ op: 'paragraph-content', id: 'h1', tone: true, set: { tone: 'lead' } }, 'Changed');
    editor.apply({ op: 'paragraph-content', id: 'h1', tone: true, set: { tone: 'body' } }, 'Changed');
    await quiet();
  };
  await me.open('p1');
  await redraw();
  me.box().setSelectionRange(7, 7);
  await me.key('Enter');
  assert.deepEqual(texts(), ['Draft', 'Another', 'paragraph']);
  me.undo();
  await quiet();
  assert.deepEqual(texts(), ['Draft', 'Another paragraph']);
  // Undo ends the text and puts the author back in it. An open text with nothing new in it gives way to the page's own.
  assert.equal(me.box().value, 'Another paragraph');
  await redraw();
  me.undo();
  await quiet();
  assert.equal(editor.querySelectorAll('[data-slot=agility-text]').length, 1);
  me.box().value = '';
  me.box().dispatchEvent(new view.Event('input', { bubbles: true }));
  await redraw();
  await me.key('Backspace');
  assert.deepEqual(texts(), ['Draft'], 'an emptied paragraph is deleted, also after others have changed the page');
});

test('a picture that is changed while its description is written, with and without words from before', async (t) => {
  for (const words of ['Before', '']) {
    const page = pageOfTexts(), me = await own(t, [], page), { editor } = me;
    editor.apply({ op: 'patch-block', id: 'img', set: { caption: words } }, 'Changed');
    await me.open('img');
    const box = me.box(), seen = watch(editor, box);
    await me.type('New');
    editor.apply({ op: 'patch-block', id: 'img', set: { src: 'https://example.org/other.png' } }, 'Changed');
    assert.deepEqual(await seen(), { out: 0, blurred: 0 });
    const pictures = [...blockOf(editor, 'img').querySelectorAll('img, [role=img]')];
    assert.deepEqual(pictures.map((at) => at.getAttribute('src')), ['https://example.org/other.png']);
    await me.key('Escape');
    assert.equal(editor.section.blocks.find((/** @type {any} */ { id }) => id === 'img').caption, `${words}New`);
  }
});

test('what the author sees stands still when something comes or goes over it', async (t) => {
  const me = await own(t, [], pageOfTexts()), { editor } = me;
  await me.open('p1');
  const box = me.box(), rect = view.Element.prototype.getBoundingClientRect;
  /** @type {any[]} */ const scrolled = [];
  t.after(() => { view.Element.prototype.getBoundingClientRect = rect; });
  // Each block is 100 px high. The author has scrolled 50 px down.
  view.Element.prototype.getBoundingClientRect = function () {
    const at = drawnIds(editor).indexOf(this.closest('[data-block-id]')?.dataset.blockId);
    return { ...rect.call(this), top: at * 100 - 50, bottom: at * 100 + 50 };
  };
  const by = view.scrollBy;
  t.after(() => { view.scrollBy = by; });
  view.scrollBy = (/** @type {any} */ how) => { scrolled.push(how.top); };
  put(editor, 'h1');
  await quiet();
  assert.ok(box === me.box());
  assert.deepEqual(scrolled, [100], 'one block more over it');
  editor.apply({ op: 'remove-block', id: 'q1' }, 'Deleted');
  await quiet();
  assert.deepEqual(scrolled, [100], 'below it nothing moves what is seen');
  editor.apply({ op: 'remove-block', id: 'new' }, 'Deleted');
  assert.deepEqual(scrolled, [100, -100]);
});

test('two editors on one page: each keeps its own open text, and the author stays where they are', async (t) => {
  const me = await own(t, [], pageOfTexts()), other = /** @type {any} */ (doc.createElement('bp-agility'));
  doc.body.append(other);
  Object.assign(other, { fields: pageOfTexts().fields, values: { ingress: 'Value' }, section: pageOfTexts().section });
  other.focusBlock('p1');
  doc.activeElement?.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const theirs = textOf(other, 'p1');
  assert.ok(theirs && doc.activeElement === theirs);
  await me.type('Two');
  const words = theirs.value, seen = watch(other, theirs);
  me.editor.apply({ op: 'patch-block', id: 'q1', set: { text: 'Changed' } }, 'Changed');
  other.apply({ op: 'patch-block', id: 'q1', set: { text: 'Changed too' } }, 'Changed');
  assert.deepEqual(await seen(), { out: 0, blurred: 0 });
  assert.ok(doc.activeElement === theirs && theirs.value === words);
  assert.ok(blockOf(me.editor, 'q1').textContent.includes('Changed'));
});
