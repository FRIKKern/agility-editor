// An app under contract 0.2 with an empty Image block chosen, for the tests of the first picture there. The app merges
// each patch into the block, as Core does.
import { ok } from 'node:assert/strict';
import { startPage } from '../scripts/lib/start-page.mjs';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { own, quiet, view } from './held-saves.mjs';
import { file, pictures } from './new-picture.mjs';
import { PIXEL, url } from './picture-panel.mjs';

/** @typedef {import('node:test').TestContext} TestContext */
const doc = view.document, PANELS = [{ id: 'block-inspector', mount: mountBlockInspector }];
const GROUP = '[data-slot=agility-block-inspector] [data-block-type=figure]';
/** The address of the file it brings. */ export const SRC = url(PIXEL);
/** What + Block, Image puts in. */
export const EMPTY = { id: 'img', type: 'figure', caption: '' };
export const field = (/** @type {string} */ name) =>
  /** @type {HTMLInputElement} */ (doc.querySelector(`${GROUP} [name=${name}]`));

/** The page with that block chosen, in an app that stores each step as Core does. With `late` it answers when the test
 * says so. `more`: blocks at the end of the page. @param {TestContext} t @param {any} [block]
 * @param {{ contract?: string, late?: boolean, more?: any[] }} [how] */
export async function story(t, block = EMPTY, { contract = '0.2', late = false, more = [] } = {}) {
  const section = /** @type {any} */ (startPage());
  section.blocks = section.blocks.map((/** @type {any} */ each) => each.id === 'img' ? block : each).concat(more);
  const me = pictures(t, await own(t, PANELS, /** @type {any} */ ({ section }))), { editor } = me;
  /** @type {any[]} */ const sent = [], /** @type {any[]} */ errors = [];
  /** @type {((no?: boolean) => void)[]} */ const waiting = [];
  const app = { page: structuredClone(section) };
  let rev = 1;
  // A step nobody answers keeps the panel asking, and the test file never ends, as after a test that failed halfway.
  t.after(() => { for (const answer of waiting.splice(0)) answer(true); });
  if (contract === '0.2') {
    editor.contract = contract;
    editor.accept = async (/** @type {any[]} */ ops) => {
      if (late && await new Promise((done) => waiting.push(done))) throw new Error('No room');
      for (const { id, patch } of JSON.parse(JSON.stringify(ops))) {
        sent.push(patch);
        app.page.blocks = app.page.blocks.map((/** @type {any} */ each) =>
          each.id === id ? { ...each, ...patch } : each);
      }
      return { rev: String(++rev), field_revs: {} };
    };
    editor.section = structuredClone(section);
  }
  editor.addEventListener('bp-agility:error', (/** @type {any} */ { detail }) => errors.push(detail));
  me.replaces();
  editor.focusBlock('img');
  await quiet();
  const now = () => me.block('img');
  return { ...me, now, sent, errors,
    stored: () => app.page.blocks.find((/** @type {any} */ { id }) => id === 'img'),
    async write(/** @type {string} */ name, /** @type {string} */ words) {
      const at = field(name);
      at.focus();
      at.value = words;
      at.setSelectionRange(words.length, words.length);
      at.dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    },
    /** As the author leaves a field for the button. */
    async leave(/** @type {string} */ name) {
      field(name).blur();
      await quiet();
    },
    /** @param {string} way @param {number} [ms] @param {File} [one] */
    async bring(way, ms = 100, one = file()) {
      if (way === 'dropped') return void await me.drop('img', one, ms + 700);
      if (way === 'pasted') {
        editor.focusBlock('img');
        await quiet();
        return void await me.paste([one]);
      }
      const input = /** @type {any} */ (doc.querySelector(`${GROUP} input[type=file]`));
      input.files = [one];
      input.dispatchEvent(new view.Event('change', { bubbles: true }));
      await me.later(ms);
      await quiet();
    },
    /** The app answers the step that waits, or with `at` a later one, and the panel has time to hear of it: `ms`. */
    async answer(no = false, ms = 250, at = 0) {
      ok(waiting.length > at, 'a step waits for the app');
      waiting.splice(at, 1)[0](no);
      if (ms) await me.later(ms);
      await quiet();
    },
    waits: () => waiting.length,
    /** What the panel says of the picture. */
    panel: () => [...doc.querySelectorAll(`${GROUP} [role=alert], ${GROUP} [role=status]`)]
      .filter((/** @type {any} */ node) => !node.hidden).map((node) => node.textContent).filter(Boolean).join(' ') };
}
