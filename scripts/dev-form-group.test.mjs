// "+ Block → Form group" saves one form whose own title and intro are its words, bound to no field. Web, /live,
// Email and Terminal show those words. Set AGILITY_FORM_CAPTURES to capture the surfaces at 375 and 1280 px, light
// and dark, and three Terminal widths.
import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const ID = 'form-group-form-1';
const WEB = `bp-agility [data-block-id=${ID}]`;
const WORDS = ['Form title', 'Add form instructions.'];
const NO_VALUE = /no value yet/;
const LIVE = `[data-block=${ID}]`;
const MAIL = '#mail-preview [data-slot=agility-mail-stage]';
const FINDINGS = '#mail-preview [data-slot=agility-surface-differences] ul';
const TUI = '#tui-preview pre';
const PAGE = 'https://example.test/rsvp';
const NOTE = 'The form is shown as a summary with a link to the page.';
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

test('"+ Block → Form group" adds one form with its own words, and it reads so on Web, /live, Email and Terminal', {
  timeout: 180000, skip: !findChrome(),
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
  const mailFindings = () => until(() => words(FINDINGS), (text) => text?.includes(NOTE));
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

  // The palette path: one press adds the form, its title and intro its own words, and focus goes to it.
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
  const template = 'li[data-template-id=form-group] [data-slot=button]';
  await until(() => evaluate(`!!${query(template)}?.getClientRects().length`), Boolean);
  await press(template);
  const saved = await until(draft, ({ section }) => section.blocks.some((block) => block.id === ID));
  const added = saved.section.blocks.filter(({ id }) => id.startsWith('form-group-'));
  deepEqual(added.map(({ type, title, intro, binding }) => [type, title, intro, binding ?? null]),
    [['form', ...WORDS, null]], 'one form, its words its own, bound to nothing');
  deepEqual(saved.fields, [], 'no document field is added');
  equal(await evaluate('document.activeElement?.dataset.blockId'), ID, 'focus is on the new form');
  const canvas = await until(() => words('bp-agility'), (text) => WORDS.every((part) => text.includes(part)));
  ok(!NO_VALUE.test(canvas), 'Web: no placeholder');
  equal(canvas.split(WORDS[0]).length, 2, 'Web: one title');
  const inspector = await until(() => evaluate(`['title', 'intro'].map((name) =>
    document.querySelector('.inspector [name=form-' + name + ']')?.value)`), (values) => values?.[0] !== undefined);
  deepEqual(inspector, WORDS, 'the inspector edits the words in place');
  ok(!/Stop filling/.test(await words('.inspector')), 'nothing asks to unbind first');
  if (CAPTURES) {
    for (const width of [375, 1280]) {
      await size(width);
      await open('/', `${editable} && !!${query(WEB)}`);
      await evaluate(`document.querySelector('bp-agility').focusBlock(${JSON.stringify(ID)})`);
      for (const theme of ['light', 'dark']) {
        await scheme(theme);
        await capture(`insert-${width}-${theme}`, WEB);
        await capture(`inspector-${width}-${theme}`, '.inspector');
      }
    }
  }

  // The author's form: three questions and a published page to send readers to. The starting page's own mail
  // faults (an image URL and a missing anchor) are fixed so the Email preview renders.
  const form = saved.section.blocks.find(({ id }) => id === ID);
  Object.assign(form, {
    title: 'Garden\u001b party',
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
      equal(web[0], 'Form: Garden party', 'Web: named by its own title');
      for (const part of ['Garden party', 'Tell us if you can come.', 'Your name', '—', 'Yes / No',
        'Fish / Vegetarian', 'Send RSVP']) {
        ok(web[1].includes(part), part);
      }
      deepEqual([web[1].includes(ID), web[2]], [false, false], 'Web: no id, no input');
      equal(web[3], 'dashed', 'Web: field summaries use a dashed outline');
      ok(!NO_VALUE.test(await words('bp-agility')), 'Web: no placeholder');
      await capture(`web-${name}`, WEB);

      await choose('email');
      // The Email preview can still change the layout above its controls while rendering the saved draft.
      await mailFindings();
      if (width === 375) await press('#mail-preview ui-segmented-control[aria-label="Preview width"] [value=mobile]');
      if (theme === 'dark') {
        const dark = '#mail-preview ui-segmented-control[aria-label="Dark-mode checks"]';
        await press(`${dark} [value=on]`);
        await until(() => evaluate(`${query(dark)}.value ?? ${query(dark)}.getAttribute('value')`), (v) => v === 'on');
      }
      const email = await until(() => evaluate(`${mailBodyIn()}.textContent`),
        (text) => text?.includes('Your name: —'));
      for (const part of ['Garden party', 'Will you come to the garden party? Yes / No', 'Meal: Fish / Vegetarian',
        'Open the page to fill in this form.']) ok(email.includes(part), part);
      ok(!NO_VALUE.test(email) && !NO_VALUE.test(await words(FINDINGS)), 'Email: no placeholders');
      equal(email.includes(ID), false, 'Email: no id');
      const findings = await mailFindings();
      deepEqual(findings.split('\n').filter((line) => line.startsWith('Garden party — '))
        .map((line) => line.trimEnd()), [`Garden party — ${NOTE} Show Garden party`],
        'Email: the form has one summary finding');
      equal(findings.includes(ID), false, 'Email: the finding uses the canvas label');
      equal(findings.includes('no mail representation'), false, 'Email no longer refuses the page');
      await capture(`email-${width === 375 ? 'mobile' : 'desktop'}-${name}`, MAIL);

      await choose('tui');
      const frame = await until(() => words(TUI), (text) => text?.includes('Your name: [ — ]'));
      const rows = frame.split('\n');
      ok(frame.includes('Garden party') && !NO_VALUE.test(await words('#tui-preview')), 'Terminal: its title');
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
      ok(!NO_VALUE.test(await words('main')), '/live: no placeholders');
      const live = await words(LIVE);
      for (const part of ['Garden party', 'Tell us if you can come.', 'Your name', 'Meal', 'Fish / Vegetarian',
        'Send RSVP']) ok(live.includes(part), part);
      equal(live.includes(ID), false, '/live: no id');
      equal(await evaluate(`getComputedStyle(${query(`${LIVE} dd`)}).borderTopStyle`), 'dashed');
      await capture(`live-${name}`, LIVE);
    }
  }
});
