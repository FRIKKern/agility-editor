// Inline code as Barkpark stores it, `{ type: 'code', value }`: its words are on the page, in Terminal and in an email,
// and no box shows them as empty, so writing in one never puts them out. No other type's `value` is words.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createListInspector } from '../src/chrome/list-inspector.js';
import { fieldSource, wordsLocked } from '../src/core/block-content.js';
import { blockWords, cardWords, headingWords, paragraphWords } from '../src/model/block-words.js';
import { listOf } from '../src/model/list-items.js';
import { richText } from '../src/model/rich-text.js';
import { runValue } from '../src/model/run-value.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { mailList } from '../src/ops/mail-list.js';
import { blockTitle } from '../src/ops/tui-title.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const run = (value) => ({ type: 'text', value });
const code = (value) => ({ type: 'code', value });
const textPart = (block) => renderMailPlainText({ sections: [{ id: 's', type: 'section', blocks: [block] }] });
const tagless = (html) => (html ?? '').replace(/<[^>]*>/g, '').replace(/^[•\s]+/, '');

/** Each reader of a piece's words, given a list of pieces. */
const READERS = {
  'a paragraph': (list) => paragraphWords({ type: 'paragraph', content: list }),
  'rich text': (list) => paragraphWords({ type: 'rich-text', content: list }),
  'a heading': (list) => headingWords({ type: 'heading', content: list }),
  'a quote': (list) => blockWords({ type: 'quote', content: list })?.text,
  'a callout': (list) => blockWords({ type: 'callout', text: list })?.text,
  'a card': (list) => cardWords({ type: 'cards', items: [{ text: list }] }).join(),
  'a field, a table and a name': (list) => richText(list),
  'a list': (list) => listOf({ type: 'list', items: [{ content: list }] })?.items[0].text,
  'Terminal': (list) => blockTitle({ type: 'quote', content: list }, false),
  'a list in an email': (list) => tagless(mailList({ items: [{ content: list }] })),
  'a callout in an email\'s text part': (list) => textPart({ type: 'callout', content: list }),
  'a list in an email\'s text part': (list) => textPart({ type: 'list', items: [{ content: list }] })
    .replace(/^[•-] /, ''),
};

test('every reader says the words of inline code where they stand', () => {
  for (const [place, words] of Object.entries(READERS)) {
    equal(words([run('Run '), code('npm test'), run(' now')]), 'Run npm test now', place);
    equal(words([code('npm test')]), 'npm test', place);
    equal(words([{ type: 'strong', children: [code('npm test')] }]), 'npm test', place);
  }
});

test("another type's value, and a value that is no string, are no words to any reader", () => {
  for (const [place, words] of Object.entries(READERS)) {
    const types = ['strong', 'bold', 'em', 'italic', 'underline', 'strike', 'strikethrough', 's', 'link', 'highlight',
      'sub', 'sup', 'tag', 'field', 'Code', 'code ', 'constructor', ['code']];
    for (const type of types) {
      equal(words([run('Shown'), { type, value: 'https://example.com' }]), 'Shown', `${place}: ${type}`);
    }
    for (const value of [1, true, null, ['x'], { text: 'x' }]) {
      equal(words([run('Shown'), code(value)]), 'Shown', `${place}: ${JSON.stringify(value)}`);
    }
  }
});

test('words kept elsewhere in the piece still come first for every reader', () => {
  for (const [place, words] of Object.entries(READERS)) {
    for (const held of [{ text: 'Own' }, { content: [run('Own')] }, { children: [run('Own')] }]) {
      equal(words([{ ...code('value'), ...held }]), 'Own', `${place}: ${JSON.stringify(held)}`);
    }
  }
});

test('only text and code keep words in value', () => {
  equal(runValue('text', 'a'), 'a');
  equal(runValue('code', ''), '');
  for (const type of ['link', 'highlight', '__proto__', 'toString', null]) equal(runValue(type, 'a'), undefined);
});

test('a callout or a quote that is only inline code is view-only and shows it, never an empty box to write in', () => {
  for (const [type, field] of [['callout', 'body'], ['quote', 'quote']]) {
    for (const key of ['content', 'text']) {
      const block = { id: 'c', type, [key]: [code('npm test')] };
      equal(fieldSource(block, field), 'npm test', key);
      equal(wordsLocked(block, field), true, key);
    }
    equal(wordsLocked({ id: 'c', type, content: [] }, field), false, 'one without words can still be written in');
  }
});

test('an item that is only inline code stays when another item is changed', () => {
  const { window } = new JSDOM('<body></body>'), { document } = window;
  const items = [{ content: [code('npm install')] }, 'Second'];
  const list = createListInspector(document, { refresh() {} });
  document.body.append(list.node);
  list.sync({ id: 'l', type: 'list', items }, false, []);
  const boxes = /** @type {HTMLInputElement[]} */ ([...list.node.querySelectorAll('[name=list-item]')]);
  equal(boxes[0].value, 'npm install');
  boxes[1].value = 'Second, changed';
  const { set } = list.read();
  deepEqual(set.items[0], items[0]);
  equal(set.items.length, 2);
  ok(!list.node.querySelector('[data-slot=agility-list-note]')?.textContent.includes('empty'));
});
