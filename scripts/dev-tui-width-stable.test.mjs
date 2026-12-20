import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { createM1Page } from '../src/model/m1-page.js';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PORT = 25100 + process.pid % 1500;
const TERMINAL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]';
const CONTROL = '#tui-preview ui-segmented-control';
const NOTES = [1, 2, 3, 4].map((n) => `note-${n}`);
// A field badge this long cannot be drawn at 80 or 100 columns, so each note adds a row to the differences there.
const field = (id) => `${id.replace('-', '')}${'x'.repeat(90)}`;

async function until(read, matches) {
  const deadline = AbortSignal.timeout(15000);
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (deadline.aborted) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('changing the terminal width or saving never moves the width control', { timeout: 90000,
  skip: !findChrome() }, async (t) => {
  const server = await startDevServer(0);
  equal(await chromeUp(PORT), false);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(PORT, pid); await server.close(); }
  });
  const api = (path, init) => fetch(new URL(path, server.url), init).then((res) => res.json());
  const start = await api('/api/draft');
  start.section.layout = createM1Page().layout;
  // Each fallback fills its field, so readers see the note (with no value they would miss it).
  start.section.blocks.push(...NOTES.map((id) => ({ id, type: 'paragraph', label: `Note ${id}`, text: 'A note.',
    binding: { field: field(id), fallback: 'A note.' } })));
  equal((await api('/api/draft', { method: 'PUT', body: JSON.stringify(start) })).rev, '2');

  pid = await startTestChrome(t, PORT);
  tab = await openTab(PORT);
  const { send, evaluate, click } = tab;
  await send('Page.enable');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  const summary = () => evaluate(`document.querySelector('#tui-preview [data-slot=agility-surface-differences] p')
    ?.textContent ?? ''`);
  const rows = () => evaluate(`document.querySelectorAll('#tui-preview [data-slot=agility-surface-differences] li')
    .length`);
  /** The comparison has run for the latest save and width: the status line is no longer busy. */
  const settled = (cols) => until(() => evaluate(`(() => {
    const line = document.querySelector('[data-slot=agility-surface-parity]');
    return !line.hasAttribute('aria-busy') && line.querySelector('[data-surface=tui]').dataset.parity !== 'unchecked'
      && document.querySelector('#tui-preview [data-slot=agility-surface-differences] p').textContent
        .endsWith('at ${cols} characters.');
  })()`), Boolean);
  /** A real click at a point recorded earlier, wherever the page has put things since. */
  const clickAt = async ({ x, y }) => {
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
  };
  /** One save of several edits. */
  const save = (ops) => evaluate(`document.querySelector('bp-agility').apply(${JSON.stringify(ops)})`);

  // The preview sits above the editor, so no part of the editor can be in view above it.
  const cases = [[1024, 20, ''], [1280, 20, ''], [375, 16, ''], [1024, 20, 'h1']];
  for (const [width, fontSize, selected] of cases) {
    const scene = `${width}px${selected ? ', block selected' : ''}`;
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.setFontSizes', { fontSizes: { standard: fontSize } });
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await until(() => evaluate(`document.readyState === 'complete'
      && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false), Boolean);
    if (selected) {
      equal(await evaluate(`document.querySelector('bp-agility').focusBlock('${selected}')`), true);
      equal(await evaluate(`getComputedStyle(document.querySelector('.inspector')).position`), 'sticky');
    }
    await evaluate(`document.querySelector(${JSON.stringify(TERMINAL)}).scrollIntoView({ block: 'nearest' })`);
    await click(TERMINAL);
    await settled(80);
    await evaluate(`document.querySelector(${JSON.stringify(CONTROL)}).scrollIntoView({ block: 'center' })`);
    // Every frame from here on records where the control is drawn.
    const centres = await evaluate(`new Promise((done) => {
      const control = document.querySelector(${JSON.stringify(CONTROL)});
      window.controlRects = new Set();
      const region = document.querySelector('#tui-preview');
      window.minH = Infinity;
      window.wasHeld = false;
      const frame = document.querySelector('#tui-preview pre');
      window.frameTops = new Set();
      const tick = () => {
        const { x, y, width, height } = control.getBoundingClientRect();
        controlRects.add(JSON.stringify({ x, y, width, height }));
        if (frame.checkVisibility()) frameTops.add(frame.getBoundingClientRect().top);
        // Only frames drawn while the width change holds the region count: once its comparison has run the region
        // may settle to its new height, which is not a jump under the pointer.
        const held = Boolean(region.style.minBlockSize || region.querySelector('[style*="min-block-size"]'));
        if (held) {
          window.wasHeld = true;
          minH = Math.min(minH, region.getBoundingClientRect().height);
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(() => {
        tick();
        done(Object.fromEntries([...control.querySelectorAll('ui-segmented-control-item')].map((item) => {
          const r = item.getBoundingClientRect();
          return [item.getAttribute('value'), { x: r.left + r.width / 2, y: r.top + r.height / 2 }];
        })));
      });
    })`);
    const many = await rows();
    const steps = [
      // A width change that shrinks the list, then one that grows it again. From 100 columns the starting page's
      // text and figure stand side by side, so its stack is not listed there either.
      ['120', () => clickAt(centres[120]), 120, many - NOTES.length - 1],
      ['80', () => clickAt(centres[80]), 80, many],
      // A save that shrinks the list, and one that grows it.
      ['save, fewer', async () => equal(await save(NOTES.slice(1).map((id) => ({ op: 'clear-block-binding', id }))),
        true), 80, many - 3],
      ['save, more', async () => equal(await save(NOTES.slice(1)
        .map((id) => ({ op: 'set-block-binding', id, field: field(id), fallback: 'A note.' }))), true), 80, many],
      ['100', () => clickAt(centres[100]), 100, many - 1],
    ];
    /** Each place the control was drawn other than the first, after the next frame. */
    const moves = () => evaluate(`new Promise((done) => requestAnimationFrame(() =>
      done([...controlRects].slice(1))))`);
    for (const [name, act, cols, count] of steps) {
      // A width change holds the Terminal region's height until its comparison runs, so the page never shrinks
      // under the pointer for a frame (#351). Record the height before the step; it must never dip below it.
      const before = await evaluate(`(minH = Infinity, wasHeld = false, frameTops = new Set(),
        document.querySelector('#tui-preview').getBoundingClientRect().height)`);
      await act();
      await moves();
      equal(await evaluate(`document.querySelector('${CONTROL}').value`), String(cols),
        `${scene}, ${name}: the click at the recorded centre hits the width control`);
      await settled(cols);
      if (!name.startsWith('save')) {
        equal(await evaluate('wasHeld'), true, `${scene}, ${name}: the width change holds the Terminal region`);
        ok(await evaluate('minH') >= before - 0.5,
          `${scene}, ${name}: the Terminal region never shrinks while its width change is held`);
      }
      equal(await until(rows, (n) => n === count), count, `${scene}, ${name}: the list changes`);
      ok((await summary()).startsWith(count === 1 ? 'One difference' : `${count} differences`), `${scene}, ${name}`);
      deepEqual(await moves(), [], `${scene}, ${name}: the width control never moves`);
      // The list above the frame keeps its room through a width change: the frame stays where the reader looks. This
      // page's long badges can leave no frame drawn (at 80, on main too), so only the frames drawn count.
      const tops = await evaluate('[...frameTops]');
      if (!name.startsWith('save')) deepEqual(tops.slice(1), [], `${scene}, ${name}: the frame moves: ${tops}`);
    }
    // The control comes before the list in the DOM, as it is drawn, so keyboard and screen readers meet it first.
    equal(await evaluate(`(() => {
      const control = document.querySelector(${JSON.stringify(CONTROL)});
      const list = document.querySelector('#tui-preview [data-slot=agility-surface-differences]');
      return Boolean(control.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING);
    })()`), true);
  }
});
