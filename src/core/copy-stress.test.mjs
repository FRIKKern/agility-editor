import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCopyStress, synthesizeCopyStressVariants } from './copy-stress.js';

/** @typedef {import('../ops/tui-transform.js').WebSection} Section */
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const length = (/** @type {string} */ value) => [...graphemes.segment(value)].length;

/** @param {Section['blocks']} blocks @returns {Section} */
function section(blocks) {
  return { type: 'section', id: 'example', blocks };
}

/** @returns {Section} */
function placed() {
  return {
    ...section([{ id: 'h', type: 'heading', text: 'One two three four' }]),
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: { wide: { ref: true, cols: 24, places: { h: { area: [1, 1, 2, 25] } } }, compact: { cols: 8 } },
    },
  };
}

/** @param {object} data */
function freeze(data) {
  for (const value of Object.values(data)) if (value && typeof value === 'object') freeze(value);
  return Object.freeze(data);
}

test('synthesizes all cases in repeatable order while preserving frozen input and graphemes', () => {
  const input = placed();
  input.blocks[0].text = 'Read cafe\u0301 👩‍💻';
  input.blocks.push({ id: 'body', type: 'paragraph', text: 'A short message' });
  const snapshot = structuredClone(input);
  freeze(input);
  const variants = synthesizeCopyStressVariants(input);
  assert.deepEqual(variants.map(({ name }) => name), ['text+40%', 'heading-3x', 'rtl', 'unbroken-tokens',
    'missing', 'empty']);
  for (const { section: next } of variants) {
    assert.deepEqual(next.layout, snapshot.layout);
    assert.notEqual(next.layout, input.layout);
    assert.deepEqual(next.blocks.map(({ id }) => id), ['h', 'body']);
  }
  const title = String(input.blocks[0].text);
  const expanded = String(variants[0].section.blocks[0].text);
  const tripled = String(variants[1].section.blocks[0].text);
  assert.ok(expanded.startsWith(title));
  assert.equal(length(expanded), Math.ceil(length(title) * 1.4));
  assert.equal(length(tripled), length(title) * 3);
  assert.equal(variants[1].section.blocks[1].text, input.blocks[1].text);
  assert.equal(variants[2].direction, 'rtl');
  assert.match(String(variants[2].section.blocks[0].text), /\p{Script=Arabic}/u);
  assert.deepEqual(input, snapshot);
  assert.deepEqual(synthesizeCopyStressVariants(input), variants);
});

test('covers each Tier-1 viewport once per case and gives both Email aliases the same reports', () => {
  const input = placed();
  const result = evaluateCopyStress(input);
  assert.deepEqual(evaluateCopyStress(input), result);
  assert.equal(result.reports.length, result.variants.length * 8);
  for (const { name } of result.variants) {
    const widths = result.reports.filter((report) => report.variant === name)
      .map(({ surface, width, unit }) => [surface, width, unit]);
    assert.deepEqual(widths, [
      ['web', 360, 'px'], ['web', 768, 'px'], ['web', 1280, 'px'], ['mail', 375, 'px'], ['mail', 600, 'px'],
      ['tui', 80, 'cell'], ['tui', 100, 'cell'], ['tui', 160, 'cell'],
    ]);
  }
  const mail = evaluateCopyStress(input, { surfaces: 'mail' });
  assert.equal(mail.reports.length, 12);
  assert.deepEqual(evaluateCopyStress(input, { surfaces: 'email' }), mail);
  assert.deepEqual(evaluateCopyStress(input, { surfaces: ['email', 'mail'] }), mail);
});

test('detects truncation in the compact Web frame and respects authored row spans', () => {
  const input = placed();
  const reports = () => evaluateCopyStress(input, { surfaces: 'web' }).reports
    .filter(({ variant }) => variant === 'heading-3x');
  const [compact, sheet, wide] = reports();
  assert.deepEqual(compact.measurements[0].budget, { width: 360, height: 48 });
  assert.deepEqual(compact.findings.map(({ code, delta }) => [code, delta]), [['truncation', 8]]);
  assert.equal(compact.measurements[0].horizontalOverflow, false);
  assert.equal(sheet.measurements[0].verticalClipping, false);
  assert.equal(wide.measurements[0].verticalClipping, false);
  input.layout.frames.compact.places = { h: { area: [1, 1, 3, 7] } };
  assert.deepEqual(reports()[0].measurements[0].budget, { width: 266, height: 112 });
  assert.equal(reports()[0].measurements[0].verticalClipping, false);
});

