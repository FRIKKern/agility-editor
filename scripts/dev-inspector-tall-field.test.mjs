import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome } from './lib/chrome.mjs';

// At 390, on a long page scrolled up, the inspector is a sheet pinned at 38dvh, and a field with an error can be taller
// than the room between its top fade and the pinned Apply row. The focused control then stays whole, and no more of
// the field sits under a fade than the room forces. With AGILITY_EVIDENCE_DIR set it saves
// tall-field-<case>-390-<scheme>.png there.
const DIR = process.env.AGILITY_EVIDENCE_DIR;
const PANEL = '.inspector [data-slot=agility-block-inspector]';
const ROW = `${PANEL} > [data-slot=agility-block-actions]`;
const PAINT = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))';
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const block = (id) => `bp-agility [data-slot=agility-block][data-block-id="${id}"]`;

async function until(read, what) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await read().catch(() => false)) return;
    await setTimeout(50);
  }
  assert.fail(`Timed out waiting for ${what}.`);
}

// The room (below the top fade, above the row's fade), the focused control and its field, and the field's error.
const READ = `(() => {
  const aside = document.querySelector('.inspector');
  const row = ${q(ROW)};
  const fade = (node) => {
    const style = getComputedStyle(node, '::before');
    return Number(style.opacity) > 0 ? parseFloat(style.blockSize) : 0;
  };
  const a = document.activeElement;
  const field = a.closest('[data-slot=field]');
  const box = (node) => { const r = node.getBoundingClientRect(); return [r.top, r.bottom]; };
  const error = [...field.querySelectorAll('[data-slot=field-error]')].find((node) => !node.hidden && node.textContent);
  return { name: a.getAttribute('aria-label') || a.textContent.trim(), pinned: getComputedStyle(aside).position,
    capped: Math.abs(aside.getBoundingClientRect().height - 0.38 * innerHeight) < 2,
    top: aside.getBoundingClientRect().top + aside.clientTop + fade(${q(PANEL)}),
    bottom: row.getBoundingClientRect().top - fade(row),
    control: box(a), field: box(field), error: error ? box(error) : null };
})()`;

async function openEditor(t, scheme) {
  const port = await freePort();
  assert.equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let tab;
  t.after(async () => {
    try { if (tab) await Promise.race([tab.close(), setTimeout(4000, undefined, { ref: false })]); }
    finally { await server.close(); }
  });
  // A long list under the link makes the page long, so the sheet keeps its 38dvh cap over the canvas.
  const draftUrl = new URL('/api/draft', server.url);
  const start = await (await fetch(draftUrl, { signal: AbortSignal.timeout(4000) })).json();
  const items = Array.from({ length: 12 }, (_, i) => `Point ${i + 1}`);
  start.section.blocks.push({ id: 'list', type: 'list', items });
  const { compact, wide } = start.section.layout.frames;
  compact.places.list = { area: [14, 1, 30, 9] };
  wide.places.list = { area: [10, 2, 14, 12] };
  const body = JSON.stringify(start);
  assert.equal((await fetch(draftUrl, { method: 'PUT', body, signal: AbortSignal.timeout(4000) })).status, 200);
  await startTestChrome(t, port, { waitMs: 15000 });
  tab = await openTab(port, { timeoutMs: 8000 });
  await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  const metrics = { width: 390, height: 844, deviceScaleFactor: 1, mobile: false };
  await tab.send('Emulation.setDeviceMetricsOverride', metrics);
  assert.equal((await tab.send('Page.navigate', { url: server.url })).errorText, undefined);
  await until(() => tab.evaluate(`document.readyState === 'complete' && ${q('bp-agility')}?.readOnly === false`),
    'the editor');
  return tab;
}

async function select(tab, id) {
  await tab.evaluate(`${q(block(id))}.scrollIntoView({ block: 'nearest' })`);
  await tab.click(block(id));
  await until(() => tab.evaluate(`${q(block(id))}.getAttribute('aria-selected') === 'true'`), `${id} selected`);
  await tab.evaluate(PAINT);
}

async function type(tab, selector, text) {
  await tab.evaluate(`(() => { const node = ${q(`${PANEL} ${selector}`)}; node.focus(); node.select(); })()`);
  await tab.evaluate(PAINT);
  if (text) await tab.send('Input.insertText', { text });
  else await tab.key('Backspace');
}

// The control is whole between the fades, and the field is cut by no more than it is taller than the room: a field
// that fits, error and all, is whole.
async function assertFitted(tab, what, scheme) {
  await tab.evaluate(PAINT);
  await tab.evaluate(PAINT);
  const r = await tab.evaluate(READ);
  if (DIR) {
    const shot = await tab.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(DIR, `tall-field-${what}-390-${scheme}.png`), Buffer.from(shot.data, 'base64'));
  }
  const seen = `${what}: ${r.name} ${JSON.stringify(r)}`;
  assert.deepEqual([r.pinned, r.capped], ['sticky', true], `${seen}: pinned at 38dvh`);
  assert.ok(r.error, `${seen}: an error shows`);
  const room = r.bottom - r.top;
  assert.ok(r.control[0] >= r.top - 0.5 && r.control[1] <= r.bottom + 0.5, `${seen}: the control is whole`);
  const cut = Math.max(0, r.top - r.field[0]) + Math.max(0, r.field[1] - r.bottom);
  const forced = Math.max(0, r.field[1] - r.field[0] - room);
  assert.ok(cut <= forced + 1, `${seen}: ${cut} px of the field is under a fade, where the room forces ${forced}`);
  return r;
}

for (const scheme of ['light', 'dark']) {
  test(`at 390 in ${scheme}, a tall field with an error keeps its control and its error clear of the fades`, {
    timeout: 120000, skip: !findChrome(),
  }, async (t) => {
    const tab = await openEditor(t, scheme);
    await select(tab, 'img');
    // A bad image address: the error shows once focus moves on, to Choose image… in the same field.
    await type(tab, 'input[name=src]', 'not-an-image');
    await tab.key('Tab');
    await assertFitted(tab, 'bad-image', scheme);
    // An emptied one, and back to it from Alt text with Shift+Tab.
    await type(tab, 'input[name=src]', '');
    await tab.key('Tab');
    await assertFitted(tab, 'empty-image', scheme);
    await tab.key('Tab');
    await tab.key('Tab', 'Tab', 8);
    await assertFitted(tab, 'shift-tab-image', scheme);
    // A bad link address says so once focus leaves it. Back with Shift+Tab, its error then follows each edit.
    await select(tab, 'a1');
    await type(tab, 'textarea[name=href]', 'not a web address');
    await tab.key('Tab');
    await tab.key('Tab', 'Tab', 8);
    await assertFitted(tab, 'bad-link', scheme);
    await tab.send('Input.insertText', { text: ' still not one' });
    await assertFitted(tab, 'bad-link-typing', scheme);
  });
}
