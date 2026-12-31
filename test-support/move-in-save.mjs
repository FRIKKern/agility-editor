// An app under contract 0.2 that takes its time to answer (`accept`). A save is on its way, the author moves a block,
// and the save can end before the app has answered (test/move-in-save.test.mjs, test/move-in-save-keeps.test.mjs).
import assert from 'node:assert/strict';
import { mountAgilityEditor } from '@agility/editor';
import { publisher } from './barkpark-publish.mjs';
import { initialPage, service } from './field-flow-service.mjs';
import { quiet, view } from './held-saves.mjs';

export const old = [1, 2, 4, 12], moved = [1, 3, 4, 13];
export const yes = (/** @type {string} */ rev) => ({ rev, field_revs: { title: rev } });
export const area = (/** @type {any} */ section) => section.layout.frames.wide.places.h1.area;
/** Another page, with blocks of the same ids. */
export function otherPage() {
  const [section] = initialPage().sections;
  section.blocks[0].text = 'Replacement';
  return section;
}

/** jsdom has no layout: the canvas gets the measures of its grid, and the block those of its place.
 * @param {any} canvas @param {any} block @param {number} [far] how far to the right, in px. A column is 40.
 * @param {boolean} [altKey] whether Alt is held: it is copied */
export function drag(canvas, block, far = 40, altKey = false) {
  Object.assign(canvas.style, { gridTemplateColumns: '30px '.repeat(24), gridTemplateRows: '30px '.repeat(8),
    columnGap: '10px', rowGap: '10px', border: '0px solid' });
  /** @type {number | null} */ let held = null;
  Object.assign(canvas, { getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: (/** @type {number} */ n) => { held = n; }, releasePointerCapture: () => { held = null; },
    hasPointerCapture: (/** @type {number} */ n) => held === n });
  block.getBoundingClientRect = () => ({ left: 40, top: 0, width: 390, height: 110 });
  const send = (/** @type {any} */ target, /** @type {string} */ type, /** @type {number} */ clientX) =>
    target.dispatchEvent(Object.assign(new view.Event(type, { bubbles: true, cancelable: true }),
      { isPrimary: true, button: 0, pointerId: 7, clientX, clientY: 55, altKey }));
  send(block, 'pointerdown', 100);
  send(canvas, 'pointermove', 100 + far);
  send(canvas, 'pointerup', 100 + far);
}

/** The ways to move a block one column to the right. */
export const WAYS = /** @type {const} */ (['pointer', 'Space', 'Alt+arrow']);

/** The save is on its way, or a publish (`publishes`), and nothing is moved yet.
 * @param {import('node:test').TestContext} t @param {boolean} [publishes] @param {any} [page] another to start from */
export async function saving(t, publishes = false, page = undefined) {
  const db = /** @type {any} */ (publishes ? publisher() : service(page));
  const sent = Promise.withResolvers(), save = Promise.withResolvers();
  const answer = Promise.withResolvers(), root = view.document.createElement('main');
  view.document.body.replaceChildren(root);
  let holds = false;
  const request = async (/** @type {any} */ url, /** @type {any} */ init) => {
    if (holds && init?.method === 'POST') { sent.resolve(undefined); await save.promise; }
    return db.options.request(url, init);
  };
  const app = await mountAgilityEditor(root, { barkpark: { ...db.options, request } });
  t.after(() => app.destroy());
  app.setViewport('wide');
  const editor = /** @type {any} */ (app.editor);
  editor.contract = '0.2';
  editor.accept = () => yes('prior');
  assert.ok(editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'Edited' } }));
  await quiet();
  /** @type {any} */ let review;
  if (publishes) {
    await app.save();
    editor.setProof({ status: 'pass', rev: editor.rev });
    review = await app.reviewPublish();
  }
  holds = true;
  const saves = publishes ? app.publish(review) : app.save();
  await sent.promise;
  /** @type {{ ops: any[], fence: any }[]} */ const asked = [];
  /** @type {string[]} */ const heard = [];
  /** @type {any[]} */ const events = [];
  editor.accept = (/** @type {any[]} */ ops, /** @type {any} */ fence) => {
    asked.push({ ops, fence });
    return answer.promise;
  };
  for (const name of ['ops', 'error'])
    editor.addEventListener(`bp-agility:${name}`, (/** @type {any} */ event) => events.push(event.detail));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = async () => { for (let i = 0; i < 3; i++) { await quiet(); t.mock.timers.tick(150); } await quiet(); };
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const block = (id = 'h1') => canvas.querySelector(`[data-block-id=${id}]`);
  const aloud = editor.querySelector('[data-slot=agility-said-aloud]');
  const ear = new view.MutationObserver((changes) => {
    for (const { addedNodes } of changes) for (const one of addedNodes) heard.push(one.textContent ?? '');
  });
  ear.observe(aloud, { childList: true });
  t.after(() => ear.disconnect());
  const focused = () => /** @type {any} */ (view.document.activeElement);
  const key = (/** @type {string} */ name, how = {}, type = 'keydown') => focused().dispatchEvent(
    new view.KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, ...how }));
  return {
    app, db, editor, canvas, block, asked, heard, events, flush, focused, key,
    drag: (/** @type {number} */ far) => drag(canvas, block(), far),
    /** Whether the hand has a block, or a picture of it (held-blocks.js). */
    held: () => Boolean(editor.querySelector('[data-held]')),
    /** @param {string} way one of WAYS */
    async move(way) {
      editor.focusBlock('h1');
      block().focus();
      if (way === 'pointer') drag(canvas, block());
      if (way === 'Space') { key(' '); key('ArrowRight'); await flush(); key(' '); }
      if (way === 'Alt+arrow') { key('ArrowRight', { altKey: true }); key('Alt', {}, 'keyup'); }
      await flush();
      assert.equal(asked.length, 1, 'the app is asked');
      assert.deepEqual(asked[0].ops.map(({ op, id, area: to }) => [op, id, to]), [['place', 'h1', moved]]);
    },
    /** Opens a text with Enter and writes at its end, as a browser takes the keys. While a step waits, the editor keeps
     * the letters itself until the text can open. */
    async write(/** @type {string} */ id, /** @type {string} */ words) {
      editor.focusBlock(id);
      await flush();
      key('Enter');
      await flush();
      for (const letter of words) {
        const box = focused();
        if (!key(letter)) continue;
        assert.equal(box.localName, 'textarea', 'the letter has a text to go in');
        box.setRangeText(letter, box.selectionStart, box.selectionEnd, 'end');
        box.dispatchEvent(new view.Event('input', { bubbles: true }));
      }
      await flush();
    },
    /** The save ends. `rests`: and then time goes by. */
    async saved(rests = true) {
      save.resolve(undefined);
      const page = await saves;
      if (rests) await flush();
      return page;
    },
    /** The app answers what it was asked. @param {string} how */
    async answers(how) {
      if (how === 'yes') answer.resolve(yes('move')); else answer.reject(new Error('No room'));
      await flush();
    },
    /** Where the block is: in the page, on the screen and in what is stored. */
    places: () => ({ page: area(editor.section), seen: block().dataset.area.split(',').map(Number),
      stored: area((db.page ?? db.rows.published).sections[0]) }),
    /** What is read out at once, for what couldn't be done. */
    alert: () => editor.querySelector('[data-slot=agility-status]')?.textContent ?? '',
    /** What stands in the bar. */
    bar: () => [...editor.querySelector('[data-slot=agility-said-line]').children]
      .filter((line) => !line.hidden).map((line) => line.firstElementChild.textContent).join(' '),
    text: (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ at) => at.id === id).text,
  };
}
