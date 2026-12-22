// An author with a page of ordinary words, at 1440 and 390 px in real Chrome: each block's words go into a field, stay
// on the live page, and the page passes Check page at all five widths. Then the question before other words go, and
// the words of a filled title where the inspector names it. Set AGILITY_EVIDENCE_DIR for the pictures.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';
import { PAINT } from './lib/keyboard-journey.mjs';

const EVIDENCE = process.env.AGILITY_EVIDENCE_DIR, options = { skip: !findChrome(), timeout: 240000 };
const EDITOR = query('bp-agility'), READY = `${EDITOR}?.readOnly === false && !!customElements.get('ui-select')`;
const PANEL = '#field-binding', INSPECTOR = '[data-slot=agility-block-inspector]';
const button = (label, root = PANEL) => `${root} ui-button[aria-label="${label}"] [data-slot=button]`;
const PAGE = [
  { id: 'title', type: 'heading', level: 1, heading: 'Harbour notes' },
  { id: 'lead', type: 'paragraph', tone: 'lead', text: 'The first boats leave at six.' },
  { id: 'quote', type: 'quote', text: 'The sea sets the clock.', attribution: 'Ada' },
  { id: 'coat', type: 'callout', title: 'Cold mornings', text: 'Bring a coat.' },
  { id: 'boats', type: 'action', label: 'Back to the top', href: '#' },
].map((block, i) => ({ ...block, wide: [i + 1, 1, i + 2, 13], compact: [i + 1, 1, i + 2, 9] }));
const FIELDS = [['title', 'headline', 'Headline', 'Harbour notes'], ['lead', 'intro', 'Intro', PAGE[1].text],
  ['quote', 'saying', 'Saying', PAGE[2].text], ['coat', 'advice', 'Advice', PAGE[3].text],
  ['boats', 'link', 'Link', '#']];

/** @param {import('node:test').TestContext} t @param {number} width @param {'light' | 'dark'} theme */
async function author(t, width, theme, blocks = PAGE) {
  /** @type {any} */ let proof;
  const look = await lookTab(t, blocks, undefined, { prove: async (...args) => (proof = await prove(...args)) });
  const { evaluate, send, view, open, click } = look, { press } = keyboard(look);
  await view(width, theme, 900);
  await open('/', READY, theme);
  const origin = await evaluate('location.origin');
  const draft = async () => (await fetch(`${origin}/api/draft`)).json();
  const saved = () => until(() => evaluate(`${EDITOR}.readOnly === false && !${EDITOR}.hasAttribute('draft-unsaved')`),
    Boolean);
  const into = async (selector) => {
    await until(() => evaluate(`${query(selector)}?.closest('[hidden],[disabled]') === null`), Boolean);
    await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
    await evaluate(PAINT);
  };
  const push = async (selector) => {
    await saved();
    await into(selector);
    await click(selector);
  };
  const type = async (selector, text) => {
    await into(selector);
    await evaluate(`(${query(selector)}.focus(), ${query(selector)}.select())`);
    await send('Input.insertText', { text });
  };
  return {
    ...look, press, draft, saved, push, type, proof: () => proof,
    live: async () => (await fetch(`${origin}/live`)).text(),
    select: (id) => evaluate(`(${EDITOR}.select(['${id}']), true)`),
    async create(name, title) {
      await type(`${PANEL} input[aria-label="Field name"]`, name);
      await type(`${PANEL} input[aria-label="Field title"]`, title);
      await push(button('Add field and fill this block'));
      await until(draft, (now) => now?.fields?.some((field) => field.name === name));
      await saved();
    },
    async pick(name) {
      await saved();
      await evaluate(`(() => { const select = ${query(`${PANEL} ui-select[aria-label="Document field"]`)};
        select.value = '${name}'; select.dispatchEvent(new Event('valuechange')); return true; })()`);
      await push(button('Fill this block'));
    },
    async undo() {
      await saved();
      return evaluate(`${EDITOR}.undo()`);
    },
    async shot(name, selector) {
      if (!EVIDENCE) return;
      await mkdir(EVIDENCE, { recursive: true });
      await into(selector);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(EVIDENCE, `${name}-${width}-${theme}.png`), Buffer.from(data, 'base64'));
    },
    async check() {
      await push('#check [data-slot=button]');
      return until(() => evaluate(`${query('#proof-state')}.textContent`),
        (words) => /^(Clean|Blocked|Couldn)/.test(words ?? ''));
    },
  };
}

