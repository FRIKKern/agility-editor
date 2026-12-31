// In a real browser: the first picture an author puts in an empty Image block, from the computer and by an address, in
// an app that is asked about each step under contract 0.2. The app here merges the patch into the block, as Core does.
import { deepEqual, doesNotMatch, equal, ok } from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

// What + Block, Image puts on the page.
const EMPTY = { id: 'pier', type: 'figure', caption: '' };
const BLOCKS = [{ id: 'title', type: 'heading', level: 1, heading: 'At the harbour', wide: [1, 5, 2, 21],
  compact: [1, 1, 2, 9] }, { ...EMPTY, wide: [2, 5, 8, 12], compact: [2, 1, 8, 9] }];
const EDITOR = "document.querySelector('bp-agility')";
const GROUP = "document.querySelector('[data-slot=agility-block-inspector] [data-block-type=figure]')";
const ADDRESS = '/favicon.svg';
/** One dot, as a PNG file. */
const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
/** What the author sees of the picture, what the app holds, and what the page says. */
const STATE = `(() => { const node = ${EDITOR}.querySelector('[data-block-id=pier]'), img = node.querySelector('img');
  return { stored: window.app, sent: window.sent, drawn: img?.getAttribute('src') ?? '', loaded: !!img?.naturalWidth,
    empty: node.innerText.includes('No image yet'), redo: ${EDITOR}.canRedo(),
    wide: document.documentElement.scrollWidth <= innerWidth,
    said: [...document.querySelectorAll('[role=status], [role=alert]')].filter((at) => at.checkVisibility())
      .map((at) => at.textContent.trim()).filter(Boolean) }; })()`;
const APP = `(() => { const editor = ${EDITOR}; let rev = 1;
  window.app = structuredClone(editor.section.blocks[1]);
  window.sent = [];
  editor.draftStore = undefined;
  editor.contract = '0.2';
  editor.accept = async (ops) => { for (const { patch } of JSON.parse(JSON.stringify(ops))) {
      window.sent.push(patch); window.app = { ...window.app, ...patch }; }
    return { rev: String(++rev), field_revs: {} }; };
  editor.section = editor.section; })()`;

/** What an address or a file must leave in the app, from one of its steps. @param {any} now */
const picture = (now) => now.loaded && now.redo === false;

