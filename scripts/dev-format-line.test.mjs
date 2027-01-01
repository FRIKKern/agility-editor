import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { pressWhenStill } from '../test-support/chrome-env.mjs';
import { journeyTab } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { PAINT, waiter } from './lib/keyboard-journey.mjs';

// Part B runs on the editor's actual article, with a real DOM selection standing in for the writer.
async function measure(window, long, theme) {
  const { document: doc, innerWidth, KeyboardEvent, requestAnimationFrame } = window;
  const editor = doc.querySelector('bp-agility');
  doc.documentElement.dataset.colorScheme = editor.scheme = theme;
  const box = doc.querySelector('[data-block-id=p1] p');
  box.textContent = long ? 'Tea and coffee at the farm. '.repeat(9) : 'Open today.';
  box.tabIndex = 0;
  box.focus();
  await doc.fonts.ready;
  const range = doc.createRange();
  range.selectNodeContents(box);
  window.getSelection().setBaseAndExtent(box.firstChild, 0, box.firstChild, box.textContent.length);
  const rows = [...range.getClientRects()];
  const last = rows.at(-1), right = box.getBoundingClientRect().right;
  let change = (why) => { throw new Error('No subscription'); };
  const stop = window.mountLine({ doc, box: () => box, rect: () => range.getBoundingClientRect(),
    lines: () => rows,
    range: () => [0, box.textContent.length], state: () => ({ bold: true, italic: false, mixedLink: false, href: '' }),
    focus: () => box.focus(), onChange(fn) { change = fn; return () => {}; } });
  try {
    change('select');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const line = doc.querySelector('[data-slot=agility-format-line]');
    if (!line || line.hidden) return { missing: true };
    const bar = line.getBoundingClientRect();
    const buttons = [...line.querySelectorAll('[data-slot=toolbar-button]')];
    const tabs = buttons.map(b => b.tabIndex);
    const edge = Number(/\d+/.exec(window.getComputedStyle(line.querySelector('[role=toolbar]')).borderTopColor)[0]);
    const hits = () => {
      const r = line.getBoundingClientRect();
      return [...doc.querySelectorAll('[data-block-id]')].some(block => {
        const nodes = doc.createTreeWalker(block, 4);
        const words = doc.createRange();
        while (nodes.nextNode()) {
          if (line.contains(nodes.currentNode)) continue;
          words.selectNodeContents(nodes.currentNode);
          for (const b of words.getClientRects()) {
            if (b.width && b.height && b.right > r.left && b.left < r.right
              && b.bottom > r.top && b.top < r.bottom) return true;
          }
        }
        return false;
      });
    };
    const over = hits(), size = buttons.map(b => Math.min(b.offsetWidth, b.offsetHeight));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', altKey: true, bubbles: true }));
    doc.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const roved = doc.activeElement === buttons[1];
    change('ask-link');
    const input = line.querySelector('input'), field = line.getBoundingClientRect();
    // The chosen words, as they are marked while the address has the focus.
    const marked = [...doc.querySelectorAll('[data-slot=agility-chosen-words] > div')]
      .map(each => each.getBoundingClientRect());
    // One frame round the whole address, none inside it, and room for the help in the field.
    const style = window.getComputedStyle(input), pen = doc.createElement('canvas').getContext('2d');
    const row = window.getComputedStyle(input.closest('[data-slot=agility-format-line] > div'));
    const air = parseFloat(style.paddingLeft);
    pen.font = style.font;
    const spare = input.clientWidth - 2 * air - pen.measureText(input.placeholder).width;
    return { focus: doc.hasFocus(), edge,
      frame: [row.outlineStyle, row.outlineWidth, style.boxShadow, style.outlineStyle].join(' '),
      air, spare,
      marked: marked.length === rows.length && marked.every((each, i) => Math.abs(each.left - rows[i].left) < 1
        && Math.abs(each.top - rows[i].top) < 1 && Math.abs(each.width - rows[i].width) < 1),
      lines: rows.length, margin: innerWidth - right, size, tabs, roved, over: over || hits(),
      field: [field.width, field.height, innerWidth - field.right, input.offsetWidth, doc.activeElement.localName],
      x: bar.left - right, y: bar.top + 17 - (last.top + last.height / 2), height: bar.height,
      // In the narrow margin at 800 px the address has a row of its own, over its button.
      address: doc.activeElement === input && field.left === bar.left && field.top === bar.top
        && field.height === (innerWidth > 800 ? 34 : 67) && field.right <= innerWidth - (innerWidth > 800 ? 0 : 12)
        && input.offsetWidth >= (innerWidth > 800 ? 24 : 120)
        && line.querySelector('[data-slot=button]').getBoundingClientRect().bottom <= field.bottom };
  } finally { stop(); }
}

/** A headless page nobody has pressed in has no window focus: `focus()` makes an element the active one there, but
 * tells of no focus, and nothing is framed. An author who writes an address is in the window.
 * @param {(method: string, params: object) => Promise<any>} send */
const inWindow = (send) => send('Emulation.setFocusEmulationEnabled', { enabled: true });

