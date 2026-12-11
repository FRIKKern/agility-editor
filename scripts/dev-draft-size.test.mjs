import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { crc32 } from 'node:zlib';
import { openTab } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_DRAFT_CAPTURES;
const SOURCE = 'input[name=src]';
const ERROR = '#draft-error';
const LIMIT = '[data-slot=agility-field-limit]';
const BUTTON = (label) => `ui-button[aria-label="${label}"] [data-slot=button]`;
const APPLY = BUTTON('Apply');
const CREATE = BUTTON('Add field and fill this block');
const PUT = '/api/draft';
const RETRY = '#retry-save button';
const IMG = '[data-block-id=img]';
const HEAD = '[data-block-id=h1]';
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

// Add PNG metadata to the synthetic starting image to make valid images of controlled sizes.
function pngWithText(source, bytes) {
  const png = Buffer.from(source.split(',')[1], 'base64');
  const text = Buffer.from('tEXtComment\0' + 'A'.repeat(bytes));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(text.length - 4);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(text));
  const image = Buffer.concat([png.subarray(0, -12), length, text, checksum, png.subarray(-12)]);
  return 'data:image/png;base64,' + image.toString('base64');
}

/** @template T @param {() => Promise<T>} read @param {(value: T) => boolean} [matches] */
async function until(read, matches = Boolean) {
  const deadline = performance.now() + 15000;
  for (;;) {
    const value = await read();
    if (matches(value)) return value;
    if (performance.now() >= deadline) throw new Error(`Unexpected value: ${JSON.stringify(value)}`);
    await setTimeout(50);
  }
}

