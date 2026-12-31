import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { CARD } from '../canvas/prose.js';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { CALLOUT_STYLE } from '../ops/mail-cells.js';
import { RULE } from '../ops/tui-callout.js';
import { mountPreviewRegion } from './preview-region.js';
import { surfaceParity } from './surface-parity-checks.js';
import { MAIL_PREVIEW, TUI_PREVIEW } from './surface-switch.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const [TITLE, BODY, NONE] = ['Before you go', 'Add a key detail.', '[note: no value yet]'];

/** The starting page, mail-ready, with a Callout card added from the block menu. */
function page() {
  const section = createM1Page();
  Object.assign(section.blocks[2], { src: '/favicon.svg' });
  Object.assign(section.blocks[3], { href: '/guide' });
  const { state, blockIds: [callout] } = instantiateTemplate('callout-card',
    { section, doc: {}, schema: { type: 'document', fields: [] } });
  // The card's Optional title starts empty; the author gives it one.
  Object.assign(state.section.blocks.find(({ id }) => id === callout), { title: TITLE });
  return { section: state.section, callout };
}

/** A card's lines as tag paths and words, e.g. 'p>strong: Before you go'; an email cell's field markers draw nothing.
 * @param {Element | null | undefined} node */
const lines = (node) => [...node?.children ?? []].filter((line) => line.localName !== 'span')
  .map((line) => [line, ...line.querySelectorAll('*')].map((part) => part.localName).join('>')
    + `: ${line.textContent}`);

/** Each surface's callout as structure: Web's card, Email's cell, Terminal's pane rows; and Email's checks. */
function look(/** @type {any} */ section, /** @type {string} */ id) {
  const { window } = new JSDOM('<!doctype html><main></main><div class="details"></div>');
  const { document, CustomEvent, DOMParser } = window;
  const canvas = document.createElement('div');
  document.querySelector('main').append(canvas);
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null });
  const dock = /** @type {Element} */ (document.querySelector('.details'));
  const mail = mountPreviewRegion(dock, MAIL_PREVIEW, 'mail-preview');
  const tui = mountPreviewRegion(dock, TUI_PREVIEW, 'tui-preview');
  for (const preview of [mail, tui]) {
    preview.sync(section);
    preview.setOpen(true);
  }
  const card = canvas.querySelector(`[data-block-id="${id}"] > div`);
  // The email is the frame's srcdoc, read inert. Only a cell the renderer styles is set apart: the callout's. An empty
  // one is the space round blocks that stand side by side on Web, as this page's two rows do.
  const email = new DOMParser().parseFromString(mail.region.querySelector('iframe')?.srcdoc ?? '', 'text/html');
  const cells = [...email.querySelectorAll('td[style]')].filter((cell) => cell.textContent?.trim());
  // Panes draw no block id; the frame lists them in block order.
  const index = section.blocks.findIndex((/** @type {any} */ block) => block.id === id);
  const rows = ((tui.region.querySelector('pre')?.textContent ?? '').split(/[└┗]/u)[index] ?? '').split('\n')
    .map((line) => line.slice(2, -2).trimEnd().replace(/^ {2}/u, ''));
  const findings = () => [...mail.region.querySelectorAll('[data-slot=agility-mail-findings] li')]
    .map((item) => item.textContent);
  const dark = mail.region.querySelector('[aria-label="Dark-mode checks"]');
  dark?.dispatchEvent(new CustomEvent('valuechange', { detail: { value: 'on' } }));
  return {
    web: { style: card?.getAttribute('style'), lines: lines(card) },
    email: cells.map((cell) => ({ style: cell.getAttribute('style'), lines: lines(cell) })),
    terminal: rows.filter((row) => row.startsWith(RULE[0])),
    darkChecks: findings(),
  };
}

test('one callout looks set apart on every surface: a tinted card, a bordered cell, a ruled pane', () => {
  const { section, callout } = page();
  const shown = look(section, callout);
  const card = [`p>strong: ${TITLE}`, `p: ${BODY}`];
  deepEqual(shown.web, { style: CARD, lines: card }, 'Web');
  deepEqual(shown.email, [{ style: CALLOUT_STYLE, lines: card }], 'Email: only the callout has a cell');
  deepEqual(shown.terminal, [RULE + TITLE, RULE.trimEnd(), RULE + BODY], 'Terminal');
  const { email, tui } = surfaceParity(section);
  const starter = { blockId: callout, fix: 'body', message: 'Still uses starter words.',
    fieldIndex: undefined, groups: undefined, stops: undefined };
  const findings = [...email.differences, ...tui.differences].filter(({ blockId }) => blockId === callout);
  deepEqual(findings, [starter, starter]);
});

test('a bound callout keeps its placeholder in the same look on Web; readers miss it until it has a value', () => {
  const { section, callout } = page();
  Object.assign(section.blocks.find(({ id }) => id === callout), { binding: { field: 'note' } });
  const shown = look(section, callout);
  equal(shown.web.style, `${CARD} overflow-wrap: anywhere;`);
  deepEqual(shown.web.lines, [`p>strong: ${TITLE}`, `p: ${NONE}`]);
  deepEqual([shown.email, shown.terminal], [[], []], 'Email and Terminal draw no callout');
  const { email, tui } = surfaceParity(section);
  for (const { differences } of [email, tui]) {
    deepEqual(differences.filter(({ blockId }) => blockId === callout),
      [{ blockId: callout, fix: 'binding', message: 'No value yet. Readers won’t see it.' }]);
  }
});

test('Email dark-mode checks find nothing more with the callout cell than without the callout', () => {
  const { section, callout } = page();
  const without = { ...section, blocks: section.blocks.filter(({ id }) => id !== callout) };
  const { darkChecks } = look(section, callout);
  ok(darkChecks.some((item) => /dark/i.test(item)), `the dark-mode checks ran: ${darkChecks}`);
  deepEqual(darkChecks, look(without, callout).darkChecks);
});
