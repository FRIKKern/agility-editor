import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PORT = 21070 + process.pid % 1500;
const TERMINAL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]';
const HEADING = 'Welcome to a remarkably long heading that keeps going far past the edge of any narrow preview box';
const ALT = 'A triangle centered on a plain background, drawn with soft shadows and a gentle gradient across it.';

async function until(read, matches) {
  const deadline = AbortSignal.timeout(15000);
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (deadline.aborted) fail(`Unexpected value: ${JSON.stringify(actual)}`);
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
  /** Where each open details panel sits, in page order, against the details area and the viewport, and how wide the
   * page scrolls. */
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
  for (const viewport of [1440, 1280, 1024, 375]) {
    await open(viewport);
    // Select a block, as an author binding it would, so the block content and field binding panels show their controls.
    equal(await evaluate(`document.querySelector('bp-agility').focusBlock('img')`), true);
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
    if (viewport === 1024) {
      // Simulate a wider monospaced advance and the space taken by a classic vertical scrollbar.
      await evaluate(`Object.assign(document.querySelector('#tui-preview pre').style,
        { letterSpacing: '0.025em', marginInlineEnd: '16px' }).cssText`);
      const wider = await measure();
      equal(wider.hidden, 0, 'the 120-column frame fits with wider glyphs and a scrollbar');
    }
  }
  deepEqual([fonts['1280/80'], fonts['1280/100'], fonts['1280/120']], [16, 16, 16], 'a wide page keeps the size');
  ok(fonts['1024/120'] < 16, 'a narrower page shrinks the widest frame to fit');
  equal(fonts['375/120'], 10, 'a phone keeps the readable floor and scrolls sideways');

  // At the floor the frame scrolls sideways, and macOS hides the scrollbar: a shade marks each edge with more to see.
  // At the start the right edge is shaded and the left plain; at the end it is the other way round.
  ok(await scrollFrame('start') === 0);
  deepEqual({ left: await shaded('left'), right: await shaded('right') }, { left: false, right: true }, 'at the start');
  ok(await scrollFrame('end') > 0);
  deepEqual({ left: await shaded('left'), right: await shaded('right') }, { left: true, right: false }, 'at the end');
  await evaluate(`document.documentElement.style.fontSize = '200%'`);
  const zoomedPhone = await measure();
  equal(zoomedPhone.font, 20, '200% text zoom doubles the readable floor on a phone');
  ok(zoomedPhone.hidden > 0, 'the zoomed phone frame scrolls');

  // A larger text setting enlarges the shrunk frame in proportion, and the frame scrolls instead.
  if (process.env.DELAY) await send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const f = window.fetch; window.fetch = (u, o) => String(u).includes('/api/draft') && !o?.method ? new Promise((r) => setTimeout(r, ${process.env.DELAY})).then(() => f(u, o)) : f(u, o); }` });
  await open(1024);
  await send('Page.setFontSizes', { fontSizes: { standard: 20 } });
  await evaluate(`(() => {
    const T = () => Math.round(performance.now());
    const name = (el) => el?.tagName ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.getAttribute('value') ? '[' + el.getAttribute('value') + ']' : '') : String(el);
    window.__log = [[T(), 'start', document.readyState, String(document.querySelector('bp-agility')?.readOnly), document.querySelector('#tui-preview')?.hidden, location.href]];
    for (const type of ['pointerdown', 'pointerup', 'click', 'valuechange', 'focusin', 'scroll']) document.addEventListener(type, (e) => __log.push([T(), type, name(e.target), e.clientX, e.clientY, Math.round(scrollY), e.detail?.value]), true);
    addEventListener('error', (e) => __log.push([T(), 'error', String(e.message)]));
    addEventListener('unhandledrejection', (e) => __log.push([T(), 'rejection', String(e.reason)]));
    addEventListener('pagehide', () => __log.push([T(), 'pagehide']));
    new MutationObserver((ms) => ms.forEach((m) => { if (m.attributeName === 'data-checked' || m.attributeName === 'aria-checked' || m.type === 'childList') __log.push([T(), 'mut', m.type, m.attributeName, name(m.target), m.target.getAttribute?.(m.attributeName)]); }))
      .observe(document.querySelector('.details'), { subtree: true, attributes: true, attributeFilter: ['data-checked'], childList: true });
    return 0; })()`);
  await evaluate(`document.querySelector(${JSON.stringify(TERMINAL)}).scrollIntoView({ block: 'nearest' })`);
  await click(TERMINAL);
  const widest = '#tui-preview ui-segmented-control-item[value="120"]';
  await until(() => evaluate(`!!document.querySelector(${JSON.stringify(widest)})`), Boolean);
  // Text zoom can put the width control below the viewport.
  await evaluate(`(async () => {
    document.querySelector(${JSON.stringify(widest)}).scrollIntoView({ block: 'center' });
    await ${afterPaint};
  })()`);
  console.log('DIAGPRE ' + JSON.stringify(await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(widest)}), r = el.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y); return [x, y, hit?.tagName, hit?.getAttribute('value'), hit?.id, scrollY]; })()`)));
  await click(widest);
  const zoomed = await until(measure, ({ widths }) => widths[0] === 120).catch(async (e) => { console.log('DIAGLOG ' + JSON.stringify(await evaluate('__log'))); console.log('DIAGSTATE ' + JSON.stringify(await evaluate(`(() => { const c = document.querySelector('#tui-preview ui-segmented-control'); return { value: c?.value, checked: [...document.querySelectorAll('#tui-preview ui-segmented-control-item')].map((i) => i.getAttribute('value') + ':' + i.getAttribute('aria-checked')), panels: document.querySelectorAll('[data-slot=agility-tui-preview-panel]').length, style: document.querySelector('#tui-preview pre').getAttribute('style').slice(-120), href: location.href, ro: document.querySelector('bp-agility').readOnly, active: document.activeElement?.tagName + ' ' + document.activeElement?.getAttribute('value'), now: Math.round(performance.now()) }; })()`))); throw e; });
  console.log('DIAGLOG ' + JSON.stringify(await evaluate('__log')).slice(0, 600));
  ok(zoomed.font > fonts['1024/120'] * 1.2,
    `20px text enlarges the frame from ${fonts['1024/120']}px to ${zoomed.font}px`);
  ok(zoomed.hidden > 0, 'and the larger frame scrolls');

  await evaluate(`document.documentElement.style.fontSize = '32px'`);
  const double = await measure();
  ok(double.font >= 20 && double.font > zoomed.font, `at 200% the shrunk frame grows to ${double.font}px`);
  ok(double.hidden > 0, 'the 200% frame scrolls');
});
