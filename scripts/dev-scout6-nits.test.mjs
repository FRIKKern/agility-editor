// Reader-side polish on a rich synthetic page, in the editor at 390 and 1280, light and dark. Email: a list sits as
// tight as on Web; a metric and a callout are soft-filled cards with no hard frame, their words readable on the fill;
// a non-lead Action is Web's chip while the Hero's action stays the stronger button; Client support names the SVG
// image Gmail and Outlook do not draw. Terminal: a caption reads once, one stacking note names every group that
// stacks, and Show buttons name their blocks as their rows do. The Proof says nothing about "parity".
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { contrast, lookTab, query, until } from '../test-support/look-tab.mjs';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { richLetterSection } from '../test-support/rich-letter-page.mjs';
import { findChrome } from './lib/chrome.mjs';
import { prove } from './dev.mjs';
import { withoutStop } from '../src/model/short-label.js';

const CAPTURES = process.env.AGILITY_SCOUT6_CAPTURES;
const STAGE = '#mail-preview [data-slot=agility-mail-stage]';
const LOOKS = /** @type {const} */ ([[390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']]);
const SVG = 'Our logo, redrawn — Gmail and Outlook desktop: Does not support SVG images.';
const STACKED = 'Web places these side by side; here they stack in one column: '
  + '“Read the full issue” and “Add to calendar”; “The east beds on Monday.” and “This month on the plots”; '
  + '“42, plots tended”, “3.1 t, compost made” and “18, new members”; “See the plots” and “Past letters”.';

/** The rich page's blocks with wide areas as authored, and compact areas stacked in reading order. */
function blocks() {
  const { blocks: list, layout } = richLetterSection();
  return list.map((block, i) => ({ ...block, ...(block.id === 'top' && { href: '#s1' }),
    wide: layout.frames.wide.places[block.id].area, compact: [1 + 2 * i, 1, 3 + 2 * i, 9] }));
}

/** What the email draws, measured in a same-origin copy of its frame. */
const emailRead = `(async () => {
  const doc = await ${mailCopyIn()};
  if (!doc) return null;
  const view = doc.defaultView, css = (node) => view.getComputedStyle(node);
  const cell = (id) => doc.querySelector('td[data-block-id="' + id + '"]');
  // Each item's own line: a list item holds its nested list, so its top and one line's height place it.
  const lis = [...cell('items').querySelectorAll('li')], line = lis.at(-1).getBoundingClientRect().height;
  const items = lis.map((li) => { const { top } = li.getBoundingClientRect(); return { top, bottom: top + line }; });
  const card = (id) => { const style = css(cell(id));
    return { face: style.backgroundColor, words: style.color, frame: style.borderTopWidth,
      rule: style.borderLeftWidth, title: css(cell(id).querySelector('strong')).color }; };
  const link = (id) => { const a = cell(id)?.querySelector('a'); if (!a) return null; const style = css(a);
    return { padding: style.padding, weight: style.fontWeight, height: a.getBoundingClientRect().height,
      frame: css(a.parentElement).borderTopWidth, face: style.backgroundColor, words: style.color }; };
  const read = { scheme: doc.querySelector('meta[name=color-scheme]').content,
    page: css(doc.body).backgroundColor, gaps: items.slice(1).map((r, i) => Math.round(r.top - items[i].bottom)),
    m1: card('m1'), note: card('note'), lead: link('read'), chip: link('also'), anchor: link('specs') };
  doc.defaultView.frameElement.remove();
  return read;
})()`;

const rows = (region) => `[...document.querySelectorAll('#${region} [data-slot=agility-surface-differences] li')]
  .map((li) => [li.querySelector(':scope > span')?.textContent,
    li.querySelector('ui-button [data-slot=button]')?.textContent ?? null])`;

test('Email cards, lists, chips and SVG notes, Terminal captions and stacking, and the Proof read as on Web',
  { timeout: 600000, skip: !findChrome() }, async (t) => {
    const look = await lookTab(t, blocks(), CAPTURES, { prove });
    const { evaluate, view, open, capture, choose, pick, click } = look;
    for (const [width, theme] of LOOKS) {
      const tag = `${width}-${theme}`;
      await view(width, theme);
      await open('/', `${query('bp-agility')}?.readOnly === false`, theme);
      await choose('email');
      for (const mode of ['desktop', 'mobile']) {
        await pick('Preview width', mode);
        for (const dark of ['off', 'on']) {
          await pick('Dark-mode checks', dark);
          const at = `${tag} ${mode} dark-mode checks ${dark}`;
          const scheme = dark === 'on' ? 'dark' : 'light';
          const mail = await until(() => evaluate(emailRead), (read) => read?.scheme === scheme);
          ok(mail.gaps.length === 4 && mail.gaps.every((gap) => gap >= 0 && gap <= 6), `${at}: tight ${mail.gaps}`);
          for (const [name, card] of [['metric', mail.m1], ['callout', mail.note]]) {
            ok(card.face !== 'rgba(0, 0, 0, 0)' && card.face !== mail.page, `${at}: a filled ${name} ${card.face}`);
            ok(contrast(card.face, card.words) >= 4.5 && contrast(card.face, card.title) >= 4.5,
              `${at}: the ${name}'s words on its fill (${contrast(card.face, card.words).toFixed(2)}:1)`);
            equal(card.frame, '0px', `${at}: the ${name} has no hard frame`);
          }
          deepEqual([mail.m1.rule, mail.note.rule], ['0px', '4px'], `${at}: only the callout keeps its rule`);
          for (const chip of [mail.chip, mail.anchor]) {
            deepEqual([chip.padding, chip.weight, chip.frame], ['4px 8px', '400', '1px'], `${at}: a chip`);
            ok(contrast(chip.face, chip.words) >= 4.5, `${at}: the chip's words on its fill`);
          }
          ok(mail.lead.height > mail.chip.height && Number(mail.lead.weight) > 400, `${at}: the Hero's stays stronger`);
          await capture(`email-${tag}-${mode}-dark-${dark}`, STAGE);
        }
      }
      await pick('Preview width', 'desktop');
      await pick('Dark-mode checks', 'off');
      const findings = await until(() => evaluate(`[...document.querySelectorAll(
        '#mail-preview [data-slot=agility-mail-findings] li')].map((li) => li.textContent)`),
      (list) => list?.some((line) => line.startsWith(SVG)));
      ok(findings.some((line) => line.startsWith(SVG)), `${tag}: ${findings}`);
      const mailRows = await evaluate(rows('mail-preview'));
      ok(mailRows.some(([text, button]) => text.startsWith('The east beds on Monday — ')
        && button === 'Show The east beds on Monday.'), `${tag}: ${JSON.stringify(mailRows)}`);
      await capture(`email-checks-${tag}`, '#mail-preview');

      await choose('tui');
      const frame = await until(() => evaluate(`${query('#tui-preview pre')}?.textContent ?? ''`),
        (text) => text.includes('[image: no description]'));
      equal(frame.split('The east beds on Monday.').length, 2, `${tag}: the caption reads once`);
      const tuiRows = await until(() => evaluate(rows('tui-preview')),
        (list) => list?.some(([text]) => text === STACKED));
      deepEqual(tuiRows.filter(([text]) => /side by side|single-column/.test(text)), [[STACKED, null]], tag);
      const named = (/** @type {string} */ button) => withoutStop(button.slice(5).replace(/…$/, ''));
      ok(tuiRows.every(([text, button]) => !button || text.startsWith(named(button))),
        `${tag}: each button names its row's block: ${JSON.stringify(tuiRows)}`);
      await capture(`terminal-${tag}`, '#tui-preview');
      await choose('web');

      await until(() => evaluate(`!${query('#check')}.hasAttribute('disabled')`), Boolean);
      await evaluate(`${query('#check [data-slot=button]')}.scrollIntoView({ block: 'center' })`);
      await click('#check [data-slot=button]');
      // The proof measures the live page at five widths, so it takes longer than a preview.
      const state = `(() => { const text = ${query('#proof-state')}.textContent;
        return !['Not checked yet', 'Checking'].includes(text) && text; })()`;
      for (const end = Date.now() + 180000; !(await evaluate(state));) {
        ok(Date.now() < end, `${tag}: the proof finishes: ${await evaluate(`${query('#proof-status')}.innerText`)}`);
        await setTimeout(250);
      }
      const proof = await evaluate(`${query('#proof-status')}.innerText`);
      ok(!/parity|max drift/i.test(proof), `${tag}: the Proof speaks plainly: ${proof}`);
      await capture(`proof-${tag}`, '#proof-status');
    }
  });
