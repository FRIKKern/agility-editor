// The publish panel over a Barkpark that can publish, mounted beside an editor as an app does it.
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor, mountPublishPanel } from '@agility/editor';
import { publisher } from './barkpark-publish.mjs';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org' });
export const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser, MutationObserver } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, MutationObserver,
  CSS: { escape: (/** @type {string} */ id) => id } });

/** @param {any} t @param {Parameters<typeof publisher>[0]} [setup] @param {boolean} [checked] */
export async function mountPanel(t, setup, checked = true) {
  const server = publisher(setup), host = document.createElement('div'), place = document.createElement('div');
  document.body.append(host, place);
  const app = /** @type {any} */ (await mountAgilityEditor(host, { barkpark: server.options }));
  const check = () => app.editor.setProof({ status: 'pass', rev: app.editor.rev });
  if (checked) check();
  let published = 0;
  const panel = mountPublishPanel(app, place, { onPublished: () => { published += 1; } });
  t.after(() => { panel.destroy(); app.destroy(); host.remove(); place.remove(); });
  const status = /** @type {any} */ (place.querySelector('[role=status]'));
  const buttons = () => [...place.querySelectorAll('ui-button')].filter((button) => !button.closest('[hidden]'))
    .map((button) => button.getAttribute('aria-label'));
  const press = async (/** @type {string} */ label) => {
    const button = place.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`);
    assert.ok(button && !button.closest('[hidden]') && !button.closest('[disabled]'), label);
    button.click();
    for (let i = 0; i < 50 && /…$/.test(status.textContent); i += 1) await pause(5);
  };
  const write = async (/** @type {string} */ text) => {
    assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Edited'));
  };
  const items = () => [...place.querySelectorAll('li')].map((item) => item.textContent);
  return { server, app, place, status, buttons, press, write, check, items, published: () => published };
}
export const LOOK = 'See what changes', SEND = 'Publish now', STOP = 'Don’t publish';
