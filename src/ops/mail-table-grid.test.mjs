import assert from 'node:assert/strict';
import test from 'node:test';
import { auditMailColumnStack, buildMailTableGrid, serializeMailGridHtml } from './mail-table-grid.js';
import { MailTransformError } from './mail-transform.js';

const text = (id, copy = id) => ({ type: 'paragraph', id, text: copy });
const section = (...ids) => ({ type: 'section', id: 'story', blocks: ids.map((id) => text(id)) });
const column = (id, ...blockIds) => ({ id, blockIds });
const pair = [column('lead', 'title', 'body'), column('aside', 'note')];
const blockIds = (html) => [...html.matchAll(/data-block-id="([^"]+)"/g)].map((match) => match[1]);
const msoWidths = (html) => [...html.matchAll(/<!--\[if mso\]><td width="(\d+)"/g)].map((match) => +match[1]);

/** @param {unknown} value */
function assertFrozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  Object.values(value).forEach(assertFrozen);
}

test('infers weighted columns from the wide frame and emits a deterministic 600px fluid hybrid', () => {
  const input = {
    ...section('title', 'body', 'note'),
    layout: { frames: { wide: { cols: 24, places: {
      title: { area: [1, 1, 2, 17] }, body: { area: [2, 1, 4, 16] }, note: { area: [1, 17, 4, 25] },
    } } } },
  };
  const snapshot = structuredClone(input);
  const grid = buildMailTableGrid(input, { surface: 'mail' });
  assert.equal(grid.surface, 'email');
  assert.equal(grid.width, 600);
  assert.deepEqual(grid.columns.map(({ width, blockIds }) => [width, blockIds]), [
    [400, ['title', 'body']], [200, ['note']],
  ]);
  const html = serializeMailGridHtml(grid);
  assert.match(html, /role="presentation"[^>]+width="100%"[^>]+max-width:600px/);
  assert.match(html, /<!--\[if mso\]><table role="presentation"[^>]+width="600" dir="ltr"/);
  assert.match(html, /display:inline-block;width:100%;max-width:400px;/);
  assert.match(html, /max-width:max\(400px,calc\(\(600px - 100%\) \* 600\)\);vertical-align:top/);
  assert.deepEqual(msoWidths(html), [400, 200]);
  assert.deepEqual(blockIds(html), ['title', 'body', 'note']);
  assert.deepEqual(auditMailColumnStack(grid), {
    surface: 'email', ok: true, readingOrder: ['title', 'body', 'note'],
    mobileOrder: ['title', 'body', 'note'], findings: [],
  });
  assert.equal(html, serializeMailGridHtml(buildMailTableGrid(input, { surface: 'email' })));
  assert.equal(html, serializeMailGridHtml({ ...grid, surface: 'mail' }));
  assert.equal(auditMailColumnStack({ ...grid, surface: 'mail' }).surface, 'email');
  assert.deepEqual(input, snapshot);
});

test('falls back to one canonical column and rounds weighted widths without losing pixels', () => {
  const single = buildMailTableGrid(section('title', 'body'));
  assert.deepEqual(single.columns.map(({ width }) => width), [600]);
  assert.deepEqual(blockIds(serializeMailGridHtml(single)), ['title', 'body']);
  const wide = { cols: 2, places: { title: { area: [1, , 2, 2] }, body: { area: [1, 2, 2, 3] } } };
  const sparse = { ...section('title', 'body'), layout: { frames: { wide } } };
  assert.deepEqual(buildMailTableGrid(sparse).columns, single.columns);
  const input = section('a', 'b', 'c', 'd', 'e', 'f', 'g');
  const columns = input.blocks.map(({ id }) => column(id, id));
  assert.deepEqual(buildMailTableGrid(input, { columns }).columns.map(({ width }) => width),
    [85, 86, 86, 85, 86, 86, 86]);
  columns[0].span = 600;
  const widths = buildMailTableGrid(input, { columns }).columns.map(({ width }) => width);
  assert.deepEqual(widths, [594, 1, 1, 1, 1, 1, 1]);
});

