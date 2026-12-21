// Typing replaces words that do not belong to what the author is writing now, in headless Chrome against the dev
// server at 1440×900 and 390×844 in light and dark. Choose image… hands focus to Alt text with the old image's
// description selected. Enter on a block that still holds its template's words opens them selected: the canvas box
// for headings, paragraphs, quotes and action labels, the inspector for the rest. Typing replaces them, Cmd+Enter
// saves and Undo brings them back. Blocks with the author's own words still open with the caret at the end.
// Set AGILITY_REPLACE_WORDS_CAPTURES to a folder to save each look there as <what>-<width>-<scheme>.png.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deflateSync, crc32 } from 'node:zlib';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { EDITOR, keyboard, openEditor, until } from '../test-support/dev-editor-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_REPLACE_WORDS_CAPTURES;
const META = 4;
const PANEL = '[data-slot=agility-block-inspector]';
const ALT = `${PANEL} [name=alt]`, FILE = `${PANEL} input[type=file]`;
const ACTION_LABEL = 'textarea[data-slot=agility-text][aria-label="Action label"]';
const OLD_ALT = 'A triangle centered on a plain background.';
const EMPTY = { schema: { type: 'document', fields: [] }, doc: {} };
const TEMPLATES = ['heading', 'paragraph', 'quote', 'action', 'metric-strip', 'list', 'form-group', 'callout-card'];
/** Each template block with starter words: the words, where the draft keeps them and the field that opens. */
const STARTERS = [
  { id: 'heading-block-1', words: 'Write a heading', read: (b) => b.heading, field: 'textarea' },
  { id: 'paragraph-block-1', words: 'Write a paragraph.', read: (b) => b.text, field: 'textarea' },
  { id: 'quote-block-1', words: 'Add a quotation', read: (b) => b.text, field: 'textarea' },
  { id: 'action-block-1', words: 'Name this link', read: (b) => b.label, field: ACTION_LABEL },
  { id: 'metric-strip-first-1', words: '00%', read: (b) => b.title, field: '[name=metricFigure]' },
  { id: 'list-items-1', words: 'First point', read: (b) => b.items[0], field: '[name=list-item]' },
  { id: 'form-group-form-1', words: 'Form title', read: (b) => b.title, field: '[name=form-title]' },
  { id: 'callout-card-message-1', words: 'Add a key detail.', read: (b) => b.text, field: '[name=body]' },
];
/** The start page's own words: opened with the caret at the end, as before. */
const OWN = [
  { id: 'h1', words: 'Welcome', field: 'textarea' },
  { id: 'a1', words: 'Return to the top', field: ACTION_LABEL },
];
const LOOKS = /** @type {const} */ ([[1440, 900, 'light'], [1440, 900, 'dark'], [390, 844, 'light'],
  [390, 844, 'dark']]);
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
// The focused text field, inside the editor's shadow root or not.
const FOCUSED = `(() => { let el = document.activeElement; while (el?.shadowRoot?.activeElement) el = el.shadowRoot
  .activeElement; return el; })()`;

