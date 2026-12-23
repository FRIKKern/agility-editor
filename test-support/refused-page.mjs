// The real editor in a page of its own, for texts that aren't taken: what the bar shows, what is read out, and the
// presses and words of an author.
import { ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as pause } from 'node:timers/promises';
import { sayKey } from '../src/element/key-note.js';
import { createM1Page } from '../src/model/m1-page.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
export const { window } = new JSDOM('<main tabindex="0"></main>', { pretendToBeVisual: true });
export const { document } = window;
const { HTMLElement, customElements, Event, CustomEvent, KeyboardEvent } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, CSS: { escape: id => id } });
// Words are fitted only where they have a height, and what is covered has none.
Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() {
  return this.closest('[hidden]') ? 0 : 20; } });
await import('../src/element/bp-agility.js');

/** Waits until `ready` holds. @param {() => unknown} ready @param {string} what */
export async function until(ready, what) {
  for (let end = Date.now() + 5000; !ready(); await pause(5)) ok(Date.now() < end, what);
}
export const refusals = (/** @type {string[]} */ heard) => heard.filter(words => /not saved/.test(words));

/** @param {import('node:test').TestContext} t */
export function mount(t) {
  const el = /** @type {any} */ (document.createElement('bp-agility'));
  document.body.append(el);
  t.after(() => el.remove());
  el.section = createM1Page();
  const find = slot => el.querySelector(`[data-slot=${slot}]`);
  /** What the part for `slot` shows; '' where it is covered or silent. */
  const seen = slot => find(slot)?.parentElement.hidden ? '' : find(slot)?.textContent ?? '';
  /** @type {string[]} */ const heard = [];
  const key = name => document.activeElement.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  const box = id => el.querySelector(`[data-block-id="${id}"] [data-slot=agility-text]`);
  return {
    el, find, seen, heard, key, box, why: () => seen('agility-not-taken'), note: () => seen('agility-key-note'),
    /** Each test begins with keys: what was used last is remembered for the page. */
    pick(id) {
      el.focusBlock(id);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    },
    open(id, words) {
      this.pick(id);
      key('Enter');
      this.type(id, words);
    },
    type(id, words) {
      box(id).value = words;
      box(id).dispatchEvent(new Event('input', { bubbles: true }));
    },
    /** Until all that was said before has been read: what is said last is read last. */
    async heardAll() {
      sayKey(find('agility-canvas'), 'The last words.');
      await until(() => heard.includes('The last words.'), 'the last words are read');
      return heard.filter(words => words !== 'The last words.');
    },
    listen() {
      const watch = new window.MutationObserver(records => records.forEach(({ addedNodes }) =>
        addedNodes.forEach(node => heard.push(node.textContent))));
      watch.observe(find('agility-said-aloud'), { childList: true });
      t.after(() => watch.disconnect());
    },
  };
}
