// What a block shown as plain words must never do: show a reader what was not written for one, show an old value
// where the document has a live one, stop an email, hold a page up, or send control characters to a terminal.
// Pure Node and jsdom on every surface of test-support/old-types.mjs. No browser and no real mail app or terminal.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readerBlock, webBlock } from '../src/model/plain-block.js';
import { emailOf, missing, pageOf, SURFACES } from '../test-support/old-types.mjs';

const SURFACE_LIST = Object.entries(SURFACES);
const inline = (/** @type {string} */ value) => [{ type: 'text', value }];

/** Not words for a reader, each a whole value of a field. */
const HIDDEN = ['https://private.example/a', 'usr_0042', '{"token":"x"}', '[{"token":"x"}]',
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.dozjgNryP4J3jVmNHl0w5N', 'sk-live-9f8a7b6c5d4e3f2a1b0c',
  'a81bc81bdead4e5dabff90865d1e13b1', 'Zx81Qp07Lm44Tr93Vb20Ks66', '/assets/cover', './img/cover.png',
  '../media/a.webp', 'img/2026/cover.png', 'cover.webp', 'task:jdf-bl', 'commit:591fdcd53', 'paper:foo.bar',
  's3://bucket/key', 'file:///srv/a.txt', 'data:text/plain,abc', '0f8fad5b-d9cb-469f-a165-70867728950e'];
/** Words, however odd they look. */
const SHOWN = ['Follow-up', 'and/or', 'TCP/IP', 'km/t', '24/7', 're:invent', 'Note:', '10:30', 'e-mail', 'COVID-19',
  'COVID-19-vaksinasjonsprogrammet', 'menneskerettighetsorganisasjonene', 'iPhone', 'v2.1',
  'node.js', '2026-12-22', '1 478', '−34,8 %', '#1', 'C++', 'www.example.com', 'ada@example.com', 'Oslo–Bergen',
  'See https://example.com/a for more', '[draft]', '{sic}', 'GPT-4o', 'H2O', 'Kap.3:', 'x²'];

/** Each way a type nobody has heard of can hold one text. @type {[string, (text: string) => any][]} */
const WRAPS = [['a field', (text) => ({ text })], ['a list', (text) => ({ items: [text] })],
  ['a run', (text) => ({ content: inline(text) })], ['a run in a list', (text) => ({ items: [inline(text)] })],
  ['a record in a list', (text) => ({ items: [{ label: text }] })],
  ['two runs', (text) => ({ content: [...inline(text.slice(0, 3)), ...inline(text.slice(3))] })],
  ['a link', (text) => ({ content: [{ type: 'link', href: 'https://example.com/', children: inline(text) }] })],
  ['a wrapped record', (text) => ({ slots: { body: { text } } })]];

for (const [where, wrap] of WRAPS) {
  test(`an unknown type hides what is no words in ${where}, and shows odd words`, () => {
    const says = (/** @type {string} */ text) => [webBlock, readerBlock].map((make) =>
      JSON.stringify(make({ id: 'old', type: 'x-odd', title: 'Kept', ...wrap(text) })));
    const bare = (/** @type {string} */ text) => JSON.stringify(text).slice(1, -1);
    const leaked = HIDDEN.filter((text) => says(text).some((out) => out.includes(bare(text))));
    assert.deepEqual(leaked, [], 'shown to a reader');
    const said = (/** @type {string} */ out) => JSON.parse(out).text.blocks[0].content.map((run) => run.text).join('');
    const lost = SHOWN.filter((text) => says(text).some((out) => missing(said(out), [text]).length));
    assert.deepEqual(lost, [], 'words lost');
  });
}

test('an unknown type never shows a note field, on any surface, and a note block still shows its own', () => {
  const secret = 'Internal reviewer note: do not publish';
  const block = { type: 'x-odd', title: 'Kept', author: 'Ada Example', note: secret, notes: [secret, { text: secret }],
    comment: secret, comments: [secret], remark: secret, remarks: [{ text: secret }],
    items: [{ label: 'Row', note: secret, comment: inline(secret) }] };
  for (const [surface, draw] of SURFACE_LIST) {
    const text = draw(pageOf(block));
    assert.deepEqual(missing(text, ['Kept', 'Row', 'Ada Example']), [], surface);
    assert.doesNotMatch(text, /reviewer|publish/, surface);
    assert.match(draw(pageOf({ type: 'note', label: 'Note', text: 'For the reader' })), /For the reader/, surface);
  }
});

