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

/** The previews and the parity line as the standalone editor mounts them, after one save of `section`.
 * @param {unknown} section @param {import('../model/bound-display.js').FieldTitles} [fields]
 */
async function saved(section, fields) {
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
    preview.sync(section, fields);
    preview.setOpen(true);
  }
  parity.sync(section, fields);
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

const GAPS = ['title', 'intro', 'cta'].map((field) => `${field} has no value yet. Readers won’t see it.`);

test('a bound heading, paragraph and action with no value: Email and Terminal leave them out and name each one',
  async () => {
    const { $, shown, buttons, line } = await saved(BOUND);
    equal(line, 'Email · 3 differences; Terminal · 4 differences at 80 columns');
    const body = mailBody($('#mail-preview'));
    const mail = body.textContent ?? '';
    equal(body.querySelector('td[data-block-id=back-up]'), null);
    ok(!/schema|binding/i.test($('#mail-preview').textContent ?? ''), 'no binding refusal on Email');
    const terminal = $('#tui-preview pre').textContent ?? '';
    ok(!/no value yet|\[field|Trail guide|Plain words|Back up|\/guide/.test(`${mail} ${terminal}`),
      'neither draws a placeholder, a field badge or the stored words');
    ok(terminal.includes('[image: A square]'), terminal);
    const names = ['title', 'intro', 'cta'];
    // The differences above the Email panel name each left-out field and link to its block.
    const mailDifferences = $('#mail-preview [data-slot=agility-surface-differences]');
    deepEqual([...mailDifferences.querySelectorAll('li > span')].map((row) => row.textContent),
      names.map((name, i) => `${name} — ${GAPS[i]}`));
    deepEqual([...$('[data-slot=agility-mail-findings]').querySelectorAll('li > span')].map((row) => row.textContent),
      ['Outlook desktop: The email may stretch across the whole window instead of keeping its width.',
        // The page's image is an SVG, which Gmail and Outlook do not draw.
        'A square — Gmail and Outlook desktop: Does not support SVG images.']);
    deepEqual(buttons('mail-preview').map((button) => button.getAttribute('aria-label')),
      names.map((name) => `Show ${name} on the Web canvas`));
    // The Terminal lists them before the stand-in it draws, and each button targets its block.
    deepEqual([...$('#tui-preview ul').children].map((li) => li.firstElementChild?.textContent),
      [...names.map((name, i) => `${name} — ${GAPS[i]}`), 'A square — Shown as a text stand-in.']);
    /** @type {HTMLElement} */ (buttons('tui-preview')[3].querySelector('[data-slot=button]')).click();
    /** @type {HTMLElement} */ (buttons('tui-preview')[1].querySelector('[data-slot=button]')).click();
    deepEqual(shown, ['img', 'intro']);
  });

test('a difference on a bound block still shows that block on the canvas', async () => {
  const page = structuredClone(BOUND);
  // A blank fallback still leaves the heading out. The link fallback names an anchor that doesn't exist.
  Object.assign(page.blocks[0], { binding: { field: 'title', fallback: '' } });
  Object.assign(page.blocks[2], { binding: { field: 'cta', fallback: '#nowhere' } });
  const { $, shown, buttons, line } = await saved(page);
  equal(line, 'Email · 3 differences; Terminal · 3 differences at 80 columns');
  const list = $('#mail-preview [data-slot=agility-surface-differences]');
  deepEqual([...list.querySelectorAll('li > span')].map((row) => row.textContent),
    [...GAPS.slice(0, 2).map((gap, i) => `${['title', 'intro'][i]} — ${gap}`),
      'Back up — “Back up” links to #nowhere, which has no target in this email. Sent as plain text.']);
  equal(buttons('mail-preview').at(-1)?.getAttribute('aria-label'), 'Show Back up on the Web canvas');
  /** @type {HTMLElement} */ (buttons('mail-preview').at(-1)?.querySelector('[data-slot=button]')).click();
  deepEqual(shown, [ACTION]);
});

test('Email and Terminal give an all-gaps page a reader message and keep its section title', async () => {
  const page = { ...BOUND, title: 'Trail notes', blocks: [
    BOUND.blocks[0], { id: 'picture', type: 'image' }, { id: 'words', type: 'paragraph', text: '  ' },
  ] };
  const { $, buttons } = await saved(page, [{ name: 'title', title: 'Trip\u001b\u202e\nname' }]);
  equal($('#mail-preview [data-slot=agility-surface-differences] li > span').textContent,
    'Trip name — Trip name has no value yet. Readers won’t see it.');
  equal(buttons('mail-preview')[0].getAttribute('aria-label'), 'Show Trip name on the Web canvas');
  for (const id of ['mail-preview', 'tui-preview']) {
    equal($(`#${id} > h3`).textContent, 'Trail notes');
    equal($(`#${id} > [role=status]`).textContent, 'This page has nothing to show yet.');
  }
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
