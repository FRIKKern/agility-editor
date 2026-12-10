import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { displayState } from '../model/bound-display.js';
import { createMailPreviewPanel } from './mail-preview-panel.js';
import { mountPreviewRegion } from './preview-region.js';
import { surfaceParity } from './surface-parity-checks.js';
import { mountSurfaceParity } from './surface-parity.js';
import { MAIL_PREVIEW, TUI_PREVIEW } from './surface-switch.js';
import { mailBody } from '../../test-support/mail-frame.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

// A bound heading, paragraph and action, with stored words the previews no longer draw, and an unbound image the
// terminal draws as a text stand-in.
const ACTION = 'back-up';
const BOUND = {
  id: 'story', type: 'section', blocks: [
    { id: 'title', type: 'heading', heading: 'Trail guide', level: 1, binding: { field: 'title' } },
    { id: 'intro', type: 'paragraph', text: 'Plain words about the trail.', binding: { field: 'intro' } },
    { id: ACTION, type: 'action', label: 'Back up', href: '/guide', binding: { field: 'cta' } },
    { id: 'img', type: 'figure', src: '/favicon.svg', alt: 'A square' },
  ],
};

/** The previews and the parity line as the standalone editor mounts them, after one save of `section`. */
async function saved(/** @type {unknown} */ section) {
  const { document } = new JSDOM(`<!doctype html><nav><ui-segmented-control>${['web', 'email', 'tui'].map((value) =>
    `<ui-segmented-control-item value="${value}">${value}</ui-segmented-control-item>`).join('')}
    </ui-segmented-control></nav><div class="details"></div>`).window;
  const dock = /** @type {Element} */ (document.querySelector('.details'));
  const previews = { email: mountPreviewRegion(dock, MAIL_PREVIEW, 'mail-preview'),
    tui: mountPreviewRegion(dock, TUI_PREVIEW, 'tui-preview') };
  /** @type {string[]} */ const shown = [];
  const parity = mountSurfaceParity(/** @type {HTMLElement} */ (document.querySelector('nav')), previews,
    (id) => shown.push(id));
  for (const preview of Object.values(previews)) {
    preview.sync(section);
    preview.setOpen(true);
  }
  parity.sync(section);
  await parity.settled();
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
  const buttons = (/** @type {string} */ id) => [...document.querySelectorAll(`#${id} li ui-button`)];
  return { $, shown, buttons, line: $('[data-slot=agility-surface-parity]').textContent };
}

test('parity reads the same display state the previews draw, from one shared helper', () => {
  const drawn = displayState(BOUND);
  deepEqual(drawn.section.blocks.slice(0, 3).map((block) => block.heading ?? block.label ?? block.text),
    ['[title: no value yet]', '[intro: no value yet]', '[cta: no value yet]']);
  deepEqual(drawn.context.schema.fields.map(({ name }) => name), ['title', 'intro', 'cta']);
  // What parity says of the saved page is what it says of the page the previews draw.
  deepEqual(surfaceParity(BOUND), surfaceParity(drawn.section));
});

test('a bound heading, paragraph and action: Email lists no binding refusal, Terminal only what the panel draws',
  async () => {
    const { $, shown, buttons, line } = await saved(BOUND);
    equal(line, 'Email · no differences found; Terminal · 1 difference at 80 columns');
    const body = mailBody($('#mail-preview'));
    const mail = body.textContent ?? '';
    equal(body.querySelector('td[data-block-id=back-up] a'), null);
    ok(!/schema|binding/i.test($('#mail-preview').textContent ?? ''), 'no binding refusal on Email');
    ok(['title', 'intro', 'cta'].every((field) => mail.includes(`[${field}: no value yet]`)), `Email draws: ${mail}`);
    const terminal = $('#tui-preview pre').textContent ?? '';
    ok(['title', 'intro', 'cta'].every((field) => terminal.includes(`[${field}: no value yet]`)), terminal);
    ok(!terminal.includes('/guide') && !terminal.includes('→ '), 'Terminal keeps the bound action as a placeholder');
    ok(!/Trail guide|Plain words|Back up/.test(`${mail} ${terminal}`), 'neither draws the stored words');
    // The Terminal names only the stand-in it draws, and its button targets that block.
    deepEqual([...$('#tui-preview ul').children].map((li) => li.firstElementChild?.textContent),
      ['A square — Shown as a text stand-in.']);
    /** @type {HTMLElement} */ (buttons('tui-preview')[0].querySelector('[data-slot=button]')).click();
    deepEqual(shown, ['img']);
  });

test('a difference on a bound block still shows that block on the canvas', async () => {
  const page = structuredClone(BOUND);
  // The binding fallback is a link with no matching anchor; the finding names the bound action.
  Object.assign(page.blocks[2], { binding: { field: 'cta', fallback: '#nowhere' } });
  const { $, shown, buttons, line } = await saved(page);
  equal(line, 'Email · 1 difference; Terminal · 1 difference at 80 columns');
  equal($('#mail-preview [data-slot=agility-surface-differences] li > span').textContent,
    'Back up — This link has no anchor target');
  deepEqual(buttons('mail-preview').map((button) => button.getAttribute('aria-label')),
    ['Show Back up on the Web canvas']);
  /** @type {HTMLElement} */ (buttons('mail-preview')[0].querySelector('[data-slot=button]')).click();
  deepEqual(shown, [ACTION]);
});

test('the Email panel names a bound heading from its document values', () => {
  const { document } = new JSDOM('').window;
  const panel = createMailPreviewPanel(document, { onSelectBlock: () => {} });
  document.body.append(panel.element);
  const section = { ...BOUND, blocks: [{ ...BOUND.blocks[0], features: ['rounded-borders'] }] };
  const { schema } = displayState(section).context;
  const cases = /** @type {const} */ ([
    [{}, '[title: no value yet]'], [{ title: 'Updated trail guide' }, 'Updated trail guide'],
  ]);
  for (const [doc, name] of cases) {
    panel.sync({ section, context: { schema, doc } });
    const button = panel.element.querySelector('[data-slot=agility-mail-findings] [data-slot=button]');
    const row = button?.closest('li')?.textContent;
    ok(row?.startsWith(`${name} — Outlook desktop: Partially supports rounded corners.`));
    equal(button?.getAttribute('title'), `Select ${name} on the canvas`);
  }
});
