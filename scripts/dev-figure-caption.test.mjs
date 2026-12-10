// A figure with no caption, in headless Chrome against the dev server: no surface reads its id as a caption or a
// title (Web canvas, the live page, Email, Terminal), the canvas names it by its alt, the canvas and the live page
// draw the same figure, and a bound one keeps its placeholder frame on the canvas alone (readers miss it until it has
// a value). Set AGILITY_FIGURE_CAPTION_CAPTURES to a folder to save each surface at 375 and 1280, light and dark.
import { deepEqual, equal, fail } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const ID = 'fig2', BLOCK = `[data-block-id=${ID}]`, LIVE = `[data-block=${ID}]`;
const ALT = 'A triangle centered on a plain background.', NO_VALUE = '[hero: no value yet]';
const CAPTURES = process.env.AGILITY_FIGURE_CAPTION_CAPTURES;

async function until(read, matches) {
  const deadline = Date.now() + 15000;
  for (;;) {
    const value = await read().catch(() => undefined);
    if (matches(value)) return value;
    if (Date.now() >= deadline) fail(`Unexpected value: ${JSON.stringify(value)}`);
    await setTimeout(50);
  }
}

/** Compare markup without the live marker and the crop applied by its stylesheet. */
const drawn = (/** @type {string} */ html) => html.replace(` data-block="${ID}"`, '')
  .replace(/ aspect-ratio: 2 \/ 1; object-fit: cover; object-position: [\d.% ]+;/, '');

test('a figure with no caption shows no id on any surface, and a bound one keeps its frame on the canvas', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  const draftUrl = new URL('/api/draft', server.url);
  /** Saves the starting page, mail-ready, its figure renamed `fig2` with no label or caption, plus `fields`. */
  const save = async (/** @type {Record<string, unknown>} */ fields) => {
    const draft = await (await fetch(draftUrl)).json();
    const figure = draft.section.blocks[2];
    for (const { places } of Object.values(/** @type {any} */ (draft.section.layout.frames))) {
      if (places?.[figure.id]) [places[ID], places[figure.id]] = [places[figure.id], undefined];
    }
    for (const key of ['label', 'caption']) delete figure[key];
    Object.assign(figure, { id: ID, src: '/favicon.svg' }, fields);
    draft.section.blocks[3].href = '/guide';
    equal((await fetch(draftUrl, { method: 'PUT', body: JSON.stringify(draft) })).status, 200);
  };

  if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click } = tab;
  const query = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const open = async (/** @type {string} */ path, /** @type {string} */ ready, /** @type {string} */ theme) => {
    const url = new URL(path, server.url).href;
    equal((await send('Page.navigate', { url })).errorText, undefined);
    await until(() => evaluate(`location.href === ${JSON.stringify(url)}
      && document.readyState === 'complete' && (${ready})`), Boolean);
    await evaluate(`document.documentElement.dataset.colorScheme = '${theme}';
      const editor = document.querySelector('bp-agility');
      if (editor) editor.scheme = '${theme}';`);
  };
  const choose = async (/** @type {string} */ value) => {
    const item = `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
    await evaluate(`${query(item)}.scrollIntoView({ block: 'center' })`);
    await click(item);
  };
  const capture = async (/** @type {string} */ name, /** @type {string} */ selector) => {
    if (!CAPTURES) return;
    await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
  };
  /** Terminal rows other than the block marker rows, which keep the id for focus and integrity checks. */
  const terminalWords = async (shown = '[image: ') => {
    const frame = await until(() => evaluate(`${query('#tui-preview pre')}?.innerText ?? ''`),
      (words) => typeof words === 'string' && words.includes(shown));
    return frame.split('\n').filter((/** @type {string} */ line) => !line.includes('data-block-id='));
  };

  await save({});
  for (const width of [375, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1150, deviceScaleFactor: 1, mobile: false });
    for (const theme of ['light', 'dark']) {
      const name = `${width}-${theme}`;
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
      const web = await evaluate(`(() => { const block = ${query(BLOCK)};
        return [block.ariaLabel, !!block.querySelector('figcaption'), block.innerText.includes('${ID}'),
          block.querySelector('figure').outerHTML]; })()`);
      deepEqual(web.slice(0, 3), [`Image: ${ALT}`, false, false], 'Web: named by its alt, no caption, no id');
      await capture(`web-${name}`, BLOCK);

      await choose('email');
      if (width === 375) {
        const mobile = '#mail-preview ui-segmented-control[aria-label="Preview width"] [value=mobile]';
        await evaluate(`${query(mobile)}.scrollIntoView({ block: 'center' })`);
        await click(mobile);
      }
      const email = () => evaluate(`${mailBodyIn()}.textContent`);
      await until(email, (words) => words?.includes('Start with'));
      equal((await email()).includes(ID), false, 'Email: no id');
      await capture(`email-${name}`, '#mail-preview [data-slot=agility-mail-stage]');

      await choose('tui');
      equal((await terminalWords()).some((line) => line.includes(ID)), false, 'Terminal: no id as a title');
      await capture(`terminal-${name}`, '#tui-preview pre');

      await open('/live', `!!${query(LIVE)}`, theme);
      const live = await evaluate(`(() => { const mark = ${query(LIVE)};
        const figure = mark.closest('figure');
        return [figure.outerHTML, figure.innerText.includes('${ID}'), !!figure.querySelector('figcaption')]; })()`);
      deepEqual(live.slice(1), [false, false], '/live: no caption, no id');
      equal(drawn(live[0]), drawn(web[3]), 'the canvas and the live page draw the same figure');
      await capture(`live-${name}`, LIVE);
    }
  }

  // Bound with no value and no caption: the placeholder frame stays in the image slot; still no caption and no id.
  await save({ binding: { field: 'hero' } });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1150, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await open('/', "document.querySelector('bp-agility')?.readOnly === false", 'light');
  const bound = await evaluate(`(() => { const block = ${query(BLOCK)};
    const frame = block.querySelector('figure > [role=img]');
    return [frame?.ariaLabel, frame?.innerText, !!block.querySelector('figcaption'), block.ariaLabel,
      block.innerText.includes('${ID}'), block.querySelector('figure').outerHTML]; })()`);
  deepEqual(bound.slice(0, 5), [NO_VALUE, NO_VALUE, false, `Image: ${NO_VALUE}`, false]);
  await capture('web-bound-1280-light', BLOCK);
  // Readers miss it until the field has a value: the Terminal and the live page leave it out.
  await choose('tui');
  const rows = await terminalWords('Return to the top');
  deepEqual([rows.some((line) => /no value yet|\[figure/.test(line)), rows.some((line) => line.includes(ID))],
    [false, false]);
  await open('/live', `!!${query('main[data-live]')}`, 'light');
  deepEqual(await evaluate(`[!!${query(LIVE)}, document.body.innerText.includes('no value yet')]`), [false, false]);
  await capture('live-bound-1280-light');
});
