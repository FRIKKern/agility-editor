// "+ Block → Form group" in headless Chrome against the dev server: it adds its three blocks and saves their document
// fields with the draft, and the form then reads as its words on every surface, never its id (decision 0008, Stage
// 1): the Web canvas and the live page draw its fields and submit action, Email renders the page with the form as a
// summary and a link to the published page, and Terminal frames it as a field list. Set AGILITY_FORM_CAPTURES to a
// folder to save each surface at 375 and 1280, light and dark, and Terminal at 80, 100 and 120 columns.
import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const ID = 'bound-form-group-form-1';
const WEB = `bp-agility [data-block-id=${ID}]`;
const BOUND = ['title', 'instructions'].map((part) => `[data-block-id=bound-form-group-${part}-1]`);
const PLACEHOLDERS = ['[Form title: no value yet]', '[Form instructions: no value yet]'];
const LIVE = `[data-block=${ID}]`;
const MAIL = '#mail-preview [data-slot=agility-mail-stage]';
const FINDINGS = '#mail-preview [data-slot=agility-surface-differences] ul';
const TUI = '#tui-preview pre';
const PAGE = 'https://example.test/rsvp';
const NOTE = 'Form shown as a summary — open the page to fill it in.';
const CAPTURES = process.env.AGILITY_FORM_CAPTURES;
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