test('detects a heading clipped by the original terminal pane at 80 columns', () => {
  const result = evaluateCopyStress(section([
    { id: 'h', type: 'heading', heading: 'One two three four five six seven' },
  ]), { surfaces: 'tui' });
  const reports = result.reports.filter(({ variant }) => variant === 'heading-3x');
  assert.deepEqual(reports.map(({ measurements }) => measurements[0].budget.height), [1, 1, 1]);
  assert.deepEqual(reports.map(({ measurements }) => measurements[0].verticalClipping), [true, false, false]);
});

test('measures URL and identifier spill on every surface without rewriting destinations', () => {
  const input = section([{ id: 'action', type: 'action', href: '/destination', label: 'Open details' }]);
  const result = evaluateCopyStress(input);
  const link = result.variants.find(({ name }) => name === 'unbroken-tokens').section.blocks[0];
  const tokens = String(link.label).split(/\s+/u);
  assert.equal(tokens.length, 2);
  assert.match(tokens[0], /^\/[a-z]{200,}$/u);
  assert.match(tokens[1], /^[a-z_]{200,}$/u);
  assert.equal(link.href, '/destination');
  const reports = result.reports.filter(({ variant }) => variant === 'unbroken-tokens');
  for (const { surface, width, measurements: [fit], findings } of reports) {
    assert.equal(fit.maxTokenWidth, Math.max(...tokens.map(length)) * (surface === 'tui' ? 1 : 8));
    assert.equal(fit.horizontalDelta, fit.maxTokenWidth - width);
    assert.equal(fit.horizontalOverflow, true);
    assert.equal(fit.unbrokenTokenSpill, true);
    assert.ok(findings.some(({ code }) => code === 'unbroken-token-spill'));
    if (surface === 'mail') {
      assert.equal(fit.budget.height, null);
      assert.equal(fit.verticalClipping, false);
    }
  }
  assert.equal(result.ok, false);
});

test('exercises absent and empty bound values according to the model resolver', () => {
  const input = section([
    { id: 'title', type: 'heading', binding: { field: 'article.title', fallback: 'Local title' } },
    { id: 'summary', type: 'paragraph', binding: { field: 'article.summary' } },
    { id: 'link', type: 'action', label: 'Read this', href: '/local', binding: { field: 'article.link' } },
    { id: 'count', type: 'metric', binding: { field: 'article.count' }, content: 0 },
    { id: 'flag', type: 'metric', binding: { field: 'article.flag' }, content: false },
  ]);
  const doc = { article: { title: 'Live title', summary: 'Live summary', link: '/live', count: 4, flag: true } };
  const before = structuredClone({ input, doc });
  freeze(input);
  freeze(doc);
  const { variants, blockers, warnings } = evaluateCopyStress(input, { doc, surfaces: 'mail' });
  const live = variants.find(({ name }) => name === 'text+40%').section.blocks;
  assert.match(String(live[0].heading), /^Live title/u);
  assert.match(String(live[1].text), /^Live summary/u);
  assert.equal(live[2].href, '/live');
  assert.equal(live[2].content, '/live');
  const absent = variants.find(({ name }) => name === 'missing').section.blocks;
  const blank = variants.find(({ name }) => name === 'empty').section.blocks;
  assert.equal(absent[0].heading, 'Local title');
  assert.equal(blank[0].heading, '');
  assert.equal(absent[2].href, '/local');
  assert.equal(blank[2].href, '');
  assert.deepEqual(blockers.filter(({ variant, width }) => variant === 'missing' && width === 375)
    .map(({ code, path }) => [code, path]), [['missing-field-fallback', 'blocks[1].binding']]);
  assert.equal(warnings.filter(({ variant, width }) => variant === 'missing' && width === 375).length, 4);
  assert.equal(blockers.filter(({ variant, width }) => variant === 'empty' && width === 375).length, 5);
  assert.deepEqual({ input, doc }, before);
});

