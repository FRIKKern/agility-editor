import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PORT = 23700 + process.pid % 1500;
const TERMINAL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]';
const HEADING = 'Welcome to a remarkably long heading that keeps going far past the edge of any narrow preview box';
const ALT = 'A triangle centered on a plain background, drawn with soft shadows and a gentle gradient across it.';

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
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  // The idle comparison can move the frame, so wait for it before reading layout.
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
  // Bind the paragraph and keep the figure's long alt text visible.
  equal(await evaluate(`document.querySelector('bp-agility')
    .apply({ op: 'set-block-binding', id: 'p1', field: 'hero' })`), true);
  await until(() => api('/api/draft'), ({ section }) => section.blocks[1].binding?.field === 'hero');

  const measure = () => evaluate(`(() => {
    const pre = document.querySelector('#tui-preview pre');
    const box = pre.getBoundingClientRect(), region = document.querySelector('#tui-preview').getBoundingClientRect();
    const lines = pre.textContent.split('\\n');
    // Panes side by side are read down each column, as the frame lays them out.
    const columns = new Map();
    for (const line of lines) {
      let at = 0;
      for (const part of line.split(/(?<=[│┃┐┓┘┛])  (?=[│┃┌┏└┗])/u)) {
        if (/^[│┃] /u.test(part)) columns.set(at, (columns.get(at) ?? '') + part.slice(2, -2));
        at += part.length + 2;
      }
    }
    const words = [...columns.values()].join('').replace(/\\s+/g, '');
    return { hidden: pre.scrollWidth - pre.clientWidth, inside: box.left >= region.left && box.right <= region.right,
      words, canScroll: getComputedStyle(pre).overflowX === 'auto',
      widths: [...new Set(lines.map((line) => line.length))], font: parseFloat(getComputedStyle(pre).fontSize),
      status: document.querySelector('#tui-preview [data-slot=agility-tui-audit]').textContent };
  })()`);

  const panels = () => evaluate(`(() => {
    const top = document.querySelector('.details').getBoundingClientRect().top;
    return { view: innerHeight, wide: document.documentElement.scrollWidth - innerWidth,
      panels: [...document.querySelectorAll('.details > .panel:not([hidden])')].map((p) => {
      const r = p.getBoundingClientRect();
      return { name: p.querySelector('h2').textContent, top: r.top - top, bottom: r.bottom - top, left: r.left,
        right: r.right };
    }) };
  })()`);
  const afterPaint = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))';
  /** Scroll a control into view, let it paint, and click it. */
  const pick = async (selector, block = 'nearest') => {
    await evaluate(`(async () => {
      document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: '${block}' });
      await ${afterPaint};
    })()`);
    await click(selector);
  };
  /** Whether a shade shows at one edge of the frame: a 6px strip there, captured with and without the background. */
  const shaded = async (side) => {
    const clip = await evaluate(`(() => {
      const pre = document.querySelector('#tui-preview pre'), box = pre.getBoundingClientRect();
      const x = ${side === 'left' ? 'box.left' : 'box.left + pre.clientWidth - 6'};
      return { x: x + scrollX, y: box.top + scrollY, width: 6, height: pre.clientHeight, scale: 1 };
    })()`);
    const shot = async () => {
      await evaluate(afterPaint);
      return (await send('Page.captureScreenshot', { clip, captureBeyondViewport: true })).data;
    };
    const style = `document.querySelector('#tui-preview pre').style`;
    const background = await evaluate(`${style}.background`);
    const plain = (await evaluate(`${style}.background = 'none'`), await shot());
    await evaluate(`${style}.background = ${JSON.stringify(background)}`);
    return (await shot()) !== plain;
  };
  const scrollFrame = (to) => evaluate(`(async () => {
    const pre = document.querySelector('#tui-preview pre');
    pre.scrollLeft = ${to === 'end' ? 'pre.scrollWidth' : 0};
    await ${afterPaint};
    return pre.scrollLeft;
  })()`);
  const fonts = {};
  for (const viewport of [1440, 1280, 1240, 1024, 959, 375]) {
    await open(viewport);
    // Select a block to show Block content and Field binding controls.
    equal(await evaluate(`document.querySelector('bp-agility').focusBlock('img')`), true);
    await pick(TERMINAL);
    await until(() => evaluate(`document.querySelector('#tui-preview pre')?.textContent ?? ''`),
      (frame) => frame.includes('[field:hero]'));
    for (const cols of [80, 100, 120]) {
      await pick(`#tui-preview ui-segmented-control-item[value="${cols}"]`);
      // A new width is compared again, and its differences may move the frame below them.
      await until(compared, Boolean);
      const status = viewport === 375 ? `Keyboard order looks good. Scroll sideways to see all ${cols} columns.`
        : 'Keyboard order looks good. Terminal layout looks good.';
      const seen = await until(measure, (value) =>
        value.widths.length === 1 && value.widths[0] === cols && value.status === status);
      if (viewport === 375) {
        ok(seen.hidden > 0 && seen.canScroll, `${cols} cols scroll within the frame on a phone`);
        equal(await scrollFrame('end'), seen.hidden, `the final column is reachable at ${cols} cols`);
        equal(await scrollFrame('start'), 0);
      } else {
        equal(seen.hidden, 0, `${viewport}px, ${cols} cols: the whole frame fits`);
      }
      ok(seen.inside, `${viewport}px, ${cols} cols: the frame stays inside the panel`);
      for (const words of [HEADING, `[figure: ${ALT}]`]) {
        ok(seen.words.includes(words.replace(/\s+/g, '')), `${viewport}px, ${cols} cols: ${words}`);
      }
      ok(seen.font >= 10, `${viewport}px, ${cols} cols: the font stays readable (${seen.font}px)`);
      fonts[`${viewport}/${cols}`] = seen.font;
    }
    // The editing panels come before the full-row frame, so opening Terminal never pushes them down the page.
    const { view, wide, panels: seen } = await panels();
    deepEqual(seen.map(({ name }) => name), ['Block content', 'Proof', 'Field binding', 'Terminal preview']);
    equal(wide, 0, `${viewport}px: the page never scrolls sideways`);
    const frame = seen.at(-1);
    // On a wide page Field binding shares the first row with Block content, beside the block it binds.
    if (viewport >= 1024) equal(seen[2].top, seen[0].top, `${viewport}px: Field binding is in the first panel row`);
    for (const panel of seen.slice(0, -1)) {
      ok(panel.bottom <= frame.top, `${viewport}px: ${panel.name} sits above the terminal frame`);
      if (viewport >= 1024 && panel.name !== 'Proof') {
        ok(panel.top < view && panel.bottom <= view, `${viewport}px: ${panel.name} is within the first screen`);
      }
    }
    seen.forEach((a, i) => seen.slice(i + 1).forEach((b) => ok(a.bottom <= b.top || a.right <= b.left ||
      b.right <= a.left, `${viewport}px: ${a.name} and ${b.name} do not overlap`)));
    if ([1280, 1024, 959].includes(viewport)) {
      // Simulate a wider monospaced advance and the space taken by a classic vertical scrollbar.
      await evaluate(`Object.assign(document.querySelector('#tui-preview pre').style,
        { letterSpacing: '0.025em', marginInlineEnd: '16px' }).cssText`);
      const wider = await measure();
      equal(wider.hidden, 0, `${viewport}px: 120 columns fit with wider glyphs and a scrollbar`);
    }
  }
  deepEqual([fonts['1280/80'], fonts['1280/100'], fonts['1280/120']], [16, 16, 16], 'a wide page keeps the size');
  ok(fonts['1240/120'] > 15 && fonts['1240/120'] < 16, 'a small width change uses a fractional font size');
  ok(fonts['1024/120'] < 16, 'a narrower page shrinks the widest frame to fit');
  equal(fonts['375/120'], 10, 'a phone keeps the readable floor and scrolls sideways');

  // Only the edge with hidden columns is shaded.
  ok(await scrollFrame('start') === 0);
  deepEqual({ left: await shaded('left'), right: await shaded('right') }, { left: false, right: true }, 'at the start');
  ok(await scrollFrame('end') > 0);
  deepEqual({ left: await shaded('left'), right: await shaded('right') }, { left: true, right: false }, 'at the end');
  await evaluate(`document.documentElement.style.fontSize = '200%'`);
  const zoomedPhone = await measure();
  equal(zoomedPhone.font, 20, '200% text zoom doubles the readable floor on a phone');
  ok(zoomedPhone.hidden > 0, 'the zoomed phone frame scrolls');

  await evaluate(`document.documentElement.style.fontSize = ''`);
  await resize(1280);
  await until(measure, ({ status }) => status === 'Keyboard order looks good. Terminal layout looks good.');
  await resize(375);
  await until(measure, ({ status }) => status.endsWith('Scroll sideways to see all 120 columns.'));

  // A larger text setting enlarges the shrunk frame in proportion, and the frame scrolls instead.
  await open(1024);
  await send('Page.setFontSizes', { fontSizes: { standard: 20 } });
  await pick(TERMINAL);
  const widest = '#tui-preview ui-segmented-control-item[value="120"]';
  await until(() => evaluate(`!!document.querySelector(${JSON.stringify(widest)})`), Boolean);
  // Text zoom can put the width control below the viewport.
  await pick(widest, 'center');
  const zoomed = await until(measure, ({ widths }) => widths[0] === 120);
  ok(zoomed.font > fonts['1024/120'] * 1.2,
    `20px text enlarges the frame from ${fonts['1024/120']}px to ${zoomed.font}px`);
  ok(zoomed.hidden > 0, 'and the larger frame scrolls');

  await evaluate(`document.documentElement.style.fontSize = '32px'`);
  const double = await measure();
  ok(double.font >= 20 && double.font > zoomed.font, `at 200% the shrunk frame grows to ${double.font}px`);
  ok(double.hidden > 0, 'the 200% frame scrolls');
});
