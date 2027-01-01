import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { FOOT, openTab } from '../test-support/details.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome } from './lib/chrome.mjs';

// Short windows: the inspector's sheet is too short for a long list, so it scrolls while Apply and Delete stay put.
// From 1660 px the inspector is a column, with Move and Layout before its foot; 1700×720 and 1920×720 keep that
// layout in the same checks, for a long form too.
/** @type {object} */
const LIST = { type: 'list', items: Array.from({ length: 12 }, (_, i) => `Point ${i + 1}`) };
/** @type {object} */
const FORM = { type: 'form', title: 'Signup', intro: 'Join us', submit: 'Send',
  questions: Array.from({ length: 6 }, (_, i) => ({ prompt: `Question number ${i + 1}` })) };
const KINDS = [
  { name: 'List', added: LIST, stops: ['Ordered', 'Item 12', 'Add item'],
    sizes: [[1280, 800], [1280, 720], [1440, 900], [390, 844], [1700, 720], [1920, 720]] },
  { name: 'Form', added: FORM, stops: ['Question 1', 'Question 6', 'Add question'], sizes: [[1700, 720], [1920, 720]] },
];
const PANEL = '.inspector [data-slot=agility-block-inspector]';
const FIELDS = `${PANEL} > [data-block-type]:not([hidden])`;
/** What stands at the foot: Apply's row in the column, the line under the page, which on a phone has less. */
const atFoot = (width) => (width >= 1660
  ? ['Apply', 'Delete block'] : width >= 700
  ? ['+ Block after this one', 'Move up', 'Move down', 'Details', 'Layout', 'Delete block']
  : ['Move up', 'Move down', '+ Block after this one', 'Details']);
const block = (id) => `bp-agility [data-slot=agility-block][data-block-id="${id}"]`;
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const PAINT = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))';

async function until(read, what) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await read().catch(() => false)) return;
    await setTimeout(50);
  }
  assert.fail(`Timed out waiting for ${what}.`);
}

// Serves the editor with a long block added, in a fresh Chrome that the test always closes.
async function openEditor(t, width, height, scheme = 'light', added = LIST) {
  const port = await freePort();
  assert.equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let tab;
  t.after(async () => {
    try { if (tab) await Promise.race([tab.close(), setTimeout(4000, undefined, { ref: false })]); }
    finally { await server.close(); }
  });
  const draftUrl = new URL('/api/draft', server.url);
  const start = await (await fetch(draftUrl, { signal: AbortSignal.timeout(4000) })).json();
  start.section.blocks.push({ ...added, id: 'list' });
  const { compact, wide } = start.section.layout.frames;
  compact.places.list = { area: [14, 1, 18, 9] };
  wide.places.list = { area: [10, 2, 14, 12] };
  const body = JSON.stringify(start);
  const seeded = await fetch(draftUrl, { method: 'PUT', body, signal: AbortSignal.timeout(4000) });
  assert.equal(seeded.status, 200);
  await startTestChrome(t, port);
  tab = await openTab(port, { timeoutMs: 8000 });
  await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  assert.equal((await tab.send('Page.navigate', { url: server.url })).errorText, undefined);
  await until(() => tab.evaluate(`document.readyState === 'complete' && ${query('bp-agility')}?.readOnly === false
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`), 'the editor');
  return tab;
}

async function selectList(tab) {
  await tab.evaluate(`${query(block('list'))}.scrollIntoView({ block: 'nearest' })`);
  await tab.click(block('list'));
  await until(() => tab.evaluate(`${query(block('list'))}.getAttribute('aria-selected') === 'true'
    && !!${query(FIELDS)}`), 'the list to be selected');
  await tab.evaluate(PAINT);
}

// The scrolling part's edges (the sheet's top, the pinned row's top), how deep each fade is while it shows, and
// whether there is more past either edge.
const READ = `(() => {
  const aside = document.querySelector('.inspector');
  const row = ${query(FOOT)};
  const fade = (node) => {
    const style = getComputedStyle(node, '::before');
    return Number(style.opacity) > 0 ? parseFloat(style.blockSize) : 0;
  };
  return { top: aside.getBoundingClientRect().top, bottom: row.getBoundingClientRect().top,
    fadeTop: fade(aside.querySelector(${JSON.stringify(PANEL)})), fadeEnd: fade(row),
    above: aside.scrollTop > 0.5, below: aside.scrollTop + aside.clientHeight < aside.scrollHeight - 0.5,
    scrolls: aside.scrollHeight > aside.clientHeight + 0.5 };
})()`;

// Whether a node is wholly on screen and the topmost thing at its middle, and whether it scrolls with the fields.
const SEEN = (expression) => `(() => {
  const node = ${expression};
  const r = node.getBoundingClientRect();
  const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
  return { name: node.getAttribute('aria-label') || node.name || node.textContent.trim().slice(0, 30),
    top: r.top, bottom: r.bottom, inFields: !node.closest(${JSON.stringify(FOOT)}),
    whole: r.top >= -0.5 && r.bottom <= innerHeight + 0.5 && r.left >= -0.5 && r.right <= innerWidth + 0.5,
    hit: !!hit && (node === hit || node.contains(hit) || hit.contains(node)) };
})()`;

