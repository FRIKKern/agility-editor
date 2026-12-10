import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { LINK_HINT } from '../src/chrome/block-inspector-markup.js';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { findChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_MAIL_RELATIVE_CAPTURES;
const PANEL = '#mail-preview';
const STAGE = PANEL + ' [data-slot=agility-mail-stage]';
const DIFFERENCES = PANEL + ' [data-slot=agility-surface-differences]';
const DESTINATION = 'https://example.test/checklist';
const MESSAGE = 'Action “Read the guide” links to /guide, which only works on the website. Sent as plain text.';

const blocks = [
  { id: 'lead-title', type: 'heading', tone: 'lead', level: 1, heading: 'Field notes for quiet gardens' },
  { id: 'lead-intro', type: 'paragraph', tone: 'lead', text: 'A small guide to planting for shade and slow growth.' },
  { id: 'lead-action', type: 'action', tone: 'lead', label: 'Read the guide', href: '/guide' },
  { id: 'checklist', type: 'action', label: 'Get the planting list', href: DESTINATION },
  { id: 'jump', type: 'action', label: 'Jump to notes', href: '#notes' },
  { id: 'garden-notes', type: 'heading', level: 2, heading: 'Shade first', anchor: 'notes' },
].map((block, row) => ({ ...block, wide: [row + 1, 2, row + 2, 14], compact: [row + 1, 1, row + 2, 9] }));

const emailRead = `(async () => {
  const doc = await ${mailCopyIn()};
  const cell = (id) => doc?.querySelector('[data-block-id="' + id + '"]');
  const lead = cell('lead-action')?.firstElementChild;
  const button = cell('checklist')?.querySelector('table[role=presentation] a[href]');
  if (!lead || !button) return null;
  const style = (node) => doc.defaultView.getComputedStyle(node);
  const anchor = cell('jump')?.querySelector('a');
  const read = { scheme: doc.querySelector('meta[name=color-scheme]').content, width: doc.defaultView.innerWidth,
    lead: [lead.localName, lead.textContent, !!cell('lead-action').querySelector('a')],
    emphasis: parseFloat(style(lead).fontSize) > parseFloat(style(button).fontSize) &&
      Number(style(lead).fontWeight) >= Number(style(button).fontWeight),
    button: [button.getAttribute('href'), button.textContent, style(button.parentElement).borderTopWidth],
    anchor: [anchor?.getAttribute('href'), anchor?.textContent, doc.getElementById('notes')?.textContent] };
  doc.defaultView.frameElement.remove();
  return read;
})()`;

test('Email keeps a relative hero action readable and lists where it changed',
  { timeout: 180000, skip: !findChrome() }, async (t) => {
    const look = await lookTab(t, blocks, CAPTURES);
    const { evaluate, open, view, capture, choose, pick, key } = look;
    for (const viewport of [390, 1280]) {
      for (const theme of ['light', 'dark']) {
        await view(viewport, theme);
        await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
        await choose('email');
        for (const mode of ['desktop', 'mobile']) {
          await pick('Preview width', mode);
          for (const dark of ['off', 'on']) {
            await pick('Dark-mode checks', dark);
            const at = `${viewport}-${theme}-${mode}-checks-${dark}`;
            const scheme = dark === 'on' ? 'dark' : 'light';
            const width = mode === 'mobile' ? 375 : 600;
            const mail = await until(() => evaluate(emailRead), (value) =>
              value?.scheme === scheme && value.width === width);
            deepEqual(mail.lead, ['p', 'Read the guide', false], at);
            ok(mail.emphasis, `${at}: the lead words keep their emphasis`);
            // A non-lead Action is Web's chip, with its 1px outline (mail-cells.js).
            deepEqual(mail.button, [DESTINATION, 'Get the planting list', '1px'], at);
            deepEqual(mail.anchor, ['about:srcdoc#notes', 'Jump to notes', 'Shade first'], at);
            equal(await evaluate('document.documentElement.scrollWidth'), viewport, at);
            await capture(`email-${at}`, STAGE);
          }
        }

        const row = DIFFERENCES + ' li';
        const show = row + ' [data-slot=button]';
        const message = await until(() => evaluate(`${query(row)}?.querySelector('span')?.textContent`), Boolean);
        equal(message, 'Read the guide — ' + MESSAGE);
        equal(await evaluate(`${query(show)}.textContent`), 'Show Read the guide');
        await evaluate(`${query(PANEL + '-heading')}.focus()`);
        const focused = `document.activeElement === ${query(show)}`;
        for (let step = 0; step < 12 && !(await evaluate(focused)); step++) await key('Tab');
        ok(await evaluate(`${focused} && ${query(show)}.matches(':focus-visible')`));
        await capture(`differences-${viewport}-${theme}`, DIFFERENCES);
        await key('Enter');
        await until(() => evaluate("document.activeElement.closest('[data-block-id]')?.dataset.blockId"),
          (id) => id === 'lead-action');
        equal(await evaluate(`${query(PANEL)}.hidden`), true);
        equal(await evaluate(`${query('[data-block-id=lead-action] a')}?.getAttribute('href')`), '/guide');
        const hint = '[data-slot=agility-block-inspector] [data-block-type=action] ui-textarea + ui-field-description';
        equal(await evaluate(`${query(hint)}?.textContent.replace(/\\s+/g, ' ').trim()`), LINK_HINT);
        if (viewport === 1280 && theme === 'light') await capture('action-inspector-hint', hint);
      }
    }
  });
