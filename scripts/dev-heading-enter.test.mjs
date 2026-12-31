// A heading, Enter, two sentences, by keyboard only in headless Chrome: every letter is on the page, in what is
// stored and there after a reload, at 1440 and 390, with a quick, a slow and a failed save, and in a column of its
// own. Before, Enter only closed the heading: the first sentence went nowhere, the second was added to the heading.
// With AGILITY_EVIDENCE_DIR set it saves heading-enter-<step>-<width>-<scheme>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { EDITOR, keyboard, openEditor, until } from '../test-support/dev-editor-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const CTRL = 2, WORDS = 'Opening hours\nNine to five.\nClosed on Mondays.', LINES = WORDS.split('\n');
// How an open text ends: seen the first time, and always its description (src/element/edit-hint.js).
const ABOUT = 'document.activeElement.getAttribute("aria-description")';

/** The start page with a heading `s`, right under its first text or last. */
const withHeading = (/** @type {number} */ level, /** @type {boolean} */ low) => (/** @type {any} */ section) => {
  const after = section.blocks[low ? section.blocks.length - 1 : 1].id;
  section.blocks.splice(low ? section.blocks.length : 2, 0, { id: 's', type: 'heading', level, heading: 'Hours' });
  for (const { places } of /** @type {any[]} */ (Object.values(section.layout.frames))) {
    const [, left, row, right] = places[after].area;
    for (const place of /** @type {any[]} */ (Object.values(places))) {
      const [top, x, end, y] = place.area;
      if (top >= row) place.area = [top + 1, x, end + 1, y];
    }
    places.s = { area: [row, left, row + 1, right] };
  }
};
/** Three columns, a heading over a text in each. The middle heading is `s`. */
const columns = (/** @type {any} */ section) => {
  const { wide, compact } = section.layout.frames;
  Object.assign(section, { blocks: [] });
  Object.assign(wide, { places: {} });
  Object.assign(compact, { places: {} });
  for (const [i, x] of [1, 9, 17].entries()) for (const j of [0, 1]) {
    const id = !j && i === 1 ? 's' : `b${i}${j}`;
    section.blocks.push(j ? { id, type: 'paragraph', text: `Body ${i}` }
      : { id, type: 'heading', level: 3, heading: `Head ${i}` });
    wide.places[id] = { area: [1 + j, x, 2 + j, x + 8] };
    compact.places[id] = { area: [1 + i * 2 + j, 1, 2 + i * 2 + j, 9] };
  }
};

/** @param {import('node:test').TestContext} t @param {number} width @param {'light' | 'dark'} scheme
 * @param {(section: any) => void} edit */
async function writer(t, width, scheme, edit) {
  const tab = await openEditor(t, width, scheme, edit, process.env.AGILITY_EVIDENCE_DIR), { evaluate, draft } = tab;
  const { press } = keyboard(tab);
  await evaluate(`(() => { const send = window.fetch;
    window.fetch = async (path, init) => {
      if (init?.method !== 'PUT') return send(path, init);
      await new Promise((done) => setTimeout(done, window.wait ?? 0));
      return window.fail ? new Response('{"error":"No room"}', { status: 500 }) : send(path, init);
    }; })()`);
  const words = (/** @type {{ blocks: any[] }} */ section) => section.blocks.map((b) => b.heading ?? b.text ?? b.type);
  /** Types at one key each `gap` ms, whatever the page does. */
  const race = async (/** @type {string} */ text, gap = 40) => {
    const start = performance.now(), sent = [];
    for (const [i, c] of [...text].entries()) {
      await sleep(Math.max(0, start + i * gap - performance.now()));
      sent.push(press(c === '\n' ? 'Enter' : c));
    }
    await Promise.all(sent);
  };
  const rest = async () => {
    for (let since = performance.now(); performance.now() - since < 400; await sleep(30))
      if (await evaluate(`${EDITOR}.readOnly`)) since = performance.now();
  };
  return {
    ...tab, press, race, rest, words,
    /** Opens heading `s` with the arrow keys and Enter, and selects its words. */
    async open() {
      await evaluate(`${EDITOR}.focusBlock(${EDITOR}.section.blocks[0].id)`);
      for (let i = 0; i < 9 && await evaluate(`document.activeElement.dataset.blockId`) !== 's'; i++)
        await press(i % 2 && width > 1000 && edit === columns ? 'ArrowRight' : 'ArrowDown');
      equal(await evaluate('document.activeElement.dataset.blockId'), 's', 'the arrow keys reach the heading');
      await press('Enter');
      await until(() => evaluate(`document.activeElement.localName === 'textarea'`), 'the heading opens');
      await press('a', CTRL);
    },
    shown: async () => words(await evaluate(`${EDITOR}.section`)),
    stored: async () => words((await draft()).section),
    warns: () => evaluate(`!window.dispatchEvent(new Event('beforeunload', { cancelable: true }))`),
  };
}

