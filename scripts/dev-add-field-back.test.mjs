import { deepEqual, equal, fail } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const SUMMARY = '#field-binding [data-slot=agility-current-binding]';
const ADD_BACK = '#field-binding ui-button[aria-label="Add field “intro” back"]';
const GONE = 'This block is filled from “intro”, which the document no longer has.';
const EVIDENCE = process.env.AGILITY_EVIDENCE_DIR;

async function until(read, matches, what) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read().catch(() => undefined);
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`${what}: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('a block whose field the draft no longer has gets it back by keyboard, and one Undo takes it out again', {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  if (EVIDENCE) await mkdir(EVIDENCE, { recursive: true });
  const draftUrl = new URL('/api/draft', server.url);
  const draft = () => fetch(draftUrl).then((response) => response.json());
  const put = async (body) => {
    const response = await fetch(draftUrl, { method: 'PUT', body: JSON.stringify(body) });
    equal(response.status, 200);
    return response.json();
  };
  // The paragraph is filled from Intro; then a draft saved elsewhere drops the field and keeps the binding.
  const start = await draft();
  const section = structuredClone(start.section);
  const p1 = section.blocks.find(({ id }) => id === 'p1');
  p1.binding = { field: 'intro' };
  const bound = await put({ section, fields: [{ name: 'intro', title: 'Intro', type: 'string' }], rev: start.rev });
  const { rev } = await put({ section, fields: [], rev: bound.rev });

  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, key } = tab;
  const shot = async (name) => {
    if (!EVIDENCE) return;
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(join(EVIDENCE, name), Buffer.from(data, 'base64'));
  };
  const look = async (width, scheme) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  };
  await look(390, 'dark');
  equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  await until(() => evaluate(`(() => {
    const editor = document.querySelector('bp-agility');
    return document.readyState === 'complete' && editor?.readOnly === false && editor.rev === ${JSON.stringify(rev)}
      && Boolean(customElements.get('ui-select'));
  })()`), Boolean, 'the editor is ready');
  const line = () => evaluate(`document.querySelector('${SUMMARY}').innerText`);
  const into = (selector) =>
    evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`);
  // Keys reach the editor once the last save is done (it is read-only while one runs).
  const ready = () => until(() => evaluate(`document.querySelector('bp-agility').readOnly === false`), Boolean,
    'the save is done');
  const active = (selector) => evaluate(`document.activeElement?.matches(${JSON.stringify(selector)}) ?? false`);

  await evaluate(`document.querySelector('bp-agility').select(['p1'])`);
  await until(line, Boolean, 'the panel names the block');
  await into(SUMMARY);
  await shot('missing-390-dark.png');
  equal(await line(), GONE, 'the panel names the missing field');
  equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'nothing scrolls sideways at 390');
  deepEqual((await draft()).fields, [], 'the list the draft sent stays as sent');

  // Keyboard only: from the line that names the field, Tab reaches Add field “intro” back, and Enter presses it.
  await evaluate(`document.querySelector('${SUMMARY}').focus()`);
  await key('Tab');
  equal(await active(`${ADD_BACK} [data-slot=button]`), true, 'Add field back is the next stop');
  await shot('add-back-focus-390-dark.png');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r',
    windowsVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await until(line, (text) => text?.endsWith(' — filled from intro'), 'the block is filled from its field again');
  equal(await active(SUMMARY), true, 'focus lands on the line, as after Add field and fill');
  const saved = (fields) => until(draft, (now) => JSON.stringify(now?.fields) === JSON.stringify(fields), 'saved');
  await saved([{ name: 'intro', title: 'intro', type: 'string' }]);
  await shot('added-back-390-dark.png');
  // The step is named for what it did, as the button says it, not for a fill.
  const rows = `[...document.querySelectorAll('[data-slot=agility-history-panel] li')].map((row) => row.textContent)`;
  equal((await evaluate(rows)).some((row) => row.includes('Added field “intro” back')), true, 'the History row');
  equal(await evaluate(`document.querySelector('bp-agility ui-button[aria-label=Undo] [data-slot=button]').title`),
    'Undo: add field “intro” back');

  await ready();
  // One Undo, by keys from that line: the field is out of the saved draft and the panel says so again.
  await key('z', 'KeyZ', 2);
  equal(await until(line, (text) => text === GONE, 'Undo takes the field back out'), GONE);
  await until(() => evaluate(`document.querySelector('[data-slot=agility-key-note]')?.textContent`),
    (text) => text === 'Undid: added field “intro” back.', 'the Undid note names the step');
  await saved([]);
  deepEqual((await draft()).section.blocks.find(({ id }) => id === 'p1').binding, { field: 'intro' });
  await ready();
  await key('z', 'KeyZ', 2 | 8);
  await until(line, (text) => text?.endsWith(' — filled from intro'), 'Redo brings it back');
  await saved([{ name: 'intro', title: 'intro', type: 'string' }]);

  await ready();
  await key('z', 'KeyZ', 2);
  await until(line, (text) => text === GONE, 'undone again for the light shot');
  await saved([]);
  await ready();
  const offOn = `[...document.querySelectorAll('#field-binding [data-slot=agility-binding-actions] ui-button')]
    .filter((host) => !host.hidden)
    .map((host) => host.querySelector('[data-slot=button]').hasAttribute('data-disabled'))`;
  deepEqual(await evaluate(offOn), [false, false], 'Add field back and Stop filling are both on');
  await look(1280, 'light');
  await into(SUMMARY);
  await shot('missing-1280-light.png');
});
