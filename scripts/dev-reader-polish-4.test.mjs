import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { pngPixels } from '../test-support/png-pixels.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const LOOKS = /** @type {const} */ ([[390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']]);
const STATUS = '#proof-label + [role=status]';
const CHECK = '#check [data-slot=button]';
const TERMINAL = '#tui-preview pre';
const EMAIL = '[data-slot=agility-mail-preview-panel]';
const DARK = `${EMAIL} [aria-label="Dark-mode checks"]`;
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const SETTLED = `${q('[data-slot=agility-surface-parity]')}?.getAttribute('aria-busy') === null`;

async function reader(t) {
  ok(findChrome(), 'Chrome is required for reader polish evidence');
  const port = await freePort();
  const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { evaluate, send, click, key } = tab;
  async function wait(expression) {
    const deadline = Date.now() + 15000;
    while (!(await evaluate(expression).catch(() => false))) {
      ok(Date.now() < deadline, expression);
      await setTimeout(40, undefined, { signal: t.signal });
    }
  }
  async function open() {
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await wait(`document.readyState === 'complete' && ${q('bp-agility')}?.readOnly === false && ${SETTLED}`);
  }
  /** @param {(typeof LOOKS)[number]} look */
  async function look([width, value]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    deepEqual(await evaluate('[innerWidth, matchMedia("(prefers-color-scheme: dark)").matches]'),
      [width, value === 'dark']);
  }
  async function surface(value, visible) {
    await click(`[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`);
    await wait(`${q(visible)}?.checkVisibility()`);
  }
  async function shot(selector, name) {
    const clip = await evaluate(`(async () => {
      await document.fonts.ready;
      // The whole frame: the preview it sits in scrolls inside a box of its own.
      ${q(selector)}.closest('[data-slot=agility-preview-dock] > *')?.style.setProperty('max-height', 'none');
      ${q(selector)}.scrollIntoView({ block: 'nearest' });
      const { x, y, width, height } = ${q(selector)}.getBoundingClientRect();
      return { x: Math.round(x + scrollX), y: Math.round(y + scrollY),
        width: Math.floor(width), height: Math.floor(height), scale: 1, beyond: y < 0 || y + height > innerHeight };
    })()`);
    // A shot beyond the window resizes it while it is taken: the dock then fits the preview's height again, over the
    // none set above, and the frame can move or be drawn mid-fit. A frame in the window is shot as it is.
    const beyond = clip.beyond;
    delete clip.beyond;
    if (beyond) t.diagnostic(`${name} is shot beyond the window`);
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: beyond });
    // Pixels are read by row: a frame that moved after it was measured would be read at the wrong rows.
    deepEqual(await evaluate(`(() => { const { x, y } = ${q(selector)}.getBoundingClientRect();
      return [Math.round(x + scrollX), Math.round(y + scrollY)]; })()`), [clip.x, clip.y], `${name} moved`);
    const png = Buffer.from(data, 'base64');
    const dir = process.env.AGILITY_READER_POLISH_EVIDENCE;
    if (dir) await writeFile(join(dir, `${name}.png`), png);
    return png;
  }
  return { ...tab, open, look, surface, wait, shot, draft: new URL('/api/draft', server.url), key };
}

test('Terminal pane sides join between rows at phone and desktop widths', { timeout: 90000 }, async (t) => {
  const page = await reader(t);
  await page.open();
  await page.surface('tui', TERMINAL);
  await page.click('[aria-label="Terminal width"] ui-segmented-control-item[value="120"]');
  // A new width checks the surfaces again once the browser is idle, and the Terminal's list of differences above the
  // frame redraws. Unwaited, the frame moved up 100 px between the measure and the shot, which began mid-frame.
  await page.wait(SETTLED);
  for (const look of LOOKS) {
    await page.look(look);
    const { line, cell, bottom, text } = await page.evaluate(`(() => {
      const pre = ${q(TERMINAL)};
      const style = getComputedStyle(pre);
      const rows = pre.textContent.split('\\n');
      return { line: parseFloat(style.lineHeight), cell: parseFloat(style.fontSize) * 0.63,
        bottom: rows.findIndex((row) => row.startsWith('┗')), text: rows[0] };
    })()`);
    match(text, /^┏━/);
    ok(bottom > 1, 'a focused pane has a top, text rows and a bottom');
    const contrast = (pixel, ground) => Math.max(...pixel.map((value, i) => Math.abs(value - ground[i])));
    const ground = Math.ceil(cell) + 1;
    const inked = (row) => row.slice(0, Math.ceil(cell)).some((pixel) => contrast(pixel, row[ground]) > 12);
    const gapIn = (rows) => {
      for (let y = Math.ceil(line * 0.7); y < Math.floor(line * (bottom + 0.3)); y++) if (!inked(rows[y])) return y;
      return -1;
    };
    let rows = pngPixels(await page.shot(TERMINAL, `terminal-${look.join('-')}`));
    // On CI a shot now and then had no left border from row 9, the first row read: inside the corner's stroke, not
    // between rows, and gone from the same frame's other paints. A seam a reader sees is in every paint, so the frame,
    // unchanged (shot checks it did not move), is shot once more, and a gap that is there again fails.
    if (gapIn(rows) >= 0) {
      await page.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
      rows = pngPixels(await page.shot(TERMINAL, `terminal-${look.join('-')}-again`));
    }
    const y = gapIn(rows), ink = rows.slice(0, 14).map((row) => (inked(row) ? '#' : '.')).join('');
    equal(y, -1, `${look.join(' ')}: left border has a gap at pixel row ${y} (line ${line}, cell ${cell}, ink ${ink})`);
  }
});