test('uses direction as the default stack order and honors an explicit override', () => {
  const rtl = buildMailTableGrid(section('note', 'title', 'body'), { columns: pair, direction: 'rtl' });
  const rtlHtml = serializeMailGridHtml(rtl);
  assert.ok(auditMailColumnStack(rtl).ok);
  assert.deepEqual(blockIds(rtlHtml), ['note', 'title', 'body']);
  assert.match(rtlHtml, /width="600" dir="rtl"><tr>/);
  assert.match(rtlHtml, /data-column-id="aside" dir="rtl"/);
  const override = buildMailTableGrid(section('title', 'body', 'note'), {
    columns: pair, direction: 'rtl', stackOrder: 'left-to-right',
  });
  const overrideHtml = serializeMailGridHtml(override);
  assert.ok(auditMailColumnStack(override).ok);
  assert.deepEqual(blockIds(overrideHtml), ['title', 'body', 'note']);
  assert.match(overrideHtml, /width="600" dir="ltr"><tr>/);
  assert.match(overrideHtml, /data-column-id="lead" dir="rtl"/);
  const reverse = buildMailTableGrid(section('note', 'title', 'body'), {
    columns: pair, stackOrder: 'right-to-left',
  });
  assert.match(serializeMailGridHtml(reverse), /data-column-id="aside" dir="ltr"/);
});

test('audits interleaving and intra-column drift against the source order before serialization', () => {
  const grid = buildMailTableGrid(section('title', 'note', 'body'), { columns: pair });
  const findings = auditMailColumnStack({ ...grid, readingOrder: ['title', 'body', 'note'] });
  assertFrozen(findings);
  assert.equal(findings.ok, false);
  assert.deepEqual(findings.readingOrder, ['title', 'note', 'body']);
  assert.deepEqual(findings.mobileOrder, ['title', 'body', 'note']);
  assert.equal(findings.findings[0].path, 'mobileOrder[1]');
  assert.throws(() => serializeMailGridHtml(grid), { code: 'mail-stack-order' });
  const reversed = buildMailTableGrid(section('title', 'body', 'note'), {
    columns: [column('lead', 'body', 'title'), column('aside', 'note')],
  });
  assert.equal(auditMailColumnStack(reversed).findings[0].path, 'mobileOrder[0]');
  const rtl = buildMailTableGrid(section('title', 'body', 'note'), { columns: pair, direction: 'rtl' });
  assert.deepEqual(auditMailColumnStack(rtl).mobileOrder, ['note', 'title', 'body']);
  assert.throws(() => serializeMailGridHtml(rtl), { code: 'mail-stack-order' });
});

test('escapes block text and ids while keeping all caller data out of MSO comments', () => {
  const value = `<!--<x "'& --!> ]>`;
  const escaped = '&lt;!--&lt;x &quot;&#39;&amp; --!&gt; ]&gt;';
  const input = { ...section('note'), id: value, blocks: [text(value, value), text('note')] };
  const grid = buildMailTableGrid(input, { columns: [column(value, value), column('aside', 'note')] });
  const html = serializeMailGridHtml(grid);
  assert.ok(html.includes(`data-section-id="${escaped}"`));
  assert.ok(html.includes(`data-column-id="${escaped}"`));
  assert.ok(html.includes(`data-block-id="${escaped}"`));
  assert.ok(html.includes(`<p>${escaped}</p>`));
  assert.doesNotMatch(html, /--!>|<x/);
  const comments = [...html.matchAll(/<!--(.*?)-->/g)].map((match) => match[1]);
  assert.equal(comments.length, 6);
  assert.ok(comments.every((comment) =>
    /^\[if mso\]>(?:<table [^>]*><tr>|<td width="300" valign="top">|<\/td>|<\/tr><\/table>)<!\[endif\]$/
      .test(comment)));
});

test('retains bound values and markers in canonical order independently of transform priorities', () => {
  const input = section('first', 'second', 'third');
  input.blocks[0] = {
    ...text('first'), type: 'heading', intent: { readingGroup: 'story', priority: 1 },
    binding: { field: 'title', mode: 'text' },
  };
  input.blocks[1] = { ...text('second'), intent: { readingGroup: 'story', priority: 2 } };
  const html = serializeMailGridHtml(buildMailTableGrid(input, {
    columns: [column('lead', 'first', 'second'), column('aside', 'third')], doc: { title: 'A & B' },
    schema: { type: 'page', fields: [{ name: 'title', title: 'Title', type: 'string' }] },
  }));
  assert.deepEqual(blockIds(html), ['first', 'second', 'third']);
  assert.match(html, /<span data-field-ref="title"><\/span><h2>A &amp; B<\/h2>/);
});