test('removes nested media alt and retains the figure caption as its fallback', () => {
  const input = section([
    { id: 'figure', type: 'figure', caption: 'A useful caption',
      child: { type: 'image', src: '/figure', alt: 'Alt from the child' } },
    { id: 'media', type: 'image', binding: { field: 'image' }, content: { src: '/local', alt: 'Local alt' } },
    { id: 'bare', type: 'image', alt: 'Only alt', src: '/bare' },
  ]);
  const doc = { image: { src: '/asset', alt: 'Live alt' } };
  const result = evaluateCopyStress(input, { doc, surfaces: 'email' });
  const absent = result.variants.find(({ name }) => name === 'missing').section.blocks;
  const blank = result.variants.find(({ name }) => name === 'empty').section.blocks;
  assert.deepEqual(absent[0].child, { type: 'image', src: '/figure' });
  assert.deepEqual(blank[0].child, { type: 'image', src: '/figure', alt: '' });
  assert.deepEqual(absent[1].content, { src: '/local' });
  assert.equal(absent[0].caption, 'A useful caption');
  assert.deepEqual(result.warnings.filter(({ width }) => width === 375).map(({ path }) => path),
    ['blocks[0]', 'blocks[0]']);
  assert.deepEqual(result.blockers.filter(({ variant, width }) => variant === 'missing' && width === 375)
    .map(({ code, path }) => [code, path]), [
    ['missing-media-fallback', 'blocks[1]'], ['missing-media-fallback', 'blocks[2]'],
  ]);
});

test('stresses rich-text runs and card slots while preserving marks and structural data', () => {
  const input = section([
    { id: 'cards', type: 'cards', items: [{ id: 'card', slots: {
      title: 'Card title', body: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'One run', marks: [{ type: 'strong' }] }] },
        { type: 'heading', content: [{ type: 'text', text: 'A title' }] },
      ] },
      action: { type: 'action', href: '/open', label: 'Open the card' },
    } }] },
  ]);
  const result = evaluateCopyStress(input, { surfaces: 'mail' });
  const rtl = result.variants.find(({ name }) => name === 'rtl').section.blocks[0];
  const card = /** @type {{ id: string, slots: any }[]} */ (rtl.items)[0];
  assert.equal(card.id, 'card');
  assert.equal(card.slots.action.href, '/open');
  assert.match(card.slots.title, /\p{Script=Arabic}/u);
  const run = card.slots.body.content[0].content[0];
  assert.match(run.text, /\p{Script=Arabic}/u);
  assert.deepEqual(run.marks, [{ type: 'strong' }]);
  const triple = result.variants.find(({ name }) => name === 'heading-3x').section.blocks[0];
  const headings = /** @type {{ slots: any }[]} */ (triple.items)[0].slots.body.content;
  assert.equal(length(headings[1].content[0].text), length('A title') * 3);
  const report = result.reports.find(({ variant }) => variant === 'unbroken-tokens');
  assert.ok(report.measurements[0].unbrokenTokenSpill);
});

test('handles sections without copy and fails closed for incomplete inputs', () => {
  const clean = evaluateCopyStress(section([{ id: '__proto__', type: 'divider' }]));
  assert.equal(clean.ok, true);
  assert.deepEqual(clean.blockers, []);
  assert.deepEqual(clean.warnings, []);
  assert.ok(clean.reports.every(({ measurements }) => measurements[0].requiredWidth === 0));
  assert.deepEqual(evaluateCopyStress(section([])), {
    ok: false, variants: [], reports: [], warnings: [], blockers: [{ code: 'incomplete-section', path: 'blocks' }],
  });
  const item = { id: 'same', type: 'divider' };
  assert.equal(evaluateCopyStress(section([item, item])).blockers[0].code, 'duplicate-block');
  assert.throws(() => evaluateCopyStress(placed(), { surfaces: [] }), RangeError);
});
