// Add through the standalone "+ Block" popover and compare saved, visual, and linear reading order.
import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { resetPage } from '../test-support/reset.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_PALETTE_CAPTURES;
const TRIGGER = '[data-slot=agility-block-popover] ui-popover-trigger:defined button';
const WEB = 'bp-agility [data-slot=agility-block]';
const TUI = '#tui-preview pre';
const START = ['h1', 'p1', 'img', 'a1'];
const LEARN_MORE = 'https://example.com/';
const COLUMNS = (/** @type {string[]} */ ...keys) => [keys.flatMap((key) => ['picture', 'heading', 'text']
  .map((part) => `${key}-${part}`)), keys.flatMap(() => ['Write a heading', 'Write a paragraph.'])];
const PICTURES = ['two-columns-first', 'two-columns-second', 'three-columns-first', 'three-columns-second',
  'three-columns-third'].map((column) => `${column}-picture-1`);
const TEMPLATES = {
  heading: [['block'], ['Write a heading']],
  paragraph: [['block'], ['Write a paragraph.']],
  image: [['block'], []],
  quote: [['block'], ['Add a quotation']],
  action: [['block'], ['Name this link']],
  'two-columns': COLUMNS('first', 'second'),
  'three-columns': COLUMNS('first', 'second', 'third'),
  hero: [['title', 'intro', 'action'], ['Introduce your page', 'Explain what readers will find here.']],
  'split-feature': [['title', 'detail', 'media'], ['Feature title', 'Describe the feature.']],
  'callout-card': [['message'], ['Add a key detail.']],
  'metric-strip': [['first', 'second', 'third'],
    ['00%', '0 min', '00'].flatMap((figure) => [figure, 'Say what this figure counts'])],
  list: [['items'], ['First point', 'Second point', 'Third point']],
  'form-group': [['form'], ['Form title', 'Add form instructions.', 'Your response']],
};
const query = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const ids = (draft) => draft.section.blocks.map(({ id }) => id);

async function until(read, matches, what) {
  const deadline = Date.now() + 15000;
  for (;;) {
    const value = await read();
    if (matches(value)) return value;
    if (Date.now() >= deadline) fail(`${what}: ${JSON.stringify(value)}`);
    await setTimeout(50);
  }
}

function assertReadingOrder(text, markers, surface) {
  let end = 0;
  for (const marker of markers) {
    const index = text.indexOf(marker, end);
    ok(index !== -1, `${surface}: "${marker}" is missing or out of order\n${text}`);
    end = index + marker.length;
  }
}

