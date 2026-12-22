// What a stored paragraph holds beside its words stays out of the email, wherever the paragraph stands: the HTML and
// the text part say the same words, and none from a run the email doesn't know, a name, a label or a setting.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { planMailPreview } from '../src/core/mail-preview.js';
import { readerState } from '../src/model/bound-display.js';
import { renderMailArticle } from '../src/ops/mail-render.js';

const run = (value, ...marks) => ({ type: 'text', value, marks });
const bound = (type, more = {}) => (paragraph) => [{ type, ...more, binding: { field: 'intro', mode: 'rich' } },
  { blocks: [paragraph] }];
/** Every place a stored paragraph can stand. @type {Record<string, (paragraph: any) => [any, any?]>} */
const PLACES = {
  'the page': (p) => [p], 'a bound paragraph': bound('paragraph'), 'a bound rich text': bound('rich-text'),
  'a callout': (p) => [{ type: 'callout', content: [p] }], 'a bound callout': bound('callout'),
  'a bound part': bound('field-bound'), 'a list': (p) => [{ type: 'list', items: [{ content: [p] }] }],
  'a typed list item': (p) => [{ type: 'list', items: [{ type: 'list-item', content: [p] }] }],
  'a bound list': bound('list'), 'a quote': (p) => [{ type: 'quote', content: [p] }], 'a bound quote': bound('quote'),
  'cards': (p) => [{ type: 'cards', items: [{ title: '', body: { blocks: [p] } }] }],
  'a hero': (p) => [{ type: 'hero', body: { blocks: [p] } }],
};

/** @param {string} html */
const wordsOf = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
/** Words alone: no spaces, list markers or addresses after a link. @param {string} text */
const bare = (text) => text.replace(/ \(https:[^)]*\)/g, '').replace(/^[•-] /gm, '').replace(/\s/g, '');

/** The words of both parts of the email with the paragraph in one place. @param {string} place @param {any} content
 * @param {object} [more] */
function parts(place, content, more = {}) {
  const [block, intro] = PLACES[place]({ type: 'paragraph', content, ...more });
  const fields = [{ name: 'intro', title: 'Intro', type: 'portableDoc' }];
  // As JSON, the way a page is stored.
  const { section, values } = JSON.parse(JSON.stringify({ values: { intro }, section: { id: 's', type: 'section',
    blocks: [{ id: 'top', type: 'paragraph', text: 'Above' }, { ...block, id: 'p' }] } }));
  const shown = readerState(section, fields, values);
  const made = inspectSection(shown.section, shown.context, shown.section.blocks, shown.gaps);
  assert.ok(made.html, `${place}: ${JSON.stringify(made.findings)}`);
  // The app's preview draws no row for a list bound to rich words, so that one is built as the export builds it.
  if (place === 'a bound list') {
    const { mail, envelope } = planMailPreview(section, { doc: values, schema: { type: 'page', fields } }).checkpoint;
    made.html = renderMailArticle(mail.chunks.flatMap(({ nodes }) => nodes), { expectedSpec: mail.ledger }).html;
    made.envelope = envelope;
  }
  const row = made.html.match(/data-block-id="p"[^>]*>(.*?)<\/td>/s)?.[1] ?? '';
  const text = /** @type {any} */ (made.envelope).multipart.plainText.body.replace(/^Above\s+Above\s*/, '');
  return { html: bare(wordsOf(row)), text: bare(text), all: made.html + text, raw: text };
}

const secret = 'SECRET', link = 'https://example.com/a', kids = [run(secret)];
const UNKNOWN = ['mention', 'comment', 'image', 'figure', 'video', 'media', 'embed', 'form', 'list', 'list-item',
  'cards', 'card', 'hero', 'quote', 'callout', 'heading', 'section', 'action', 'button', 'field-bound', 'table',
  'footnote', 'wikilink', 'tag', 'chip', 'valueref', 'doc', 'toString', '__proto__', '', 'x-unknown', undefined,
  null, 7];
