import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createInboxRow } from './mail-inbox-row.js';
import { MAIL_PREVIEW_MARKUP } from './mail-preview-markup.js';
import { inspectSection } from './mail-preview-view.js';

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
    'The subject is the page’s main heading. The preview text is the first paragraph below it.']);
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
    'Give the page a heading to give the email a subject. The preview text is the first paragraph below it.']);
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
