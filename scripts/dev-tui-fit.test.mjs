import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PORT = 23700 + process.pid % 1500;
const TERMINAL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]';
const HEADING = 'Welcome to a remarkably long heading that keeps going far past the edge of any narrow preview box';
const ALT = 'A triangle centered on a plain background, drawn with soft shadows and a gentle gradient across it.';

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('the editor page shows every column of the terminal frame at each offered width', { timeout: 90000,
  skip: !findChrome() }, async (t) => {
  const server = await startDevServer(0);
  equal(await chromeUp(PORT), false);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(PORT, pid); await server.close(); }
  });
  const api = (path, init) => fetch(new URL(path, server.url), init).then((res) => res.json());
  const start = await api('/api/draft');
  Object.assign(start.section.blocks[0], { heading: HEADING });
  Object.assign(start.section.blocks[2], { alt: ALT });
  equal((await api('/api/draft', { method: 'PUT', body: JSON.stringify(start) })).rev, '2');

  pid = await startChrome(PORT);
  tab = await openTab(PORT);
  const { send, evaluate, click } = tab;
  await send('Page.enable');
  const open = async (width) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await until(() => evaluate(`document.readyState === 'complete'
      && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false), Boolean);
  };
  await open(1280);
  // Bind the paragraph as the field binding panel does: one host-local op, saved like any edit. Not the figure: a bound
  // figure with no value shows a placeholder in place of its alt, and the long alt line is what this test needs.
  equal(await evaluate(`document.querySelector('bp-agility')
    .apply({ op: 'set-block-binding', id: 'p1', field: 'hero' })`), true);
  await until(() => api('/api/draft'), ({ section }) => section.blocks[1].binding?.field === 'hero');

  /** What the reader can see of the frame, and the glyphs its panes hold. The renderer may wrap inside a word. */
  const measure = () => evaluate(`(() => {
    const pre = document.querySelector('#tui-preview pre');
    const box = pre.getBoundingClientRect(), region = document.querySelector('#tui-preview').getBoundingClientRect();
    const lines = pre.textContent.split('\\n');
    const words = lines.filter((line) => line.startsWith('│ ')).map((line) => line.slice(2, -2)).join('')
      .replace(/\\s+/g, '');
    return { hidden: pre.scrollWidth - pre.clientWidth, inside: box.right <= region.right, words,
      widths: [...new Set(lines.map((line) => line.length))], font: parseFloat(getComputedStyle(pre).fontSize),
      status: document.querySelector('#tui-preview [data-slot=agility-tui-audit]').textContent };
  })()`);
  const fonts = {};
  for (const viewport of [1280, 1024, 390]) {
    await open(viewport);
    await evaluate(`document.querySelector(${JSON.stringify(TERMINAL)}).scrollIntoView({ block: 'nearest' })`);
    await click(TERMINAL);
    await until(() => evaluate(`document.querySelector('#tui-preview pre')?.textContent ?? ''`),
      (frame) => frame.includes('[field:hero]'));
    for (const cols of [80, 100, 120]) {
      const item = `#tui-preview ui-segmented-control-item[value="${cols}"]`;
      await evaluate(`document.querySelector(${JSON.stringify(item)}).scrollIntoView({ block: 'nearest' })`);
      await click(item);
      const seen = await until(measure, ({ widths }) => widths.length === 1 && widths[0] === cols);
      equal(seen.status, 'Keyboard order looks good. Terminal layout looks good.');
      for (const words of [HEADING, `[figure: ${ALT}]`]) {
        ok(seen.words.includes(words.replace(/\s+/g, '')), `${viewport}px, ${cols} cols: ${words}`);
      }
      ok(seen.font >= 10, `${viewport}px, ${cols} cols: the font stays readable (${seen.font}px)`);
      if (viewport >= 1024) {
        ok(seen.hidden <= 0 && seen.inside, `${viewport}px, ${cols} cols: ${seen.hidden}px of the frame is hidden`);
      }
      fonts[`${viewport}/${cols}`] = seen.font;
    }
  }
  deepEqual([fonts['1280/80'], fonts['1280/100'], fonts['1280/120']], [16, 16, 16], 'a wide page keeps the size');
  ok(fonts['1024/120'] < 16, 'a narrower page shrinks the widest frame to fit');
  equal(fonts['390/120'], 10, 'a phone keeps the readable floor and scrolls sideways');
});
