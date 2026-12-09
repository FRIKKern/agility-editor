// No surface a reader sees draws a block id: the Web canvas, the live page, the Terminal preview at every width, the
// export frame, and the rows that name a block (Terminal focus, parity differences, Email findings). The editor's own
// panels that list blocks by id (layers, find, health, proof, comments, diff) are chrome, not a surface, and are not
// read here.
import { deepEqual, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderLiveHtml } from '../../scripts/lib/live-page.mjs';
import { everyBlockPage, shownIds } from '../../test-support/every-block-page.mjs';
import { renderCanvas } from '../canvas/grid.js';
import { buildSurfaceExport } from '../core/surface-export.js';
import { mountPreviewRegion } from './preview-region.js';
import { mountSurfaceParity } from './surface-parity.js';
import { MAIL_PREVIEW, TUI_PREVIEW } from './surface-switch.js';
import { TUI_WIDTHS } from './tui-preview-panel.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { section, fields, doc, ids } = everyBlockPage();

/** @param {string} where @param {string} text */
const noIds = (where, text) => {
  ok(text.trim(), `${where} draws something`);
  deepEqual(shownIds(text, ids), [], `${where} shows no block id:\n${text}`);
};

test('the page has every block an author can add, each with an id no words share', () => {
  const types = new Set(section.blocks.map(({ type }) => type));
  for (const type of ['heading', 'paragraph', 'figure', 'image', 'action', 'callout', 'quote', 'form', 'list',
    'button', 'link', 'cards', 'divider', 'video']) ok(types.has(type), type);
  ok(ids.length > 20);
});

test('the Web canvas names and draws every block by its words or its type, never its id', () => {
  for (const frame of ['wide', 'compact']) {
    const { window } = new JSDOM('<main></main>');
    const canvas = window.document.querySelector('main');
    renderCanvas(canvas, section, frame, { selected: [], lifted: null });
    const names = [...canvas.querySelectorAll('[aria-label], [title]')]
      .map((node) => `${node.getAttribute('aria-label') ?? ''} ${node.getAttribute('title') ?? ''}`);
    noIds(`canvas (${frame})`, [canvas.textContent, ...names].join('\n'));
  }
});

test('the live page draws no block id in its words', () => {
  const { window } = new JSDOM(renderLiveHtml(section));
  const { body } = window.document;
  const names = [...body.querySelectorAll('[aria-label], [alt], [title]')]
    .map((node) => ['aria-label', 'alt', 'title'].map((name) => node.getAttribute(name) ?? '').join(' '));
  noIds('live page', [body.textContent, ...names].join('\n'));
});

test('the Terminal preview draws no block id at 80, 100 and 120 columns, nor in its focus line', () => {
  const { window } = new JSDOM('<aside></aside>');
  const preview = mountPreviewRegion(window.document.querySelector('aside'), TUI_PREVIEW, 'tui-preview');
  preview.sync(section);
  preview.setOpen(true);
  const region = preview.region;
  const pre = /** @type {HTMLElement} */ (region.querySelector('pre'));
  for (const cols of TUI_WIDTHS) {
    region.querySelector('ui-segmented-control')
      ?.dispatchEvent(new window.CustomEvent('valuechange', { detail: { value: String(cols) } }));
    const lines = (pre.textContent ?? '').split('\n');
    ok(lines.every((line) => [...line].length === cols), `the frame is ${cols} columns wide`);
    const focus = [];
    for (let step = 0; step < ids.length; step++) {
      focus.push(region.querySelector('[data-slot=agility-tui-focus]')?.textContent ?? '');
      pre.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown' }));
    }
    noIds(`Terminal at ${cols} columns`, [pre.textContent ?? '', ...focus].join('\n'));
  }
});

test('the Terminal export frame draws no block id', () => {
  const options = { doc, schema: { type: 'page', fields } };
  const blocks = section.blocks.filter(({ id }) => !id.startsWith('xq-') || id.startsWith('xq-bare-'));
  const headingId = 'xq-bare-heading';
  const rejected = buildSurfaceExport({ ...section, blocks }, options);
  deepEqual(rejected.parity.tui?.issues.map(({ code }) => code), ['heading-empty']);
  deepEqual(rejected.tui.frame, null, 'the bare heading needs text to pass export parity');
  noIds('Terminal export findings', rejected.parity.tui?.issues.map(({ message }) => message).join(' ') ?? '');

  const valid = blocks.filter(({ id }) => id !== headingId);
  const { tui, parity } = buildSurfaceExport({ ...section, blocks: valid }, options);
  ok(tui.frame, JSON.stringify([...tui.findings, ...(parity.tui?.issues ?? [])]));
  deepEqual(tui.ir?.nodes.map(({ id }) => id), valid.map(({ id }) => id), 'every exportable bare block has a pane');
  noIds('Terminal export', tui.frame);
});

test('parity differences and Email findings name each block by its words, never its id', async () => {
  const { window } = new JSDOM(`<!doctype html><nav><div data-slot="agility-surface-bar">
    <ui-segmented-control aria-label="Preview surface"></ui-segmented-control></div></nav>
    <section id="mail-preview"></section><section id="tui-preview"></section>`);
  const { document } = window;
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
  const parity = mountSurfaceParity($('[data-slot=agility-surface-bar]'),
    { email: { region: $('#mail-preview') }, tui: { region: $('#tui-preview') } }, () => {});
  parity.sync(section);
  await parity.settled();
  const mail = mountPreviewRegion($('#mail-preview'), MAIL_PREVIEW, 'mail-preview-panel');
  mail.sync(section);
  mail.setOpen(true);
  const rows = [...document.querySelectorAll('li')];
  ok(rows.length > 2, 'the page differs on both surfaces');
  const names = [...document.querySelectorAll('li [aria-label], li [title]')]
    .map((node) => `${node.getAttribute('aria-label') ?? ''} ${node.getAttribute('title') ?? ''}`);
  noIds('difference and finding rows', [...rows.map((row) => row.textContent), ...names].join('\n'));
});
