import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { createM1Page } from '../model/m1-page.js';
import { mountPreviewRegion } from './preview-region.js';
import { surfaceParity } from './surface-parity-checks.js';
import { MAIL_PREVIEW, TUI_PREVIEW } from './surface-switch.js';
import { mailBody } from '../../test-support/mail-frame.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const ID = 'fig2', ALT = 'A triangle centered on a plain background.';

/** The starting page, mail-ready, its figure renamed `fig2` with no label and no caption, then `fields` on it. */
function page(/** @type {Record<string, unknown>} */ fields = {}) {
  const section = createM1Page();
  const figure = section.blocks[2];
  Object.assign(section.blocks[3], { href: '/guide' });
  for (const frame of Object.values(section.layout?.frames ?? {})) {
    if (frame.places?.[figure.id]) {
      frame.places[ID] = frame.places[figure.id];
      delete frame.places[figure.id];
    }
  }
  Object.assign(figure, { id: ID, src: '/favicon.svg', label: undefined, caption: undefined }, fields);
  for (const key of Object.keys(figure)) if (figure[key] === undefined) delete figure[key]; // Email reads JSON
  return section;
}

/** What Web, Email and Terminal show for the figure: Web's group and figure, the Email and Terminal words. */
function surfaces(/** @type {any} */ section) {
  const { window } = new JSDOM('<!doctype html><main></main><div class="details"></div>');
  const { document } = window;
  const canvas = document.createElement('div');
  document.querySelector('main')?.append(canvas);
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null });
  const dock = /** @type {Element} */ (document.querySelector('.details'));
  const mail = mountPreviewRegion(dock, MAIL_PREVIEW, 'mail-preview');
  const tui = mountPreviewRegion(dock, TUI_PREVIEW, 'tui-preview');
  for (const preview of [mail, tui]) {
    preview.sync(section);
    preview.setOpen(true);
  }
  const pre = /** @type {HTMLElement} */ (tui.region.querySelector('pre'));
  const index = section.blocks.findIndex((/** @type {any} */ { id }) => id === ID);
  for (let step = 0; step < index; step++) pre.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown' }));
  const frame = pre.textContent ?? '';
  // Panes draw no block id; the frame lists them in block order.
  const pane = frame.split(/[└┗]/u)[index] ?? '';
  const group = /** @type {Element} */ (canvas.querySelector(`[data-block-id="${ID}"]`));
  return {
    group,
    email: mailBody(mail.region).textContent ?? '',
    frame,
    pane,
    // Every row starts at one indent; the title is the first that is not a field badge or the image's stand-in.
    title: pane.split('\n').find((row) => /^[│┃] {3}(?!\[image: |\[field)/u.test(row))?.slice(4, -1).trimEnd() ?? '',
    focus: tui.region.querySelector('[data-slot=agility-tui-focus]')?.textContent ?? '',
    audit: tui.region.querySelector('[data-slot=agility-tui-audit]')?.textContent ?? '',
  };
}

test('a figure with no caption shows no id on Web, Email or Terminal', () => {
  const section = page();
  const { group, email, pane, title, focus, audit } = surfaces(section);
  equal(group.querySelector('figcaption'), null, 'Web draws no caption');
  equal(group.getAttribute('aria-label'), `Image: ${ALT}`, 'Web names the group by its type, then its alt');
  ok(!group.textContent?.includes(ID), 'no Web words read the id');
  ok(email.includes('Start with a shape.') && !email.includes(ID), `Email draws the page, no id: ${email}`);
  equal(title, '', 'Terminal leaves the title row empty');
  ok(!pane.includes(ID), `Terminal: no row names the id\n${pane}`);
  ok(pane.includes(`[image: ${ALT}]`), 'Terminal still shows the picture by its alt');
  equal(focus, `Focused: ${ALT} (3 of 4)`);
  ok(audit.includes('Terminal layout looks good.'), audit);
  const { email: mail, tui } = surfaceParity(section);
  deepEqual([...mail.differences, ...tui.differences].filter(({ blockId }) => blockId === ID)
    .map(({ message }) => message).filter((message) => /caption|title/i.test(message)), []);
});

test('the Web group names a figure by its type, then label, alt or caption, never the id', () => {
  const name = (/** @type {Record<string, unknown>} */ fields) =>
    surfaces(page(fields)).group.getAttribute('aria-label');
  equal(name({ label: 'Shapes' }), 'Image: Shapes');
  equal(name({}), `Image: ${ALT}`);
  equal(name({ alt: undefined }), 'Image');
  equal(name({ alt: ' ', type: 'image' }), 'Image');
  equal(name({ alt: undefined, caption: 'A study' }), 'Image: A study');
});

test('a label still captions a figure with no caption, on Web and as the Terminal title', () => {
  const { group, title } = surfaces(page({ label: 'Shapes' }));
  equal(group.querySelector('figcaption')?.textContent, 'Shapes');
  equal(title, 'Shapes');
});

test('a bound figure with no caption keeps its placeholder frame on Web; readers miss it and see no id', () => {
  const words = '[hero: no value yet]';
  const { group, email, frame: terminal } = surfaces(page({ binding: { field: 'hero' } }));
  const frame = group.querySelector('figure > [role=img]');
  deepEqual([frame?.getAttribute('aria-label'), frame?.textContent], [words, words]);
  equal(group.querySelector('figcaption'), null);
  equal(group.getAttribute('aria-label'), `Image: ${words}`);
  for (const reader of [email, terminal]) {
    ok(!/no value yet|hero|\[image: A triangle/.test(reader) && !reader.includes(ID), reader);
    ok(reader.includes('Return to the top'), reader);
  }
});
