// A blocked Web proof in plain words: each issue names its block in a sentence, with Show landing on the field that
// fixes it, and the reader notes (starter words) stay. A new author's first heading on a page with no title is the
// page's main heading, so the proof does not block on it.
// Set AGILITY_PROOF_PLAIN_CAPTURES to save the Proof at 390 and 1280 px, light and dark.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_PROOF_PLAIN_CAPTURES;
const PANEL = '[aria-labelledby=proof-label]';
const CHECK = '#check [data-slot=button]';
const SHOW = '#proof-issues [data-slot=button]';
const TRIGGER = '[data-slot=agility-block-popover] ui-popover-trigger:defined button';
const LAWS = /skipped-heading-level|missing-alt|clipped-text|focal-outside-crop|box-outside-section|warning/i;

const place = (block, index) =>
  ({ ...block, wide: [index + 1, 1, index + 2, 16], compact: [index + 1, 1, index + 2, 9] });
const BLOCKED = [
  { id: 'title', type: 'heading', level: 1, heading: 'Harbour days' },
  { id: 'notes', type: 'heading', level: 3, heading: 'Harbour notes' },
  { id: 'ridge', type: 'figure', src: '/favicon.svg', caption: 'The ridge at dusk' },
  { id: 'para', type: 'paragraph', text: 'Write a paragraph.' },
].map(place);
const CLEAN = [
  { id: 'title', type: 'heading', level: 1, heading: 'Harbour days' },
  { id: 'para', type: 'paragraph', text: 'Boats leave at nine from the north pier.' },
  { id: 'ridge', type: 'figure', src: '/favicon.svg', alt: 'A ridge at dusk', caption: 'The ridge at dusk' },
].map(place);
const ISSUES = [
  ['Heading “Harbour notes” skips from level 1 to 3. Readers using headings to navigate lose a level.', 'level'],
  ['Image “The ridge at dusk” has no alt text. Screen readers have nothing to say for it.', 'alt'],
];

test('a blocked proof names each issue plainly, Show lands on its field, and a new title does not block',
  { timeout: 600000, skip: !findChrome() }, async (t) => {
    const look = await lookTab(t, BLOCKED, CAPTURES, { prove });
    const { capture, click, closeText, evaluate, key, open, seed, view } = look;
    const words = (selector) => evaluate(`${query(selector)}?.innerText`);
    const editorReady = `${query('bp-agility')}?.readOnly === false`;
    const checkPage = async () => {
      await evaluate(`${query(CHECK)}.scrollIntoView({ block: 'center' })`);
      await click(CHECK);
      return until(() => words('#proof-state'), (state) => /^(Clean on Web\b|Blocked$)/.test(state));
    };
    const showFocused = (index) => evaluate(`(() => {
      const show = document.querySelectorAll(${JSON.stringify(SHOW)})[${index}];
      return document.activeElement === show && show.matches(':focus-visible');
    })()`);

    for (const width of [390, 1280]) {
      for (const theme of [width === 390 ? 'light' : 'dark']) {
        const at = `${width}-${theme}`;
        await view(width, theme);

        await seed(BLOCKED);
        await open('/', editorReady, theme);
        equal(await checkPage(), 'Blocked', at);
        // The layout line first, as on a clean proof, then the count of the issues listed under it.
        match(await words('#proof-summary'),
          /^(The live page matches|Layout) .+\. 2 issues need a fix before this page can publish\.$/, at);
        deepEqual(await evaluate(`[...document.querySelectorAll('#proof-issues li')]
          .map((row) => row.firstChild.textContent)`), ISSUES.map(([text]) => text), at);
        ok(!LAWS.test(await words('#proof-findings')), `${at}: no law id and no "warning"`);
        const notes = await words('#proof-surfaces');
        ok(notes.includes('“Write a paragraph”') && notes.includes('starter words'), `${at}: ${notes}`);
        equal(await evaluate('document.documentElement.scrollWidth'), width, at);
        await capture(`blocked-${at}`, PANEL);

        for (const [index, [, field]] of ISSUES.entries()) {
          await evaluate(`${query('#proof-status')}.focus()`);
          for (let step = 0; step < 6 && !(await showFocused(index)); step++) await key('Tab');
          ok(await showFocused(index), `${at}: Tab reaches Show ${index + 1} with visible focus`);
          await key('Enter');
          await until(() => evaluate("document.activeElement?.getAttribute('name')"), (name) => name === field);
          if (index === 0) await capture(`show-lands-${at}`, '.inspector');
        }

        await seed(CLEAN);
        await open('/', editorReady, theme);
        match(await checkPage(), /^Clean on Web\b(?!.*, with gaps)/, at);
        equal(await evaluate("document.querySelectorAll('#proof-issues li').length"), 0, at);
        await capture(`clean-${at}`, PANEL);

        // The new author's path: start over, delete the "Welcome" title, + Block → Heading, Check page.
        await evaluate(`fetch('/api/reset', { method: 'POST', headers: { 'content-type': 'application/json' } })
          .then((response) => response.ok)`);
        await open('/', `${editorReady} && !!${query('[data-block-id=h1]')}`, theme);
        await evaluate(`${query('bp-agility')}.focusBlock('h1')`);
        await key('Delete');
        await until(() => evaluate(`${editorReady} && !${query('[data-block-id=h1]')}`), Boolean);
        await evaluate(`${query(TRIGGER)}.scrollIntoView({ block: 'center' })`);
        await click(TRIGGER);
        await until(() => evaluate(`!!${query('[data-template-id=heading] [data-slot=button]')}?.checkVisibility()`),
          Boolean);
        await click('[data-template-id=heading] [data-slot=button]');
        const added = await until(() => evaluate(`${editorReady} && ${query('bp-agility')}.section.blocks
          .find(({ heading }) => heading === 'Write a heading')`), Boolean);
        equal(added.level, 1, `${at}: the page's only heading is its main heading`);
        // The new heading is open for typing, and on a phone Check page is away until it is closed (writing-page.css).
        await until(() => evaluate("!!document.querySelector('[data-slot=agility-text]')"), Boolean);
        await closeText();
        await until(() => evaluate(`${editorReady} && !!${query(CHECK)}?.checkVisibility()`), Boolean);
        match(await checkPage(), /^Clean on Web\b(?!.*, with gaps)/, `${at}: ${await words('#proof-findings')}`);
        ok((await words('#proof-surfaces')).includes('“Write a heading”'), `${at}: starter words noted`);
        await capture(`new-author-${at}`, PANEL);
      }
    }
  });
