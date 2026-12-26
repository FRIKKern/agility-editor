// An app that has said no late to a title, a heading or a caption with lines written below it, and an author who writes
// on before the next answer (test/letters-where-clicked.test.mjs, test/letters-line-changed.test.mjs).
import { deepEqual } from 'node:assert/strict';
import { later, slow } from './slow-app.mjs';

export const FIRST = 'The first boats go out.', ALL = 'Nets!\nold boats\nred nets';
const TITLE = { id: 'h1', type: 'heading', level: 1, heading: 'Nets' };
const BODY = { id: 'p1', type: 'paragraph', text: FIRST };
const PIER = { id: 'h1', type: 'figure', src: 'https://a.example/a.png', alt: 'A pier', caption: 'Nets' };
/** @type {[string, any[], string[]][]} the page, and the words over the text it is about */
export const PAGES = [['the title', [TITLE, BODY], []], ['a heading', [{ ...TITLE, level: 2 }, BODY], []],
  ['a caption', [{ ...TITLE, id: 'h0', heading: 'Top' }, PIER, BODY], ['Top']]];

/** The app has said no to `ALL`, and the author has pressed Escape in "old boats".
 * @param {any} t @param {any[]} blocks */
export async function escaped(t, blocks) {
  const me = await slow(t, blocks);
  const no = async () => { me.fail('no'); await me.answer(); await later(); me.fail(''); };
  const all = { ...me, no,
    type: async (/** @type {string} */ letters) => { for (const letter of letters) await me.press(letter); },
    /** A click: the press, the caret and the release.
     * @param {string} words @param {number} [at] @param {number} [to] */
    click(words, at = words.length, to = at) {
      me.event('pointerdown');
      const from = me.box().value.lastIndexOf(words);
      me.box().setSelectionRange(from + at, from + to);
      me.event('pointerup');
    },
    /** An arrow, Home or End as a browser takes it. */
    async go(/** @type {string} */ key, /** @type {number} */ at) {
      await me.key(key);
      me.box().setSelectionRange(at, at);
    },
    /** As a browser takes it: a line break, where the editor leaves it alone. */
    async enter() {
      const box = me.box(), ev = await me.press('Enter');
      if (!ev.defaultPrevented && box === me.box()) await me.type('\n');
    },
    /** Everything is sent and answered. */
    async sent() {
      for (let i = 0; i < 4; i++) { await me.all(); if (me.boxes().length) await me.key('Escape'); }
      deepEqual(me.boxes(), []);
      return me.texts();
    } };
  await all.open('h1');
  await all.type('!');
  for (const line of ['old boats', 'red nets']) { await all.press('Enter'); await all.type(line); }
  await no();
  deepEqual(me.boxes(), [ALL]);
  me.box().setSelectionRange(10, 10);
  await me.key('Escape');
  return all;
}

/** Somebody else, or the app as it stores it, makes the paragraph `was` into `now` as the next yes comes.
 * @param {any} editor @param {string} was @param {string} now */
export function changes(editor, was, now) {
  editor.addEventListener('bp-agility:ops', () => {
    const { accept, section } = editor;
    const { id, heading } = section.blocks.findLast((/** @type {any} */ at) => (at.text ?? at.heading) === was);
    editor.accept = null;
    editor.apply({ op: 'patch-block', id, set: { [heading ? 'heading' : 'text']: now } }, 'Changed');
    editor.accept = accept;
  }, { once: true });
}