for (const [width, theme] of /** @type {[number, 'light' | 'dark'][]} */ ([[1440, 'light'], [390, 'dark']])) {
  test(`every block's words go into a field, stay on the page and pass Check page at ${width}`, options, async (t) => {
    const ui = await author(t, width, theme), start = await ui.draft();
    for (const [id, name, title, words] of FIELDS) {
      await ui.select(id);
      await ui.create(name, title);
      equal((await ui.draft()).values[name], words, `${id}: the field holds what the block said`);
    }
    const live = await ui.live();
    for (const words of [...FIELDS.slice(0, 4).map(([, , , each]) => each), 'Back to the top']) {
      ok(live.includes(words), `the live page still says “${words}”`);
    }
    await ui.select('title');
    await ui.shot('filled', `${PANEL} [data-slot=agility-current-binding]`);
    const state = await ui.check();
    match(state, /^Clean on Web/);
    ok(!state.includes('gaps'), `${state}: readers get every block`);
    const { bundle, headingWarnings } = ui.proof();
    deepEqual(bundle.diffs.map((diff) => diff.width).sort((a, b) => a - b), [320, 480, 768, 1280, 1440]);
    deepEqual(headingWarnings, []);
    await ui.shot('checked', '#proof-status');
    for (const _ of FIELDS) equal(await ui.undo(), true);
    equal(await ui.undo(), false, 'one step for each field');
    await ui.saved();
    const now = await ui.draft();
    deepEqual([now.section, now.fields, now.values ?? {}], [start.section, [], {}]);
  });

  test(`a field that says something else asks first, and the question takes focus, at ${width}`, options, async (t) => {
    const ui = await author(t, width, theme);
    await ui.select('title');
    await ui.create('headline', 'Headline');
    await ui.select('lead');
    const focused = () => ui.evaluate(`[document.activeElement.dataset.slot,
      document.activeElement.closest('ui-button')?.getAttribute('aria-label') ?? ''].join(' ').trim()`);
    await ui.pick('headline');
    const question = `${PANEL} [data-slot=agility-field-question]`;
    const asked = await ui.evaluate(`${query(question)}.textContent`);
    equal(asked, '“Headline” already says “Harbour notes”. Keep it, '
      + 'and this block shows that instead of “The first boats leave at six”. Overwrite it, and every block filled '
      + 'from “Headline” shows “The first boats leave at six”.');
    equal(await focused(), 'agility-field-question', 'read before its answers');
    await ui.press('Tab');
    equal(await focused(), 'button Keep existing value');
    await ui.shot('asked', question);
    match(await ui.live(), /The first boats leave at six/, 'nothing has gone yet');
    await ui.push(button('Cancel'));
    equal(await focused(), 'button Fill this block');
    await ui.pick('headline');
    await ui.push(button('Keep existing value'));
    equal(await focused(), 'agility-current-binding');
    await until(ui.draft, (now) => now?.section.blocks[1].binding?.field === 'headline');
    await ui.push(button('Stop filling this block'));
    const stopped = await until(ui.draft, (now) => now && !now.section.blocks[1].binding);
    equal(stopped.section.blocks[1].text, 'Harbour notes', 'the block keeps what the page showed');
  });
}

test('a filled title is named by the words on the page: its link target, Undo and a blocked check', options,
  async (t) => {
    const under = PAGE.map((block) => (block.id === 'lead' ? { ...block, compact: PAGE[0].compact } : block));
    const ui = await author(t, 1440, 'light', under);
    // Filled from a field that says something else than the title did.
    await ui.select('lead');
    await ui.create('intro', 'Intro');
    await ui.select('title');
    await ui.pick('intro');
    await ui.push(button('Keep existing value'));
    await until(ui.draft, (now) => now?.section.blocks[0].binding?.field === 'intro');
    await ui.saved();
    const USE = `${INSPECTOR} ui-button[aria-label^="Use #"] [data-slot=button]`;
    const ADDRESS = 'the-first-boats-leave-at-six', WORDS = /Heading “The first boats leave at six”/;
    equal(await ui.evaluate(`${query(USE)}.textContent`), `Use #${ADDRESS}`);
    await ui.push(USE);
    await ui.push(button('Apply', INSPECTOR));
    await until(ui.draft, (now) => now?.section.blocks[0].anchor === ADDRESS);
    await ui.saved();
    match(await ui.evaluate(`${query(button('Undo', 'bp-agility'))}.title`), WORDS);
    const target = new RegExp(`<h1[^>]* id="${ADDRESS}"[^>]*>The first boats leave at six`);
    match(await ui.live(), target, 'the live page has that address, on that title');
    equal(await ui.check(), 'Blocked');
    const rows = await ui.evaluate(`${query('#proof-issues')}.textContent`);
    ok(/The first boats leave at six/.test(rows) && !rows.includes('Harbour notes'), rows);
  });
