import { deepEqual, equal, fail } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const INSPECTOR = '[data-slot=agility-block-inspector] [data-block-type=action]';
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const CAPTURES = process.env.AGILITY_CALLOUT_FOLLOW_UPS_CAPTURES;
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read().catch(() => undefined);
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

/** A callout whose title is only a zero-width space, and two link-bound actions: one with a fallback, one without. */
async function seed(server) {
  const url = new URL('/api/draft', server.url);
  const draft = await fetch(url).then((response) => response.json());
  const action = { type: 'action', label: 'Read the guide', href: '/guide' };
  draft.section.blocks = [{ id: 'callout', type: 'callout', title: '​', text: 'Only the body reads here.' },
    { ...action, id: 'bare', binding: { field: 'cta', mode: 'link' } },
    { ...action, id: 'backed', binding: { field: 'cta', mode: 'link', fallback: '/fallback' } }];
  draft.section.layout.frames.wide.places = { callout: { area: [1, 2, 4, 14] }, bare: { area: [4, 2, 5, 7] },
    backed: { area: [4, 8, 5, 14] } };
  draft.section.layout.frames.compact.places = { callout: { area: [1, 1, 4, 9] }, bare: { area: [4, 1, 5, 9] },
    backed: { area: [5, 1, 6, 9] } };
  equal((await fetch(url, { method: 'PUT', body: JSON.stringify(draft) })).status, 200);
}

test('a blank callout title draws no line, and a link binding locks the URL with or without a fallback',
  { timeout: 120000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    const server = await startDevServer(0);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
    });
    await seed(server);
    if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
    pid = await startChrome(port);
    tab = await openTab(port);
    const { send, evaluate, click } = tab;
    const shoot = async (name) => {
      if (!CAPTURES) return;
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
    };
    const choose = async (value) => {
      await evaluate(`${query(SURFACE(value))}.scrollIntoView({ block: 'nearest' })`);
      await click(SURFACE(value));
      await until(() => evaluate(`${query('[data-slot=agility-surface-bar] ui-segmented-control')}.value`),
        (surface) => surface === value);
    };
    const locks = () => evaluate(`['label', 'href'].map((name) =>
      ${query(INSPECTOR)}.querySelector('[name=' + name + ']').readOnly)`);

    for (const width of [1280, 375]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1150, deviceScaleFactor: 1, mobile: false });
      for (const theme of ['light', 'dark']) {
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
        const label = `${width}-${theme}`;
        equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
        await until(() => evaluate(`document.readyState === 'complete'
          && document.querySelector('bp-agility')?.readOnly === false`), Boolean);
        deepEqual(await evaluate(`[...${query('[data-block-id=callout] > div')}.children]
          .map((line) => [line.firstElementChild?.tagName ?? '', line.textContent])`),
        [['', 'Only the body reads here.']], `${label}: Web draws the body alone`);

        await click('[data-block-id=bare]');
        deepEqual(await until(locks, (value) => value?.[1]), [true, true],
          `${label}: no value yet: the placeholder words and the URL are the binding's`);
        await shoot(`action-bare-${label}`);
        await click('[data-block-id=backed]');
        deepEqual(await until(locks, (value) => value?.[0] === false), [false, true],
          `${label}: a fallback fills the URL; the words stay the author's`);
        await shoot(`action-backed-${label}`);

        await choose('email');
        const cell = await until(() => evaluate(`(async () => {
          const cell = (await ${mailCopyIn()})?.querySelector('td[style]');
          return cell && [cell.querySelectorAll('strong').length, cell.textContent];
        })()`), Boolean);
        deepEqual(cell, [0, 'Only the body reads here.'], `${label}: Email draws the body alone`);
        await shoot(`email-${label}`);
        await choose('web');
      }
    }
  });
