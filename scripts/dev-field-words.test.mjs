// An author with a page of ordinary words, at 1440 and 390 px in real Chrome: put each block's words in a field, write
// in the box that opens, and go on to a clean Check page at all five widths. Then a title with nothing in it yet, a
// field that already says something else, and Undo by keys. Set AGILITY_EVIDENCE_DIR for the pictures.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';
import { PAINT } from './lib/keyboard-journey.mjs';

const EVIDENCE = process.env.AGILITY_EVIDENCE_DIR, WIDTHS = [320, 480, 768, 1280, 1440];
const EDITOR = query('bp-agility'), READY = `${EDITOR}?.readOnly === false && !!customElements.get('ui-select')`;
const PANEL = '#field-binding', BOX = `${PANEL} [data-slot=agility-field-words] textarea`;
const BUTTON = (label) => `${PANEL} ui-button[aria-label="${label}"] [data-slot=button]`;
const SHOW = '[data-slot=agility-block-inspector] ui-button[aria-label="Show document field"]:not([hidden])'
  + ' [data-slot=button]';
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
async function author(t, width, theme, blocks = /** @type {any[]} */ (PAGE)) {
  /** @type {any} */ let proof;
  const look = await lookTab(t, blocks, undefined, { prove: async (...args) => (proof = await prove(...args)) });
  const { evaluate, send, view, open, click } = look, { press } = keyboard(look);
  await view(width, theme, 900);
  await open('/', READY, theme);
  const origin = await evaluate('location.origin');
  const draft = async () => (await fetch(`${origin}/api/draft`)).json();
  const live = async () => (await fetch(`${origin}/live`)).text();
  const saved = () => until(() => evaluate(`${EDITOR}.readOnly === false && !${EDITOR}.hasAttribute('draft-unsaved')`),
    Boolean);
  const into = async (selector) => {
    await until(() => evaluate(`${query(selector)}?.closest('[hidden],[disabled]') === null`), Boolean);
    await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
    await evaluate(PAINT);
  };
  const push = async (label) => {
    await saved();
    await into(BUTTON(label));
    await click(BUTTON(label));
  };
  const type = async (selector, text) => {
    await into(selector);
    await evaluate(`(${query(selector)}.focus(), ${query(selector)}.select())`);
    await send('Input.insertText', { text });
  };
  return {
    ...look, press, draft, live, saved, push, type, into, proof: () => proof,
    box: () => evaluate(`(() => { const box = ${query(BOX)};
      return { value: box.value, name: box.getAttribute('aria-label'), focused: document.activeElement === box,
        note: box.closest('ui-field').querySelector('ui-field-description').textContent }; })()`),
    select: (id) => evaluate(`(${EDITOR}.select(['${id}']), true)`),
    async create(name, title) {
      await type(`${PANEL} input[aria-label="Field name"]`, name);
      await type(`${PANEL} input[aria-label="Field title"]`, title);
      await push('Add field and fill this block');
      await until(draft, (now) => now?.fields?.some((field) => field.name === name));
      await saved();
    },
    async shot(name, selector = undefined) {
      if (!EVIDENCE) return;
      await mkdir(EVIDENCE, { recursive: true });
      if (selector) await into(selector);
      await evaluate(PAINT);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(EVIDENCE, `${name}-${width}-${theme}.png`), Buffer.from(data, 'base64'));
    },
    async check() {
      await saved();
      await into('#check [data-slot=button]');
      await click('#check [data-slot=button]');
      const state = await until(() => evaluate(`${query('#proof-state')}.textContent`),
        (words) => /^(Clean|Blocked|Couldn)/.test(words ?? ''));
      return { state, summary: await evaluate(`${query('#proof-summary')}.innerText`) };
    },
  };
}

