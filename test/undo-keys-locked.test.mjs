// The keys for Undo and Redo on a page the host has locked, on Agility's own page and in an app, from a block and from
// outside the editor: nothing is undone, and the bar says why, once for each press. Without a browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { view, WAYS } from '../test-support/held-saves.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

const LOCKED = 'This page can’t be edited now.', LOAD = 'Wait for the page to load.';
const KEYS = /** @type {[string, object][]} */ ([['z', { ctrlKey: true }], ['z', { metaKey: true }],
  ['Z', { ctrlKey: true, shiftKey: true }], ['y', { ctrlKey: true }]]);

/** What the bar shows, how often it has read `words` out, and a key pressed at `from`.
 * @param {any} t @param {any} editor */
function bar(t, editor) {
  const { document } = view;
  /** @type {(string | null)[]} */ const read = [];
  const aloud = /** @type {any} */ (document.querySelector('[data-slot=agility-said-aloud]'));
  const watch = new view.MutationObserver((/** @type {any[]} */ list) => {
    for (const { addedNodes } of list) for (const node of addedNodes) read.push(node.textContent);
  });
  watch.observe(aloud, { childList: true });
  t.after(() => watch.disconnect());
  return {
    editor,
    line: () => [...document.querySelectorAll('[data-slot=agility-said-line] > div')]
      .filter((box) => !(/** @type {any} */ (box).hidden)).map((box) => box.firstElementChild?.textContent).join(' '),
    async times(/** @type {string} */ words) {
      await sleep(80);
      return read.filter((one) => one === words).length;
    },
    async key(/** @type {any} */ from, /** @type {string} */ name, /** @type {object} */ props) {
      const event = new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...props });
      from.dispatchEvent(event);
      await settled();
      return event.defaultPrevented;
    },
    block: () => editor.querySelector('[data-block-id=p1]'),
    words: () => editor.section.blocks.map((/** @type {any} */ { text }) => text),
  };
}

const OPEN = {
  async 'Agility’s own page'(/** @type {any} */ t) {
    const p = await ownPage(t, undefined, {}, { sheet: true, header: true });
    await p.write('p1', ' more');
    await p.s.settle();
    return { ...bar(t, p.editor), outside: () => view.document.body, settle: p.s.settle };
  },
  async 'an app'(/** @type {any} */ t) {
    const p = await WAYS['an app'](t);
    await p.open('p1');
    await p.type(' more');
    await p.key('Escape');
    await p.settle();
    return { ...bar(t, p.editor), outside: () => p.editor.parentElement, settle: p.settle };
  },
};

for (const [way, open] of Object.entries(OPEN)) {
  test(`${way}: a key for Undo or Redo on a locked page says that it is locked, once`, async (t) => {
    const p = await open(t), { editor } = p, more = p.words();
    editor.undo();
    await p.settle();
    const was = p.words(), note = p.line();
    ok(note.startsWith('Undid: '), note);
    editor.readOnly = true;
    await settled();
    equal(p.line(), note, 'nothing is said before a key');
    let said = 0;
    for (const from of [p.block, p.outside]) for (const [key, props] of KEYS) {
      const at = `${key} ${JSON.stringify(props)}`;
      ok(await p.key(from(), key, props), at);
      said += 1;
      deepEqual([p.line(), p.words(), await p.times(LOCKED)], [LOCKED, was, said], at);
      ok(await p.key(from(), key, { ...props, repeat: true }), at);
      equal(await p.times(LOCKED), said, `${at}, held down, is one press`);
    }
    ok(editor.querySelector('[data-slot=agility-bar]').contains(editor.querySelector('[data-slot=agility-undo-why]'))
      || way !== 'an app', 'in an app it is in the editor’s own bar');
    editor.readOnly = false;
    await settled();
    ok(!p.line().includes(LOCKED), 'it goes with the lock');
    await p.key(p.block(), 'z', { ctrlKey: true, shiftKey: true });
    await p.settle();
    deepEqual(p.words(), more, 'and the same key works again');
    equal(await p.times(LOCKED), said);
  });
}

test('after the button has said it, a key says it in its place, and not beside it', async (t) => {
  const p = await OPEN['Agility’s own page'](t);
  p.editor.readOnly = true;
  await settled();
  const undo = /** @type {any} */ (view.document.querySelector(
    '[data-slot=toolbar] ui-button[aria-label=Undo] [data-slot=button]'));
  undo.click();
  await settled();
  deepEqual([p.line(), await p.times(LOCKED)], [LOCKED, 1]);
  await p.key(undo, 'z', { ctrlKey: true });
  deepEqual([p.line(), await p.times(LOCKED)], [LOCKED, 2], 'two presses, one line');
});

test('with nothing to redo, and no lock, the key says nothing', async (t) => {
  const p = await OPEN['Agility’s own page'](t), was = p.line();
  for (const from of [p.block, p.outside]) await p.key(from(), 'y', { ctrlKey: true });
  equal(p.line(), was);
  equal(await p.times(LOCKED), 0);
});

test('while Agility’s own page is replaced the key says that it waits for it, until it is there', async (t) => {
  const p = await ownPage(t, undefined, {}, { sheet: true, header: true });
  await p.write('p1', ' more');
  await p.s.settle();
  const seen = bar(t, p.editor);
  await p.reset();
  equal(p.editor.getAttribute('draft-saving'), 'load');
  await seen.key(view.document.body, 'z', { ctrlKey: true });
  equal(await seen.times(LOAD), 1);
  await p.s.settle();
  ok(!seen.line().includes(LOAD), seen.line());
});
