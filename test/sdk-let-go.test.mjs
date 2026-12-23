// An app that lets go of the editor the moment it hears that nothing is unsaved (docs/SDK.md). No word may be lost by
// it, wherever the words are just then: in a box, on their way to another, in the page, or in Recovered text.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor } from '@agility/editor';
import { publisher } from '../test-support/barkpark-publish.mjs';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });
const WORDS = 'Words of mine';
// The window is in front: in another one a text stays open when it is left.
document.hasFocus = () => true;

/** @param {any} t */
async function mount(t) {
  const host = document.querySelector('main').appendChild(document.createElement('div'));
  const server = publisher(), app = /** @type {any} */ (await mountAgilityEditor(host, { barkpark: server.options }));
  const { editor } = app;
  /** What is stored is what the server has, at that very moment. */
  const isStored = () => JSON.stringify(server.rows.draft).includes(WORDS);
  let gone = false, given = false;
  /** An error in a listener is nobody's: it is kept, and looked at last. @type {string[]} */ const wrong = [];
  t.after(() => { app.destroy(); host.remove(); });
  const get = (/** @type {string} */ find) => /** @type {any} */ (editor.querySelector(find));
  const box = (id = 'h1') => get(`[data-block-id=${id}] [data-slot=agility-text]`);
  const canvas = get('[data-slot=agility-canvas]');
  /** Nothing says that the app can let go while the words are stored nowhere. */
  const check = (/** @type {string} */ when) => {
    if (gone || app.unsaved) return;
    if (!isStored() && !given) wrong.push(when);
    gone = true;
    app.destroy();
  };
  const key = (/** @type {any} */ at, /** @type {string} */ name) => at.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  return {
    app, editor, server, box, canvas, key, get, wrong,
    /** The app throws the page away. What it then gets is its own to keep, and is in no other place as well. */
    async reopen() {
      const answer = await app.reopen({ discard: true }).catch((/** @type {Error} */ error) => error);
      if (answer instanceof Error) return;
      given = JSON.stringify(answer.discarded).includes(WORDS);
      assert.ok(!given || !get('[data-slot=agility-recovered]'), 'not in Recovered text too');
    },
    write(id = 'h1', words = WORDS) {
      assert.ok(editor.focusBlock(id));
      key(get(`[data-block-id=${id}]`), 'Enter');
      box(id).value = words;
      box(id).dispatchEvent(new Event('input', { bubbles: true }));
    },
    /** From now on the app lets go when it hears that it can. */
    listen() { editor.addEventListener('bp-agility:unsaved', () => check('at the event')); },
    /** Looks at every step on the way, not only when the event comes. */
    async watch(/** @type {() => unknown} */ act) {
      const done = act();
      check('at once');
      for (let i = 0; i < 25; i++) { await null; check(`step ${i}`); }
      await done;
      for (let i = 0; i < 6; i++) { await pause(8); check(`after ${i}`); }
    },
    async save() { await app.save(); check('saved'); assert.ok(isStored() && gone, 'stored, and the app has let go'); },
    press: (/** @type {string} */ type, more = {}) => canvas.dispatchEvent(
      Object.assign(new window.MouseEvent(type, { bubbles: true, cancelable: true, ...more }), { pointerType: 'mouse' })),
    /** Every word is where the author can find it, or stored. */
    found: () => isStored() || given || [box()?.value, JSON.stringify(editor.section),
      get('[data-slot=agility-recovered-note]')?.textContent].some((words) => words?.includes(WORDS)),
  };
}
const no = async () => { throw new Error('No'); };
/** @param {any} p */
async function refused(p) {
  p.editor.accept = no;
  p.write();
  p.key(p.box(), 'Escape');
  await pause(20);
  assert.ok(p.box().title, 'it waits');
}