test('a pipeline step shows where to look, never an internal reference', () => {
  for (const source of ['paper:foo.bar', 'task:jdf-bl', 's3://bucket/key']) {
    const block = { type: 'pipeline', nodes: [{ kind: 'emit', title: 'Transform', source }] };
    for (const [surface, draw] of SURFACE_LIST) {
      assert.doesNotMatch(draw(pageOf(block)), /foo|jdf|bucket|token/, `${source} on ${surface}`);
    }
  }
  const block = { type: 'stage', title: 'Transform', source: 'queue.ex:42' };
  for (const [surface, draw] of SURFACE_LIST) assert.match(draw(pageOf(block)), /queue\.ex:42/, surface);
});

const LIVE = { plain: 'Live words', 'as PortableDoc': [{ type: 'paragraph', content: inline('Live words') }],
  'as this editor': { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'Live words' }] }] } };
const BOUND = [{ type: 'ingress', content: inline('Old words') }, { type: 'ingress', text: 'Old words' },
  { type: 'blockquote', content: inline('Old words'), cite: 'Sam Example' }, { type: 'byline', items: ['Old words'] },
  { type: 'x-odd', title: 'Kept', text: 'Old words' }, { type: 'x-odd', content: inline('Old words') }];

for (const [spelling, value] of Object.entries(LIVE)) {
  test(`a bound block shows its live value once on every surface: ${spelling}`, () => {
    const failed = [];
    for (const stored of BOUND) {
      for (const mode of [undefined, 'text', 'rich', 'value']) {
        const block = { ...stored, id: 'in', binding: { field: 'lead', ...(mode && { mode }), fallback: 'Fallback' } };
        const places = { 'on the page': block, 'in a section': { type: 'section', blocks: [block] },
          'in a step': { type: 'steps', steps: [{ title: 'One', blocks: [block] }] } };
        for (const [place, held] of Object.entries(places)) {
          for (const [surface, draw] of SURFACE_LIST) {
            let text;
            try { text = draw(pageOf(held, { lead: value })); } catch (error) { text = `threw ${error.message}`; }
            const once = text.split('Live words').length === 2 && !/Old|Fallback|threw/.test(text);
            const told = !stored.type.startsWith('x-') || /shown as text only/i.test(text);
            if (!once || !told) failed.push(`${stored.type} ${mode} ${place}, ${surface}: ${text.slice(0, 60)}`);
          }
        }
      }
    }
    assert.deepEqual(failed.slice(0, 12), [], `${failed.length} fail`);
  });
}

test('with no live value a bound block shows its fallback, never the stored words', () => {
  for (const stored of BOUND) {
    const block = { ...stored, binding: { field: 'lead', fallback: 'Fallback' } };
    for (const [surface, draw] of SURFACE_LIST) {
      for (const held of [block, { type: 'section', blocks: [{ ...block, id: 'in' }] }]) {
        const text = draw(pageOf(held));
        assert.ok(text.includes('Fallback') && !text.includes('Old words'), `${stored.type} on ${surface}: ${text}`);
      }
    }
  }
});

test('a line break inside italic words or a link does not stop the email', () => {
  const rich = (/** @type {any[]} */ marks) => ({ type: 'paragraph', text: { blocks: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Before ', marks: [] }, { type: 'text', text: 'one\ntwo', marks }] }] } });
  const italic = { type: 'italic' }, link = { type: 'link', href: 'https://example.com/a' };
  for (const marks of [[italic], [link], [italic, link]]) {
    const html = emailOf(pageOf(rich(marks)));
    assert.match(html, /one<br>two|one\ntwo/, JSON.stringify(marks));
    assert.deepEqual(missing(SURFACES.email(pageOf(rich(marks))), ['Before', 'one', 'two']), []);
  }
});

test('no control or direction character reaches the terminal, in words or in an address', () => {
  const bad = 'Read\u202e this\u0007 \u001b[31mnow\u2066', href = 'https://example.com/\u202egnp.exe';
  const link = { type: 'link', href, children: inline('this') };
  for (const block of [{ type: 'ingress', text: bad }, { type: 'x-odd', title: bad, content: [link] },
    { type: 'paragraph', content: [...inline(bad), link] },
    { type: 'paragraph', text: { blocks: [{ type: 'paragraph', content: [
      { type: 'text', text: bad, marks: [{ type: 'link', href }] }] }] } }]) {
    const frame = SURFACES.terminal(pageOf(block));
    assert.doesNotMatch(frame, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/,
      JSON.stringify(frame));
    assert.doesNotMatch(frame, /gnp\.exe/, 'an address it can’t show is left out');
  }
  assert.match(SURFACES.terminal(pageOf({ type: 'x-odd', content: [{ ...link, href: 'https://example.com/a' }] })),
    /https:\/\/example\.com\/a/);
});