test('the editor refuses an oversized paste, keeps failed saves undoable and gates the 501st field', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const server = await startDevServer(0);
  t.after(() => server.close());
  const port = await freePort();
  equal(await chromeUp(port), false);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click } = tab;
  const draftUrl = new URL(PUT, server.url);
  const stored = () => fetch(draftUrl).then((response) => response.json());

  const section = createM1Page();
  const figure = section.blocks.find(({ id }) => id === 'img');
  section.blocks.push({ ...figure, id: 'other', src: pngWithText(figure.src, 450 * 1024) });
  section.blocks[1].binding = { field: 'summary', mode: 'rich' };
  const fields = Array.from({ length: 498 }, (_, i) => ({ name: `f${i}`, title: `Field ${i}`, type: 'string' }));
  fields.push({ name: 'summary', title: 'Summary', type: 'portableDoc' });
  equal((await fetch(draftUrl, { method: 'PUT', body: JSON.stringify({ section, fields }) })).status, 200);

  await send('Page.enable');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1050, deviceScaleFactor: 1, mobile: false });
  equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  const editor = query('bp-agility');
  const ready = () => until(() => evaluate(`document.readyState === 'complete' && ${editor}?.readOnly === false`)
    .catch(() => false));
  await ready();
  equal(await evaluate(`${query(ERROR)}.getAttribute('role')`), 'status');
  await evaluate(`(() => {
    window.editor = ${editor};
    window.writes = [];
    const send = window.fetch;
    window.fetch = async (url, init) => {
      if (url !== '/api/draft' || init?.method !== 'PUT') return send(url, init);
      const attempt = { bytes: init.body.length };
      writes.push(attempt);
      if (window.oversizeNext) {
        window.oversizeNext = false;
        init.body = init.body.padEnd(2 * 1024 * 1024, ' ');
        attempt.bytes = init.body.length;
      }
      const disconnect = window.disconnectNext;
      if (disconnect || window.pauseNext) {
        window.disconnectNext = window.pauseNext = false;
        await new Promise((resolve) => { window.releaseSave = resolve; });
        delete window.releaseSave;
      }
      if (disconnect) throw new TypeError('Failed to fetch');
      const response = await send(url, init);
      attempt.status = response.status;
      return response;
    };
  })()`);
  const text = (selector) => evaluate(`${query(selector)}.textContent`);
  const visible = (selector) => evaluate(`Boolean(${query(selector)}?.getClientRects().length)`);
  const press = async (selector) => {
    await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
    await click(selector);
  };
  const disabled = (selector) => evaluate(`${query(selector)}.hasAttribute('data-disabled')`);
  const fill = (selector, value) => evaluate(`(() => {
    const input = ${query(selector)};
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const save = async (selector = APPLY) => { await press(selector); await ready(); };
  const capture = async (name, selector) => {
    if (!CAPTURES) return;
    await mkdir(CAPTURES, { recursive: true });
    await evaluate(`(async () => {
      ${query(selector)}.scrollIntoView({ block: 'center' });
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    })()`);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, name + '.png'), Buffer.from(shot.data, 'base64'));
  };
  const heading = () => evaluate('editor.section.blocks[0].heading');
  const imageSource = () => evaluate("editor.section.blocks.find(({ id }) => id === 'img').src");

  for (const value of ['First edit', 'Second edit']) {
    await press(HEAD);
    await fill('input[name=heading]', value);
    await save();
  }
  await save(BUTTON('Undo'));
  equal(await heading(), 'First edit');
  const saved = await stored();

  // Save the pasted PNG data URL only if the whole draft fits. Each image alone would fit.
  const writeCount = await evaluate('writes.length');
  await press(IMG);
  // The starting image is saved in the page, so its field shows a description until Use a web address opens it.
  await press(BUTTON('Use a web address'));
  const pasted = pngWithText(figure.src, 345 * 1024);
  await evaluate(`${query(SOURCE)}.focus(); ${query(SOURCE)}.select()`);
  await send('Browser.grantPermissions', {
    origin: new URL(server.url).origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
  });
  await send('Page.bringToFront');
  await evaluate(`navigator.clipboard.writeText(${JSON.stringify(pasted)})`);
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'v', code: 'KeyV', commands: ['Paste'] });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV' });
  await until(() => evaluate(`${query(SOURCE)}.value.length`), (length) => length === pasted.length);
  const imageError = 'ui-field:has([name=src]) ui-field-error';
  equal(await visible(imageError), true);
  match(await text(imageError), /would push the draft over 1 MiB.*smaller image/);
  equal(await disabled(APPLY), true);
  equal(await evaluate('writes.length'), writeCount);
  equal(await imageSource(), figure.src);
  equal(await evaluate('editor.canRedo()'), true);
  deepEqual(await stored(), saved);
  await capture('image-too-large', imageError);

  const smaller = pngWithText(figure.src, 32);
  await fill(SOURCE, smaller);
  equal(await visible(imageError), false);
  await save();
  equal(await imageSource(), smaller);
  equal((await stored()).section.blocks[2].src, smaller);

  // The browser itself sends a full 2 MiB. Chrome must deliver the real 413 to the editor.
  await press(HEAD);
  await fill('input[name=heading]', 'Kept after 413');
  await evaluate('window.oversizeNext = true');
  await save();
  deepEqual(await evaluate('writes.at(-1)'), { status: 413, bytes: 2 * 1024 * 1024 });
  match(await text(ERROR), /Your edits are still here.*The draft is over 1 MiB/);
  equal(await heading(), 'Kept after 413');
  equal((await stored()).section.blocks[0].heading, 'First edit');
  await capture('save-too-large', ERROR);
  await save(BUTTON('Undo'));
  equal(await heading(), 'First edit');
  await save(BUTTON('Redo'));
  equal((await stored()).section.blocks[0].heading, 'Kept after 413');

  // An explicit rich binding offers only rich fields, even when most fields are plain strings.
  await press('[data-block-id=p1]');
  deepEqual(await evaluate(`${query('ui-select[aria-label="Document field"]')}.items.map(({ value }) => value)`),
    ['summary']);
  await press(HEAD);
  await fill('#field-binding input[aria-label="Field name"]', 'title');
  await fill('#field-binding input[aria-label="Field title"]', 'Title');
  equal(await disabled(CREATE), false);
  await evaluate('window.disconnectNext = true');
  await press(CREATE);
  await until(() => evaluate('Boolean(window.releaseSave)'));
  equal(await evaluate('editor.readOnly'), true);
  equal(await text(ERROR), 'Saving…');
  await evaluate('window.releaseSave()');
  await ready();
  match(await text(ERROR), /Your edits are still here.*Could not reach the save service/);
  equal(await evaluate('editor.section.blocks[0].binding.field'), 'title');
  equal((await stored()).fields.length, 499);
  equal(await visible(RETRY), true);
  await capture('save-disconnected', ERROR);

  const retryFocused = () => evaluate(`document.activeElement === ${query(RETRY)}`);
  await evaluate(`window.disconnectNext = true; ${query(RETRY)}.focus()`);
  const retrySave = async () => {
    equal(await retryFocused(), true, 'Retry has focus before Enter');
    const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...enter });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
    await until(() => evaluate('Boolean(window.releaseSave)'));
    equal(await evaluate('editor.readOnly'), true);
    equal(await text(ERROR), 'Saving…');
    equal(await retryFocused(), true, 'Retry keeps focus during the request');
  };
  await retrySave();
  await evaluate('window.releaseSave()');
  await ready();
  equal(await retryFocused(), true, 'Retry keeps focus after another failed request');
  match(await text(ERROR), /Could not reach the save service/);
  await evaluate('window.pauseNext = true');
  await retrySave();
  await capture('retry-in-flight', RETRY);
  await evaluate('window.releaseSave()');
  await ready();
  equal(await text(ERROR), '');
  equal(await visible(RETRY), false);
  equal(await evaluate(`document.activeElement.closest('${HEAD}') !== null`), true,
    'Focus returns to the selected heading after Retry succeeds');
  await capture('retry-succeeded', HEAD);
  // A free name typed, then [fields, h1's field, Create shown, Create refused, limit shown]
  const after = async (step, want) => {
    if (step) await save(BUTTON(step));
    for (const part of ['name', 'title']) await fill(`#field-binding input[aria-label="Field ${part}"]`, 'lead');
    const { fields: list, section } = await stored();
    const on = await visible(CREATE);
    deepEqual([list.length, section.blocks[0].binding?.field, on, on && await disabled(CREATE),
      await visible(LIMIT)], want, step);
  };
  await after('', [500, 'title', false, false, false]);
  await after('Undo', [499, undefined, true, false, false]);
  await after('Redo', [500, 'title', false, false, false]);
  await after('Unbind field', [500, undefined, true, true, true]);
  match(await text(LIMIT), /at most 500 document fields/);
  await capture('field-limit', LIMIT);
});
