// An address typed without https:// in the link field on the page, in a real Chrome: it is completed where the author
// sees it, the field says how to use it, and it stays off the words. The rule itself is in src/core/web-address.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { CTRL, writing } from '../test-support/rich-writing.mjs';
import { findChrome } from './lib/chrome.mjs';

const options = { skip: !findChrome(), timeout: 90000 };
const FIELD = `document.querySelector('bp-agility [role=dialog]')`, FULL = 'https://market.example/map';
/** The address, what is said under it, and whether the field covers the marked words or leaves the window. */
const SEEN = `(() => { const field = ${FIELD}; if (!field) return null; const f = field.getBoundingClientRect();
  const marks = [...document.querySelectorAll('bp-agility > div > div')].filter((n) => n.style.backdropFilter)
    .map((n) => n.getBoundingClientRect());
  const said = [...field.querySelectorAll('[role=status], [role=alert]')].filter((n) => n.checkVisibility());
  return { value: field.querySelector('input').value, said: said.map((n) => n.textContent).filter(Boolean),
    focused: document.activeElement === field.querySelector('input'), marked: marks.length,
    clear: marks.every((m) => f.top >= m.bottom || f.bottom <= m.top) && f.top >= 0 && f.bottom <= innerHeight }; })()`;
const NOTE = [`Added https:// to the start: ${FULL}`, 'Press Enter or Add link to use it.'];
const button = (/** @type {string} */ name) => `[...${FIELD}.querySelectorAll('[data-slot=button]')]
  .find((b) => b.textContent.trim() === '${name}')`;

/** The first word selected, and the link field open on it. @param {import('node:test').TestContext} t */
async function linking(t, scheme = /** @type {'light' | 'dark'} */ ('light')) {
  const page = await writing(t, 1440, scheme, 'Stalls are on the map here.'), { evaluate, press, move, open } = page;
  await page.loaded();
  await open(1);
  await move('Home', 1);
  await move('ArrowRight', 6, SHIFT);
  await press('k', CTRL);
  await until(() => evaluate(`!!${FIELD}`), 'the link field');
  return page;
}
/** @param {any} block */
const links = (block) => (block.content?.blocks[0].content ?? []).flatMap((/** @type {any} */ run) =>
  run.marks.filter((/** @type {any} */ m) => m.href).map((/** @type {any} */ m) => [run.text, m.href]));

for (const scheme of /** @type {const} */ (['light', 'dark'])) for (const how of ['Enter', 'Add link'])
  test(`market.example/map with ${how}, ${scheme}`, options, async (t) => {
    const page = await linking(t, scheme), { evaluate, press, type, pressOn, block, shot } = page;
    const go = () => how === 'Enter' ? press('Enter') : pressOn(button('Add link'));
    await type('market.example/map');
    await go();
    await sleep(200);
    assert.deepEqual(await evaluate(SEEN),
      { value: FULL, said: NOTE, focused: true, marked: 1, clear: true });
    await shot(`link-field-completed-${how === 'Enter' ? 'key' : 'press'}`);
    await go();
    await until(() => evaluate(`!${FIELD}`), 'the field to close');
    await press('Escape');
    await until(async () => links(await block()).length, 'the link');
    assert.deepEqual(links(await block()), [['Stalls', FULL]]);
  });

test('typing on takes the notes away, and an address that cannot be completed is answered as before', options,
  async (t) => {
    const { evaluate, press, type } = await linking(t);
    await type('market.example/map');
    await press('Enter');
    await sleep(200);
    await type('s');
    assert.deepEqual(await evaluate(SEEN), { value: `${FULL}s`, said: [], focused: true, marked: 1, clear: true });
    await press('a', CTRL);
    await type('map');
    await press('Enter');
    await sleep(200);
    const { value, said } = await evaluate(SEEN);
    assert.equal(value, 'map');
    assert.equal(said.length, 1);
    assert.doesNotMatch(said[0], /Added|Press Enter/);
  });
