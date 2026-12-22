// A paragraph as PortableDoc stores it, its `content` a list of runs, sent as email: its words in the HTML and in the
// text part. Built as the Email preview builds them, and by the export.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { readerState } from '../src/model/bound-display.js';
import { validateMailHtml } from '../src/ops/mail-render.js';
import { runsMarkup } from '../src/ops/mail-runs.js';

const LINK = 'https://example.com/a';
const run = (value, ...marks) => ({ type: 'text', value, ...(marks.length && { marks }) });
const mark = (type, href) => ({ type, ...(href && { href }) });
const link = (href, ...children) => ({ type: 'link', href, children });
const stored = (...content) => ({ type: 'paragraph', content });
const above = { id: 'top', type: 'paragraph', text: 'Above' }, below = { id: 'end', type: 'paragraph', text: 'Below' };

/** The block between two plain ones, as the Email preview builds it: its row, its text and what stopped the email. */
function mail(block, values = {}, type = 'string') {
  const fields = Object.keys(values).map((name) => ({ name, title: 'Intro', type }));
  const section = { id: 's', type: 'section', blocks: [above, { ...block, id: 'p' }, below] };
  const shown = readerState(/** @type {any} */ (section), fields, values);
  const made = inspectSection(shown.section, shown.context, shown.section.blocks, shown.gaps);
  const stops = made.findings.filter((finding) => /** @type {any} */ (finding).stops).map(({ message }) => message);
  const { html, envelope } = made, body = envelope?.multipart.plainText.body ?? '';
  if (html) assert.deepEqual(validateMailHtml(html), { ok: true, findings: [] });
  // The text part opens with the inbox preview, which is the first paragraph's words.
  const text = body.startsWith('Above\n\nAbove') ? body.slice(7, body.lastIndexOf('Below')).slice(5).trim() : body;
  const row = html.match(/data-block-id="p"[^>]*>(?:<span[^>]*><\/span>)*(.*?)<\/td>/s)?.[1];
  return { stops, row, text, html };
}

/** The row's words and marks inside its paragraph, and its text part; the email must be built. */
function sent(block) {
  const { stops, row, text } = mail(block);
  assert.deepEqual(stops, []);
  return [row?.replace(/^<p data-rich="true" dir="auto">(.*)<\/p>$/s, '$1'), text];
}

test('the PortableDoc paragraph example is sent whole, by the preview and by the export', () => {
  const block = stored(run('A body paragraph with '), run('bold emphasis', mark('bold')), run(' inside it, '),
    run('a marked link', mark('link', 'https://example.com/mark')), run(' and '),
    link('https://example.com/node', run('a link node')), run('.'));
  const words = 'A body paragraph with <strong>bold emphasis</strong> inside it, '
    + '<a href="https://example.com/mark">a marked link</a> and <a href="https://example.com/node">a link node</a>.';
  assert.deepEqual(sent(block), [words, 'A body paragraph with bold emphasis inside it, a marked link '
    + '(https://example.com/mark) and a link node (https://example.com/node).']);
  const { email } = buildSurfaceExport({ id: 's', type: 'section', blocks: [above, { ...block, id: 'p' }],
    layout: { mode: 'place', grid: { gap: 'token:gap.m', row: 'token:row.m' }, relations: [], frames: {
      wide: { ref: true, cols: 24, places: { top: { area: [1, 1, 2, 13] }, p: { area: [2, 1, 3, 13] } } },
      compact: { cols: 8, derived: true } } } }, { emailTheme: { ink: [10, 10, 10], paper: [253, 252, 251] } });
  assert.deepEqual(email.findings, []);
  assert.ok(email.html?.includes(words));
});