test('reads own data descriptors without invoking caller accessors or inheriting settings', () => {
  const tripwire = () => assert.fail('a caller accessor was invoked');
  const input = section('title', 'body', 'note');
  const inherited = Object.create(Object.defineProperty({}, 'direction', { get: tripwire }));
  for (const options of [inherited, null, 0, false, '', Symbol(), [], () => {}])
    assert.throws(() => buildMailTableGrid(input, options), { name: 'TypeError', code: 'mail-grid-options' });
  const plain = Object.assign(Object.create(null), { direction: 'rtl' });
  assert.equal(buildMailTableGrid(input, plain).direction, 'rtl');
  assert.throws(() => buildMailTableGrid(input, Object.defineProperty({}, 'columns', { get: tripwire })),
    { code: 'mail-grid-data' });
  assert.throws(() => buildMailTableGrid(input, Object.defineProperty({}, 'surface', { get: tripwire })),
    { code: 'mail-grid-data' });
  assert.throws(() => buildMailTableGrid({ ...input, blocks: [Object.create(text('title'))] }),
    { code: 'mail-grid-id' });
  const grid = buildMailTableGrid(input, { columns: pair });
  const poisoned = Object.defineProperty({ ...grid }, 'stackOrder', { get: tripwire });
  assert.throws(() => auditMailColumnStack(poisoned), { code: 'mail-grid-data' });
  assert.throws(() => serializeMailGridHtml(poisoned), { code: 'mail-grid-data' });
  const blocks = [text('title'), text('body'), text('note')];
  Object.defineProperty(blocks, 1, { get: tripwire });
  assert.throws(() => buildMailTableGrid({ ...input, blocks }), { code: 'mail-grid-data' });
  const content = Object.defineProperty(text('title'), 'text', { get: tripwire });
  assert.throws(() => serializeMailGridHtml({ ...grid, blocks: [content, ...grid.blocks.slice(1)] }),
    (error) => error instanceof MailTransformError && error.finding.code === 'mail-data');
});

test('detaches the plan from inputs and keeps frozen sections and column declarations usable', () => {
  const input = Object.freeze({ ...section('one'), blocks: Object.freeze([Object.freeze(text('one'))]) });
  const columns = Object.freeze([Object.freeze({ id: 'lead', blockIds: Object.freeze(['one']) })]);
  const schema = { fields: [{ name: 'title', title: 'Title', type: 'string' }] };
  const options = Object.freeze({ columns, schema, doc: Object.freeze({ title: 'Original' }) });
  const grid = buildMailTableGrid(input, options);
  assert.match(serializeMailGridHtml(grid), /<p>one<\/p>/);
  assertFrozen(grid);
  assertFrozen(auditMailColumnStack(grid));
  assert.notEqual(grid.blocks[0], input.blocks[0]);
  assert.notEqual(grid.columns[0].blockIds, columns[0].blockIds);
  assert.notEqual(grid.doc, options.doc);
  assert.equal(Object.isFrozen(schema.fields[0]), false);
});

test('rejects invalid surfaces, malformed partitions, and untrusted widths or directions', () => {
  const input = section('title', 'body', 'note');
  for (const surface of ['web', 'tui', 'print', '', null, Symbol()])
    assert.throws(() => buildMailTableGrid(input, { surface }), { name: 'TypeError', code: 'mail-grid-surface' });
  assert.throws(() => buildMailTableGrid(section()), { code: 'mail-grid-list' });
  assert.throws(() => buildMailTableGrid(section('note', 'note')), { code: 'mail-grid-id' });
  assert.throws(() => buildMailTableGrid(input, { columns: [pair[0]] }), { code: 'mail-grid-block' });
  assert.throws(() => buildMailTableGrid(input, { columns: [pair[0], column('aside', 'body')] }),
    { code: 'mail-grid-block' });
  assert.throws(() => buildMailTableGrid(input, { columns: [pair[0], column('lead', 'note')] }),
    { code: 'mail-grid-column-id' });
  assert.throws(() => buildMailTableGrid(input, { columns: [{ ...pair[0], span: 0 }, pair[1]] }),
    { code: 'mail-grid-span' });
  const grid = buildMailTableGrid(input, { columns: pair });
  assert.throws(() => serializeMailGridHtml({ ...grid, direction: 'ltr--!>' }), { code: 'mail-grid-direction' });
  const columns = grid.columns.map((column) => ({ ...column, width: '300--!>' }));
  assert.equal(serializeMailGridHtml({ ...grid, columns, width: '600]>' }), serializeMailGridHtml(grid));
});