// An edge with fields past it fades, and only such an edge: a field is cut at that edge only where it fades out.
function assertEdges(edges, where) {
  assert.equal(edges.fadeTop > 0, edges.above, `${where}: the top fades exactly when fields are above`);
  assert.equal(edges.fadeEnd > 0, edges.below, `${where}: the end fades exactly when fields are below`);
}

for (const { name, added, stops: named, width, height } of KINDS.flatMap((kind) =>
  kind.sizes.map(([width, height]) => ({ ...kind, width, height })))) {
  test(`at ${width}×${height}, a long ${name} inspector scrolls its fields and keeps its foot whole`, {
    timeout: 90000, skip: !findChrome(),
  }, async (t) => {
    const tab = await openEditor(t, width, height, 'light', added);
    await selectList(tab);
    const sheet = await tab.evaluate(`(() => {
      const aside = document.querySelector('.inspector');
      const r = aside.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: r.height, cap: parseFloat(getComputedStyle(aside).maxHeight) };
    })()`);
    assert.ok(sheet.top >= 0 && sheet.bottom <= height + 0.5, `the inspector spans ${sheet.top}–${sheet.bottom}`);
    // The fields overflow, so the inspector takes all the height it is allowed before it scrolls.
    assert.ok(sheet.height >= sheet.cap - 0.5, `the inspector is ${sheet.height} px of its ${sheet.cap} px`);
    for (const label of atFoot(width)) {
      const seen = await tab.evaluate(SEEN(query(`${PANEL} ui-button[aria-label="${label}"] [data-slot=button],
        ${PANEL} button[aria-label="${label}"]`)));
      assert.deepEqual([seen.whole, seen.hit, seen.inFields], [true, true, false], `${seen.name}: ${seen.top}`);
    }
    const rest = await tab.evaluate(READ);
    assert.equal(rest.scrolls, true, 'its fields overflow the sheet, so this case scrolls');
    assertEdges(rest, 'at rest');
    await tab.evaluate(`(() => { const aside = document.querySelector('.inspector');
      aside.scrollTop = aside.scrollHeight / 2; })()`);
    await tab.evaluate(PAINT);
    assertEdges(await tab.evaluate(READ), 'midway');

    // Tab from the first field to Delete block: each stop shows whole, clear of both fades.
    await tab.evaluate(`(() => { document.querySelector('.inspector').scrollTop = 0;
      [...${query(FIELDS)}.querySelectorAll('input, textarea, button, [role=checkbox], [tabindex="0"]')]
        .find((node) => !node.disabled && node.tabIndex >= 0 && node.getClientRects().length).focus();
    })()`);
    const stops = [];
    for (let step = 0; step < 80; step++) {
      await tab.evaluate(PAINT);
      if (!(await tab.evaluate(`!!document.activeElement?.closest(${JSON.stringify(PANEL)})`))) break;
      const seen = await tab.evaluate(SEEN('document.activeElement'));
      const edges = await tab.evaluate(READ);
      stops.push(seen.name);
      assert.deepEqual([seen.whole, seen.hit], [true, true], `${seen.name} on Tab: ${seen.top}–${seen.bottom}`);
      if (seen.inFields) {
        assert.ok(seen.top >= edges.top + edges.fadeTop - 0.5 && seen.bottom <= edges.bottom - edges.fadeEnd + 0.5,
          `${seen.name} (${seen.top}–${seen.bottom}) clears the fades of ${edges.top}–${edges.bottom}`);
      }
      assertEdges(edges, `at ${seen.name}`);
      await tab.key('Tab');
    }
    assert.deepEqual(named.filter((name) => !stops.includes(name)), [],
      `Tab went through every field: ${stops.join(', ')}`);
    const last = width >= 1660 ? ['Move up', 'Move down', 'Layout', ...atFoot(width)] : atFoot(width);
    assert.deepEqual(stops.slice(-last.length), last);
  });
}

test('with no block selected, the inspector shows its note in place and nothing in it scrolls', {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const tab = await openEditor(t, 1280, 720, 'dark');
  const empty = await tab.evaluate(`(() => {
    const aside = document.querySelector('.inspector');
    const note = aside.querySelector('[data-slot=agility-block-empty]');
    return { position: getComputedStyle(aside).position, note: !note.hidden && note.getClientRects().length > 0,
      open: aside.querySelectorAll('[data-block-type]:not([hidden])').length,
      over: aside.scrollHeight - aside.clientHeight };
  })()`);
  assert.deepEqual(empty, { position: 'sticky', note: true, open: 0, over: 0 });
});