test('words, marks, links and line breaks keep their order in both parts', () => {
  /** @type {[string, object, string, string][]} */ const cases = [
    ['plain', stored(run('One '), run('two')), 'One two', 'One two'],
    ['bold', stored(run('a', mark('bold')), run('b', mark('strong'))), '<strong>a</strong><strong>b</strong>', 'ab'],
    ['italic', stored(run('a', mark('italic')), run('b', mark('em'))), '<em>a</em><em>b</em>', 'ab'],
    ['code', stored(run('x', mark('code'))), '<code>x</code>', 'x'],
    ['a line break', stored(run('One'), { type: 'hardBreak' }, run('two\nthree')), 'One<br>two<br>three',
      'One\ntwo\nthree'],
    ['every mark', stored(run('all', mark('code'), mark('link', LINK), mark('italic'), mark('bold'))),
      `<a href="${LINK}"><strong><em><code>all</code></em></strong></a>`, `all (${LINK})`],
    ['marks in a link', stored(link(LINK, run('One '), run('two', mark('bold')), { type: 'hardBreak' }, run('three'))),
      `<a href="${LINK}">One <strong>two</strong><br>three</a>`, `One two\nthree (${LINK})`],
    ['a run and a mark of each kind', stored({ type: 'strong', children: [run('a'), { type: 'em', children: ['b'] }] },
      { type: 'code', value: 'c' }, { type: 'code', children: [run('d')] },
      { type: 'text', value: 'e', marks: ['em'] }),
      '<strong>a</strong><strong><em>b</em></strong><code>c</code><code>d</code><em>e</em>', 'abcde'],
    ['a break after a link', stored(link(LINK, run('a')), { type: 'hardBreak' }, run('b')),
      `<a href="${LINK}">a</a><br>b`,
      `a (${LINK})\nb`],
    ['the older spelling beside it', stored({ type: 'text', text: 'Old ', marks: [mark('bold')] }, run('new')),
      '<strong>Old </strong>new', 'Old new'],
    ['Norwegian', stored(run('Blåbærsyltetøy på ferja 🚢')), 'Blåbærsyltetøy på ferja 🚢', 'Blåbærsyltetøy på ferja 🚢'],
    ['right to left', stored(run('שלום '), run('مرحبا', mark('bold'))), 'שלום <strong>مرحبا</strong>', 'שלום مرحبا'],
  ];
  for (const [name, block, html, text] of cases) assert.deepEqual(sent(block), [html, text], name);
});

test('an empty paragraph never stops the email', () => {
  for (const content of [[], [run('')], [run(' ')], [{ type: 'hardBreak' }], [link(LINK)], [{ type: 'mention' }]]) {
    const { stops, html } = mail({ type: 'paragraph', content });
    assert.deepEqual(stops, [], JSON.stringify(content));
    assert.match(html, /Above.*Below/s);
  }
});

test('an unsafe link keeps its words and is no link; markup in the words is escaped', () => {
  const unsafe = ['javascript:alert(1)', ' javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java\nscript:alert(1)',
    'data:text/html,x', 'vbscript:x', 'file:///etc/x', '//example.com', 'https://exa mple.com', '', null, 7, {},
    // Places on the page can't be opened from a message.
    '/page', '#part'];
  for (const href of unsafe) {
    const say = JSON.stringify(href);
    assert.deepEqual(sent(stored(run('before '), link(href, run('words')))), ['before words', 'before words'], say);
    assert.deepEqual(sent(stored(run('words', { type: 'link', href }))), ['words', 'words'], say);
  }
  const hostile = '<script>"a" & \'b\'</script>';
  assert.deepEqual(sent(stored(run(hostile, mark('bold')), link('https://example.com/?a=1&b=2', run('<b>')))),
    ['<strong>&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/script&gt;</strong>'
      + '<a href="https://example.com/?a=1&amp;b=2">&lt;b&gt;</a>', `${hostile}<b> (https://example.com/?a=1&b=2)`]);
});

test('names, settings and unknown parts beside the words stay out of the email', () => {
  const block = { ...stored({ ...run('Shown'), name: 'secret', label: 'secret', title: 'secret' },
    { type: 'mention', name: 'secret', label: 'secret', value: 'secret' }), name: 'secret', caption: 'secret' };
  const { stops, html, row, text } = mail(block);
  assert.deepEqual(stops, []);
  assert.equal(row, '<p data-rich="true" dir="auto">Shown</p>');
  assert.doesNotMatch(html + text, /secret/);
});