test('"+ Block → Form group" adds its fields, and the form reads as its words on Web, /live, Email and Terminal', {
  timeout: 180000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
  pid = await startChrome(port);
  tab = await openTab(port);
  const { send, evaluate, click } = tab;
  const open = async (/** @type {string} */ path, /** @type {string} */ ready) => {
    const url = new URL(path, server.url).href;
    equal((await send('Page.navigate', { url })).errorText, undefined);
    await until(() => evaluate(`location.href === ${JSON.stringify(url)}
      && document.readyState === 'complete' && (${ready})`), Boolean);
  };
  const scroll = (/** @type {string} */ selector) => evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
  const press = async (/** @type {string} */ selector) => { await scroll(selector); await click(selector); };
  const choose = (/** @type {string} */ surface) => press(`[data-slot=agility-surface-bar] [value=${surface}]`);
  const words = (/** @type {string} */ selector) => evaluate(`${query(selector)}?.innerText ?? ''`);
  const capture = async (/** @type {string} */ name, /** @type {string} */ selector) => {
    if (!CAPTURES) return;
    await scroll(selector);
    // the form is the last pane: show it in the frame's own scroll
    if (selector === TUI) await evaluate(`${query(TUI)}.scrollTop = ${query(TUI)}.scrollHeight`);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
  };
  const size = (/** @type {number} */ width) => send('Emulation.setDeviceMetricsOverride',
    { width, height: 1150, deviceScaleFactor: 1, mobile: false });
  const scheme = async (/** @type {string} */ theme) => {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
    await evaluate(`{ document.documentElement.dataset.colorScheme = '${theme}';
      const editor = document.querySelector('bp-agility');
      if (editor) editor.scheme = '${theme}'; }`);
  };
  const draftUrl = new URL('/api/draft', server.url);
  const draft = () => fetch(draftUrl).then((response) => response.json());

  // The palette path: one press adds the heading, the instructions and the form, and saves both new fields.
  const editable = "document.querySelector('bp-agility')?.readOnly === false";
  await size(1280);
  await open('/', editable);
  const trigger = 'ui-popover[data-slot=agility-block-popover]:defined ui-popover-trigger:defined button';
  // The saved draft comparison and font load can move the palette trigger before Chrome dispatches its click.
  await until(() => evaluate(`(async () => {
    const parity = document.querySelector('[data-slot=agility-surface-parity]');
    const status = parity?.querySelector('[data-surface=tui]')?.dataset.parity;
    if (!status || status === 'unchecked' || parity.hasAttribute('aria-busy')) return false;
    await document.fonts.ready;
    const button = ${query(trigger)};
    if (button?.getAttribute('aria-expanded') !== 'false') return false;
    const { x, y, width, height } = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  })()`), Boolean);
  await press(trigger);
  const template = 'li[data-template-id=bound-form-group] [data-slot=button]';
  await until(() => evaluate(`!!${query(template)}?.getClientRects().length`), Boolean);
  await press(template);
  const saved = await until(draft, ({ section }) => section.blocks.some((block) => block.id === ID));
  deepEqual(saved.section.blocks.slice(-3).map(({ type, binding }) => [type, binding?.field ?? null]), [
    ['heading', 'bound-form-group-title-field-1'], ['paragraph', 'bound-form-group-instructions-field-1'],
    ['form', null],
  ]);
  deepEqual(saved.fields, [
    { name: 'bound-form-group-title-field-1', title: 'Form title', type: 'string' },
    { name: 'bound-form-group-instructions-field-1', title: 'Form instructions', type: 'text' },
  ], 'the fields are saved with their titles, not recovered from bare names');
  const placeholders = () => Promise.all(BOUND.map(words));
  await until(placeholders, (seen) => seen.every((part, i) => part === PLACEHOLDERS[i]));
  await press(BOUND[0]);
  const binding = '#field-binding [data-slot=agility-current-binding]';
  await until(() => words(binding), (text) => text.startsWith(PLACEHOLDERS[0]));
  if (CAPTURES) {
    await size(375);
    await open('/', `${editable} && !!${query(WEB)}`);
    for (const theme of ['light', 'dark']) {
      await scheme(theme);
      await capture(`insert-375-${theme}`, WEB);
    }
  }

  // The author's form: three questions and a published page to send readers to. The starting page's own mail
  // faults (an image URL and a missing anchor) are fixed so the Email preview renders.
  const form = saved.section.blocks.find(({ id }) => id === ID);
  Object.assign(form, {
    intro: 'Tell\u001b us if you can come.',
    submit: { label: 'Send\u001b\u0007\u202eRSVP', href: PAGE },
    questions: [
      { id: 'q1', type: 'text', prompt: 'Your\u001b\u0007\u202ename' },
      { id: 'q2', type: 'yesno', prompt: 'Will you come to the garden party?' },
      { id: 'q3', type: 'single', prompt: 'Meal', options: ['Fish\u001b', '\u0007\u202eVegetarian'] },
    ],
  });
  saved.section.blocks.find(({ id }) => id === 'img').src = '/favicon.svg';
  saved.section.blocks.find(({ id }) => id === 'a1').href = '/guide';
  const put = await fetch(draftUrl, { method: 'PUT', body: JSON.stringify({ section: saved.section,
    fields: saved.fields, rev: saved.rev }) });
  equal(put.status, 200);

  for (const width of [375, 1280]) {
    await size(width);
    for (const theme of ['light', 'dark']) {
      const name = `${width}-${theme}`;
      await open('/', `${editable} && !!${query(WEB)}`);
      await scheme(theme);
      const web = await evaluate(`(() => { const block = ${query(WEB)};
        return [block.ariaLabel, block.innerText, !!block.querySelector('input, textarea, select, form'),
          getComputedStyle(block.querySelector('dd')).borderTopStyle]; })()`);
      equal(web[0], 'Form', 'Web: named by its canvas label');
      for (const part of ['Tell us if you can come.', 'Your name', '—', 'Yes / No', 'Fish / Vegetarian',
        'Send RSVP']) {
        ok(web[1].includes(part), part);
      }
      deepEqual([web[1].includes(ID), web[2]], [false, false], 'Web: no id, no input');
      equal(web[3], 'dashed', 'Web: field summaries use a dashed outline');
      deepEqual(await placeholders(), PLACEHOLDERS);
      await capture(`web-${name}`, WEB);

      await choose('email');
      if (width === 375) await press('#mail-preview ui-segmented-control[aria-label="Preview width"] [value=mobile]');
      if (theme === 'dark') {
        const dark = '#mail-preview ui-segmented-control[aria-label="Dark-mode checks"]';
        await press(`${dark} [value=on]`);
        await until(() => evaluate(`${query(dark)}.value ?? ${query(dark)}.getAttribute('value')`), (v) => v === 'on');
      }
      const email = await until(() => evaluate(`${mailBodyIn()}.textContent`),
        (text) => text?.includes('Your name: —'));
      for (const part of ['Will you come to the garden party? Yes / No', 'Meal: Fish / Vegetarian',
        'Send RSVP on the page →']) ok(email.includes(part), part);
      for (const part of PLACEHOLDERS) ok(email.includes(part), `Email: ${part}`);
      equal(email.includes(ID), false, 'Email: no id');
      const findings = await words(FINDINGS);
      deepEqual(findings.split('\n').filter((line) => line.startsWith('Form — ')).map((line) => line.trimEnd()),
        [`Form — ${NOTE} Show Form`],
        'Email: the form has one summary finding');
      equal(findings.includes(ID), false, 'Email: the finding uses the canvas label');
      equal(findings.includes('no mail representation'), false, 'Email no longer refuses the page');
      await capture(`email-${width === 375 ? 'mobile' : 'desktop'}-${name}`, MAIL);

      await choose('tui');
      const frame = await until(() => words(TUI), (text) => text?.includes('Your name: [ — ]'));
      for (const part of PLACEHOLDERS) ok(frame.includes(part), `Terminal: ${part}`);
      const rows = frame.split('\n');
      for (const title of ['Form title', 'Form instructions']) {
        ok(rows.some((line) => line.includes('[field: ' + title + ']')), 'Terminal: field badge uses its title');
      }
      ok(saved.fields.every(({ name }) => !frame.includes(name)), 'Terminal: no raw field names');
      ok(rows.some((line) => line.includes(`[ Send RSVP ] → ${PAGE}`)), 'Terminal: submit row and destination');
      equal(rows.some((line) => line.includes(ID)), false, 'Terminal: no id');
      await capture(`terminal-80-${name}`, TUI);
      if (name === '1280-light') {
        for (const cols of [100, 120]) {
          await press(`#tui-preview ui-segmented-control-item[value="${cols}"]`);
          await until(() => words(TUI), (text) => text?.split('\n')[0].length === cols);
          await capture(`terminal-${cols}-${name}`, TUI);
        }
      }

      await open('/live', `!!${query(LIVE)}`);
      await scheme(theme);
      const liveBound = BOUND.map((selector) => selector.replace('data-block-id', 'data-block'));
      deepEqual(await Promise.all(liveBound.map(words)), PLACEHOLDERS);
      const live = await words(LIVE);
      for (const part of ['Tell us if you can come.', 'Your name', 'Meal', 'Fish / Vegetarian', 'Send RSVP']) {
        ok(live.includes(part), part);
      }
      equal(live.includes(ID), false, '/live: no id');
      equal(await evaluate(`getComputedStyle(${query(`${LIVE} dd`)}).borderTopStyle`), 'dashed');
      await capture(`live-${name}`, LIVE);
    }
  }
});
