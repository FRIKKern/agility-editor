// Nothing a page stores can say "I am already cleaned". `storedRuns` was once the email code's own mark on a cleaned
// paragraph: on a stored page it is a key like any other, and the email is the one the page gets without it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { readerState } from '../src/model/bound-display.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { renderMailArticle, renderMailHtml } from '../src/ops/mail-render.js';

const FIELDS = [{ name: 'intro', title: 'Intro', type: 'portableDoc' }];
const ROW = /data-block-id="p"[^>]*>(?:<span[^>]*><\/span>)*(.*?)<\/td>/s;

/** Both parts of the email, or what stopped it. @param {any} block @param {any} [intro] */
function mail(block, intro) {
  const { section, values } = JSON.parse(JSON.stringify({ values: { intro }, section: { id: 's', type: 'section',
    blocks: [{ id: 'top', type: 'paragraph', text: 'Above' }, { ...block, id: 'p' }] } }));
  const shown = readerState(section, FIELDS, values);
  const { html, findings, envelope } = inspectSection(shown.section, shown.context, shown.section.blocks, shown.gaps);
  return { html, findings, text: envelope?.multipart.plainText.body };
}

/** What a call gives, or the name, code and message of what it throws. @param {() => unknown} call */
function outcome(call) {
  try {
    return call();
  } catch (error) {
    return [error.name, error.code, error.message];
  }
}

const word = (text, ...marks) => ({ type: 'text', text, marks });
const click = { type: 'link', href: '/relative', content: [word('click')] };
const bold = [word('Bold', { type: 'strong' }), { type: 'text', text: 'Hello' }, click];
const bound = { binding: { field: 'intro', mode: 'rich' } };

test('the reviewed inputs give what main gives', () => {
  /** @type {[any, any, string, string][]} */ const cases = [
    [{ type: 'paragraph', text: 'Hello', storedRuns: true }, undefined, '<p dir="auto">Hello</p>', 'Hello'],
    [{ type: 'paragraph', ...bound }, { blocks: [{ type: 'text', text: 'Hello', storedRuns: true }] },
      '<p data-rich="true" dir="auto">Hello</p>', 'Hello'],
    [{ type: 'rich-text', storedRuns: true, content: [click] }, undefined, '<p dir="auto">click</p>', 'click'],
    [{ type: 'rich-text', storedRuns: true, content: [{ type: 'text', text: 'Hello' }] }, undefined,
      '<p dir="auto">Hello</p>', 'Hello'],
    [{ type: 'paragraph', storedRuns: true, content: bold }, undefined, '<p dir="auto">BoldHelloclick</p>',
      'BoldHelloclick'],
    [{ type: 'paragraph', storedRuns: true, content: [] }, undefined, '', ''],
  ];
  for (const [block, intro, row, text] of cases) {
    const made = mail(block, intro), say = JSON.stringify(block);
    assert.deepEqual([made.html.match(ROW)?.[1] ?? '', made.findings], [row, []], say);
    assert.equal(made.text, `Above\n\nAbove${text && `\n\n${text}`}`, say);
  }
});

const MARKS = [true, false, 'true', '', 1, 0, null, {}, { type: 'text', value: 'SECRET' }, [], [[word('SECRET')]]];
const TYPES = ['paragraph', 'body', 'text', 'rich-text', 'heading', 'quote', 'callout', 'list', 'cards', 'hero', 'card',
  'action', 'link', 'button', 'image', 'figure', 'form', 'field-bound', 'section', 'columns', 'video', 'x-unknown'];
/** The value with `storedRuns` on every record in it. @param {any} value @param {unknown} mark @returns {any} */
function marked(value, mark) {
  if (Array.isArray(value)) return value.map((item) => marked(item, mark));
  if (value === null || typeof value !== 'object') return value;
  return { ...Object.fromEntries(Object.entries(value).map(([key, held]) => [key, marked(held, mark)])),
    storedRuns: mark };
}
const inner = [{ type: 'paragraph', content: bold }, { type: 'text', text: 'Two' }, { type: 'heading', text: 'Three' }];
const kept = [{ type: 'paragraph', content: [{ type: 'text', value: 'Kept', marks: [{ type: 'bold' }] }, click] }];
const CONTENTS = [{ text: 'Hello' }, { content: bold }, { text: { blocks: inner } }, { content: inner },
  { blocks: [], content: bold },
  { items: [{ text: 'One' }, { title: 'A', body: { blocks: inner } }, { content: inner }] },
  { title: 'T', body: { blocks: inner } }, { content: kept }, { text: { blocks: [...kept, ...inner] } },
  { label: 'Go', href: 'https://example.com/a', src: 'https://example.com/a.png', alt: 'A boat' }];

test('the marker changes nothing, whatever it holds, on every block, run and nested block', () => {
  let sent = 0;
  for (const type of TYPES) for (const content of CONTENTS) {
    const plain = mail({ type, ...content });
    if (plain.html) sent++;
    for (const mark of MARKS) {
      assert.deepEqual(mail(marked({ type, ...content }, mark)), plain, JSON.stringify([type, content, mark]));
    }
  }
  assert.ok(sent > 100, `${sent} emails`);
});

test('the marker changes nothing in a field value, for every bound block', () => {
  let sent = 0;
  for (const type of TYPES) for (const blocks of [inner, kept, [...kept, ...inner], [{ type: 'text', text: 'One' }]]) {
    const plain = mail({ type, ...bound }, { blocks });
    if (plain.html) sent++;
    for (const mark of MARKS) {
      assert.deepEqual(mail({ type, ...bound }, marked({ blocks }, mark)), plain, JSON.stringify([type, blocks, mark]));
    }
  }
  assert.ok(sent > 20, `${sent} emails`);
});

test('called directly, the renderers read the marker as nothing and throw only their usual refusal', () => {
  const value = { blocks: [...inner, { type: 'text', text: 'One' }] };
  for (const type of TYPES) for (const held of [...CONTENTS, { bound: value }]) for (const mark of MARKS) {
    /** @param {(from: any) => any} as */
    const nodes = (as) => {
      const { bound: given, ...content } = /** @type {any} */ (held);
      return [{ id: 'p', type, content: as({ ...content, ...given && { binding: { field: 'intro' } } }),
        ...given && { boundFields: [{ field: { name: 'intro' }, placeholder: false, value: as(given) }] } }];
    };
    // A binding is a record of its own keys, not a block: it is left as it is.
    const mine = nodes((from) => ({ ...marked(from, mark), ...from.binding && { binding: from.binding } }));
    const plain = nodes((from) => from), say = JSON.stringify([type, held, mark]);
    for (const render of [renderMailHtml, renderMailArticle]) {
      const made = outcome(() => render(mine));
      assert.deepEqual(made, outcome(() => render(plain)), say);
      if (Array.isArray(made)) assert.match(made[1] ?? '', /^mail-/, say);
    }
    const doc = (as) => ({ blocks: [{ type, ...as(held) }] });
    assert.deepEqual(outcome(() => renderMailPlainText(doc((from) => marked(from, mark)))),
      outcome(() => renderMailPlainText(doc((from) => from))), say);
  }
});

test('several stored paragraphs in one field share the length limit', () => {
  const long = { type: 'paragraph', content: [{ type: 'text', value: 'x'.repeat(600_000) }] };
  assert.ok(mail({ type: 'paragraph', ...bound }, { blocks: [long] }).html);
  const { html, findings } = mail({ type: 'paragraph', ...bound }, { blocks: [long, long] });
  assert.deepEqual([html, findings.map(({ message }) => message)], ['', ['text longer than 1000000 characters']]);
});