/** @type {[string, (p: any) => unknown][]} */ const CASES = [
  ['written and not sent, and the canvas is drawn again', async (p) => {
    p.write();
    p.listen();
    await p.watch(() => p.editor.refreshValues());
  }],
  ['the same with an app that answers late', async (p) => {
    p.editor.accept = async () => { await pause(20); return { rev: 'r2' }; };
    p.write();
    p.listen();
    await p.watch(() => p.editor.refreshValues());
  }],
  ['refused, another block is chosen, and the app says no again at once', async (p) => {
    await refused(p);
    p.listen();
    await p.watch(() => p.editor.focusBlock('p1'));
  }],
  ['refused, and the canvas is drawn again during a press', async (p) => {
    await refused(p);
    p.listen();
    await p.watch(() => { p.press('pointerdown'); p.editor.refreshValues(); });
    await p.watch(() => p.press('pointerup'));
  }],
  ['refused, and the press is never let go', async (p) => {
    await refused(p);
    p.listen();
    await p.watch(() => { p.press('pointerdown', { button: 2 }); p.editor.refreshValues(); });
    // They are off the page then, and leaving asks. Any release brings them back.
    assert.equal(p.app.unsaved, true);
    await p.watch(() => p.press('pointerup'));
  }],
  ...['while a letter is being composed', 'while the text waits', 'during a press'].map((when) =>
    /** @type {[string, (p: any) => unknown]} */ ([`reopened ${when}: refused, or the app gets the words`, async (p) => {
      if (when.endsWith('waits')) await refused(p); else p.write();
      if (when.endsWith('composed')) p.box().dispatchEvent(new Event('compositionstart'));
      p.listen();
      await p.watch(() => {
        if (when.endsWith('press')) p.press('pointerdown');
        return p.reopen();
      });
      await p.watch(() => p.press('pointerup'));
    }])),
  ['the page is replaced while a letter is being composed', async (p) => {
    p.write();
    p.box().dispatchEvent(new Event('compositionstart'));
    p.listen();
    await p.watch(() => { p.editor.section = p.server.rows.draft.sections[0]; });
  }],
  ['the page is replaced while the text waits', async (p) => {
    await refused(p);
    p.listen();
    await p.watch(() => { p.editor.section = p.server.rows.draft.sections[0]; });
  }],
  ['the page is replaced during a press', async (p) => {
    p.write();
    p.listen();
    await p.watch(() => { p.press('pointerdown'); p.editor.section = p.server.rows.draft.sections[0]; });
    await p.watch(() => p.press('pointerup'));
  }],
  ['the block is deleted', async (p) => {
    p.write();
    p.listen();
    await p.watch(() => {
      p.editor.section = { ...p.editor.section, blocks: p.editor.section.blocks.slice(1) };
    });
  }],
  ['the document is another one', async (p) => {
    await refused(p);
    p.listen();
    await p.watch(() => p.editor.setAttribute('doc-id', 'another'));
  }],
  ...['Escape', 'Enter'].map((name) => /** @type {[string, (p: any) => unknown]} */ ([`${name} puts it in the page`,
    async (p) => {
      p.write();
      p.listen();
      await p.watch(() => p.key(p.box(), name));
      await p.save();
    }])),
  ['the text is left', async (p) => {
    p.write();
    p.listen();
    await p.watch(() => p.box().blur());
    assert.ok(!p.box(), 'it is closed');
    await p.save();
  }],
  ['the frame is another', async (p) => {
    p.write();
    p.listen();
    await p.watch(() => { p.editor.frame = 'compact'; });
    await p.save();
  }],
];
for (const [what, run] of CASES) test(`an app that lets go when it can: ${what}`, async (t) => {
  const p = await mount(t);
  await run(p);
  assert.deepEqual(p.wrong, [], 'the app was told that nothing is unsaved while the words were stored nowhere');
  assert.ok(p.found(), 'the words are still there');
});

test('of two editors, one that has nothing says nothing for the other', async (t) => {
  const one = await mount(t), two = await mount(t);
  await refused(one);
  one.listen();
  await one.watch(() => { one.press('pointerdown'); one.editor.refreshValues(); two.editor.refreshValues(); });
  assert.deepEqual([one.app.unsaved, two.app.unsaved], [true, false]);
  await one.watch(() => one.press('pointerup'));
  assert.deepEqual(one.wrong, []);
  assert.ok(one.found());
});

test('words the author gives up are no longer unsaved', async (t) => {
  const p = await mount(t);
  await refused(p);
  p.write('p1', 'x');
  p.box().value = '';
  p.key(p.box(), 'Escape');
  p.box('p1').value = '';
  p.key(p.box('p1'), 'Escape');
  await pause(20);
  assert.equal(p.app.unsaved, false);
});