test('the line and its address leave long and short article text clear, light and dark',
  { skip: !findChrome(), timeout: 60000 }, async t => {
    const { send, evaluate, server } = await journeyTab(t, { mouse: true });
    await inWindow(send);
    await send('Page.navigate', { url: server.url });
    await waiter(evaluate)(`document.readyState === 'complete'
      && document.querySelector('bp-agility')?.readOnly === false
      && document.querySelector('[data-block-id=p1] p')`);
    await evaluate("import('/src/canvas/format-line.js').then(m => { window.mountLine = m.formatLine; })");
    for (const width of [1440, 1280, 800]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1050, deviceScaleFactor: 1, mobile: false });
      await evaluate(PAINT);
      await evaluate("document.querySelector('bp-agility').focusBlock('p1')");
      for (const open of [false, true]) {
        await waiter(evaluate)(`document.querySelector('.inspector').hasAttribute('data-open') === ${open}`);
        await evaluate(PAINT);
        for (const theme of ['light', 'dark']) for (const long of [false, true]) {
          const result = await evaluate(`(${measure})(window, ${long}, '${theme}')`);
          const name = JSON.stringify({ width, open, theme, long, ...result });
          ok(!result.missing && !result.over && result.address && result.roved && result.marked, name);
          equal(result.lines > 1, long, name);
          equal(result.height, 34, name);
          ok(theme === 'dark' ? result.edge >= 45 && result.edge <= 50 : result.edge === 224, name);
          equal(result.focus, true, name);
          equal(result.frame, 'solid 2px none none', name);
          ok(result.air === (width > 800 ? 12 : 8) && result.spare >= 0, name);
          ok(Math.abs(result.x - 20) < 1 && Math.abs(result.y) < 1, name);
          ok(result.tabs.join() === '0,-1,-1' && Math.min(...result.size) >= 24, name);
          if (long && theme === 'light') t.diagnostic(`${width}, details ${open}, margin ${result.margin}px`);
        }
        await evaluate("document.querySelector('[aria-label=Details] [data-slot=button]').click()");
      }
    }
  });

test('at 800 px a link that is there shows its start, and Remove its own frame', { skip: !findChrome() }, async t => {
  const { send, evaluate, server } = await journeyTab(t, { mouse: true });
  await inWindow(send);
  await send('Emulation.setDeviceMetricsOverride', { width: 800, height: 1050, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: server.url });
  await waiter(evaluate)(`document.readyState === 'complete' && document.querySelector('[data-block-id=p1] p')
    && document.querySelector('bp-agility')?.readOnly === false`);
  const seen = await evaluate(`import('/src/canvas/format-line.js').then(async ({ formatLine }) => {
    const box = document.querySelector('[data-block-id=p1] p'), href = 'https://farm.example/diary/of/a/long/winter';
    let change;
    box.tabIndex = 0;
    box.focus();
    formatLine({ doc: document, box: () => box, rect: () => box.getBoundingClientRect(), range: () => [0, 5],
      state: () => ({ bold: false, italic: false, mixedLink: false, href }), focus: () => box.focus(),
      onChange(fn) { change = fn; return () => {}; } });
    change('ask-link');
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    const input = document.activeElement, row = input.closest('[data-slot=agility-format-line] > div');
    const at = [input.scrollWidth > input.clientWidth, input.scrollLeft, input.selectionStart, input.selectionEnd];
    const remove = row.querySelector('[data-slot=button]'), frame = () => getComputedStyle(row).outlineStyle;
    const written = frame();
    remove.focus();
    return { focus: document.hasFocus(), at, long: href.length, rows: [written, frame()], words: remove.textContent,
      button: getComputedStyle(remove).boxShadow };
  })`);
  equal(seen.focus, true);
  deepEqual(seen.at, [true, 0, 0, seen.long]);
  deepEqual([seen.words, seen.rows], ['Remove', ['solid', 'none']]);
  ok(seen.button.includes('inset'), seen.button);
});

test('on a phone Add belongs to the link field, not the block underneath', { skip: !findChrome() }, async t => {
  const tab = await journeyTab(t, { mouse: true });
  const { send, evaluate, server } = tab;
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 840, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: server.url });
  await waiter(evaluate)(`document.readyState === 'complete' && document.querySelector('[data-block-id=p1] p')
    && document.querySelector('bp-agility')?.readOnly === false`);
  await evaluate(`import('/src/canvas/format-line.js').then(({ formatLine }) => {
    document.querySelector('bp-agility').focusBlock('p1');
    const box = document.querySelector('[data-block-id=p1] p');
    box.tabIndex = 0;
    box.focus();
    formatLine({ doc: document, box: () => box, rect: () => box.getBoundingClientRect(), range: () => [0, 5],
      state: () => ({ bold: false, italic: false, mixedLink: false, href: '' }), focus: () => box.focus(),
      link(address) { window.saved = address; return ''; },
      onChange(fn) { window.change = fn; return () => {}; } });
    window.change('ask-link');
  })`);
  const line = '[data-slot=agility-format-line]';
  await pressWhenStill(tab, line + ' input');
  await send('Input.insertText', { text: 'farm.example/diary' });
  await pressWhenStill(tab, line + ' [data-slot=button]');
  equal(await evaluate('window.saved'), 'https://farm.example/diary');
  equal(await evaluate('document.activeElement.localName'), 'p');
});
