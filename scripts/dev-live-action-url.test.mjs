import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { freePort } from '../test-support/chrome-env.mjs';
import { mailBodyIn, pointerClick } from '../test-support/mail-frame.mjs';
import { afterPaint } from '../test-support/tui-frame.mjs';
import { prove, startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_ACTION_CAPTURES;
const WEB = 'bp-agility [data-block-id=a1]';
const BUTTON = WEB + ' [data-slot=agility-action]';
const CHECK = '#proof-surfaces';
const EMAIL = '#mail-preview';
const TERMINAL = '#tui-preview';
const GAP = 'No URL yet. Readers won’t see it.';
const NOTE = 'Action “Join” has no URL yet. Readers won’t see it.';
const select = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

test('a URL-less Action stays on the canvas and its omission is explained across the reader surfaces', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  equal(await chromeUp(port), false);
  const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
  let tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await server.close(); }
  });
  ok(await startTestChrome(t, port));
  tab = await openTab(port, { timeoutMs: 10000 });
  const { evaluate, send, key } = tab;
  await send('Page.enable');
  if (CAPTURES) await mkdir(CAPTURES, { recursive: true });

  const ready = async (expression) => {
    for (let attempt = 0; attempt < 200; attempt++) {
      if (await evaluate(expression).catch(() => false)) return;
      await pause(50, undefined, { signal: t.signal });
    }
    throw new Error(`Timed out waiting for ${expression}`);
  };
  const open = async (path, expression) => {
    const url = new URL(path, server.url).href;
    equal((await send('Page.navigate', { url })).errorText, undefined);
    await ready(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete' && (${expression})`);
  };
  const scroll = (selector, block = 'center') =>
    evaluate(`${q(selector)}.scrollIntoView({ block: '${block}' })`);
  const press = async (selector) => {
    await scroll(selector);
    await pointerClick(tab, selector);
  };
  const capture = async (target, tag) => {
    if (!CAPTURES) return;
    await evaluate(afterPaint);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, `${target}-${tag}.png`), Buffer.from(data, 'base64'));
  };
  const details = (surface) => evaluate(`${q(surface + ' [data-slot=agility-surface-differences]')}.innerText`);

  const section = createM1Page();
  section.blocks = section.blocks.filter(({ id }) => id !== 'img');
  for (const frame of Object.values(section.layout.frames)) delete frame.places.img;
  const action = section.blocks.find(({ id }) => id === 'a1');
  action.label = 'Join';
  section.blocks.find(({ id }) => id === 'p1').text = 'Find out how to join the trail crew.';

  const save = async () => {
    const response = await fetch(new URL('/api/draft', server.url), {
      method: 'PUT', body: JSON.stringify({ section }),
    });
    equal(response.status, 200);
    await response.json();
  };
  const openEditor = () => open('/', `${q('bp-agility')}?.readOnly === false && ${q(BUTTON)}?.checkVisibility()
    && !${q('[data-slot=agility-surface-parity]')}?.hasAttribute('aria-busy')`);
  const check = () => press('#check [data-slot=button]');

  for (const href of ['', 'https://example.test/guide']) {
    action.href = href;
    await save();

    // Without a URL on a phone and in a wide window; with one, a phone is enough.
    for (const width of href ? [390] : [390, 1280]) {
      for (const scheme of [width === 390 ? 'light' : 'dark']) {
        const tag = `${href ? 'with-url' : 'without-url'}-${width}-${scheme}`;
        await send('Emulation.setDeviceMetricsOverride', { width, height: 1040, deviceScaleFactor: 1, mobile: false });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
        await openEditor();
        ok(await evaluate(`matchMedia('(prefers-color-scheme: ${scheme})').matches`), tag);
        deepEqual(await evaluate(`[${q(BUTTON)}.textContent, ${q(BUTTON)}.getAttribute('href'),
          ${q(WEB + ' small')}?.innerText ?? null]`), ['Join', href || null, href ? null : 'No URL yet'], tag);
        await evaluate(`${q('bp-agility [data-block-id=p1]')}.focus()`);
        // The canvas is one Tab stop: an arrow moves focus to the next block.
        await key('ArrowDown');
        equal(await evaluate(`document.activeElement === ${q(WEB)} && ${q(WEB)}.matches(':focus-visible')`), true, tag);
        const { nodes } = await send('Accessibility.getFullAXTree');
        const group = nodes.find((node) => node.role?.value === 'group' && node.name?.value === 'Action: Join');
        ok(group?.properties.some(({ name, value }) => name === 'focused' && value.value), tag);
        equal(group.description?.value, `3 of 3, selected${href ? '' : '. No URL yet'}`, tag);
        await capture('canvas-focus', tag);

        await check();
        await ready(`!${q(CHECK)}.hidden && !/^(Not checked yet|Checking)/.test(${q('#proof-state')}.textContent)`);
        equal((await evaluate(`${q(CHECK)}.textContent`)).includes(NOTE), !href, tag);
        if (!href) {
          await scroll('#proof-state');
          await capture('check-page', tag);
        }

        await press(select('email'));
        if (width === 390) await press(`${EMAIL} [aria-label="Email width"] [value=mobile]`);
        if (scheme === 'dark') await press(`${EMAIL} [aria-label="Dark-mode checks"] [value=on]`);
        await ready(`${q(EMAIL + ' iframe')}?.checkVisibility()
          && ${q(EMAIL + ' iframe')}.title.endsWith(', dark') === ${scheme === 'dark'}`);
        const email = mailBodyIn();
        equal(await evaluate(`${email}.querySelector('[data-block-id=a1] a')?.getAttribute('href') ?? null`),
          href || null, tag);
        equal(await evaluate(`${email}.querySelector('[data-block-id=a1]')?.textContent ?? null`),
          href ? 'Join' : null, tag);
        ok(await evaluate(`${email}.textContent.includes('Find out how to join the trail crew.')`), tag);
        equal((await details(EMAIL)).includes(GAP), !href, tag);
        await scroll(EMAIL, 'start');
        await capture('email', tag);

        await press(select('tui'));
        const pre = q(TERMINAL + ' pre');
        await ready(`${pre}?.checkVisibility() && ${pre}.innerText.includes('Find out how to join the trail crew.')`);
        const text = await evaluate(`${pre}.innerText`);
        equal(text.includes('[ Join ]'), Boolean(href), tag);
        equal(text.includes('→ https://example.test/guide'), Boolean(href), tag);
        equal((await details(TERMINAL)).includes(GAP), !href, tag);
        await scroll(TERMINAL + ' pre');
        await capture('terminal', tag);

        await open('/live', '!!document.querySelector("main[data-live]")');
        ok(await evaluate(`matchMedia('(prefers-color-scheme: ${scheme})').matches`), tag);
        deepEqual(await evaluate(`[...document.querySelectorAll('[data-slot=agility-action]')]
          .map((node) => [node.textContent, node.getAttribute('href')])`), href ? [['Join', href]] : [], tag);
        await capture('live', tag);
      }
    }
  }

  // A skipped heading level blocks the Web proof. The Action keeps its note, once, with the other reader notes.
  action.href = '';
  section.blocks.find(({ id }) => id === 'h1').level = 2;
  await save();
  await openEditor();
  await check();
  await ready(`${q('#proof-state')}.textContent === 'Blocked'`);
  const findings = (await evaluate(`${q('#proof-findings')}.innerText`)).split('\n');
  // The note's line, once, ends on its Show, which names the Action.
  equal(findings.filter((line) => line.startsWith(NOTE)).length, 1, findings.join('\n'));
  ok((await evaluate(`${q(CHECK)}.innerText`)).split('\n').some((line) => line.startsWith(`${NOTE} Show `)));
});
