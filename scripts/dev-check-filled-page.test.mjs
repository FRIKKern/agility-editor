// Check page pressed on a page whose blocks are filled from fields, in real Chrome at 1440 and 390 px: a right page
// comes out clean and says so without gaps, and a wrong one is blocked by the words on the page.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';

const EDITOR = query('bp-agility'), OLD = 'Words from before';
const BLOCKS = [
  { id: 'title', type: 'heading', level: 1, heading: OLD, binding: { field: 'headline' } },
  { id: 'lead', type: 'paragraph', text: OLD, binding: { field: 'intro', mode: 'text' } },
].map((block, i) => ({ ...block, wide: [i + 1, 1, i + 2, 13], compact: [i + 1, 1, i + 2, 9] }));
const FIELDS = [{ name: 'headline', title: 'Headline', type: 'string' },
  { name: 'intro', title: 'Intro', type: 'string' }];
const VALUES = { headline: 'Harbour notes', intro: 'The first boats leave at six.' };

for (const [width, theme] of /** @type {[number, string][]} */ ([[1440, 'light'], [390, 'dark']])) {
  test(`Check page on filled blocks at ${width}`, { skip: !findChrome(), timeout: 180000 }, async (t) => {
    /** @type {any} */ let proof;
    const look = await lookTab(t, BLOCKS, undefined, { prove: async (...args) => (proof = await prove(...args)) });
    const { evaluate, open, seed, view, click } = look, ready = `${EDITOR}?.readOnly === false`;
    await view(width, theme, 900);
    /** Saves the page with its fields' words, opens it and presses Check page. */
    const check = async (blocks) => {
      await seed(blocks);
      await open('/', ready, theme);
      const saved = await evaluate(`(async () => {
        const draft = await (await fetch('/api/draft')).json();
        const body = JSON.stringify({ ...draft, fields: ${JSON.stringify(FIELDS)}, values: ${JSON.stringify(VALUES)} });
        const headers = { 'content-type': 'application/json' };
        return (await fetch('/api/draft', { method: 'PUT', headers, body })).status;
      })()`);
      equal(saved, 200);
      await open('/live', 'true', theme);
      await open('/', ready, theme);
      await evaluate(`${query('#check')}.scrollIntoView({ block: 'center' })`);
      await click('#check [data-slot=button]');
      return until(() => evaluate(`${query('#proof-state')}.textContent`),
        (state) => /^(Clean|Blocked)/.test(state ?? ''));
    };
    const state = await check(BLOCKS);
    match(state, /^Clean on Web/);
    ok(!state.includes('gaps'), state);
    deepEqual(proof.headingWarnings, []);
    equal(proof.bundle.diffs.length, 5, 'measured at all five widths');

    const under = BLOCKS.map((block) => ({ ...block, compact: BLOCKS[0].compact }));
    equal(await check(under), 'Blocked');
    const rows = await evaluate(`${query('#proof-issues')}.textContent`);
    ok(rows.includes('Harbour notes') && !rows.includes(OLD), rows);
  });
}
