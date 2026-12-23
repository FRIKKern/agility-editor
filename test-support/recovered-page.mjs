// The page of refused-page.mjs for texts that have lost their place: the line, the button and the dialog.
import { ok } from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { createM1Page } from '../src/model/m1-page.js';
import { mount, window } from './refused-page.mjs';

export const SOME = 'Some text wasn’t saved.';
export const settled = () => pause(120);
/** The page, with a paragraph that has no place of its own, so that a host's page lets it be deleted. */
function page1() {
  const section = createM1Page();
  for (const { places } of Object.values(section.layout.frames)) delete places?.p1;
  return section;
}
/** The host takes steps that delete a block, and says no to all others. */
const onlyDeletes = async (/** @type {any[]} */ ops) => {
  if (ops[0].op !== 'remove-block') throw new Error('No');
  return { rev: `r${Math.random()}` };
};

/** @param {import('node:test').TestContext} t */
export function open(t) {
  const page = mount(t), { el, find } = page;
  el.section = page1();
  const slot = () => find('agility-recovered')?.querySelector('[data-slot=button]') ?? null;
  const dialog = () => el.querySelector('ui-dialog');
  const button = (/** @type {string} */ name, at = 0) =>
    [...dialog().querySelectorAll('button')].filter(({ textContent }) => textContent === name)[at];
  return {
    ...page, slot, dialog, button,
    line: () => page.seen('agility-recovered-note') && find('agility-recovered-note').dataset.said,
    show() { slot().click(); },
    close() {
      dialog().open = false;
      dialog().dispatchEvent(new window.CustomEvent('openchange', { detail: { value: false } }));
    },
    /** Why and words of each text in the open dialog. */
    texts: () => [...dialog().querySelectorAll('section')].map(section => [section.querySelector('h3').textContent,
      section.querySelector('[data-slot=agility-recovered-text]')?.textContent ?? section.textContent]),
    async refused(/** @type {string} */ id, /** @type {string} */ words) {
      el.accept = onlyDeletes;
      page.open(id, words);
      await settled();
      page.key(id === 'a1' ? 'Enter' : 'Escape');
      await settled();
      ok(page.box(id), `${id} waits`);
    },
    asks() {
      const event = new window.Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    },
  };
}