/** A synthetic 6×4 PNG in one colour. */
function png() {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(6);
  header.writeUInt32BE(4, 4);
  header.set([8, 2], 8);
  const rows = Buffer.alloc((6 * 3 + 1) * 4);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) rows.set([40, 90, 200], y * 19 + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

for (const [width, height, scheme] of LOOKS) {
  test(`typing replaces sample words and an old image's alt text at ${width}×${height} in ${scheme}`, {
    timeout: 180000, skip: !findChrome(),
  }, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'agility-replace-words-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const picture = join(dir, 'blue.png');
    await writeFile(picture, png());

    const tab = await openEditor(t, width, scheme, (section) => {
      let next = section;
      for (const id of TEMPLATES) next = instantiateTemplate(id, { section: next, ...EMPTY }).state.section;
      section.blocks.splice(0, Infinity, ...next.blocks);
    }, CAPTURES);
    const { evaluate, send, draft, shot } = tab;
    const { press } = keyboard(tab);
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    const block = async (id) => (await draft()).section.blocks.find((b) => b.id === id);
    const focused = () => evaluate(`(() => { const el = ${FOCUSED};
      return { value: el?.value, start: el?.selectionStart, end: el?.selectionEnd, in: el?.closest(${
  JSON.stringify(PANEL)}) ? 'inspector' : 'canvas' }; })()`);
    const ring = (selector) => evaluate(`(() => { const el = ${FOCUSED}, style = getComputedStyle(el);
      return el.matches(${JSON.stringify(selector)}) && el.matches(':focus-visible')
        && (style.outlineStyle !== 'none' || style.boxShadow !== 'none'); })()`);
    const reveal = (expression) => evaluate(`${expression}?.scrollIntoView({ block: 'center' })`);
    // The editor takes no edit or undo while a save is in flight; the shell's Check button waits for it too.
    const idle = () => until(() => evaluate(`${EDITOR}.readOnly === false
      && !${query('#check')}.hasAttribute('disabled')`), 'the saved draft', 15000);
    /** Selects the block, focuses it as the keyboard would and presses Enter on it. */
    const open = async (id, field) => {
      await idle();
      await evaluate(`${EDITOR}.select([${JSON.stringify(id)}]); ${EDITOR}.focusBlock(${JSON.stringify(id)})`);
      await press('Enter');
      await until(() => evaluate(`${FOCUSED}?.matches(${JSON.stringify(field)})`), `${id}: ${field} focused`);
      if (field === ACTION_LABEL) equal((await focused()).in, 'canvas', `${id}: label opens in place`);
      await reveal(FOCUSED);
    };

    // A new image: its alt text described the old one, so it opens selected and typing replaces it.
    await evaluate(`${EDITOR}.select(['img'])`);
    await until(() => evaluate(`!!${query(FILE)}`), 'Choose image…');
    const { result } = await send('Runtime.evaluate', { expression: query(FILE) });
    await send('DOM.setFileInputFiles', { files: [picture], objectId: result.objectId });
    await until(() => evaluate(`document.activeElement.matches(${JSON.stringify(ALT)})`), 'focus on Alt text');
    deepEqual(await focused(), { value: OLD_ALT, start: 0, end: OLD_ALT.length, in: 'inspector' },
      'the old description is selected whole');
    ok(await ring(ALT), 'Alt text shows its focus ring');
    await reveal(query(ALT));
    await shot('image-alt-selected');
    await send('Input.insertText', { text: 'A blue rectangle' });
    equal((await focused()).value, 'A blue rectangle', 'typing replaced the old description');
    await press('Enter');
    await until(async () => (await block('img')).alt === 'A blue rectangle', 'the new alt text saved');

    // Every block that still holds its template's words: selected, replaced, and back with one undo.
    for (const { id, words, read, field } of STARTERS) {
      await open(id, field);
      const opened = await focused();
      deepEqual({ ...opened, in: undefined }, { value: words, start: 0, end: words.length, in: undefined },
        `${id} opens with its sample words selected`);
      if (opened.in === 'inspector' || field === ACTION_LABEL) {
        ok(await ring(field), `${id}: the field shows its focus ring`);
      }
      if (['heading-block-1', 'quote-block-1', 'list-items-1'].includes(id)) await shot(`${id}-selected`);
      await send('Input.insertText', { text: 'Our opening hours' });
      equal((await focused()).value, 'Our opening hours', `${id}: the first keystrokes replace the sample words`);
      await press('Enter', META);
      await until(async () => read(await block(id)) === 'Our opening hours', `${id}: the new words saved`);
      if (id === 'heading-block-1') await shot('heading-replaced');
      if (opened.in === 'inspector') await press('Escape');
      await until(() => evaluate(`${FOCUSED}?.dataset?.blockId === ${JSON.stringify(id)}`), `${id}: back on the block`);
      await idle();
      await press('z', META);
      await until(async () => read(await block(id)) === words, `${id}: one undo brings the sample words back`);
    }

    // The author's own words open as before, the caret after them and nothing selected.
    for (const { id, words, field } of OWN) {
      await open(id, field);
      const opened = await focused();
      deepEqual({ value: opened.value, start: opened.start, end: opened.end },
        { value: words, start: words.length, end: words.length }, `${id} keeps the caret at the end`);
      await press('Escape');
    }
  });
}
