import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../test-support/details.mjs';
import { inspectorTyping } from '../test-support/inspector-typing.mjs';
import { freePort, pressWhenStill } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_APPLY_CAPTURES;
const PANEL = '[data-slot=agility-block-inspector]';
const STATUS = PANEL + ' [data-slot=agility-block-errors]';
const APPLY = PANEL + ' ui-button[aria-label=Apply] [data-slot=button]';
const LAYOUT = PANEL + ' [data-slot=agility-place-toggle] [data-slot=button]';
const PALETTE = '[data-slot=agility-block-popover] ui-popover-trigger:defined button';
const block = (id) => `bp-agility [data-slot=agility-block][data-block-id=${id}]`;
const field = (name) => `${PANEL} [name=${name}]`;
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function until(read, description) {
  const deadline = performance.now() + 6000;
  do {
    if (await read()) return;
    await setTimeout(50);
  } while (performance.now() < deadline);
  assert.fail(`Timed out waiting for ${description}.`);
}

async function openEditor(t, width) {
  const port = await freePort();
  assert.equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { if (tab) await Promise.race([tab.close(), setTimeout(4000, undefined, { ref: false })]); }
    finally {
      try { await stopOwnedChrome(port, pid); }
      finally { await server.close(); }
    }
  });
  const draftUrl = new URL('/api/draft', server.url);
  const draft = () => fetch(draftUrl, { signal: AbortSignal.timeout(4000) }).then((res) => res.json());
  const start = await draft();
  start.section.blocks.push(
    { id: 'form', type: 'form', title: 'Garden signup', intro: 'Join the garden day.' },
    { id: 'list', type: 'list', items: ['Plant seeds', 'Clean tools'] },
  );
  const { compact, wide } = start.section.layout.frames;
  compact.places.form = { area: [14, 1, 18, 9] };
  wide.places.form = { area: [10, 2, 14, 12] };
  compact.places.list = { area: [18, 1, 22, 9] };
  wide.places.list = { area: [14, 2, 18, 12] };
  const seeded = await fetch(draftUrl, {
    method: 'PUT', body: JSON.stringify(start), signal: AbortSignal.timeout(4000),
  });
  assert.equal(seeded.status, 200);
  pid = await startChrome(port, { signal: t.signal });
  tab = await openTab(port, { timeoutMs: 4000 });
  await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await tab.send('Emulation.setDeviceMetricsOverride', { width, height: 980, mobile: false, deviceScaleFactor: 1 });
  assert.equal((await tab.send('Page.navigate', { url: server.url })).errorText, undefined);
  const editor = query('bp-agility');
  const ready = () => until(() => tab.evaluate(`document.readyState === 'complete' && ${editor}?.readOnly === false
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
    .catch(() => false), 'the editor to become editable');
  await ready();
  return { ...tab, ready, draft };
}

for (const width of [390, 1280, 1700]) {
  test(`Inspector edits apply and recover at a ${width} px window`, {
    skip: !findChrome(), timeout: 105000,
  }, async (t) => {
    const tab = await openEditor(t, width);
    const { draft, evaluate, ready, send } = tab;
    assert.equal(await evaluate("getComputedStyle(document.querySelector('main')).display === 'grid'"), width >= 1660);
    const press = async (selector) => {
      await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
      await pressWhenStill({ evaluate, send }, selector);
    };
    const select = async (id) => {
      await press(block(id));
      await tab.closeText();
      await until(() => evaluate(`${query(block(id))}?.getAttribute('aria-selected') === 'true'`),
        `selection of ${id}`);
    };
    const edit = async (name, text) => {
      await press(field(name));
      await evaluate(`${query(field(name))}.select()`);
      assert.equal(await evaluate(`document.activeElement === ${query(field(name))}`), true, name);
      if (text) await send('Input.insertText', { text });
      else await key('Backspace', 8);
    };
    const key = async (key, windowsVirtualKeyCode, modifiers = 0) => {
      const data = { key, code: key, windowsVirtualKeyCode, modifiers };
      const text = key === 'Enter' && !modifiers ? '\r' : undefined;
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...data, text });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...data });
    };
    const canvas = (id) => evaluate(`${query(block(id))}.textContent`);
    const status = () => evaluate(`${query(STATUS)}.textContent`);
    const focused = (selector) => evaluate(`document.activeElement === ${query(selector)}`);
    const saved = async (id, name, expected) => {
      await ready();
      const { section } = await draft();
      assert.deepEqual(section.blocks.find((block) => block.id === id)[name], expected, name);
    };
    const media = (value) => send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value }],
    });
    const shot = async (name) => {
      if (!CAPTURES) return;
      await mkdir(CAPTURES, { recursive: true });
      try {
        for (const scheme of ['light', 'dark']) {
          await media(scheme);
          await evaluate(`(async () => {
            await document.fonts.ready;
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          })()`);
          const { data } = await send('Page.captureScreenshot', { format: 'png' });
          await writeFile(join(CAPTURES, `${name}-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
        }
      } finally { await media('light'); }
    };

    const typing = await inspectorTyping(tab, edit, canvas);
    const undo = 'ui-button[aria-label=Undo]';
    await select('h1');
    await typing('h1', 'heading', 'Spring garden day', 'Welcome');
    assert.deepEqual(await evaluate(`[window.draftPuts, ${query(undo)}.hasAttribute('disabled')]`), [0, true]);
    await select('p1');
    await saved('h1', 'heading', 'Spring garden day');
    assert.equal(await evaluate('window.draftPuts'), 1);
    assert.equal(await canvas('h1'), 'Spring garden day');
    await shot('heading-applied-on-selection');

    await press(undo + ' [data-slot=button]');
    await saved('h1', 'heading', 'Welcome');
    assert.equal(await evaluate(`${query(undo)}.hasAttribute('disabled')`), true, 'one undo removed the edit');

    await select('h1');
    await edit('heading', 'Garden schedule');
    await key('Enter', 13);
    await saved('h1', 'heading', 'Garden schedule');
    assert.equal(await evaluate(`document.activeElement === ${query(field('heading'))}`), true);
    await edit('heading', '');
    await select('p1');
    assert.match(await status(), /Text on “Garden schedule” wasn’t applied. Heading cannot be empty./);
    assert.equal(await canvas('h1'), 'Garden schedule');
    await shot('invalid-edit-announced');

    await select('h1');
    assert.equal(await evaluate(`${query(field('heading'))}.value`), '');
    assert.equal(await evaluate(`${query(field('heading'))}.hasAttribute('data-invalid')`), true);
    await shot('invalid-edit-restored');
    await edit('heading', 'Spring garden day');
    await key('Tab', 9);
    await saved('h1', 'heading', 'Spring garden day');
    assert.equal(await evaluate(`document.activeElement === ${query(field('level'))}`), true);

    await select('p1');
    await typing('p1', 'text', 'Bring gloves.', undefined, () => key('Enter', 13));
    assert.equal(await evaluate(`${query(field('text'))}.value`), 'Bring gloves.\n');
    await send('Input.insertText', { text: 'Meet at the gate.' });
    await key('Enter', 13, width === 390 ? 2 : 4);
    await saved('p1', 'text', 'Bring gloves.\nMeet at the gate.');

    await select('a1');
    await edit('href', '/garden');
    await key('Enter', 13);
    await saved('a1', 'href', '/garden');

    await select('img');
    await edit('alt', 'A garden sign');
    await key('Tab', 9);
    await saved('img', 'alt', 'A garden sign');
    assert.equal(await evaluate(`document.activeElement === ${query(field('caption'))}`), true);
    assert.equal(await evaluate(`${query(block('img') + ' img')}.alt`), 'A garden sign');

    await select('form');
    await edit('form-title', 'Volunteer signup');
    await key('Tab', 9);
    await saved('form', 'title', 'Volunteer signup');
    assert.equal(await focused(field('form-intro')), true, 'Tab reaches the rebuilt intro');
    await shot('form-tab-focus');

    await edit('form-submit', 'Count me in');
    await key('Tab', 9);
    await saved('form', 'submit', 'Count me in');
    // Layout stands over Apply in the panel, and after it in the line.
    assert.equal(await focused(width === 1280 ? APPLY : LAYOUT), true, 'Tab reaches the next button, not Delete block');

    await select('list');
    await edit('list-item', 'Water seeds');
    await key('Enter', 13);
    assert.equal(await focused(`${field('list-item')}[aria-label="Blank item 1"]`), true);
    await saved('list', 'items', ['Water seeds', 'Clean tools']);
    await send('Input.insertText', { text: 'Check seedlings' });
    await key('Enter', 13, width === 390 ? 2 : 4);
    await saved('list', 'items', ['Water seeds', 'Check seedlings', 'Clean tools']);
    assert.equal(await focused(`${field('list-item')}[aria-label="Item 2"]`), true);

    if (width < 1660) {
      const insert = async (template, id) => {
        await press(PALETTE);
        await until(() => evaluate(`${query(PALETTE)}.getAttribute('aria-expanded') === 'true'`), 'the block palette');
        await evaluate(`${query(`[data-template-id=${template}] [data-slot=button]`)}.focus({ preventScroll: true })`);
        await key('Enter', 13);
        await until(() => evaluate(`!!${query(block(id))}`), `insertion of ${id}`);
        await ready();
      };
      const action = 'action-block-1', metric = 'metric-strip-first-1';
      await select('h1');
      await insert('action', action);
      await select(action);
      await typing(action, 'label', 'Volunteer at the garden', 'Name this link');
      await select('h1');
      await saved(action, 'label', 'Volunteer at the garden');
      assert.equal(await canvas(action), 'Volunteer at the garden');
      assert.equal(await focused(block('h1')), true, 'focus stays on the block clicked during blur');
      await shot('basics-action-applied-on-selection');

      await select(action);
      await edit('label', 'Join the garden day');
      await key('Enter', 13);
      await saved(action, 'label', 'Join the garden day');
      assert.equal(await canvas(action), 'Join the garden day');
      assert.equal(await focused(field('label')), true, 'Enter keeps focus in Link text');
      await evaluate(`${query(block(action))}.scrollIntoView({ block: 'center' })`);
      await shot('basics-action-applied-on-enter');

      await insert('metric-strip', metric);
      await select(metric);
      const before = await draft();
      await edit('metricFigure', '');
      await press(field('metricLabel'));
      assert.equal(await focused(field('metricLabel')), true, 'focus moves to the clicked Label');
      assert.equal(await evaluate(`${query(field('metricFigure'))}.value`), '');
      assert.equal(await evaluate(`${query(field('metricFigure'))}.hasAttribute('data-invalid')`), true);
      assert.match(await status(), /Fix the marked field before applying/);
      assert.equal(await evaluate(`${query('[data-block-type=metric] ui-field[invalid] ui-field-error')}.textContent`),
        'Figure cannot be empty.');
      assert.match(await canvas(metric), /00%/);
      assert.equal((await draft()).rev, before.rev, 'an empty Figure did not save');
      await evaluate(`${query(block(metric))}.scrollIntoView({ block: 'center' })`);
      await shot('required-figure-error-on-blur');
    }
  });
}
