// The editor page, looks and focus checks the focus-scroll tests share (scripts/dev-focus-scroll.test.mjs and
// scripts/dev-bar-undo-reach.test.mjs): four blocks, a look at a width and theme, and a whole, ringed focus.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { START_IMAGE } from '../scripts/lib/start-page.mjs';
import { keyboard } from './dev-editor-tab.mjs';
import { query } from './look-tab.mjs';

export const CAPTURES = process.env.AGILITY_FOCUS_CAPTURES;
export const EDITOR = query('bp-agility');
export const READY = `${EDITOR}?.readOnly === false`;
export const button = (label) => `ui-button[aria-label="${label}"] [data-slot=button]`;
export const block = (id) => `[data-slot=agility-block][data-block-id=${id}]`;
const HEAD = {
  id: 'main', type: 'heading', heading: 'Trail guide', level: 1, wide: [1, 1, 3, 12], compact: [1, 1, 3, 9],
};
const NOTES = {
  id: 'notes', type: 'heading', heading: 'Trail notes', level: 3, wide: [3, 1, 5, 12], compact: [3, 1, 5, 9],
};
const IMAGE = {
  id: 'ridge', type: 'figure', src: START_IMAGE, label: 'Image',
  wide: [5, 1, 12, 12], compact: [5, 1, 15, 9],
};
const ACTION = {
  id: 'action', type: 'action', label: 'Open map', href: '#s1',
  wide: [12, 1, 16, 9], compact: [15, 1, 19, 9],
};
export const CANVAS = [HEAD, NOTES, IMAGE, ACTION];

export async function open(look, width, theme) {
  const { evaluate } = look;
  const height = width === 390 ? 844 : 900;
  await look.view(width, theme, height);
  await look.open('/', READY, theme);
  await evaluate('document.fonts.ready.then(() => true)');
  deepEqual(await evaluate('[innerWidth, innerHeight, document.documentElement.dataset.colorScheme]'),
    [width, height, theme]);
  if (process.env.CI_FONT === '1') ok(await evaluate(`getComputedStyle(${EDITOR}).fontFamily.includes('Verdana')`));
}

export async function shot(look, name) {
  await look.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
  if (!CAPTURES) return;
  const { data } = await look.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(data, 'base64'));
}

export async function tabTo(look, selector, modifiers = 0) {
  const { press } = keyboard(look);
  for (let step = 0; step < 32; step++) {
    if (await look.evaluate(`document.activeElement === ${query(selector)}`)) return;
    await press('Tab', modifiers);
  }
  equal(await look.evaluate('document.activeElement.outerHTML.slice(0, 160)'), selector, 'Tab reaches the control');
}

export async function visibleFocus(look, selector) {
  const state = await look.evaluate(`(() => {
    const node = document.activeElement;
    const { left, right, top, bottom } = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return {
      focused: node.matches(${JSON.stringify(selector)}) && node.matches(':focus-visible'),
      ring: style.boxShadow !== 'none' || (style.outlineStyle !== 'none' && style.outlineColor !== 'rgba(0, 0, 0, 0)'),
      visible: left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight &&
        [top + 2, bottom - 2].every((y) => node.contains(document.elementFromPoint((left + right) / 2, y))),
    };
  })()`);
  deepEqual(state, { focused: true, ring: true, visible: true }, selector);
}
