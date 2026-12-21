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
  for (const source of ['paper:foo.bar', 'task:jdf-bl', 's3://bucket/key', 'https://private.example/x?token=1 ']) {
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

test('long words are never cut without a line that says so', () => {
  const long = 'word '.repeat(30000);
  for (const block of [{ type: 'paragraph', content: inline(long) }, { type: 'ingress', content: inline(long) },
    { type: 'quote', content: inline(long) }, { type: 'cards', items: [{ title: 'One', text: inline(long) }] }]) {
    for (const surface of ['email', 'terminal']) {
      const text = SURFACES[surface](pageOf(block)), whole = text.split('word').length > 30000;
      assert.ok(whole || text.includes('The rest is too long to show here.'), `${block.type} on ${surface}`);
    }
  }
});

test('one block reads no more than its budget, whatever it holds', () => {
  let reads = 0;
  const million = new Proxy([], { getOwnPropertyDescriptor(target, key) {
    reads++;
    if (key === 'length') return { value: 1e6, writable: true, enumerable: false, configurable: false };
    return { value: { label: `Row ${String(key)}`, value: 1 }, enumerable: true, configurable: true, writable: true };
  }, ownKeys: () => [...Array.from({ length: 1e6 }, (_, i) => `${i}`), 'length'] });
  for (const make of [webBlock, readerBlock]) {
    for (const block of [{ type: 'bar-chart', bars: million }, { type: 'x-odd', items: million },
      { type: 'section', blocks: million }, { type: 'table', rows: million }, { type: 'list', items: million }]) {
      reads = 0;
      make(block);
      assert.ok(reads < 60000, `${block.type}: ${reads} reads`);
    }
  }
  const started = performance.now();
  const lines = 'x\n'.repeat(8e6), json = `{"token":"${'x'.repeat(2e7)}"}`;
  for (const make of [webBlock, readerBlock]) {
    assert.match(JSON.stringify(make({ type: 'diff', file: 'a.js', diff: lines })), /too long/);
    assert.doesNotMatch(JSON.stringify(make({ type: 'x-odd', title: 'Kept', text: json })), /token/);
    make({ type: 'x-odd', text: 'a_'.repeat(5e6) });
  }
  const took = performance.now() - started;
  assert.ok(took < 3000, `${Math.round(took)} ms for text that is mostly not shown`);
});

test('a page of many large blocks is drawn in time, and the other blocks are there', () => {
  const large = Array.from({ length: 30 }, (_, i) => i % 2 ? { type: 'x-odd', text: 'word '.repeat(6000) }
    : { type: 'bar-chart', bars: Array.from({ length: 800 }, (_, n) => ({ label: `Row ${n}`, value: n })) });
  const page = pageOf({ type: 'ingress', text: 'Between them' }), [section] = page.sections;
  const { places } = section.layout.frames.wide;
  large.forEach((block, i) => {
    section.blocks.push({ ...block, id: `large-${i}` });
    places[`large-${i}`] = { area: [10 + i, 1, 11 + i, 13] };
  });
  page.readingOrder = section.blocks.map(({ id }) => id);
  for (const [surface, draw] of SURFACE_LIST) {
    const started = performance.now();
    assert.match(draw(page), /Between them/, surface);
    const took = performance.now() - started;
    assert.ok(took < 8000, `${surface} took ${Math.round(took)} ms`);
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
