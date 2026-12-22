import { deepEqual, equal, fail, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const INSPECTOR = '[data-slot=agility-block-inspector] [data-block-type=action]';
const BAR = '[data-slot=agility-surface-bar]';
const PANE = '#tui-preview pre';
const MAIL = '#mail-preview [data-slot=agility-mail-stage]';
const DARK = '#mail-preview [aria-label="Dark-mode checks"] ui-segmented-control-item[value=on]';
const CAPTURES = process.env.AGILITY_CALLOUT_FOLLOW_UPS_CAPTURES;
const BODY = 'This note uses its fallback text.';
const TITLE = 'Next steps';
const PLACEHOLDER = '[Guide URL: no value yet]';
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function until(read, matches, signal) {
  let actual;
  for (let attempt = 0; attempt < 120; attempt++) {
    actual = await read().catch(() => undefined);
    if (matches(actual)) return actual;
    await setTimeout(50, undefined, { signal });
  }
  fail(`Unexpected value: ${JSON.stringify(actual)}`);
}

async function seed(server) {
  const url = new URL('/api/draft', server.url);
  const draft = await fetch(url).then((response) => response.json());
  const action = { type: 'action', label: 'Read the guide', href: '/guide' };
  draft.fields = [{ name: 'cta', type: 'url', title: 'Guide URL' }];
  draft.section.blocks = [
    { id: 'callout', type: 'callout', title: '\u2800', text: [{ text: ' ' }], content: BODY },
    { id: 'next', type: 'callout', title: TITLE, text: 'Save your draft before sharing.' },
    { ...action, id: 'bare', binding: { field: 'cta', mode: 'link' } },
    { ...action, id: 'backed', binding: { field: 'cta', mode: 'link', fallback: '/fallback' } },
  ];
  draft.section.layout.frames.wide.places = { callout: { area: [1, 2, 3, 14] }, next: { area: [3, 2, 5, 14] },
    bare: { area: [5, 2, 6, 7] }, backed: { area: [5, 8, 6, 14] } };
  draft.section.layout.frames.compact.places = { callout: { area: [1, 1, 3, 9] }, next: { area: [3, 1, 5, 9] },
    bare: { area: [5, 1, 6, 9] }, backed: { area: [6, 1, 7, 9] } };
  equal((await fetch(url, { method: 'PUT', body: JSON.stringify(draft) })).status, 200);
}

test('the dev surfaces agree on callout content; an unresolved action is a placeholder on Web and readers miss it',
  { timeout: 120000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    const server = await startDevServer(0);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
    });
    await seed(server);
    if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { send, evaluate, click } = tab;
    const ready = (expression) => until(() => evaluate(expression), Boolean, t.signal);
    const open = async (path, expression) => {
      const url = new URL(path, server.url).href;
      equal((await send('Page.navigate', { url })).errorText, undefined);
      await ready(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete' && (${expression})`);
    };
    const shoot = async (name, target = '') => {
      if (!CAPTURES) return;
      if (target) await evaluate(`${query(target)}.scrollIntoView({ block: 'center' })`);
      await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
    };
    const choose = async (value) => {
      const item = `${BAR} ui-segmented-control-item[value=${value}]`;
      await evaluate(`${query(item)}.scrollIntoView({ block: 'nearest' })`);
      await click(item);
      await ready(`${query(`${BAR} ui-segmented-control`)}.value === ${JSON.stringify(value)}`);
    };
    const action = (selector) => evaluate(`(() => {
      const node = ${query(selector)};
      return [node.textContent, node.getAttribute('href'), node.localName];
    })()`);
    const boxes = () => evaluate(`['label', 'href'].map((name) => {
      const input = ${query(INSPECTOR)}.querySelector('[name=' + name + ']');
      return [input.readOnly, input.value];
    })`);
    const lines = (selector) => evaluate(`[...${query(selector)}.children]
      .map((line) => [line.firstElementChild?.tagName ?? '', line.textContent])`);
    const editorReady = "document.querySelector('bp-agility')?.readOnly === false";

    for (const width of [1280, 375]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1150, deviceScaleFactor: 1, mobile: false });
      for (const theme of ['light', 'dark']) {
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
        const label = `${width}-${theme}`;
        await open('/', editorReady);
        deepEqual(await lines('[data-block-id=callout] > div'), [['', BODY]], `${label} Web callout`);
        deepEqual(await action('[data-block-id=bare] span'), [PLACEHOLDER, null, 'span'], `${label} Web bare action`);
        deepEqual(await action('[data-block-id=backed] a'), ['Read the guide', '/fallback', 'a']);
        await click('[data-block-id=bare]');
        await ready(`!${query(INSPECTOR)}.hidden`);
        deepEqual(await boxes(), [[true, PLACEHOLDER], [true, '']]);
        match(await evaluate(`${query(INSPECTOR + ' [name=href]')}.closest('ui-field').textContent`),
          /This link is kept in the field Guide URL\. Press Show document field to change it\./);
        await shoot(`web-${label}`, width < 768 ? INSPECTOR : '');
        // On a phone the inspector's sheet covers the blocks below the selection: scroll to the next one first.
        await evaluate(`${query('[data-block-id=backed]')}.scrollIntoView({ block: 'nearest' })`);
        await click('[data-block-id=backed]');
        deepEqual(await boxes(), [[false, 'Read the guide'], [true, '/fallback']]);

        await choose('email');
        if (theme === 'dark') {
          await evaluate(`${query(DARK)}.scrollIntoView({ block: 'center' })`);
          await click(DARK);
        }
        const mail = await ready(`(async () => {
          const doc = await ${mailCopyIn()};
          const first = doc?.querySelector('[data-block-id=callout]');
          if (!first) return null;
          const second = doc.querySelector('[data-block-id=next]');
          const bare = doc.querySelector('[data-block-id=bare]');
          const backed = doc.querySelector('[data-block-id=backed]');
          return { title: first.querySelector('strong')?.textContent ?? null, body: first.textContent,
            secondTitle: second.querySelector('strong')?.textContent,
            scheme: doc.querySelector('meta[name=color-scheme]').content,
            gap: second.getBoundingClientRect().top - first.getBoundingClientRect().bottom,
            bare: !!bare,
            backed: [backed.textContent, !!backed.querySelector('a')] };
        })()`);
        // Readers miss an action whose link has no value yet: Email, Terminal and /live leave it out.
        deepEqual(mail, { title: null, body: BODY, secondTitle: TITLE, gap: 12, bare: false,
          backed: ['Read the guide', false], scheme: theme }, `${label} Email`);
        await shoot(`email-${label}`, MAIL);

        await open('/', editorReady);
        await choose('tui');
        const pane = await ready(`${query(PANE)}?.textContent?.includes(${JSON.stringify(BODY)})
          && ${query(PANE)}.textContent`);
        ok(!pane.includes(PLACEHOLDER) && pane.includes(TITLE) && !pane.includes('/guide') && !pane.includes('\u2800'));
        await shoot(`terminal-${label}`, PANE);

        await open('/live', `!!${query('[data-block=callout]')}`);
        deepEqual(await lines('[data-block=callout]'), [['', BODY]], `${label} live callout`);
        equal(await evaluate(`!!${query('[data-block=bare]')}`), false, `${label} live bare action`);
        deepEqual(await action('[data-block=backed]'), ['Read the guide', '/fallback', 'a']);
        await shoot(`live-${label}`);
      }
    }
  });
