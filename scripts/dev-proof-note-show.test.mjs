// Every line of the Web Proof's note that names a block has Show, as Email's and Terminal's rows do, in headless
// Chrome against the dev server at 1440 and 390, light and dark. After Check page on a page with a link with no URL,
// a field with no value and a heading in its starter words, each of those three lines has Show. The note's Show
// buttons are one Tab stop: one Tab from the result enters at the first, with its ring, the next leaves the note, and
// Home and Down reach each Show, with its ring. Enter on it selects the block and puts focus, with its ring, on the
// field that fixes it; so does a pointer press. Back to Proof returns to that Show, which then holds the stop. Set
// AGILITY_PROOF_NOTE_SHOW_CAPTURES to a folder to save each look there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { pressWhenStill } from '../test-support/chrome-env.mjs';
import { FOCUS_BOX } from '../test-support/focus-box.mjs';
import { keyboard, SHIFT } from '../test-support/dev-editor-tab.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { prove } from './dev.mjs';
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
/** The Proof's state once a check has ended. @param {string} state */
const checked = (state) => !/^(Not checked|Checking)/.test(state);
const PANEL = '[aria-labelledby=proof-label]';
const BACK = '[data-slot=agility-difference-return]:not([hidden]) [data-slot=button]';
const SELECTED = '[data-slot=agility-block][aria-selected=true]';

test('each Proof line that names a block has Show, which lands on the field that fixes it',
  { timeout: 300000, skip: !findChrome() }, async (t) => {
    const look = await lookTab(t, blocks, CAPTURES, { prove });
    const { evaluate, open, view, capture } = look;
    const { press: key } = keyboard(look); // Enter, Tab and the arrows as a person types them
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
      await until(() => evaluate(`!${query('#check')}.hasAttribute('disabled')`), Boolean);
      await evaluate(`${query('#check [data-slot=button]')}.focus()`);
      await key('Enter');
      await until(() => evaluate(`${query('#proof-state')}.textContent`), checked);
      await until(() => evaluate(`!${query('[data-slot=agility-surface-parity]')}.hasAttribute('aria-busy')`), Boolean);
      await until(() => evaluate(`${query(NOTE)}.textContent`), (note) => /starter words/.test(note));
      await evaluate(PAINT);
      await capture(`proof-${at}`, PANEL);

      const names = [];
      for (const { start } of LINES) names.push(await showOn(start));
      deepEqual(names.map((name) => /^Show .+ on the Web canvas$/.test(name)), [true, true, true],
        `${at}: each line has Show naming its block: ${JSON.stringify(names)}`);

      // One Tab from the result enters the note at its first Show, with its ring; the next Tab leaves the note, and
      // Shift+Tab comes back to the same Show.
      const shows = await evaluate(`[...document.querySelectorAll(${JSON.stringify(`${NOTE} [data-slot=button]`)})]
        .map((show) => show.getAttribute('aria-label'))`);
      ok(names.every((name) => shows.includes(name)) && shows.length === 5, `${at}: ${JSON.stringify(shows)}`);
      await evaluate(`${query('#proof-status')}.focus()`);
      await key('Tab');
      const entered = await evaluate(FOCUS_BOX);
      deepEqual([entered.name, entered.ring, entered.whole], [shows[0], true, true],
        `${at}: one Tab enters the note: ${JSON.stringify(entered)}`);
      await key('Tab');
      ok(await evaluate(`!document.activeElement.closest(${JSON.stringify(NOTE)})`), `${at}: the next Tab leaves`);
      await key('Tab', SHIFT);
      equal((await evaluate(FOCUS_BOX)).name, shows[0], `${at}: Shift+Tab comes back to the stop`);

      for (const [index, { id, field }] of LINES.entries()) {
        const show = `${NOTE} [data-slot=button][aria-label=${JSON.stringify(names[index])}]`;
        const label = () => evaluate(`document.activeElement?.getAttribute('aria-label')`);
        /** Where focus went once it is on `field`: the selected block and the focused field's box. */
        const landed = async () => {
          await until(label, (name) => name === field);
          await evaluate(PAINT);
          return { ...await evaluate(FOCUS_BOX), selected: await evaluate(`${query(SELECTED)}?.dataset.blockId`) };
        };

        // By keys: Home, then Down to this Show, with its ring; Enter lands on the field with its ring; Enter on Back
        // to Proof returns to that Show, which then holds the note's one Tab stop.
        await key('Home');
        for (let step = 0; step < shows.indexOf(names[index]); step++) await key('ArrowDown');
        const reached = await evaluate(FOCUS_BOX);
        deepEqual([reached.name, reached.ring, reached.whole], [names[index], true, true],
          `${at}: the arrows reach it: ${JSON.stringify(reached)}`);
        await key('Enter');
        const keyed = await landed();
        deepEqual([keyed.selected, keyed.name, keyed.ring, keyed.whole], [id, field, true, true],
          `${at} by keys: ${JSON.stringify(keyed)}`);
        if (index === 1) await capture(`show-lands-${at}`, '.inspector');
        await evaluate(`${query(BACK)}.focus()`);
        await key('Enter');
        await until(label, (name) => name === names[index]);
        equal(await evaluate(`document.activeElement.getAttribute('tabindex')`), '0', `${at}: it holds the stop`);

        // By pointer, pressed once it holds still: the block is selected and focus is on the field, whole.
        await evaluate(`${query(show)}.scrollIntoView({ block: 'center' })`);
        await pressWhenStill(look, show, { name: names[index] });
        const pressed = await landed();
        deepEqual([pressed.selected, pressed.name, pressed.whole], [id, field, true],
          `${at} by pointer: ${JSON.stringify(pressed)}`);
        t.diagnostic(`${at} ${names[index]}: pressed, the field's ring ${pressed.ring ? 'shows' : 'does not show'}`);
        await evaluate(`${query(BACK)}.scrollIntoView({ block: 'center' })`);
        await pressWhenStill(look, BACK, { name: 'Back to Proof' });
        await until(label, (name) => name === names[index]);
        ok(await evaluate(`document.activeElement.closest(${JSON.stringify(NOTE)}) !== null`), at);
      }
    }
  });
