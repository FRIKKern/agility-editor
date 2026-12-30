import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createInboxRow } from './mail-inbox-row.js';
import { MAIL_PREVIEW_MARKUP } from './mail-preview-markup.js';
import { createMailPreviewPanel } from './mail-preview-panel.js';
import { inspectSection } from './mail-preview-view.js';
import { surfaceParity } from './surface-parity-checks.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const title = (heading) => ({ id: 'title', type: 'heading', heading, level: 1 });
const lead = { id: 'lead', type: 'paragraph', text: 'Seed swaps, a new compost bay and the first frost-free week.' };
const action = { id: 'more', type: 'action', label: 'Read the full issue', href: 'https://example.org/march' };

/** The inbox row as the Email panel draws it for a section. @param {unknown[]} blocks @param {object} [data] */
function rowFor(blocks, data = {}) {
  const { window } = new JSDOM(`<body>${MAIL_PREVIEW_MARKUP}</body>`);
  const part = (name) => window.document.querySelector(`[data-slot=agility-mail-${name}]`);
  const inbox = createInboxRow(part('snippet'), part('inbox-note'));
  inbox.show(inspectSection({ id: 'news', type: 'section', ...data, blocks }, undefined, blocks));
  return { part, read: () => ['subject', 'preheader', 'inbox-note'].map((name) => part(name).textContent) };
}

test('a newsletter row: the heading as the subject over the lead, never the title twice', () => {
  const { part, read } = rowFor([title('The Allotment Letter — March'), lead, action]);
  assert.deepEqual(read(), ['The Allotment Letter — March', lead.text,
    'The subject is the page’s main heading. The preview text comes from the paragraph block.']);
  assert.equal(part('snippet').getAttribute('role'), 'group');
  assert.equal(part('snippet').getAttribute('aria-label'), 'Inbox preview');
  assert.equal(part('subject').title, 'The Allotment Letter — March');
  assert.equal(part('preheader').style.fontStyle, '');
  // The preheader uses the editor's full foreground contrast, including when the subject is bold.
  assert.match(part('preheader').getAttribute('style'), /color: var\(--ui-foreground\)/);
  assert.match(part('subject').getAttribute('style'), /font-weight: 600;.*text-overflow: ellipsis/);
});

test('a page with no paragraph, or only starter words, says it has no preview text and how to give it one', () => {
  for (const blocks of [[title('Open garden photos'), action],
    [title('Spring day'), { ...lead, text: 'Explain what readers will find here.' }]]) {
    const { part, read } = rowFor(blocks);
    assert.deepEqual(read().slice(1), ['(no preview text)',
      'The subject is the page’s main heading. Write a paragraph below the title to give it preview text.']);
    assert.equal(part('preheader').style.fontStyle, 'italic');
  }
  assert.deepEqual(rowFor([lead]).read(), ['(no subject)', lead.text,
    'Give the page a heading to give the email a subject. The preview text comes from the paragraph block.']);
});

test('a subject longer than a phone shows, or than the header allows, says so', () => {
  const long = 'The Allotment Letter for March: seed swaps, the new compost bay and the first frost-free week';
  const phone = 'The Allotment Letter for March: seed swaps and a compost bay';
  assert.match(rowFor([title(phone), lead]).read()[2],
    new RegExp(`Phones show about 45 characters of a subject; this one has ${phone.length}\\.$`));
  const set = rowFor([title('March'), lead], { subject: long.repeat(2), preheader: 'Swap day' }).read();
  assert.equal(set[0], long.repeat(2).slice(0, 78));
  assert.equal(set[2], 'The subject is set for this email. The preview text is set for this email. '
    + 'The subject is cut at 78 characters.');
});

test('the row hides with no email to show', () => {
  const { window } = new JSDOM(`<body>${MAIL_PREVIEW_MARKUP}</body>`);
  const part = (name) => window.document.querySelector(`[data-slot=agility-mail-${name}]`);
  createInboxRow(part('snippet'), part('inbox-note')).show(undefined);
  assert.deepEqual([part('snippet').hidden, part('inbox-note').hidden], [true, true]);
});

const cut = 'The preview text is cut at 140 characters.';
const padding = 'Inbox preview text ends with hidden spacer characters.';
const prefix = 'Early access. '.repeat(9) + 'Entry allowed ';
const over = { id: 'news', type: 'section', blocks: [title('Concert'), lead], preheader: prefix + 'only with ID.' };

test('Email says where it cuts an authored preview, beside any padding warning', (t) => {
  const { window } = new JSDOM();
  const panel = createMailPreviewPanel(window.document);
  t.after(() => window.close());
  window.document.body.append(panel.element);
  const part = name => panel.element.querySelector(`[data-slot=agility-mail-${name}]`).textContent;
  panel.sync({ section: over });
  assert.equal(part('preheader'), prefix);
  assert.equal(part('findings'), cut);
  panel.sync({ section: { ...over, preheader: over.preheader + '\u200b' } });
  assert.deepEqual([...panel.element.querySelectorAll('[data-slot=agility-mail-findings] li')]
    .map(item => item.textContent), [padding, cut]);
});

test('the cut in the text part counts as one Email difference without blocking it', () => {
  const { envelope } = inspectSection(over, undefined, over.blocks);
  assert.equal(envelope.multipart.plainText.body.split('\n')[0], prefix);
  assert.deepEqual(surfaceParity(over).email, { state: 'differs', differences: [{ message: cut }] });
});

test('short and exact previews, padding, subject cuts and long body copy keep their own rules', () => {
  const check = (section, expected, messages = []) => {
    const { envelope, findings } = inspectSection(section, undefined, section.blocks);
    assert.equal(envelope.preheader.text, expected);
    assert.deepEqual(findings, messages.map(message => ({ message })));
  };
  for (const n of [139, 140]) {
    const preheader = '🌱'.repeat(n);
    check({ ...over, preheader }, preheader);
  }
  check({ ...over, preheader: 'Bring ID\u200b' }, 'Bring ID', [padding]);
  check({ ...over, subject: 'A'.repeat(79), preheader: 'Today' }, 'Today');
  check({ ...over, preheader: '', blocks: [{ ...lead, text: 'Open today. '.repeat(16) }] },
    'Open today. '.repeat(11).trim());
  assert.deepEqual(rowFor([action]).read().slice(0, 2), ['(no subject)', '(no preview text)']);
});

test('the inbox names the block that supplied the preview, even before a paragraph', () => {
  for (const block of [{ type: 'list', items: ['Bring ID'] }, { type: 'hero', slots: { body: 'Bring ID' } },
    { type: 'cards', items: [{ text: 'Bring ID' }] }, { type: 'quote', text: 'Bring ID' },
    { type: 'callout', text: 'Bring ID' }, { type: 'paragraph', text: 'Bring ID' }]) {
    assert.deepEqual(rowFor([title('Concert'), { id: 'first', ...block }, lead]).read(), ['Concert', 'Bring ID',
      `The subject is the page’s main heading. The preview text comes from the ${block.type} block.`]);
  }
});