test('the dark-mode note uses the Email column while the toggle stays compact', { timeout: 90000 }, async (t) => {
  const page = await reader(t);
  await page.open();
  await page.surface('email', DARK);
  await page.click(`${DARK} ui-segmented-control-item[value=on]`);
  await page.wait(`document.getElementById(${q(DARK)}.getAttribute('aria-describedby')).checkVisibility()`);
  for (const look of LOOKS) {
    await page.look(look);
    const widths = await page.evaluate(`(() => {
      const control = ${q(DARK)};
      const note = document.getElementById(control.getAttribute('aria-describedby'));
      const reference = document.querySelector('#mail-preview [data-slot=agility-surface-differences]');
      return [note, control, reference].map((node) => node.getBoundingClientRect().width);
    })()`);
    const [note, toggle, column] = widths;
    ok(note > toggle, `${look.join(' ')} widths: ${widths}`);
    ok(Math.abs(note - column) < 1, `${look.join(' ')} widths: ${widths}`);
    await page.shot('#mail-preview', `email-${look.join('-')}`);
  }
});

test('Proof shows only its findings and exposes them as one keyboard-focusable status', { timeout: 120000 },
  async (t) => {
    const page = await reader(t);
    const draft = await fetch(page.draft).then((response) => response.json());
    const empty = structuredClone(draft.section);
    empty.blocks = empty.blocks.slice(0, 1);
    for (const frame of Object.values(empty.layout.frames)) {
      frame.places = { h1: frame.places.h1 };
    }
    const { state } = instantiateTemplate('hero', {
      section: draft.section, schema: { type: 'document', fields: [] }, doc: {},
    });
    const long = state.section;
    const additions = [{ id: 'empty-image', type: 'figure', caption: 'A field sketch' },
      { id: 'missing-url', type: 'action', label: 'Join the trail crew' },
      { id: 'video', type: 'video' }];
    long.blocks.push(...additions);
    for (const frame of Object.values(long.layout.frames)) {
      const row = Math.max(...Object.values(frame.places).map(({ area }) => area[2]));
      additions.forEach(({ id }, i) => { frame.places[id] = { area: [row + i, 1, row + i + 1, frame.cols + 1] }; });
    }
    for (const [name, section] of [['clean', empty], ['long', long]]) {
      const put = await fetch(page.draft, { method: 'PUT', body: JSON.stringify({ section }) });
      equal(put.status, 200);
      await page.open();
      await page.click(CHECK);
      await page.wait(`/^(Clean on Web\\b|Blocked$)/.test(${q('#proof-state')}.textContent)`);
      match(await page.evaluate(`${q('#proof-state')}.textContent`), /^Clean on Web\b(?!.*, with gaps)/);
      const lines = await page.evaluate(`${q(STATUS)}.innerText.trim().split(/\\n+/)`);
      if (name === 'clean') {
        deepEqual(lines, ['Clean on Web, Email and Terminal', 'The live page matches the canvas at all 5 widths.']);
      } else {
        for (const finding of [/^The live page matches/, /^Email shows .*Terminal shows/, /^Heading .*starter words/,
          /^Paragraph .*starter words/, /^Action .*starter words/, /^“A field sketch” has no picture/,
          /^Action “Join the trail crew” has no URL yet\. Readers won’t see it\. Show Join the trail crew$/,
          /^Video isn’t/]) {
          ok(lines.some((line) => finding.test(line)),
            `missing a separate line for ${finding}: ${lines.join(' | ')}`);
        }
      }
      for (const look of LOOKS) {
        await page.look(look);
        deepEqual(await page.evaluate(`${q(STATUS)}.innerText.trim().split(/\\n+/)`), lines);
        await page.shot('[aria-labelledby=proof-label]', `proof-${name}-${look.join('-')}`);
      }
      if (name === 'clean') continue;
      // Check page moved focus to the result with the region quiet; Tab away and back reads it as a live status.
      equal(await page.evaluate(`document.activeElement === ${q(STATUS)}`), true, 'the check moved focus here');
      await page.key('Tab', 'Tab', 8);
      for (let step = 0; step < 50 && !(await page.evaluate(`document.activeElement === ${q(STATUS)}`)); step++) {
        await page.key('Tab');
      }
      equal(await page.evaluate(`document.activeElement === ${q(STATUS)}`), true);
      const { nodes } = await page.send('Accessibility.getFullAXTree');
      const focused = nodes.filter(({ properties }) =>
        properties?.some(({ name, value }) => name === 'focused' && value.value));
      const status = focused.find(({ role }) => role?.value === 'status');
      equal(status?.name?.value, 'Proof');
      const properties = new Map(status.properties.map(({ name, value }) => [name, value.value]));
      deepEqual([properties.get('live'), properties.get('atomic')], ['polite', true]);
      // Each Show in the note is read by its whole name, which says where it shows the block.
      const shows = await page.evaluate(`[...document.querySelectorAll('#proof-surfaces [data-slot=button]')]
        .map((show) => [show.textContent, show.getAttribute('aria-label')])`);
      equal(status.description.value, shows.reduce((said, [seen, name]) => said.replace(seen, name), lines.join(' ')));
      await page.shot('[aria-labelledby=proof-label]', 'proof-keyboard-focus');
    }
  });