for (const [width, theme] of /** @type {[number, 'light' | 'dark'][]} */ ([[1440, 'light'], [390, 'dark']])) {
  test(`every block's words go into a field, stay on the page and pass Check page at ${width}`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const ui = await author(t, width, theme), start = await ui.draft();
    await ui.select('title');
    await ui.shot('1-before', `${PANEL} [data-slot=agility-field-moves]`);
    for (const [id, name, title, words] of FIELDS) {
      await ui.select(id);
      await ui.create(name, title);
      const { values, section } = await ui.draft();
      equal(values[name], words, `${id}: the field holds what the block said`);
      equal(section.blocks.find((block) => block.id === id).binding.field, name);
      equal((await ui.box()).value, words, id);
    }
    const page = await ui.live();
    for (const words of ['Harbour notes', PAGE[1].text, PAGE[2].text, PAGE[3].text, 'Back to the top']) {
      ok(page.includes(words), `the live page still says “${words}”`);
    }
    await ui.select('lead');
    await ui.shot('2-filled', BOX);
    const { state, summary } = await ui.check();
    match(state, /^Clean on Web/, summary);
    ok(!state.includes('gaps'), `${state}: readers get every block`);
    const { bundle, headingWarnings } = ui.proof();
    deepEqual(bundle.diffs.map((diff) => diff.width).sort((a, b) => a - b), WIDTHS);
    deepEqual(headingWarnings, [], 'and no word of a heading that is missing');
    await ui.shot('3-checked', '#proof-status');

    // New words for the paragraph, from Block content's own button: on the live page, and measured there.
    await ui.select('lead');
    await ui.into(SHOW);
    await ui.shot('4-block-content', SHOW);
    await ui.click(SHOW);
    deepEqual([(await ui.box()).focused, (await ui.box()).name], [true, 'Words in Intro']);
    await ui.type(BOX, 'The first boats now leave at five, and the last ones come in after dark.');
    await ui.push('Save words');
    await until(ui.draft, (now) => /at five/.test(now?.values?.intro ?? ''));
    await ui.shot('5-written', BOX);
    match(await ui.live(), /The first boats now leave at five/);
    match((await ui.check()).state, /^Clean/);
    const measured = JSON.stringify(ui.proof().bundle.boxes);
    ok(measured.includes('"lead"'), 'the filled paragraph is one of the measured boxes');

    // One Undo for the words, then one for each field: the page is as it was before the first.
    for (let i = 0; i <= FIELDS.length; i += 1) {
      await ui.saved();
      equal(await ui.evaluate(`${EDITOR}.undo()`), true);
    }
    await ui.saved();
    equal(await ui.evaluate(`${EDITOR}.undo()`), false, 'no step the author did not make');
    const now = await ui.draft();
    deepEqual([now.section, now.fields, now.values ?? {}], [start.section, [], {}]);
    equal(await ui.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'nothing scrolls sideways');
  });

  test(`a title with no words yet opens the box to write them, at ${width}`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const [title, ...rest] = PAGE;
    const ui = await author(t, width, theme, [{ ...title, heading: '' }, ...rest]);
    await ui.select('title');
    await ui.create('headline', 'Headline');
    const empty = await ui.box();
    deepEqual([empty.value, empty.name, empty.focused], ['', 'Words in Headline', true]);
    equal(empty.note, 'Write the words here. Readers don’t see this block until you do.');
    await ui.shot('6-empty', BOX);
    // From the canvas: Enter on the title leads to the same place, not to Level.
    await ui.evaluate(`${EDITOR}.focusBlock('title')`);
    await ui.press('Enter');
    equal((await ui.box()).focused, true);
    const leaving = `!dispatchEvent(new Event('beforeunload', { cancelable: true }))`;
    equal(await ui.evaluate(leaving), false);
    await ui.send('Input.insertText', { text: 'Morning at the harbour' });
    equal(await ui.evaluate(leaving), true, 'leaving now would lose the words, so the browser asks');
    await ui.press('Enter');
    await until(ui.draft, (now) => now?.values?.headline === 'Morning at the harbour');
    await ui.saved();
    equal(await ui.evaluate(leaving), false, 'saved');
    match(await ui.live(), /<h1[^>]*>Morning at the harbour<\/h1>/);
    await ui.shot('7-title-written', BOX);
    match((await ui.check()).state, /^Clean/);
    deepEqual(ui.proof().headingWarnings, []);
  });

  test(`a field that says something else asks before the block's words go, at ${width}`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const ui = await author(t, width, theme);
    await ui.select('title');
    await ui.create('headline', 'Headline');
    await ui.select('lead');
    await ui.evaluate(`(() => { const select = ${query(`${PANEL} ui-select[aria-label="Document field"]`)};
      select.value = 'headline'; select.dispatchEvent(new Event('valuechange')); return true; })()`);
    await ui.push('Fill this block');
    const asked = await ui.evaluate(`${query(`${PANEL} [aria-label="Existing field content"] p`)}.textContent`);
    equal(asked, '“Headline” already says “Harbour notes”. Keep it, and this block shows that instead of '
      + '“The first boats leave at six”. Overwrite it, and every block filled from “Headline” shows '
      + '“The first boats leave at six”.');
    await ui.shot('8-asked', `${PANEL} [aria-label="Existing field content"]`);
    match(await ui.live(), /The first boats leave at six/, 'nothing has gone yet');
    await ui.push('Keep existing value');
    await until(ui.draft, (now) => now?.section.blocks[1].binding?.field === 'headline');
    match((await ui.box()).note, /A change here also changes one other block\.$/);
    await ui.shot('9-shared', BOX);
    await ui.push('Stop filling this block');
    const stopped = await until(ui.draft, (now) => now && !now.section.blocks[1].binding);
    equal(stopped.section.blocks[1].text, 'Harbour notes', 'the block keeps what the page showed');
    await ui.saved();
    await ui.evaluate(`(${EDITOR}.undo(), true)`);
    await ui.saved();
    await ui.evaluate(`(${EDITOR}.undo(), true)`);
    await ui.saved();
    equal((await ui.draft()).section.blocks[1].text, 'The first boats leave at six.', 'and Undo brings its own back');
  });
}