/** @type {Record<string, any>} */ const HOLDERS = {
  value: secret, text: secret, content: kids, children: kids, blocks: [{ type: 'paragraph', content: kids }],
  inline: kids, runs: kids, label: secret, name: secret, title: secret, heading: secret, alt: secret, caption: secret,
  body: secret, description: secret, summary: secret, attribution: secret, placeholder: secret, id: secret,
  slots: { title: secret, body: secret }, items: [secret, { text: secret }], attrs: { label: secret, href: link },
  child: { alt: secret, caption: secret }, media: { alt: secret }, action: { label: secret, href: link }, href: link,
  intro: secret, fields: [{ prompt: secret }], questions: [{ prompt: secret }], submit: { label: secret },
};

test('the reviewed inputs say the same words in both parts, and nothing internal', () => {
  /** @type {[any[], string][]} */ const cases = [
    [[run('Hello '), { type: 'mention', id: 'u1', label: 'SECRET-user', value: 'SECRET-id' }, { type: 'hardBreak' },
      run('world')], 'Helloworld'],
    [[run('Shown '), { type: 'image', alt: secret, caption: secret }], 'Shown'],
    [[run('Shown '), { type: 'mention', slots: { title: secret } }], 'Shown'],
    [[run('Shown '), { type: 'text', label: secret }], 'Shown'],
    [[run('Shown '), { type: 'code', label: secret }], 'Shown'],
    [[run('Shown '), { type: 'link', href: link, label: secret }], 'Shown'],
    [[run('Shown '), { type: 'action', href: link, label: secret }], 'Shown'],
    [[run('Shown '), { type: 'button', href: link, label: secret }], 'Shown'],
    [[run('Shown '), { type: 'comment', children: kids }], 'Shown'],
    [[run('Shown '), { type: 'mention', children: kids }], 'Shown'],
    [[run('Shown '), { type: 'link', href: link }], 'Shown'],
    [[run('Shown '), { type: 'strong', marks: [{ type: 'link', href: link }], children: [run('too')] }], 'Showntoo'],
    [[run('Shown', { type: 'link', url: link })], 'Shown'],
  ];
  for (const place of Object.keys(PLACES)) for (const [content, words] of cases) {
    const made = parts(place, content), say = `${place}: ${JSON.stringify(content)}`;
    assert.deepEqual([made.html, made.text], [words, words], say);
    assert.doesNotMatch(made.all, /SECRET/, say);
    // An address is said only after words of its own.
    if (content[1]?.type !== 'strong') assert.doesNotMatch(made.all, /example\.com/, say);
  }
  assert.match(parts('a bound callout', cases[0][0]).raw, /^Hello \nworld$/, 'the line break is kept');
});

test('a run of no known type says nothing, whatever holds its words and wherever the paragraph stands', () => {
  for (const place of Object.keys(PLACES)) for (const type of UNKNOWN) {
    const each = Object.entries(HOLDERS).map(([key, held]) => ({ type, [key]: held }));
    const content = [run('Shown '), ...each, { type, ...HOLDERS }, { type: 'strong', children: each }, run('again')];
    const made = parts(place, content), say = `${place}: ${type}`;
    assert.deepEqual([made.html, made.text], ['Shownagain', 'Shownagain'], say);
    assert.doesNotMatch(made.all, /SECRET|example\.com/, say);
  }
});

test('a known run says its own words alone, and so does the paragraph', () => {
  const { value, text, content, children, href, attrs, ...beside } = HOLDERS;
  const types = ['text', 'link', 'bold', 'strong', 'italic', 'em', 'code', 'underline', 'strike', 's', 'strikethrough'];
  for (const place of Object.keys(PLACES)) {
    const known = types.map((type) => ({ ...beside, type, [type === 'text' ? 'value' : 'children']: `${type} ` }));
    const { blocks, id, ...around } = beside;
    const made = parts(place, [...known, run('end', 'underline', { type: 'comment', text: secret })], around);
    assert.deepEqual([made.html, made.text], [`${types.join('')}end`, `${types.join('')}end`], place);
    assert.doesNotMatch(made.all, /SECRET/, place);
  }
});
