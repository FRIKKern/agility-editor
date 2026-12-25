import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { openTab } from '../src/element/chrome-harness.mjs';
import { pressInView } from '../test-support/chrome-env.mjs';
import { frameShaded, scrollFrame } from '../test-support/tui-frame.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, freePort, startTestChrome } from './lib/chrome.mjs';

const PORT = await freePort();
const TERMINAL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]';
const HEADING = 'Welcome to a remarkably long heading that keeps going far past the edge of any narrow preview box';
const ALT = 'A triangle centered on a plain background, drawn with soft shadows and a gentle gradient across it.';
const FIT = 'Keyboard order looks good. Terminal layout looks good.';
const scrollHint = (cols) => `Keyboard order looks good. Scroll sideways to see all ${cols} characters.`;

test('the editor page shows every column of the terminal frame at each offered width', { timeout: 90000,
  skip: !findChrome() }, async (t) => {
  const server = await startDevServer(0);
  equal(await chromeUp(PORT), false);
  let tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await server.close(); }
  });
  const api = (path, init) => fetch(new URL(path, server.url), init).then((res) => res.json());
  const start = await api('/api/draft');
  Object.assign(start.section.blocks[0], { heading: HEADING });
  // Use a remote image so every width shows the long stand-in.
  Object.assign(start.section.blocks[2], { alt: ALT, src: 'https://images.example/shape.png' });
  equal((await api('/api/draft', { method: 'PUT', body: JSON.stringify(start) })).rev, '2');

  await startTestChrome(t, PORT);
  tab = await openTab(PORT);
  const { send, evaluate } = tab;
  const nextFrame = () => evaluate('new Promise((done) => requestAnimationFrame(() => done()))');
  const until = async (read, matches, wait = nextFrame) => {
    let actual;
    for (let frame = 0; frame < 180; frame++) {
      actual = await read();
      if (matches(actual)) return actual;
      await wait();
    }
    fail(`Unexpected value after 180 frames: ${JSON.stringify(actual)}`);
  };
  await send('Page.enable');
  // Deliver focus at once, as in an active tab, before scrolling to Terminal.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  // The idle comparison can move the frame: wait for it before reading layout.
  const compared = () => evaluate(`(() => {
    const line = document.querySelector('[data-slot=agility-surface-parity]');
    const state = line?.querySelector('[data-surface=tui]')?.dataset.parity;
    return !!state && state !== 'unchecked' && !line.hasAttribute('aria-busy');
  })()`);
  const resize = (width) => send('Emulation.setDeviceMetricsOverride',
    { width, height: 1000, deviceScaleFactor: 1, mobile: false });
  const open = async (width) => {
    await resize(width);
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await until(() => evaluate(`document.readyState === 'complete'
        && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false),
      Boolean, () => nextFrame().catch(() => {}));
    await until(compared, Boolean);
  };
  await open(1280);
  // A bound paragraph with a fallback draws its badge; the figure keeps its alt.
  equal(await evaluate(`document.querySelector('bp-agility')
    .apply({ op: 'set-block-binding', id: 'p1', field: 'hero', fallback: 'Hero' })`), true);
  await until(() => api('/api/draft'), ({ section }) => section.blocks[1].binding?.field === 'hero');

  // Measure geometry, audit copy and pane text rejoined across wraps (mid-word ones too).
  const measure = () => evaluate(`(() => {
    const pre = document.querySelector('#tui-preview pre');
    const box = pre.getBoundingClientRect(), region = document.querySelector('#tui-preview').getBoundingClientRect();
    const lines = pre.textContent.split('\\n');
    // Side-by-side panes read down each column, as the frame lays them out.
    const columns = new Map();
    for (const line of lines) {
      let at = 0;
      for (const part of line.split(/(?<=[│┃┐┓┘┛])  (?=[│┃┌┏└┗])/u)) {
        if (/^[│┃] /u.test(part)) columns.set(at, (columns.get(at) ?? '') + part.slice(2, -2));
        at += part.length + 2;
      }
    }
    const words = [...columns.values()].join('').replace(/\\s+/g, '');
    return { width: box.width, hidden: pre.scrollWidth - pre.clientWidth,
      inside: box.left >= region.left && box.right <= region.right,
      words, canScroll: getComputedStyle(pre).overflowX === 'auto',
      widths: [...new Set(lines.map((line) => line.length))], font: parseFloat(getComputedStyle(pre).fontSize),
      status: document.querySelector('#tui-preview [data-slot=agility-tui-audit]').textContent };
  })()`);

  const panels = () => evaluate(`(() => {
    const top = document.querySelector('.details').getBoundingClientRect().top;
    return { view: innerHeight, wide: document.documentElement.scrollWidth - innerWidth,
      panels: [...document.querySelectorAll(':is(#tui-preview, .inspector > .panel, .details > .panel):not([hidden])')]
        .map((p) => {
      const r = p.getBoundingClientRect();
      return { name: p.querySelector('h2').textContent, top: r.top - top, bottom: r.bottom - top, left: r.left,
        right: r.right, inspector: !!p.closest('.inspector') };
    }) };
  })()`);
  // One press, once the control holds still under the pointer. It fails here if it lands on anything else, so a width
  // that doesn't change after it is a press the page dropped.
  const pick = (selector, /** @type {'nearest' | 'center'} */ block = 'nearest') => pressInView(tab, selector, block);
  const fonts = {};
  for (const viewport of [1440, 1280, 1240, 1024, 959, 375]) {
    await open(viewport);
    // Select a block to show Block content and Fill from a field.
    equal(await evaluate(`document.querySelector('bp-agility').focusBlock('img')`), true);
    await pick(TERMINAL);
    await until(() => evaluate(`document.querySelector('#tui-preview pre')?.textContent ?? ''`),
      (frame) => frame.includes('[field:hero]'));
    const insets = await evaluate(`['#proof-label', '#tui-preview h2', '#tui-preview > ui-field'].map((selector) => {
      const node = document.querySelector(selector);
      return node.getBoundingClientRect().left - node.closest('.panel').getBoundingClientRect().left;
    })`);
    deepEqual(insets, [0, 17, 17], 'a preview has 16px of padding and a 1px border; Proof has no frame');
    for (const cols of [80, 100, 120]) {
      await pick(`#tui-preview ui-segmented-control-item[value="${cols}"]`);
      // Wait for the comparison before measuring.
      await until(compared, Boolean);
      const status = viewport === 375 ? scrollHint(cols) : FIT;
      const seen = await until(measure, (value) =>
        value.widths.length === 1 && value.widths[0] === cols && value.status === status);
      if (viewport === 375) {
        ok(seen.hidden > 0 && seen.canScroll, `${cols} cols scroll within the frame on a phone`);
        equal(await scrollFrame(tab, 'end'), seen.hidden, `the final column is reachable at ${cols} cols`);
        equal(await scrollFrame(tab, 'start'), 0);
      } else {
        equal(seen.hidden, 0, `${viewport}px, ${cols} cols: the whole frame fits`);
      }
      ok(seen.inside, `${viewport}px, ${cols} cols: the frame stays inside the panel`);
      for (const words of [HEADING, `[image: ${ALT}]`]) {
        ok(seen.words.includes(words.replace(/\s+/g, '')), `${viewport}px, ${cols} cols: ${words}`);
      }
      ok(seen.font >= 10, `${viewport}px, ${cols} cols: the font stays readable (${seen.font}px)`);
      fonts[`${viewport}/${cols}`] = seen.font;
    }
    // The Terminal preview sits under the header, by the switch, above the canvas. The chosen block's follows, in the
    // inspector before the details row.
    const { view, wide, panels: all } = await panels();
    deepEqual(all.map(({ name, inspector }) => [name, inspector]), [['Terminal preview', false],
      ['Image', true], ['Proof', false], ['Fill from a field', false]]);
    equal(wide, 0, `${viewport}px: the page never scrolls sideways`);
    const frame = all[0];
    const seen = [frame, ...all.slice(2)];
    // On a wide page Fill from a field shares the first details row with Proof.
    if (viewport >= 1024) equal(seen[2].top, seen[1].top, `${viewport}px: Fill from a field is in the first panel row`);
    for (const panel of seen.slice(1)) {
      ok(frame.bottom <= panel.top, `${viewport}px: ${panel.name} sits below the terminal frame`);
      if (viewport >= 1024 && panel.name !== 'Proof') {
        ok(panel.top < view && panel.bottom <= view, `${viewport}px: ${panel.name} is within the first screen`);
      }
    }
    seen.forEach((a, i) => seen.slice(i + 1).forEach((b) => ok(a.bottom <= b.top || a.right <= b.left ||
      b.right <= a.left, `${viewport}px: ${a.name} and ${b.name} do not overlap`)));
    if ([1280, 1024, 959].includes(viewport)) {
      // Simulate a wider monospace advance and a classic scrollbar's width.
      await evaluate(`Object.assign(document.querySelector('#tui-preview pre').style,
        { letterSpacing: '0.025em', marginInlineEnd: '16px' }).cssText`);
      const wider = await measure();
      equal(wider.hidden, 0, `${viewport}px: 120 columns fit with wider glyphs and a scrollbar`);
      if (viewport === 1280) {
        // After the 16px scrollbar, 1214px leaves 4.4px past 120 cells at 0.63em × 16px.
        ok(wider.width - 120 * 0.63 * 16 >= 4, `1280px: ${wider.width}px leaves at least 4px for extra chrome`);
      }
    }
  }
  deepEqual([fonts['1280/80'], fonts['1280/100'], fonts['1280/120']], [16, 16, 16], 'a wide page keeps the size');
  ok(fonts['1240/120'] > 15 && fonts['1240/120'] < 16, 'a small width change uses a fractional font size');
  ok(fonts['1024/120'] < 16, 'a narrower page shrinks the widest frame to fit');
  equal(fonts['375/120'], 10, 'a phone keeps the readable floor and scrolls sideways');

  // Only the edge with hidden columns is shaded.
  ok(await scrollFrame(tab, 'start') === 0);
  deepEqual([await frameShaded(tab, 'left'), await frameShaded(tab, 'right')], [false, true], 'at the start');
  ok(await scrollFrame(tab, 'end') > 0);
  deepEqual([await frameShaded(tab, 'left'), await frameShaded(tab, 'right')], [true, false], 'at the end');
  await evaluate(`document.documentElement.style.fontSize = '200%'`);
  const zoomedPhone = await until(measure, ({ font, status }) => font === 20 && status === scrollHint(120));
  equal(zoomedPhone.font, 20, '200% text zoom doubles the readable floor on a phone');
  ok(zoomedPhone.hidden > 0, 'the zoomed phone frame scrolls');

  await evaluate(`document.documentElement.style.fontSize = ''`);
  await resize(1280);
  await until(measure, ({ status }) => status === FIT);
  await resize(375);
  await until(measure, ({ status }) => status === scrollHint(120));

  // Larger text enlarges the shrunk frame proportionally; the frame scrolls instead.
  await open(1024);
  await send('Page.setFontSizes', { fontSizes: { standard: 20 } });
  await pick(TERMINAL);
  const widest = '#tui-preview ui-segmented-control-item[value="120"]';
  await until(() => evaluate(`!!document.querySelector(${JSON.stringify(widest)})`), Boolean);
  // Text zoom can put the width control below the viewport.
  await pick(widest, 'center');
  const zoomed = await until(measure, ({ widths, status }) => widths[0] === 120 && status === scrollHint(120));
  ok(zoomed.font > fonts['1024/120'] * 1.2,
    `20px text enlarges the frame from ${fonts['1024/120']}px to ${zoomed.font}px`);
  ok(zoomed.hidden > 0, 'and the larger frame scrolls');

  await evaluate(`document.documentElement.style.fontSize = '32px'`);
  const double = await until(measure, ({ font, status }) => font >= 20 && status === scrollHint(120));
  ok(double.font >= 20 && double.font > zoomed.font, `at 200% the shrunk frame grows to ${double.font}px`);
  ok(double.hidden > 0, 'the 200% frame scrolls');
});
