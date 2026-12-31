import { deepEqual, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { mountPreviewRegion } from './preview-region.js';
import { surfaceParity } from './surface-parity-checks.js';
import { project } from './tui-preview-panel.js';
import { MAIL_PREVIEW, TUI_PREVIEW } from './surface-switch.js';
import { mailBody } from '../../test-support/mail-frame.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const [TITLE, BODY] = ['Before you go', 'Add a key detail.'];
const [QUOTE, BY] = ['Good tools stay out of the way.', 'A designer'];

/** The starting page, mail-ready, with a Callout card added from the block menu and a quote after it. */
function page() {
  const section = createM1Page();
  Object.assign(section.blocks[2], { src: '/favicon.svg' });
  Object.assign(section.blocks[3], { href: '/guide' });
  const { state, blockIds: [callout] } = instantiateTemplate('callout-card',
    { section, doc: {}, schema: { type: 'document', fields: [] } });
  // The card's Optional title starts empty; the author gives it one.
  Object.assign(state.section.blocks.find(({ id }) => id === callout), { title: TITLE });
  state.section.blocks.push({ id: 'quote', type: 'quote', text: QUOTE, attribution: BY });
  return { section: state.section, callout };
}

/** The words a reader sees on Web (per block), Email and Terminal, for one saved section. */
function surfaces(/** @type {any} */ section) {
  const { document } = new JSDOM('<!doctype html><main></main><div class="details"></div>').window;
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
  const text = (/** @type {Element | null} */ node) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  return {
    web: Object.fromEntries([...canvas.children].map((node) => [node.getAttribute('data-block-id'),
      [...(node.firstElementChild?.children ?? [])].map(text)])),
    email: text(mailBody(mail.region)),
    terminal: text(tui.region.querySelector('pre')),
    tuiStatus: text(tui.region.querySelector('[data-slot=agility-tui-audit]')),
  };
}

/** The parity differences that name any of `ids` (the page's figure is always a Terminal text stand-in). */
function named(/** @type {any} */ section, /** @type {string[]} */ ids) {
  const { email, tui } = surfaceParity(section);
  return [...email.differences, ...tui.differences].filter(({ blockId }) => ids.includes(blockId ?? ''));
}

test('a callout shows its title and body, a quote its text and attribution, on Web, Email and Terminal', () => {
  const { section, callout } = page();
  const shown = surfaces(section);
  deepEqual(shown.web[callout], [TITLE, BODY], 'Web: the title above the body');
  deepEqual(shown.web.quote, [QUOTE, `— ${BY}`], 'Web: the text above the attribution');
  for (const surface of /** @type {const} */ (['email', 'terminal'])) {
    const words = shown[surface];
    for (const part of [TITLE, BODY, QUOTE, BY]) ok(words.includes(part), `${surface} shows "${part}": ${words}`);
    ok(words.indexOf(TITLE) < words.indexOf(BODY), `${surface}: the title reads first`);
    ok(words.indexOf(QUOTE) < words.indexOf(BY), `${surface}: the attribution reads last`);
  }
  ok(shown.tuiStatus.includes('Terminal layout looks good.'), shown.tuiStatus);
  const starter = { blockId: callout, fix: 'body', message: 'Still uses starter words.',
    fieldIndex: undefined, groups: undefined, stops: undefined };
  deepEqual(named(section, [callout, 'quote']), [starter, starter]);
});

test('a bound callout keeps its title and shows its placeholder as the body on Web; readers miss it', () => {
  const { section, callout } = page();
  const block = section.blocks.find(({ id }) => id === callout);
  block.binding = { field: 'note' };
  const shown = surfaces(section), words = '[note: no value yet]';
  deepEqual(shown.web[callout], [TITLE, words]);
  for (const surface of /** @type {const} */ (['email', 'terminal'])) {
    ok(!shown[surface].includes(TITLE) && !shown[surface].includes(words), `${surface}: ${shown[surface]}`);
    ok(!shown[surface].includes(BODY) && shown[surface].includes(QUOTE), `${surface} keeps the rest`);
  }
  const missed = { blockId: callout, fix: 'binding', message: 'No value yet. Readers won’t see it.' };
  deepEqual(named(section, [callout]), [missed, missed]);
});

test('Terminal parity expects each part, so a pane that drops the body or attribution is reported', () => {
  const { section, callout } = page();
  const { blocks } = project(/** @type {any} */ (section), { cols: 80, readOnly: true }, undefined);
  const detail = Object.fromEntries(blocks.map(({ id, detail: words }) => [id, words]));
  deepEqual([detail[callout], detail.quote, detail.p1], [[BODY], [`— ${BY}`], []]);
});

test('rich callout and quote content renders as words on all three surfaces', () => {
  const { section, callout } = page();
  for (const [id, words] of [[callout, BODY], ['quote', QUOTE]]) {
    const block = section.blocks.find((item) => item.id === id);
    delete block.text;
    block.content = [{ type: 'text', text: words, marks: [{ type: 'strong' }] }];
  }
  const shown = surfaces(section);
  deepEqual(shown.web[callout], [TITLE, BODY]);
  deepEqual(shown.web.quote, [QUOTE, `— ${BY}`]);
  for (const words of [shown.email, shown.terminal]) {
    ok(words.includes(BODY), words);
    ok(words.includes(QUOTE), words);
  }
  ok(shown.tuiStatus.includes('Terminal layout looks good.'), shown.tuiStatus);
});
