import { deepEqual, doesNotMatch, equal, fail, match } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort, pressWhenStill } from '../test-support/chrome-env.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { columnDraft } from '../test-support/column-draft.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const ID = 'split-feature-media-1';
// The Split feature's image starts with no caption, so the canvas names it by its type.
const NAME = 'Image';
// The starting page's own figure keeps its stored label, so the new image's name is not shared or numbered.
const ROW = NAME;
const OLD = 'Add a feature image';
const WORDS = 'No image yet';
const GAP = 'No picture yet. Readers won’t see it.';
const WEB = `bp-agility [data-block-id=${ID}]`;
const LIVE = `[data-block=${ID}]`;
// Email lists each difference beside its Show button, as Terminal does.
const MAIL = '#mail-preview [data-slot=agility-surface-differences] ul';
const MAIL_PANEL = '#mail-preview [data-slot=agility-mail-preview-panel]';
const TUI = '#tui-preview pre';
const SUMMARY = '[data-slot=agility-surface-parity]';
// Rows and buttons name a block by its canvas words (here, with none, its type), never its id.
const BUTTON_NAME = `Show ${ROW} on the Web canvas`;
const DIFFERENCES = '[data-slot=agility-surface-differences]';
const SHOW = `ui-button[aria-label="${BUTTON_NAME}"] [data-slot=button]`;
const MAIL_SHOW = `#mail-preview ${DIFFERENCES} ${SHOW}`;
const TUI_SHOW = `#tui-preview ${DIFFERENCES} ${SHOW}`;
const CAPTURES = process.env.AGILITY_EMPTY_IMAGE_CAPTURES;
const query = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function until(read, matches) {
  const deadline = Date.now() + 15000;
  for (;;) {
    const value = await read().catch(() => undefined);
    if (matches(value)) return value;
    if (Date.now() >= deadline) fail(`Unexpected value: ${JSON.stringify(value)}`);
    await setTimeout(50);
  }
}

