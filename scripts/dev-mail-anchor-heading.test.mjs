import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { mailBodyIn, pointerClick } from '../test-support/mail-frame.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_ANCHOR_HEADING_CAPTURES;
const LOOKS = [[390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']];
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const HEADING = '[data-block-id=heading-block-1]';
const NOTE = '#proof-surfaces';
const PANEL = '#mail-preview';
const STATUS = `${PANEL} [data-slot=agility-mail-preview-panel] [role=status]`;
const DIFFERENCES = `${PANEL} [data-slot=agility-surface-differences] li`;
const WORDS = 'Explore the north trail';
const EMPTY = { schema: { type: 'page', fields: [] }, doc: {} };
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function until(read, matches, signal) {
  for (let index = 0; index < 200; index++) {
    const value = await read();
    if (matches(value)) return value;
    await pause(50, undefined, { signal });
  }
  fail(`Unexpected value: ${JSON.stringify(await read())}`);
}

test('a broken Email anchor and a rewritten heading remain readable on each surface', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
  t.after(() => server.close());
  const url = new URL('/api/draft', server.url);
  const get = () => fetch(url).then((response) => response.json());
  const draft = await get();
  let state = { section: draft.section, ...EMPTY };
  for (const id of ['heading', 'paragraph']) state = instantiateTemplate(id, state).state;
  const action = state.section.blocks.find(({ type }) => type === 'action');
  Object.assign(action, { label: 'Plan a visit', href: '#visit' });
  const save = await fetch(url, { method: 'PUT', body: JSON.stringify({ ...draft, section: state.section }) });
  equal(save.status, 200);
  const { rev } = await save.json();

  await startTestChrome(t, port);
  const tab = await openTab(port, { timeoutMs: 10000 });
  t.after(() => tab.close());
  const { send, evaluate, key } = tab;
  await send('Page.enable');
  const ready = (expression) => until(() => evaluate(expression), Boolean, t.signal);
  const scroll = (selector, block) => evaluate(`${q(selector)}.scrollIntoView({ block: '${block}' })`);
  const press = async (selector) => {
    await scroll(selector, 'center');
    await pointerClick(tab, selector);
  };
  const open = async (width, scheme) => {
    const height = width === 390 ? 1300 : 1050;
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await ready(`document.readyState === 'complete' && ${q('bp-agility')}?.readOnly === false
      && !${q('#check')}.hasAttribute('disabled')
      && !${q('[data-slot=agility-surface-parity]')}?.hasAttribute('aria-busy')`);
  };
  const shoot = async (name) => {
    if (!CAPTURES) return;
    await mkdir(CAPTURES, { recursive: true });
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, name + '.png'), Buffer.from(data, 'base64'));
  };
  const check = async () => {
    await press('#check [data-slot=button]');
    await ready(`!${q(NOTE)}.hidden && !/^(Not checked yet|Checking)/.test(${q('#proof-state')}.textContent)`);
    return evaluate(`${q(NOTE)}.textContent`);
  };

  await open(390, 'light');
  ok((await check()).includes('Heading “Write a heading” still says its starter words.'));
  await press(HEADING);
  const field = '[data-slot=agility-block-inspector] input[name=heading]';
  await ready(`${q(field)}?.checkVisibility()`);
  await evaluate(`Object.assign(${q(field)}, { value: ${JSON.stringify(WORDS)} })
    .dispatchEvent(new Event('input', { bubbles: true }))`);
  await press('ui-button[aria-label=Apply] [data-slot=button]');
  const edited = await until(get, (current) => current.rev !== rev &&
    current.section.blocks.some((block) => block.id === 'heading-block-1' && block.heading === WORDS), t.signal);
  const heading = edited.section.blocks.find((block) => block.id === 'heading-block-1');
  equal(heading.text, undefined);
  equal(await evaluate(`${q(HEADING + ' h2')}.textContent`), WORDS);
  const live = await fetch(new URL('/live', server.url)).then((response) => response.text());
  ok(/data-block="heading-block-1" dir="auto" style="[^"]*font-size: var\(--agility-type-h2\)/.test(live));
  ok(live.includes(`15cqi, var(--agility-type-h2));">${WORDS}</h2>`));

  for (const [width, scheme] of LOOKS) {
    const look = `${width}-${scheme}`;
    await open(width, scheme);
    const note = await check();
    ok(note.includes('Paragraph “Write a paragraph” still says its starter words.'), `${look}: ${note}`);
    ok(!/Heading|Write a heading/.test(note), `${look}: ${note}`);
    await scroll(NOTE, 'center');
    await shoot(`check-heading-${look}`);

    await press(SURFACE('email'));
    if (width === 390) await press(`${PANEL} [aria-label="Email width"] ui-segmented-control-item[value=mobile]`);
    if (scheme === 'dark') {
      await press(`${PANEL} [aria-label="Dark-mode checks"] ui-segmented-control-item[value=on]`);
      await ready(`${q(PANEL + ' iframe')}.title.endsWith(', dark')`);
    }
    await ready(`${q(STATUS)}?.textContent === 'Email preview ready.'
      && ${mailBodyIn()}.querySelector('[data-block-id="${action.id}"] p')?.textContent === 'Plan a visit'`);
    const index = await evaluate(`[...document.querySelectorAll(${JSON.stringify(DIFFERENCES)})]
      .findIndex((row) => row.querySelector('span').textContent.includes('#visit'))`);
    ok(index >= 0, `${look}: the missing anchor is listed`);
    const show = `${DIFFERENCES}:nth-child(${index + 1}) [data-slot=button]`;
    const mail = await evaluate(`(() => {
      const body = ${mailBodyIn()};
      return [body.querySelector('[data-block-id=heading-block-1] h2').textContent,
        body.querySelector('[href="#visit"]')?.outerHTML ?? null,
        ${q(show)}.closest('li').querySelector('span').textContent];
    })()`);
    deepEqual(mail, [WORDS, null,
      'Plan a visit — Links to #visit, which has no target in this email. Sent as plain text.']);
    equal(await evaluate('document.documentElement.scrollWidth'), width);
    await scroll(PANEL, 'start');
    await ready(`${q(PANEL + ' iframe')}?.checkVisibility()`);
    await shoot(`email-anchor-${look}`);

    await evaluate(`${q('#mail-preview-heading')}.focus()`);
    for (let step = 0; step < 12 && !(await evaluate(`document.activeElement === ${q(show)}`)); step++) {
      await key('Tab');
    }
    ok(await evaluate(`document.activeElement === ${q(show)} && ${q(show)}.matches(':focus-visible')`),
      `${look}: Tab reaches the anchor difference`);
    if (width === 390 && scheme === 'light') await shoot('email-anchor-keyboard-focus');
    const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...enter, text: '\r' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
    await ready(`${q('[data-slot=agility-block][aria-selected=true]')}?.dataset.blockId === '${action.id}'`);
    equal(await evaluate("document.activeElement.getAttribute('aria-label')"), 'Link URL');
    equal(await evaluate(`${q(PANEL)}.hidden`), true);

    await press(SURFACE('tui'));
    await ready(`${q('#tui-preview pre')}?.textContent.includes(${JSON.stringify(WORDS)})`);
  }
});