for (const [way, width] of /** @type {const} */ ([['a file', 390], ['a file', 1440], ['an address', 390]])) {
  test(`the first picture goes in by ${way} under contract 0.2, with its words, Undo and Redo, at ${width}`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'agility-first-picture-')), path = join(dir, 'dot.png');
    t.after(() => rm(dir, { recursive: true, force: true }));
    await writeFile(path, Buffer.from(DOT, 'base64'));
    const tab = await lookTab(t, BLOCKS, process.env.AGILITY_CAPTURES, { mouse: true });
    const { view, open, evaluate, send, key, seed, capture } = tab, name = `${way.split(' ')[1]}-${width}`;
    const state = async (/** @type {(now: any) => unknown} */ when) => {
      try { return await until(() => evaluate(STATE), (now) => now && when(now)); } catch (error) {
        await capture(`stopped-${name}`, 'body');
        throw error;
      }
    };
    const panel = async () => {
      await evaluate(`${EDITOR}.focusBlock('pier')`);
      await key('F2');
      await until(() => evaluate(`${GROUP}?.checkVisibility()`), Boolean);
    };
    /** The page as an app shows it, with the block chosen and its panel open. */
    const visit = async () => {
      await open('/', `${EDITOR}?.readOnly === false`, 'light');
      await evaluate(APP);
      await panel();
      return state((now) => now.empty && !now.drawn);
    };
    const write = async (/** @type {string} */ field, /** @type {string} */ text) => {
      await evaluate(`(() => { const at = ${GROUP}.querySelector('[name=${field}]'); at.focus(); at.select(); })()`);
      await send('Input.insertText', { text });
    };
    const file = async () => {
      const { result } = await send('Runtime.evaluate', { expression: `${GROUP}.querySelector('input[type=file]')` });
      await send('DOM.setFileInputFiles', { files: [path], objectId: result.objectId });
    };
    const address = async () => { await write('src', ADDRESS); await key('Enter'); };
    const step = (/** @type {'undo' | 'redo'} */ which) => until(() => evaluate(`${EDITOR}.${which}()`), Boolean);
    const undone = async () => {
      await step('undo');
      const now = await state((/** @type {any} */ at) => at.empty && at.redo);
      deepEqual([now.stored, now.drawn], [{ ...EMPTY, src: '' }, '']);
      doesNotMatch(now.said.join(' '), /didn’t load|not saved|not added|Core/);
      return now;
    };
    await view(width, 'light', 844);
    equal((await visit()).stored.src, undefined);

    await (way === 'a file' ? file : address)();
    const chosen = await state(picture);
    if (way === 'a file') ok(chosen.drawn.startsWith('data:image/png;base64,'));
    else equal(chosen.drawn, ADDRESS);
    deepEqual(chosen.stored, { ...EMPTY, src: chosen.drawn });
    ok(chosen.wide);
    doesNotMatch(chosen.said.join(' '), /not added|not saved|Core/);
    await capture(`chosen-${name}`, 'body');
    for (let round = 0; round < 2; round++) {
      await undone();
      if (!round) await capture(`undone-${name}`, 'body');
      await step('redo');
      deepEqual((await state(picture)).stored, chosen.stored);
    }

    // After Undo the other way in works too. A caption waiting in its field goes in with a file, and comes back out
    // with it. An address goes in as the author leaves its field, so the caption after it is a step of its own.
    await undone();
    await panel();
    const sent = chosen.sent.length + 5, byFile = way === 'an address';
    if (byFile) {
      await write('caption', 'The pier at dawn');
      await file();
    } else {
      await write('src', ADDRESS);
      await write('caption', 'The pier at dawn');
      await key('Enter');
    }
    const second = await state((now) => picture(now) && now.stored.caption === 'The pier at dawn');
    deepEqual(second.stored, { ...EMPTY, src: second.drawn, caption: 'The pier at dawn' });
    equal(second.sent.length, sent + (byFile ? 1 : 2));
    if (!byFile) {
      await step('undo');
      deepEqual((await state((now) => now.redo && !now.stored.caption)).stored, { ...EMPTY, src: ADDRESS });
    }
    await undone();
    await step('redo');
    if (!byFile) await step('redo');
    deepEqual((await state(picture)).stored, second.stored);
    if (!byFile) await step('undo');

    // The page as the app stored it after Undo, saved on a server and opened again.
    const { stored } = await undone();
    // The page saves each step itself. Once leaving it asks nothing, no save is on its way for this one to meet.
    await until(() => evaluate("dispatchEvent(new Event('beforeunload', { cancelable: true }))"), Boolean);
    await seed([BLOCKS[0], { ...stored, wide: BLOCKS[1].wide, compact: BLOCKS[1].compact }]);
    deepEqual((await visit()).stored, stored);
    await capture(`again-${name}`, 'body');
    await (way === 'a file' ? file : address)();
    deepEqual((await state(picture)).stored, { ...stored, src: chosen.drawn });
    await undone();
  });
}

for (const width of [390, 1440]) {
  test(`a first alt text waiting in its field goes in with the picture, and Undo takes both, at ${width}`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'agility-first-picture-')), path = join(dir, 'dot.png');
    t.after(() => rm(dir, { recursive: true, force: true }));
    await writeFile(path, Buffer.from(DOT, 'base64'));
    const { view, open, evaluate, send, key, capture } = await lookTab(t, BLOCKS, process.env.AGILITY_CAPTURES,
      { mouse: true });
    await view(width, 'light', 844);
    await open('/', `${EDITOR}?.readOnly === false`, 'light');
    await evaluate(APP);
    await evaluate(`${EDITOR}.focusBlock('pier')`);
    await key('F2');
    await until(() => evaluate(`${GROUP}?.checkVisibility()`), Boolean);
    await evaluate(`${GROUP}.querySelector('[name=alt]').focus()`);
    await send('Input.insertText', { text: 'A pier' });
    const { result } = await send('Runtime.evaluate', { expression: `${GROUP}.querySelector('input[type=file]')` });
    await send('DOM.setFileInputFiles', { files: [path], objectId: result.objectId });
    const now = await until(() => evaluate(STATE), (at) => at && picture(at));
    await capture(`beside-alt-${width}`, 'body');
    const both = { src: now.drawn, alt: 'A pier' };
    deepEqual([now.stored, now.sent], [{ ...EMPTY, ...both }, [both]]);
    doesNotMatch(now.said.join(' '), /not added|not saved|Core/);
    equal(await evaluate(`${GROUP}.querySelector('[name=alt]').value`), 'A pier');
    await evaluate(`${EDITOR}.undo()`);
    const undone = await until(() => evaluate(STATE), (at) => at && at.empty && at.redo);
    deepEqual(undone.stored, { ...EMPTY, src: '', alt: '' });
  });
}