test('a bound paragraph is the ordinary bound paragraph: the field or its fallback, never the stored words', () => {
  const values = ['Field words', '', 0, false, null, undefined,
    { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'Rich', marks: [mark('italic')] }] }] }];
  let shown = 0;
  for (const fallback of [undefined, 'Fallback']) for (const mode of [undefined, 'text', 'rich']) {
    for (const value of values) for (const type of ['string', 'portableDoc']) {
      const binding = { field: 'intro', ...(fallback && { fallback }), ...(mode && { mode }) };
      const now = mail({ ...stored(run('Old words')), binding }, { intro: value }, type);
      const ordinary = mail({ type: 'paragraph', text: 'Old words', binding }, { intro: value }, type);
      const say = JSON.stringify([value, type, binding]);
      assert.doesNotMatch(now.html + now.text, /Old words/, say);
      // An ordinary paragraph's `text` stays beside a number in text mode, and stops there; this one has none.
      if (ordinary.stops.length === 0) assert.deepEqual(now, ordinary, say);
      if (now.row) shown++;
    }
  }
  assert.ok(shown > 15, `${shown} shown`);
  const rich = mail({ ...stored(run('Old words')), binding: { field: 'intro', mode: 'rich' } },
    { intro: { blocks: [stored(run('New '), run('rich', mark('bold'))), stored(run('Second'))] } }, 'portableDoc');
  assert.deepEqual([rich.stops, rich.row, rich.text],
    [[], '<p data-rich="true" dir="auto">New <strong>rich</strong><br>Second</p>', 'New rich\n\nSecond']);
});

test('inside a section, card, columns, list or quote the paragraph never stops the email', () => {
  const inner = stored(run('Inner '), run('words', mark('bold')), { type: 'hardBreak' }, run('here'));
  /** @type {[object, RegExp | undefined][]} */ const cases = [
    [{ type: 'quote', content: [inner] }, /Inner words<br>here/], [{ type: 'quote', blocks: [inner] }, undefined],
    [{ type: 'quote', text: { blocks: [inner] } }, /Inner words<br>here/],
    [{ type: 'cards', items: [{ title: 'One', body: { blocks: [inner] } }] }, /One.*Inner words\nhere/s],
    [{ type: 'list', items: [{ content: [inner] }] }, /<li.*Inner words/],
    // Email has no row for these three yet, so they are left out and named as left out.
    [{ type: 'section', blocks: [inner] }, undefined], [{ type: 'card', slots: { body: [inner] } }, undefined],
    [{ type: 'columns', columns: [[inner]] }, undefined],
  ];
  for (const [block, words] of cases) {
    const { stops, html, row } = mail(block), say = JSON.stringify(block);
    assert.deepEqual(stops, [], say);
    assert.match(html, /Above.*Below/s, say);
    if (words) assert.match(row ?? '', words, say);
  }
});

test('long and deep content is bounded', () => {
  const long = mail(stored(...Array.from({ length: 2000 }, (_, i) => run(`${i} `, mark('bold')))));
  assert.deepEqual(long.stops, []);
  assert.match(long.row ?? '', /<strong>1999 <\/strong><\/p>$/);
  let deep = /** @type {any} */ (run('Deep'));
  for (let i = 0; i < 200; i++) deep = link(LINK, deep);
  const nested = mail(stored(deep));
  assert.deepEqual([nested.html, nested.stops], ['', ['section nests deeper than 64 levels']]);
  const many = mail(stored(...Array.from({ length: 60_000 }, () => run('x', mark('bold')))));
  assert.deepEqual([many.html, many.stops], ['', ['section takes more than 100000 reads']]);
  // The runs' own reader holds without the section's limits before it.
  assert.throws(() => runsMarkup([deep]), /nested past 64 levels/);
  assert.throws(() => runsMarkup([run('x'.repeat(600_000)), run('x'.repeat(600_000))]), /longer than 1000000/);
  let shared = [run('')];
  for (let i = 0; i < 40; i++) shared = /** @type {any} */ ([shared, shared]);
  assert.throws(() => runsMarkup(shared), /1000000/);
});