test('Split feature: its empty image stays on the canvas; Email, Terminal and /live leave it out, at 375 and 1280', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
  await columnDraft(server);
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate } = tab;
  const open = async (path, ready) => {
    const url = new URL(path, server.url).href;
    equal((await send('Page.navigate', { url })).errorText, undefined);
    await until(() => evaluate(`location.href === ${JSON.stringify(url)}
      && document.readyState === 'complete' && (${ready})`), Boolean);
  };
  const scroll = (selector) => evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
  // As an author does: the pointer is over the control before it is pressed. Until the browser has drawn a scroll, the
  // mouse still goes to what was there before it, such as the email in its own frame.
  const press = async (selector) => {
    await scroll(selector);
    await until(async () => {
      const at = await evaluate(`(() => { const r = ${query(selector)}.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
      return evaluate(`${query(selector)}.matches(':hover')`);
    }, Boolean);
    await pressWhenStill(tab, selector);
  };
  const choose = (surface) => press(`[data-slot=agility-surface-bar] [value=${surface}]`);
  const capture = async (name, selector) => {
    if (!CAPTURES) return;
    if (selector) await scroll(selector);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
  };
  const size = (width) => send('Emulation.setDeviceMetricsOverride',
    { width, height: 1150, deviceScaleFactor: 1, mobile: false });
  const scheme = (theme) => evaluate(`document.documentElement.dataset.colorScheme = '${theme}';
    const editor = document.querySelector('bp-agility');
    if (editor) editor.scheme = '${theme}';`);
  // Before Check page the summary shows only "Not checked yet", as Proof does; each surface's part describes the
  // switch.
  const summary = async (words) => {
    await until(() => evaluate(`[...document.querySelectorAll('${SUMMARY} [id^=surface-parity-]')]
      .map((part) => part.textContent).join(' · ')`), (actual) => actual === words);
    equal(await evaluate(`${query(SUMMARY)}.innerText`), 'Not checked yet');
  };
  const readFrame = (selector) => evaluate(`(() => {
    const figure = ${query(selector)}.closest('figure') ?? ${query(selector)}.querySelector('figure');
    const frame = figure.querySelector('[role=img]');
    return [frame?.ariaLabel, frame?.innerText, getComputedStyle(frame).borderTopStyle,
      figure.querySelector('figcaption')?.innerText, Boolean(figure.querySelector('img'))];
  })()`);

  // Readers miss an image with no source: the live page leaves its cell empty, and the cell collapses.
  const readLive = () => evaluate(`(() => { const cells = [...document.querySelectorAll('[data-slot=agility-block]')];
    return [!!${query(LIVE)}, document.body.innerText.includes(${JSON.stringify(WORDS)}),
      document.body.innerText.includes(${JSON.stringify(OLD)}),
      cells.filter((cell) => !cell.firstElementChild).map((cell) => cell.getBoundingClientRect().height)]; })()`);
  const editable = "document.querySelector('bp-agility')?.readOnly === false";
  await size(1280);
  await open('/', editable);
  await summary('Email: 1 difference from Web · Terminal: 2');
  const trigger = 'ui-popover[data-slot=agility-block-popover]:defined ui-popover-trigger:defined button';
  await until(() => evaluate(`!!${query(trigger)}`), Boolean);
  await press(trigger);
  const template = 'li[data-template-id=split-feature] [data-slot=button]';
  await until(() => evaluate(`!!${query(template)}?.getClientRects().length`), Boolean);
  await press(template);
  const draft = () => fetch(new URL('/api/draft', server.url)).then((response) => response.json());
  const saved = await until(draft, ({ section }) => section.blocks.some((block) => block.id === ID));
  const block = saved.section.blocks.find(({ id }) => id === ID);
  deepEqual([block.src, block.alt, block.caption], [undefined, undefined, '']);

  for (const width of [375, 1280]) {
    await size(width);
    for (const theme of ['light', 'dark']) {
      const tag = `${width}-${theme}`;
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      await open('/', `${editable} && !!${query(WEB)}`);
      await scheme(theme);
      await summary('Email: 4 differences from Web · Terminal: 5');
      // An empty caption, as the inspector writes one when cleared, draws an empty figcaption.
      deepEqual(await readFrame(WEB), [WORDS, WORDS, 'dashed', '', false]);
      equal(await evaluate(`${query(WEB)}.ariaLabel`), NAME);
      await capture(`web-${tag}`, WEB);

      await choose('email');
      const mailRows = await until(() => evaluate(`[...(${query(MAIL)}?.children ?? [])]
        .filter((row) => row.getClientRects().length)
        .map((row) => row.querySelector(':scope > span').innerText)`), (rows) => rows?.length >= 2);
      // The text and figure pairs stay side by side as email columns, and the start image shows, so neither is listed.
      deepEqual(mailRows.slice(0, 2), [
        `${ROW} — ${GAP}`,
        'Return to the top — Links to the top of this email. Some mail apps ignore links within a message.',
      ]);
      equal(await evaluate(`${query(MAIL_SHOW)}?.textContent`), `Show ${ROW}`,
        'the Email figure has a Show button named for its canvas label');
      equal(await evaluate(`${query(`${MAIL_PANEL} > [role=status]`)}.textContent`),
        'Email preview ready.');
      equal(await evaluate(`${query(`${MAIL_PANEL} [data-slot=agility-mail-stage]`)}.hidden`), false);
      const content = await evaluate(`[...${mailBodyIn()}.querySelectorAll('td > *')]
        .map((part) => part.textContent).join('\\n')`);
      match(content, /Feature title\s+Describe the feature\./);
      doesNotMatch(content, /No image yet/);
      doesNotMatch(await evaluate(`${query(`${MAIL_PANEL} [data-slot=agility-mail-clients]`)}.innerText`),
        /Not checked yet/);
      equal(await evaluate(`(() => {
        const panel = ${query('#mail-preview')}.getBoundingClientRect();
        const buttons = document.querySelectorAll('#mail-preview ${DIFFERENCES} [data-slot=button]');
        const { scrollWidth, clientWidth } = document.documentElement;
        return buttons.length === 4 && scrollWidth <= clientWidth && [...buttons].every((button) => {
          const { left, right } = button.getBoundingClientRect();
          return right > left && left >= panel.left && right <= panel.right && button.scrollWidth <= button.clientWidth;
        });
      })()`), true, `Email parity buttons fit the panel at ${tag}`);
      if (CAPTURES) {
        await evaluate(`${query(MAIL)}.scrollIntoView({ block: 'end' })`);
        await capture(`email-${tag}`);
      }
      await press(MAIL_SHOW);
      await until(() => evaluate(`document.activeElement?.dataset.blockId === '${ID}'
        && ${query(WEB)}.getAttribute('aria-selected') === 'true' && document.getElementById('mail-preview').hidden`),
      Boolean);

      await choose('tui');
      equal(await evaluate(`${query(TUI_SHOW)}?.textContent`), `Show ${ROW}`);
      const terminal = await until(() => evaluate(`${query(TUI)}?.innerText`),
        (words) => words?.includes('Describe the feature.'));
      equal(terminal.includes(ID), false, 'the Terminal draws no block id');
      doesNotMatch(terminal, /No image yet|Add a feature image/);
      match(await evaluate(`${query(`#tui-preview ${DIFFERENCES}`)}.innerText`), new RegExp(`${ROW} — ${GAP}`));
      if (CAPTURES) {
        await evaluate(`${query(TUI)}.scrollTop = ${query(TUI)}.scrollHeight`);
        await capture(`terminal-${tag}`, TUI);
      }

      await open('/live', `!!${query('main[data-live]')}`);
      await scheme(theme);
      deepEqual(await readLive(), [false, false, false, [0]]);
      await capture(`live-${tag}`);
    }
  }

  await open('/', `${editable} && !!${query(WEB)}`);
  equal(await evaluate(`document.querySelector('bp-agility')
    .apply({ op: 'patch-block', id: '${ID}', set: { alt: 'A path through the trees' } })`), true);
  await until(draft, ({ section }) =>
    section.blocks.find((block) => block.id === ID)?.alt === 'A path through the trees');
  // Alt words describe a picture; with none yet, readers still miss the image.
  await open('/live', `!!${query('main[data-live]')}`);
  deepEqual(await readLive(), [false, false, false, [0]]);
});