test('successive "+ Block" inserts stay together in the draft and on every surface', {
  timeout: 240000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click } = tab;
  const draftUrl = new URL('/api/draft', server.url);
  const draft = () => fetch(draftUrl).then((response) => response.json());
  const savedAfter = async (rev, label) => {
    await until(async () => (await draft()).rev, (current) => current !== rev, `${label} did not save`);
    return draft();
  };
  const ready = (rev) => until(() => evaluate(`(() => {
    const editor = document.querySelector('bp-agility');
    const parity = document.querySelector('[data-slot=agility-surface-parity]');
    const status = parity?.querySelector('[data-surface=tui]')?.dataset.parity;
    return editor?.rev === ${JSON.stringify(rev)} && editor.readOnly === false
      && Boolean(status && status !== 'unchecked' && !parity.hasAttribute('aria-busy'));
  })()`), Boolean, 'the saved draft did not reach the editor');
  const press = async (selector) => {
    await evaluate(`${query(selector)}?.scrollIntoView({ block: 'center' })`);
    let previous;
    await until(() => evaluate(`(() => {
      const button = ${query(selector)};
      if (!button) return null;
      const { x, y, width, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height / 2))
        ? [x, y, width, height].join(',') : null;
    })()`), (bounds) => {
      const stable = bounds && bounds === previous;
      previous = bounds;
      return stable;
    }, `no stable click target for ${selector}`);
    await click(selector);
  };
  const choose = (surface) => press(`[data-slot=agility-surface-bar] [value=${surface}]`);
  const capture = async (name, selector = '') => {
    await evaluate('window.scrollTo(0, 0)');
    const clip = selector && await evaluate(`(() => {
      const { top, height } = ${query(selector)}.getBoundingClientRect();
      return { x: 0, y: Math.floor(top + scrollY) - 8, width: innerWidth, height: Math.ceil(height) + 16, scale: 1 };
    })()`);
    const shot = await send('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true, ...(clip && { clip }),
    });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
  };

  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  await ready((await draft()).rev);
  await evaluate('document.fonts.ready.then(() => true)');
  const { nodes } = await send('Accessibility.getFullAXTree');
  ok(nodes.some(({ role, name }) => role?.value === 'group' && name?.value === 'Heading: Welcome'),
    'The starter heading group uses its type, then its visible name');

  for (const templates of [['hero', 'list'], Object.keys(TEMPLATES)]) {
    let saved = await draft();
    // A page still at the start has nothing to reset; an edited one asks first.
    if (!saved.start) {
      await resetPage(evaluate, press);
      saved = await savedAfter(saved.rev, 'Reset');
    }
    await ready(saved.rev);
    deepEqual(ids(saved), START);
    equal(await evaluate(`${query('[data-block-id=h1]')}.ariaLabel`), 'Heading: Welcome',
      'Reset restores the heading name');
    const groups = [];
    for (const template of templates) {
      const group = TEMPLATES[template][0].map((member) => `${template}-${member}-1`);
      groups.push(group);
      await press(TRIGGER);
      await until(() => evaluate(`${query(TRIGGER)}.getAttribute('aria-expanded')`),
        (value) => value === 'true', 'the palette did not open');
      await press(`[data-template-id=${template}] [data-slot=button]`);
      saved = await savedAfter(saved.rev, template);
      deepEqual(ids(saved), [...START, ...groups.flat()], `${template}: saved reading order`);
      await ready(saved.rev);
    }

    for (const [name, { places }] of Object.entries(saved.section.layout.frames)) {
      let bottom = Math.max(...START.map((id) => places[id].area[2]));
      for (const group of groups) {
        equal(Math.min(...group.map((id) => places[id].area[0])), bottom, `${name}: each group opens at the next row`);
        bottom = Math.max(...group.map((id) => places[id].area[2]));
      }
    }
    const assertLayout = async (selector, attribute) => {
      const blocks = await evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((block) => {
        const { top, bottom } = block.getBoundingClientRect();
        return [block.getAttribute(${JSON.stringify(attribute)}), { top, bottom }];
      })`);
      const boxes = Object.fromEntries(blocks);
      deepEqual(blocks.map(([id]) => id), ids(saved), `${selector}: DOM reading order`);
      let bottom = Math.max(...START.map((id) => boxes[id].bottom));
      for (const group of groups) {
        const top = Math.min(...group.map((id) => boxes[id].top));
        ok(top >= bottom, `${selector}: ${group[0]} starts below its predecessor`);
        bottom = Math.max(...group.map((id) => boxes[id].bottom));
      }
    };
    const everyTemplate = templates.length === Object.keys(TEMPLATES).length;
    // Fill the empty images (a picture and its description): readers miss what is still empty, and this test reads
    // every block on every surface.
    if (everyTemplate) {
      const pictures = PICTURES.map((id) => ({ op: 'patch-block', id, set: { alt: 'A boat', src: '/favicon.svg' } }));
      equal(await evaluate(`document.querySelector('bp-agility').apply([...${JSON.stringify(pictures)},
        { op: 'patch-block', id: 'split-feature-media-1', set: { alt: 'A garden path', src: '/favicon.svg' } },
        { op: 'patch-block', id: 'image-block-1', set: { alt: 'A garden gate', src: '/favicon.svg' } },
      ])`), true);
      saved = await savedAfter(saved.rev, 'alt text');
      await ready(saved.rev);
      equal(await evaluate(`${query('[data-slot=agility-surface-status]')}.textContent`), 'Showing the Web page.');
    }
    await assertLayout(WEB, 'data-block-id');
    equal(await evaluate(`document.querySelector('[data-block-id=hero-action-1] a').getAttribute('href')`), LEARN_MORE);
    if (CAPTURES && everyTemplate) await capture('web-1280');
    await choose('email');
    const mailRows = await evaluate(`[...${mailBodyIn()}.querySelectorAll('td[data-block-id]')]
      .map((row) => [row.dataset.blockId, row.textContent, row.querySelector('a')?.getAttribute('href') ?? null])`);
    deepEqual(mailRows.map(([id]) => id), ids(saved), 'Email: row order, including page-top links');
    deepEqual(mailRows.find(([id]) => id === 'a1'), ['a1', 'Return to the top', 'about:srcdoc#'],
      'Email keeps the page-top link inside the message');
    deepEqual(mailRows.find(([id]) => id === 'hero-action-1'),
      ['hero-action-1', 'Name this link', LEARN_MORE], 'Email keeps the Hero action');
    const mailMarkers = templates.flatMap((id) => id === 'hero'
      ? [...TEMPLATES.hero[1], 'Name this link'] : TEMPLATES[id][1]);
    assertReadingOrder(mailRows.map(([, text]) => text).join('\n'), mailMarkers, 'Email');

    await choose('tui');
    const frame = await evaluate(`${query(TUI)}.textContent`);
    const terminalRows = frame.replace(/^([│┃]) (.*) \1$/gmu, (_, side, row) => row.trim());
    // Retain pane borders so the destination must follow the button in the same pane.
    const terminalMarkers = templates.flatMap((id) => id === 'hero'
      ? [...TEMPLATES.hero[1], `[ Name this link ]\n→ ${LEARN_MORE}`] : TEMPLATES[id][1]);
    assertReadingOrder(terminalRows, terminalMarkers, 'Terminal');
    if (CAPTURES && everyTemplate) {
      // Unclip the scrollable preview for a single evidence image with every pane.
      await evaluate(`${query(TUI)}.style.maxBlockSize = 'none'`);
      await capture('terminal-1280', '#tui-preview');
    }
    equal((await send('Page.navigate', { url: new URL('/live', server.url).href })).errorText, undefined);
    await until(() => evaluate('location.pathname === "/live" && document.readyState === "complete"'),
      Boolean, 'the live page did not load');
    await assertLayout('[data-block]', 'data-block');
    equal(await evaluate(`document.querySelector('a[data-block=hero-action-1]').getAttribute('href')`), LEARN_MORE);
    if (!everyTemplate) {
      equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await ready(saved.rev);
    }
  }
});
