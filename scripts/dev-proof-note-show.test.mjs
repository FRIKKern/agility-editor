// Every line of the Web Proof's note that names a block has Show, as Email's and Terminal's rows do, in headless
// Chrome against the dev server at 1440 and 390, light and dark. After Check page on a page with a link with no URL,
// a field with no value and a heading in its starter words, each of those three lines has Show: Tab reaches it from
// the result with its ring, and a press selects the block and puts focus, with its ring, on the field that fixes
// it. Back to Proof returns to that Show. Set AGILITY_PROOF_NOTE_SHOW_CAPTURES to a folder to save each look there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { pressWhenStill } from '../test-support/chrome-env.mjs';
import { FOCUS_BOX } from '../test-support/focus-box.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { PAINT } from './lib/keyboard-journey.mjs';

const CAPTURES = process.env.AGILITY_PROOF_NOTE_SHOW_CAPTURES;
const blocks = [
  { id: 'title', type: 'heading', heading: 'Write a heading', level: 1 },
  { id: 'intro', type: 'paragraph', text: 'Seasonal notes from the garden.', binding: { field: 'intro' } },
  { id: 'empty-link', type: 'action', label: 'Read the growing guide' },
  { id: 'dead-link', type: 'action', label: 'Visit the seed library', href: '#gone' },
  { id: 'bad-img', type: 'figure', src: 'javascript:alert(1)', caption: 'A refused picture', alt: 'Refused' },
].map((block, row) => ({ ...block, wide: [row + 1, 1, row + 2, 13], compact: [row + 1, 1, row + 2, 9] }));

/** The three lines that had no Show: how each starts, its block, and the field Show lands on. */
const LINES = [
  { start: 'intro has no value yet.', id: 'intro', field: 'Document field' },
  { start: 'Action “Read the growing guide” has no URL yet.', id: 'empty-link', field: 'Link URL' },
  { start: 'Heading “Write a heading” still says its starter words.', id: 'title', field: 'Heading' },
];
const NOTE = '#proof-surfaces';
const PANEL = '[aria-labelledby=proof-label]';
const BACK = '[data-slot=agility-difference-return]:not([hidden]) [data-slot=button]';

test('each Proof line that names a block has Show, which lands on the field that fixes it',
  { timeout: 300000, skip: !findChrome() }, async (t) => {
    const look = await lookTab(t, blocks, CAPTURES);
    const { evaluate, open, view, key, capture } = look;
    /** The Show on the note's line that starts with `start`: its accessible name, or '' when the line has none. */
    const showOn = (start) => evaluate(`(() => {
      const lines = [...document.querySelectorAll(${JSON.stringify(`${NOTE} p`)})]
        .filter((line) => line.firstChild?.textContent.startsWith(${JSON.stringify(start)}));
      if (lines.length !== 1) return 'lines: ' + lines.length;
      return lines[0].querySelector('[data-slot=button]')?.getAttribute('aria-label') ?? '';
    })()`);

    for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [390, 'light'], [390, 'dark']]) {
      const at = `${width}-${theme}`;
      await view(width, theme, 900);
      await look.seed(blocks);
      await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
      await evaluate(`${query('#check [data-slot=button]')}.focus()`);
      await key('Enter');
      await until(() => evaluate(`!/Not checked|Checking/.test(${query('#proof-state')}.textContent)
        && !${query('[data-slot=agility-surface-parity]')}.hasAttribute('aria-busy')
        && ${query(NOTE)}.textContent.includes('starter words')`), Boolean);
      await evaluate(PAINT);
      await capture(`proof-${at}`, PANEL);

      const names = [];
      for (const { start } of LINES) names.push(await showOn(start));
      deepEqual(names.map((name) => /^Show .+ on the Web canvas$/.test(name)), [true, true, true],
        `${at}: each line has Show naming its block: ${JSON.stringify(names)}`);

      // From the result, Tab reaches each of the three, with its ring.
      await evaluate(`${query('#proof-status')}.focus()`);
      const rings = new Map();
      for (let step = 0; step < 12 && rings.size < names.length; step++) {
        await key('Tab');
        const box = await evaluate(FOCUS_BOX);
        if (names.includes(box.name)) rings.set(box.name, box.ring && box.whole);
      }
      deepEqual(names.map((name) => rings.get(name)), [true, true, true], `${at}: Tab reaches each Show, ringed`);

      for (const [index, { id, field }] of LINES.entries()) {
        const show = `${NOTE} [data-slot=button][aria-label=${JSON.stringify(names[index])}]`;
        await evaluate(`${query(show)}.scrollIntoView({ block: 'center' })`);
        await pressWhenStill(look, show, { name: names[index] });
        await until(() => evaluate(`document.activeElement?.getAttribute('aria-label')`), (name) => name === field);
        await evaluate(PAINT);
        const landed = await evaluate(FOCUS_BOX);
        equal(await evaluate(`${query('[data-slot=agility-block][aria-selected=true]')}?.dataset.blockId`), id, at);
        deepEqual([landed.name, landed.ring, landed.whole], [field, true, true], `${at}: ${JSON.stringify(landed)}`);
        if (index === 1) await capture(`show-lands-${at}`, '.inspector');
        await evaluate(`${query(BACK)}.scrollIntoView({ block: 'center' })`);
        await pressWhenStill(look, BACK, { name: 'Back to Proof' });
        await until(() => evaluate(`document.activeElement?.getAttribute('aria-label')`),
          (name) => name === names[index]);
        ok(await evaluate(`document.activeElement.closest(${JSON.stringify(NOTE)}) !== null`), at);
      }
    }
  });
