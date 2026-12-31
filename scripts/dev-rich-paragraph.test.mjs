import { deepEqual, equal, fail } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../test-support/details.mjs';
import { freePort, pressInView } from '../test-support/chrome-env.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { withoutStop } from '../src/model/short-label.js';

const WORDS = 'Read the guide with care.';
const ID = 'prich';
const BLOCK = '[data-block-id=prich]';
const TEXT = '[data-block-type=paragraph] textarea';
const APPLY = '[data-slot=agility-block-inspector] ui-button[aria-label=Apply]';
const SUMMARY = '#field-binding [data-slot=agility-current-binding]';
const CAPTURES = process.env.AGILITY_RICH_PARAGRAPH_CAPTURES;

async function until(read, matches) {
  const deadline = Date.now() + 15000;
  for (;;) {
    const value = await read();
    if (matches(value)) return value;
    if (Date.now() >= deadline) fail(`Unexpected value: ${JSON.stringify(value)}`);
    await setTimeout(50);
  }
}

test('the saved rich paragraph reads alike across surfaces and stays intact on Apply', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  const draftUrl = new URL('/api/draft', server.url);
  const readDraft = async () => (await fetch(draftUrl)).json();
  const draft = await readDraft();
  const rich = { id: ID, type: 'paragraph', content: [
    { type: 'text', text: 'Read ' },
    { type: 'text', text: 'the guide', marks: [{ type: 'strong' }] },
    { type: 'text', text: ' with care.' },
  ] };
  draft.section.blocks[1] = rich;
  for (const { places } of Object.values(/** @type {import('../src/model/types.js').Frame[]} */ (
    draft.section.layout.frames))) {
    places[ID] = places.p1;
    delete places.p1;
  }
  draft.section.blocks[2].src = '/favicon.svg';
  draft.section.blocks[3].href = '/guide';
  const put = await fetch(draftUrl, { method: 'PUT', body: JSON.stringify(draft) });
  equal(put.status, 200);
  const saved = await put.json();

  if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click } = tab;
  const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const open = async (path, ready, theme) => {
    const url = new URL(path, server.url).href;
    equal((await send('Page.navigate', { url })).errorText, undefined);
    await until(() => evaluate(`location.href === ${JSON.stringify(url)}
      && document.readyState === 'complete' && (${ready})`).catch(() => false), Boolean);
    await evaluate(`document.documentElement.dataset.colorScheme = '${theme}';
      const editor = document.querySelector('bp-agility');
      if (editor) editor.scheme = '${theme}';`);
  };
  const choose = async (value) => {
    const item = `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
    await pressInView(tab, item);
  };
  const capture = async (name, selector) => {
    if (!CAPTURES) return;
    await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
  };

  for (const width of [375, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1150, deviceScaleFactor: 1, mobile: false });
    for (const theme of ['light', 'dark']) {
      const name = `${width}-${theme}`;
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
      deepEqual(await evaluate(`[${query(BLOCK + ' p')}.innerText, ${query(BLOCK)}.ariaLabel]`),
        [WORDS, `Paragraph: ${WORDS}`]);
      await click(BLOCK + ' p');
      const inspector = await evaluate(`(() => {
        const input = ${query(TEXT)};
        const note = input.closest('ui-field').querySelector('ui-field-description');
        return [input.value, input.readOnly, input.hasAttribute('data-disabled'),
          note.hidden ? '' : note.textContent, ${query(APPLY)}.hasAttribute('disabled'),
          input.getAttribute('aria-describedby')?.split(' ').includes(note.id)];
      })()`);
      deepEqual(inspector, [WORDS, true, false, 'Rich text is view-only here.', true, true]);
      // The visible line is what a reader copies (#306 splits it into spoken and shown parts).
      equal(await evaluate(`(() => {
        const selection = getSelection();
        selection.selectAllChildren(${query(SUMMARY)});
        const shown = selection.toString();
        selection.removeAllRanges();
        return shown;
      })()`), `${withoutStop(WORDS)} — not filled from a field`);
      await capture(`web-${name}`, BLOCK);
      await capture(`inspector-${name}`, TEXT);
      await evaluate(`(() => {
        const input = ${query(TEXT)};
        input.value = 'Replace the rich text';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        ${query(APPLY + ' [data-slot=button]')}.click();
      })()`);
      equal(await evaluate(`${query(APPLY)}.hasAttribute('disabled')`), true);
      deepEqual(await readDraft(), saved);

      await choose('email');
      if (width === 375) {
        const mobile = '#mail-preview ui-segmented-control[aria-label="Email width"] [value=mobile]';
        await pressInView(tab, mobile);
      }
      const email = () => evaluate(`${mailBodyIn()}.textContent`);
      await until(email, (words) => words.includes(WORDS));
      equal((await email()).includes(ID), false);
      await capture(`email-${name}`, '#mail-preview [data-slot=agility-mail-stage]');
      await choose('tui');
      const terminal = '#tui-preview pre';
      const frame = await until(() => evaluate(`${query(terminal)}?.innerText ?? ''`),
        (words) => words.includes(WORDS));
      // The frame protocol keeps IDs in dedicated rows for focus and integrity checks.
      const labels = frame.split('\n').filter((line) => !line.includes('data-block-id='));
      equal(labels.some((line) => line.includes(ID)), false);
      // The paragraph chosen on Web is already marked. Step back to the heading before testing Next.
      equal(await evaluate(`${query(terminal)}.dataset.focusBlock`), ID);
      await pressInView(tab, '#tui-preview ui-button[aria-label="Previous block"] [data-slot=button]');
      const next = '#tui-preview ui-button[aria-label="Next block"] [data-slot=button]';
      await pressInView(tab, next);
      const focus = '#tui-preview [data-slot=agility-tui-focus]';
      equal(await evaluate(`${query(focus)}.innerText`), `Block 2 of 4: ${WORDS}`);
      await capture(`terminal-${name}`, terminal);

      await open('/live', "!!document.querySelector('[data-block=prich]')", theme);
      const live = '[data-block=prich]';
      equal(await evaluate(`${query(live)}.innerText`), WORDS);
      await capture(`live-${name}`, live);
    }
  }
});
