import assert from 'node:assert/strict';
import test from 'node:test';
import { validateMailHtml } from '../ops/mail-markup.js';
import { cutPreview, planInbox, PREVIEW_LIMIT } from './mail-inbox.js';
import { planMailPreview } from './mail-preview.js';

const section = (blocks, data = {}) => ({ id: 'news', type: 'section', ...data, blocks });
const title = { id: 'title', type: 'heading', heading: 'The Allotment Letter — March', level: 1, tone: 'lead' };
const lead = { id: 'lead', type: 'paragraph', tone: 'lead',
  text: 'Seed swaps, a new compost bay and the first frost-free week of the year.' };
const more = { id: 'more', type: 'action', label: 'Read the full issue', href: 'https://example.org/march' };
const top = { id: 'top', type: 'action', label: 'Back to the top', href: '#news' };
const inbox = (web, context) => planMailPreview(web, context).checkpoint;

test('a newsletter: the main heading is the subject and the lead below it the preview text, not the title', () => {
  const { subject, preheader } = inbox(section([title, lead, more]));
  assert.deepEqual(subject, { text: title.heading, source: 'heading', blockId: 'title' });
  assert.deepEqual(preheader, { text: lead.text, source: 'body', blockId: 'lead', hiddenPadding: false });
});

test('the first level-1 heading is the main heading; without one, the first heading', () => {
  const kicker = { id: 'kicker', type: 'heading', heading: 'Issue 12', level: 2 };
  assert.equal(inbox(section([kicker, title, lead])).subject.text, title.heading);
  assert.equal(inbox(section([kicker, lead])).subject.text, 'Issue 12');
  assert.deepEqual(inbox(section([lead])).subject, { text: '', source: 'none' });
});

test('an author-set subject or preheader wins, read as plain words', () => {
  const web = section([title, lead], { subject: ' March  letter ', preheader: 'Swap day is Saturday' });
  const { subject, preheader } = inbox(web);
  assert.deepEqual(subject, { text: 'March letter', source: 'explicit' });
  assert.equal(preheader.text, 'Swap day is Saturday');
  assert.equal(preheader.source, 'explicit');
  assert.throws(() => inbox(section([title], { subject: 3 })), /mail subject must be a string/);
});

test('a page with no prose after its title has no preview text', () => {
  const figure = { id: 'figure', type: 'figure', src: 'https://example.org/bed.jpg', alt: 'Beds', caption: 'Beds' };
  assert.deepEqual(inbox(section([title, figure, more])).preheader, { text: '', source: 'none', hiddenPadding: false });
});

test('a lead still in its starter words is never the preview text; the next prose is', () => {
  const starter = { ...lead, text: 'Explain what readers will find here.' };
  const paragraph = { id: 'para', type: 'paragraph', text: 'Write a paragraph.' };
  assert.deepEqual(inbox(section([title, starter, paragraph])).preheader,
    { text: '', source: 'none', hiddenPadding: false });
  const next = { id: 'next', type: 'paragraph', text: 'Beds open on Monday.' };
  assert.equal(inbox(section([title, starter, next])).preheader.text, 'Beds open on Monday.');
});

test('a long lead is cut at a sentence, else at a word, under the preheader cap', () => {
  const sentence = 'Seed swaps are on Saturday at the shed. ';
  assert.equal(cutPreview(sentence.repeat(5).trim()), sentence.repeat(3).trim());
  const words = 'compost '.repeat(30).trim();
  const cut = cutPreview(words);
  assert.ok(cut.endsWith('compost…') && cut.length <= PREVIEW_LIMIT, cut);
  assert.equal(cutPreview('x'.repeat(200)), `${'x'.repeat(PREVIEW_LIMIT - 1)}…`);
  assert.equal(cutPreview(lead.text), lead.text);
  const long = { ...lead, text: sentence.repeat(5) };
  assert.equal(inbox(section([title, long])).preheader.text, sentence.repeat(3).trim());
});

test('the envelope opens the HTML with the escaped hidden preheader and leads the text part with it', () => {
  const web = section([title, { ...lead, text: 'Beans <& peas> "today"' }, more, top]);
  const envelope = planInbox(inbox(web));
  assert.equal(envelope.headers.Subject, title.heading);
  assert.equal(envelope.headers.From, undefined);
  assert.match(envelope.preheader.html,
    /^<div style="display: none;[^"]*" dir="auto">Beans &lt;&amp; peas&gt; &quot;today&quot;/);
  assert.equal(envelope.multipart.plainText.body, ['Beans <& peas> "today"', title.heading,
    'Beans <& peas> "today"', 'Read the full issue (https://example.org/march)', 'Back to the top'].join('\n\n'));
  // A heading with braces is words, not a template.
  assert.equal(planInbox(inbox(section([{ ...title, heading: 'Use {{ braces }}' }]))).headers.Subject,
    'Use {{ braces }}');
});

test('an authored template resolves from the document, and a subject too long for a phone warns', () => {
  /** @type {import('../model/binding.js').DocSchema} */
  const schema = { type: 'page', fields: [{ name: 'issue', title: 'Issue', type: 'string' }] };
  const context = { schema, doc: { issue: 'March' } };
  const long = 'The Allotment Letter for March: seed swaps, compost and the first frost-free week';
  const web = section([title], { subject: long, preheader: 'Issue {{ doc.fields.issue }}' });
  const envelope = planInbox(inbox(web, context), context);
  assert.equal(envelope.preheader.text, 'Issue March');
  assert.deepEqual(envelope.warnings.map(({ code }) => code), ['mail-subject-mobile', 'mail-copy-truncated']);
});

test('the mail checks admit the hidden preheader before the table and nothing else there', () => {
  const html = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"'
    + ' style="width: 100%; max-width: 600px;"><tbody><tr><td data-block-id="a"><p>Hi</p></td></tr></tbody></table>';
  const { preheader } = planInbox(inbox(section([title, lead])));
  assert.equal(validateMailHtml(preheader.html + html).ok, true);
  for (const bad of [preheader.html.replace('display: none', 'display: block'),
    preheader.html.replace('Seed', '<b>Seed</b>'), '<div>Hi</div>', preheader.html + preheader.html]) {
    assert.equal(validateMailHtml(bad + html).ok, false, bad.slice(0, 60));
  }
});
