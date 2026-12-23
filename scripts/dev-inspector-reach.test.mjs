import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTab } from '../test-support/details.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { startDevServer } from './dev.mjs';
import { PAINT } from './lib/keyboard-journey.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { freePort, pressWhenStill } from '../test-support/chrome-env.mjs';
import { takeBlock } from '../test-support/grip.mjs';
import { pickWidth } from '../test-support/view-tools.mjs';

const HEIGHT = 900;
// Shorter than the header and canvas above Block content at any font, so a click shows it.
const SHORT = 600;
const block = (id) => `bp-agility [data-slot=agility-block][data-block-id="${id}"]`;

// Opens the editor in a fresh Chrome at this window width, ready to edit.
async function openEditor(t, width, height = HEIGHT) {
  const port = await freePort();
  assert.equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  await resize(tab, width, height);
  await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  assert.equal((await tab.send('Page.navigate', { url: server.url })).errorText, undefined);
  // The viewport bar mounts last: until then the page above the inspector is still growing.
  await until(() => tab.evaluate(`document.readyState === 'complete'
    && document.querySelector('bp-agility')?.readOnly === false && !!customElements.get('ui-select')
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
    .catch(() => false), 'the editor');
  return tab;
}

const resize = (tab, width, height = HEIGHT) => tab.send('Emulation.setDeviceMetricsOverride',
  { width, height, deviceScaleFactor: 1, mobile: false });

// Where the inspector and its panel are drawn, and whether anything scrolls sideways.
const MEASURE = `(() => {
  const aside = document.querySelector('.inspector');
  const editor = document.querySelector('bp-agility');
  const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
  const style = getComputedStyle(aside);
  return {
    top: aside.getBoundingClientRect().top,
    heading: top('#block-inspector-label:not([hidden]), [data-slot=agility-block-empty]:not([hidden])'),
    field: document.querySelector('.inspector [name=heading]').getBoundingClientRect().bottom,
    sticky: style.position === 'sticky', column: getComputedStyle(aside.parentElement).display === 'grid',
    page: document.documentElement.scrollWidth - innerWidth, editor: editor.scrollWidth - editor.clientWidth,
    frame: ['border-top', 'border-inline-start', 'padding-top', 'padding-inline-start']
      .map((key) => style.getPropertyValue(key)).join(' '),
  };
})()`;

const selectBlock = async (tab, id) => {
  await tab.evaluate(`document.querySelector(${JSON.stringify(block(id))}).scrollIntoView({ block: 'nearest' })`);
  await tab.chooseBlock(block(id));
  await until(() => tab.evaluate(`document.querySelector(${JSON.stringify(block(id))})
    .getAttribute('aria-selected') === 'true'`), `${id} to be selected`);
};

for (const width of [375, 1280, 1920]) {
  test(`at a ${width} px window, a clicked block has its Block content on screen`, {
    timeout: 60000, skip: !findChrome(),
  }, async (t) => {
    const tab = await openEditor(t, width, SHORT);
    const before = await tab.evaluate(MEASURE);
    // Its line is at the window's foot from the start.
    if (width < 1660) assert.ok(before.heading < SHORT, `Block content starts at ${before.heading}`);
    assert.equal(before.column, width >= 1660);

    const page = `JSON.stringify(document.querySelector('bp-agility').section)`;
    const section = await tab.evaluate(page);
    await selectBlock(tab, 'h1');
    // It is clear of the sheet it opened.
    await until(() => tab.evaluate(`document.querySelector(${JSON.stringify(block('h1'))}).getBoundingClientRect()
      .bottom <= document.querySelector('.inspector').getBoundingClientRect().top + 0.5 || ${width >= 1660}`),
    'the block to clear the sheet');
    assert.equal(await tab.evaluate(page), section, 'the click leaves the page as it was');
    const after = await tab.evaluate(MEASURE);
    assert.ok(after.top >= 0 && after.top < SHORT, `inspector top ${after.top}`);
    assert.ok(after.heading >= 0 && after.field <= SHORT, `Block content ${after.heading}–${after.field}`);
    assert.equal(after.sticky, true);
    assert.equal(after.page, 0, 'nothing scrolls sideways');
    // Selection toggles only position and max-height, so nothing in the details row moves by a border or padding.
    assert.equal(after.frame, before.frame);
    assert.equal(await tab.evaluate(`document.querySelector('.inspector [name=heading]').value`), 'Welcome');
  });
}

// Go to Check page comes first in the inspector, drawn only while focused (check-skip.js); Block content follows it.
test('the Block content panel stays next after the canvas in tab and reading order', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const tab = await openEditor(t, 1280);
  assert.deepEqual(await tab.evaluate(`(() => {
    const aside = document.querySelector('main > .inspector');
    return [aside.previousElementSibling.localName, aside.getAttribute('aria-label'),
      [...aside.children].map((node) => node.id || node.dataset.slot), aside.nextElementSibling.className];
  })()`), ['bp-agility', 'Inspector', ['check-skip', 'agility-block-inspector'], 'details']);
});

test('under the sheet, a block reached by focus scrolls clear of it', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const tab = await openEditor(t, 1280);
  await selectBlock(tab, 'h1');
  const { scrolled, clear } = await tab.evaluate(`(() => {
    const blocks = [...document.querySelectorAll('bp-agility [data-slot=agility-block]')];
    const last = blocks.at(-1);
    const from = scrollY;
    last.focus();
    const sheet = document.querySelector('.inspector').getBoundingClientRect().top;
    return { scrolled: scrollY > from, clear: last.getBoundingClientRect().bottom <= sheet + 0.5 };
  })()`);
  assert.deepEqual({ scrolled, clear }, { scrolled: true, clear: true });
});

for (const [width, height] of [[1280, SHORT], [375, HEIGHT]]) {
  test(`at ${width} px, Apply returns focus to the selected link above the sheet`, {
    timeout: 60000, skip: !findChrome(),
  }, async (t) => {
    const tab = await openEditor(t, width, height);
    const link = `document.querySelector(${JSON.stringify(block('a1'))})`;
    const button = '.inspector ui-button[aria-label=Apply] [data-slot=button]';
    const clear = `${link}.getBoundingClientRect().bottom <= document.querySelector('.inspector')
      .getBoundingClientRect().top`;
    // By its handle: a press on the link moves nothing.
    await takeBlock(tab, block('a1'));
    await until(() => tab.evaluate(clear), 'the selected link to clear the sheet');
    await tab.evaluate('scrollTo(0, 0)');
    await tab.click('.inspector [name=label]');
    await tab.evaluate("document.querySelector('.inspector [name=label]').select()");
    await tab.send('Input.insertText', { text: 'Back to the top' });
    // The frame after a press shows the pressed field whole. Later than the scroll, it took Apply away again.
    await tab.evaluate(PAINT);
    await tab.evaluate(`document.querySelector(${JSON.stringify(button)}).scrollIntoView({ block: 'nearest' })`);
    assert.equal(await tab.evaluate(clear), false, 'the link is under the sheet before Apply');
    await pressWhenStill(tab, button);
    await until(() => tab.evaluate(`document.activeElement === ${link}`), 'Apply to focus the link');
    const [end, top] = await tab.evaluate(`[${link}.getBoundingClientRect().bottom,
      document.querySelector('.inspector').getBoundingClientRect().top]`);
    assert.ok(end <= top, `the link (${end}) clears the sheet (${top})`);
    assert.equal(await tab.evaluate(`${link}.textContent`), 'Back to the top');
  });
}

for (const [width, next] of [[1280, 'Tab'], [1280, 'a press'], [1700, 'Tab'], [1700, 'a press']]) {
  test(`at ${width} px, the sheet steps aside during a drag and returns with ${next} after it`, {
    timeout: 60000, skip: !findChrome(),
  }, async (t) => {
    const tab = await openEditor(t, width, SHORT);
    if (width === 1700) {
      await pickWidth(tab, 1440);
      await until(() => tab.evaluate(`!!document.querySelector('[data-viewport="1440"]:not([hidden])')`),
        'the 1440 px canvas');
    }
    await selectBlock(tab, 'h1');
    await tab.evaluate('scrollTo(0, 0)');
    const read = () => tab.evaluate(`(() => {
      const sheet = document.querySelector('.inspector');
      const canvas = document.querySelector('[data-slot=agility-canvas]').getBoundingClientRect();
      const ghost = document.querySelector('[data-slot=agility-ghost]')?.getBoundingClientRect();
      const held = document.querySelector('[data-held] [data-block-id]')?.getBoundingClientRect();
      return { low: sheet.offsetHeight < 60, sheetTop: sheet.getBoundingClientRect().top,
        canvas: [canvas.left, canvas.top], scroll: scrollY, ghostBottom: ghost?.bottom ?? null,
        heldBottom: held?.bottom ?? null };
    })()`);
    const before = await read();
    assert.equal(before.low, false);
    assert.equal(before.scroll, 0);
    const start = await tab.evaluate(`(() => {
      const r = document.querySelector(${JSON.stringify(block('h1'))}).getBoundingClientRect();
      return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
    })()`);
    const end = { x: start.x, y: (before.sheetTop + SHORT) / 2 };
    const mouse = (type, point, buttons) => tab.send('Input.dispatchMouseEvent',
      { type, ...point, buttons, button: 'left', clickCount: 1 });
    await mouse('mousePressed', start, 1);
    await mouse('mouseMoved', end, 1);
    await until(async () => (await read()).ghostBottom !== null, 'the drop ghost');
    const during = await read();
    assert.ok(during.heldBottom > before.sheetTop, 'the block reaches the area previously covered by the sheet');
    assert.equal(during.low, true);
    assert.deepEqual(during.canvas, before.canvas, 'the canvas stays in place while the sheet steps aside');
    assert.equal(during.scroll, before.scroll);
    await mouse('mouseReleased', end, 0);
    await until(async () => (await read()).ghostBottom === null, 'the drop');
    assert.equal((await read()).low, true, 'the blocks just moved stay in view');
    if (next === 'Tab') {
      await tab.key('Tab');
      return until(async () => !(await read()).low, 'the sheet to return');
    }
    // A press in the header brings the panel back and scrolls nothing.
    const scrolled = await tab.evaluate('scrollY');
    await tab.click('#more button');
    await until(async () => !(await read()).low, 'the sheet to return on a press in the header');
    assert.equal(await tab.evaluate('scrollY'), scrolled, 'the button stays under the pointer');
  });
}

test('the column never makes the editor scroll inside itself; a 1440 px canvas keeps the sheet until it fits', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const tab = await openEditor(t, 1920);
  const shown = (width) => `!!document.querySelector('bp-agility [data-viewport="${width}"]:not([hidden])')`;
  const layout = () => tab.evaluate(`(() => { const m = ${MEASURE}; return [m.column, m.editor, m.page]; })()`);
  for (const [canvas, cases] of /** @type {const} */ ([
    [1280, [[1660, true], [1920, true]]],
    // 1440 px beside the 22rem column needs a 1792 px window; the sheet holds until 1820, room for a scrollbar.
    [1440, [[1660, false], [1700, false], [1819, false], [1820, true], [1880, true]]],
  ])) {
    await pickWidth(tab, canvas);
    await until(() => tab.evaluate(shown(canvas)), `the ${canvas} px canvas`);
    for (const [window, column] of cases) {
      await resize(tab, window);
      await until(async () => (await layout())[0] === column, `${canvas} px at ${window}: column ${column}`);
      assert.deepEqual(await layout(), [column, 0, 0], `${canvas} px canvas in a ${window} px window`);
    }
  }
});