for (const [width, scheme] of /** @type {const} */ ([[1440, 'light'], [390, 'dark']])) {
  for (const [level, low, wait] of /** @type {const} */ ([
    [1, true, 0], [2, false, 0], [2, false, 700], [3, true, 700],
  ])) {
    const how = `level ${level}, ${low ? 'last' : 'high'} on the page, ${wait ? 'a slow' : 'a quick'} save`;
    test(`${how}, ${width}: heading, Enter, two sentences`, { skip: !findChrome(), timeout: 90000 }, async (t) => {
      const page = await writer(t, width, scheme, withHeading(level, low));
      const { evaluate, press, race, rest, shot, shown, stored, open } = page, before = await shown();
      await open();
      equal(await evaluate(ABOUT), 'Enter saves and goes on below. Esc saves.');
      if (!wait) await shot(`heading-enter-1-heading-${low ? 'last' : 'high'}`);
      await evaluate(`window.wait = ${wait}`);
      await race(LINES[0] + '\n');
      await until(() => evaluate(ABOUT).then((said) => said?.includes('Enter splits or adds a paragraph.')),
        'the description of a paragraph');
      await race(LINES.slice(1).join('\n'));
      if (!wait) await shot(`heading-enter-2-written-${low ? 'last' : 'high'}`);
      equal(await page.warns(), true, 'words on their way count as unsaved');
      await press('Escape');
      await rest();
      const at = before.indexOf('Hours'), want = before.toSpliced(at, 1, ...LINES);
      deepEqual([await shown(), await stored()], [want, want]);
      equal(await page.warns(), false, 'all is stored');
      for (const left of [2, 1]) {
        await press('z', CTRL);
        await rest();
        deepEqual(await shown(), before.toSpliced(at, 1, ...LINES.slice(0, left)), 'one Undo, one step');
      }
      await press('z', CTRL);
      await rest();
      deepEqual([await shown(), await stored()], [before, before]);
      await evaluate(`${EDITOR}.redo()`);
      await rest();
      await page.send('Page.reload');
      await sleep(200);
      await page.ready();
      deepEqual(await shown(), before.toSpliced(at, 1, LINES[0]), 'and a reload shows what is stored');
    });
  }
}

test('in a column of its own the paragraph goes in under its heading', { skip: !findChrome(), timeout: 90000 },
  async (t) => {
    const page = await writer(t, 1440, 'light', columns), { evaluate, press, race, rest, shot, shown, stored } = page;
    const before = await shown();
    await page.open();
    await race(WORDS);
    await press('Escape');
    await rest();
    await shot('heading-enter-3-column');
    const want = before.toSpliced(2, 1, ...LINES);
    deepEqual([await shown(), await stored()], [want, want]);
    const boxes = await evaluate(`[...document.querySelectorAll('[data-block-id]')].map((node) => {
      const r = node.getBoundingClientRect(); return [node.dataset.blockId, r.left, r.top, r.bottom]; })`);
    const [heading, one, two, below] = boxes.slice(2, 6);
    for (const box of [one, two, below]) equal(box[1], heading[1], 'in the same column');
    ok(heading[3] <= one[2] + 1 && one[3] <= two[2] + 1 && two[3] <= below[2] + 1, JSON.stringify(boxes));
  });

test('when the save fails, the sentence stays in its box and is stored later', { skip: !findChrome(), timeout: 90000 },
  async (t) => {
    const page = await writer(t, 1440, 'light', withHeading(2, false)), { evaluate, press, race, rest, shown } = page;
    const before = await shown();
    await page.open();
    await evaluate('window.wait = 300; window.fail = true');
    await race(LINES.slice(0, 2).join('\n'));
    await sleep(600);
    equal(await evaluate('document.activeElement.value'), LINES[1]);
    equal(await page.warns(), true);
    await evaluate('window.fail = false');
    await press('Escape');
    await rest();
    const want = before.toSpliced(2, 1, ...LINES.slice(0, 2));
    deepEqual([await shown(), await page.stored()], [want, want]);
  });

test('a paragraph that is opened and left again is not kept', { skip: !findChrome(), timeout: 90000 }, async (t) => {
  const page = await writer(t, 390, 'light', withHeading(2, true)), { press, rest, shown, stored } = page;
  const before = await shown();
  await page.open();
  await press('Enter');
  await press('Escape');
  await rest();
  deepEqual([await shown(), await stored()], [before, before]);
});
