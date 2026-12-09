import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { freePort } from '../test-support/chrome-env.mjs';

const HEIGHT = 900;
const block = (id) => `bp-agility [data-slot=agility-block][data-block-id="${id}"]`;
const canvasWidth = (width) => `[data-slot=agility-viewport-bar] ui-segmented-control-item[value="${width}"]`;

async function until(read, what) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await read()) return;
    await setTimeout(50);
  }
  assert.fail(`Timed out waiting for ${what}.`);
}

// Serves the editor and opens it in a fresh Chrome at the given window width, ready to edit.
async function openEditor(t, width) {
  const port = await freePort();
  assert.equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startChrome(port);
  tab = await openTab(port);
  await resize(tab, width);
  assert.equal((await tab.send('Page.navigate', { url: server.url })).errorText, undefined);
  // The viewport bar is the last panel to mount: until it is there the page above the inspector is still growing.
  await until(() => tab.evaluate(`document.readyState === 'complete'
    && document.querySelector('bp-agility')?.readOnly === false && !!customElements.get('ui-select')
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
    .catch(() => false), 'the editor');
  return tab;
}

const resize = (tab, width) => tab.send('Emulation.setDeviceMetricsOverride',
  { width, height: HEIGHT, deviceScaleFactor: 1, mobile: false });

// Where the inspector and its Block content panel are drawn, and whether anything scrolls sideways.
const MEASURE = `(() => {
  const aside = document.querySelector('.inspector');
  const editor = document.querySelector('bp-agility');
  const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
  const style = getComputedStyle(aside);
  return {
    top: aside.getBoundingClientRect().top, heading: top('#block-inspector-label'),
    field: document.querySelector('.inspector [name=heading]').getBoundingClientRect().bottom,
    sticky: style.position === 'sticky', column: getComputedStyle(aside.parentElement).display === 'grid',
    page: document.documentElement.scrollWidth - innerWidth, editor: editor.scrollWidth - editor.clientWidth,
    frame: ['border-top', 'border-inline-start', 'padding-top', 'padding-inline-start']
      .map((key) => style.getPropertyValue(key)).join(' '),
  };
})()`;

const selectBlock = async (tab, id) => {
  await tab.evaluate(`document.querySelector(${JSON.stringify(block(id))}).scrollIntoView({ block: 'nearest' })`);
  await tab.click(block(id));
  await until(() => tab.evaluate(`document.querySelector(${JSON.stringify(block(id))})
    .getAttribute('aria-selected') === 'true'`), `${id} to be selected`);
};

for (const width of [375, 1280, 1920]) {
  test(`at a ${width} px window, clicking a block brings its Block content panel on screen`, {
    timeout: 60000, skip: !findChrome(),
  }, async (t) => {
    const tab = await openEditor(t, width);
    const before = await tab.evaluate(MEASURE);
    // The problem this fixes: below the column width the panel started under the fold.
    if (width < 1660) assert.ok(before.top >= HEIGHT, `starts below the fold at ${before.top}`);
    assert.equal(before.column, width >= 1660);

    const page = `JSON.stringify(document.querySelector('bp-agility').section)`;
    const section = await tab.evaluate(page);
    await selectBlock(tab, 'h1');
    // The clicked block is lifted clear of the sheet it opened, after the click, so the click moves nothing.
    await until(() => tab.evaluate(`document.querySelector(${JSON.stringify(block('h1'))}).getBoundingClientRect()
      .bottom <= document.querySelector('.inspector').getBoundingClientRect().top + 0.5 || ${width >= 1660}`),
    'the block to clear the sheet');
    assert.equal(await tab.evaluate(page), section, 'the click leaves the page as it was');
    const after = await tab.evaluate(MEASURE);
    assert.ok(after.top >= 0 && after.top < HEIGHT, `inspector top ${after.top}`);
    assert.ok(after.heading >= 0 && after.field <= HEIGHT, `Block content ${after.heading}–${after.field}`);
    assert.equal(after.sticky, true);
    assert.equal(after.page, 0, 'nothing scrolls sideways');
    // Selection toggles only position and max-height, so nothing in the details row moves by a border or padding.
    assert.equal(after.frame, before.frame);
    assert.equal(await tab.evaluate(`document.querySelector('.inspector [name=heading]').value`), 'Welcome');
  });
}

test('the Block content panel stays next after the canvas in tab and reading order', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const tab = await openEditor(t, 1280);
  assert.deepEqual(await tab.evaluate(`(() => {
    const aside = document.querySelector('main > .inspector');
    return [aside.previousElementSibling.localName, aside.getAttribute('aria-label'),
      [...aside.children].map((node) => node.dataset.slot), aside.nextElementSibling.className];
  })()`), ['bp-agility', 'Inspector', ['agility-block-inspector'], 'details']);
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
    await tab.click(canvasWidth(canvas));
    await until(() => tab.evaluate(shown(canvas)), `the ${canvas} px canvas`);
    for (const [window, column] of cases) {
      await resize(tab, window);
      await until(async () => (await layout())[0] === column, `${canvas} px at ${window}: column ${column}`);
      assert.deepEqual(await layout(), [column, 0, 0], `${canvas} px canvas in a ${window} px window`);
    }
  }
});
