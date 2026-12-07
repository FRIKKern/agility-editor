import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { LAWS, checkMutations, contrastRatio, judge, loadSnapshot } from './judge.mjs';

const here = import.meta.dirname;
const schema = JSON.parse(readFileSync(join(here, 'proof-bundle.schema.json'), 'utf8'));
const load = (name) => loadSnapshot(join(here, 'mutations', name, 'snapshot.json'));

// A small shape check for the part of JSON Schema the bundle schema uses:
// type, enum, required, properties, additionalProperties, items.
function shapeErrors(value, s, path = '$') {
  if ('const' in s && value !== s.const) return [`${path}: ${JSON.stringify(value)} is not ${JSON.stringify(s.const)}`];
  if (s.enum && !s.enum.includes(value)) return [`${path}: ${JSON.stringify(value)} is not one of ${s.enum.join('|')}`];
  const kind = Array.isArray(value) ? 'array'
    : value === null ? 'null'
    : Number.isInteger(value) ? 'integer'
    : typeof value;
  const types = [s.type].flat().filter(Boolean);
  if (types.length && !types.some((t) => t === kind || (t === 'number' && kind === 'integer'))) {
    return [`${path}: ${kind}, want ${types.join('|')}`];
  }
  const errors = [];
  if (kind === 'array' && s.items) value.forEach((v, i) => errors.push(...shapeErrors(v, s.items, `${path}[${i}]`)));
  if (kind === 'object') {
    const when = s.if && shapeErrors(value, { ...s.if, type: 'object' }, path).length === 0;
    if (when && s.then) errors.push(...shapeErrors(value, { ...s.then, type: 'object' }, path));
    for (const key of s.required ?? []) if (!(key in value)) errors.push(`${path}: missing ${key}`);
    for (const [key, v] of Object.entries(value)) {
      const sub = s.properties?.[key] ?? s.additionalProperties;
      if (sub === false) errors.push(`${path}: unexpected ${key}`);
      else if (sub && sub !== true) errors.push(...shapeErrors(v, sub, `${path}.${key}`));
    }
  }
  return errors;
}

test('clean passes with a bundle that matches the schema', () => {
  const bundle = judge(load('clean'));
  assert.deepEqual(shapeErrors(bundle, schema), []);
  assert.equal(bundle.status, 'pass');
  assert.deepEqual(bundle.laws.map((l) => l.id), LAWS);
  assert.deepEqual(bundle.outline, [{ level: 1, text: 'Spring list' }, { level: 2, text: 'Read more' }]);
  assert.deepEqual(Object.keys(bundle.boxes.phone['320'][0]), ['block', 'x', 'y', 'w', 'h']);
  assert.deepEqual(bundle.diffs, [
    { frame: 'phone', width: 320, changed_px: 0 },
    { frame: 'phone', width: 480, changed_px: 0 },
    { frame: 'tablet', width: 768, changed_px: 0 },
    { frame: 'desktop', width: 1280, changed_px: 0 },
    { frame: 'desktop', width: 1440, changed_px: 0 },
  ]);
});

test('five widths within one pixel pass and a planted two-pixel canvas drift fails', () => {
  const snapshot = load('clean');
  for (const widths of Object.values(snapshot.canvas_frames)) {
    for (const { boxes } of Object.values(widths)) boxes[0].x += 1;
  }
  snapshot.canvas_frames.phone[480].boxes[0].x -= 0.5;
  snapshot.diffs = [{ frame: 'tablet', width: 768, changed_px: 0 }];

  const withinTolerance = judge(snapshot);
  assert.equal(withinTolerance.status, 'pass');
  assert.deepEqual(withinTolerance.diffs.map(({ changed_px }) => changed_px), [1, 0.5, 1, 1, 1]);
  assert.deepEqual(shapeErrors(withinTolerance, schema), []);

  snapshot.canvas_frames.tablet[768].boxes[0].x += 1;
  const drift = judge(snapshot);
  assert.equal(drift.status, 'fail');
  assert.ok(drift.laws.every(({ status }) => status === 'pass'));
  assert.deepEqual(drift.diffs[2], { frame: 'tablet', width: 768, changed_px: 2 });
  assert.deepEqual(shapeErrors(drift, schema), []);
});

test('the bundle fails when either surface lacks the required parity measurements', () => {
  const cases = [
    (s) => { delete s.canvas_frames.tablet[768]; },
    (s) => { delete s.frames.tablet[768]; },
    (s) => { delete s.canvas_frames.tablet; delete s.frames.tablet; },
    (s) => { delete s.canvas_frames; },
    (s) => { s.frames = {}; s.canvas_frames = {}; },
  ];
  for (const edit of cases) {
    const snapshot = load('clean');
    edit(snapshot);
    const bundle = judge(snapshot);
    assert.equal(bundle.status, 'fail');
    assert.ok(bundle.laws.some(({ id, status }) => id === 'incomplete' && status === 'fail'));
    assert.ok(bundle.diffs.length < 5);
    assert.deepEqual(shapeErrors(bundle, schema), []);
  }
});

test('the shape check refuses a bundle that breaks the schema', () => {
  const bundle = { ...judge(load('clean')), status: 'maybe', extra: 1 };
  delete bundle.outline;
  assert.deepEqual(shapeErrors(bundle, schema).sort(), [
    '$.status: "maybe" is not one of pass|fail',
    '$: missing outline',
    '$: unexpected extra',
  ]);
});

test('contrast is the WCAG ratio', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff') * 100) / 100, 21);
  assert.equal(contrastRatio('#777777', '#777777'), 1);
});

test('each heading and text block needs a measured colour pair', () => {
  for (const id of ['more', 'intro']) {
    const snapshot = load('clean');
    snapshot.colors = snapshot.colors.filter(({ where }) => where !== id);
    const failed = judge(snapshot).laws.filter((law) => law.status === 'fail');
    assert.deepEqual(failed, [{ id: 'incomplete', status: 'fail', measured: 1, threshold: 0 }], id);
  }
});

for (const law of LAWS) {
  test(`mutation ${law} fails naming ${law} and nothing else`, () => {
    const bundle = judge(load(law));
    assert.equal(bundle.status, 'fail');
    assert.deepEqual(bundle.laws.filter((l) => l.status === 'fail').map((l) => l.id), [law]);
    assert.deepEqual(shapeErrors(bundle, schema), []);
  });
}

test('the mutations folder holds clean plus one snapshot per law, and every one holds', () => {
  const { names, problems } = checkMutations(join(here, 'mutations'));
  assert.ok(names.filter((name) => name !== 'clean').length >= 11);
  assert.deepEqual(names, ['clean', ...LAWS].sort());
  assert.deepEqual(problems, []);
});

test('mutations require leaf values in clean and in the replacement', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'page-judge-'));
  t.after(() => rmSync(dir, { recursive: true }));
  cpSync(join(here, 'mutations'), dir, { recursive: true });
  const mutations = {
    'focal-outside-crop': { 'blocks.1.focal': { x: 1, y: 0.4 } },
    incomplete: { 'blocks.3.level': { nested: [1, 2, 3] } },
    'missing-alt': { 'blocks.1.alt': [] },
    'reading-order': { reading_order: ['title', 'intro', 'cover', 'more'] },
  };
  for (const [name, set] of Object.entries(mutations)) {
    const raw = { extends: '../clean/snapshot.json', set };
    writeFileSync(join(dir, name, 'snapshot.json'), JSON.stringify(raw));
  }
  assert.deepEqual(checkMutations(dir).problems, [
    'focal-outside-crop: a mutation must set one leaf value',
    'incomplete: a mutation must set one leaf value',
    'missing-alt: a mutation must set one leaf value',
    'reading-order: a mutation must set one leaf value',
  ]);
});

test('an empty mutations folder exits 1', () => {
  const empty = mkdtempSync(join(tmpdir(), 'page-judge-'));
  const run = spawnSync(process.execPath, [join(here, 'judge.mjs'), empty], { encoding: 'utf8' });
  rmSync(empty, { recursive: true });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /no mutations/);
});

// Faults in another form are still faults; unreadable input is never a pass.
test('a fault in a slightly different form still fails', async () => {
  const { loadSnapshot } = await import('./judge.mjs');
  const base = () => loadSnapshot(new URL('./mutations/clean/snapshot.json', import.meta.url).pathname);
  const failed = (s) => judge(s).laws.filter((l) => l.status === 'fail').map((l) => l.id);
  const rgb = base(); rgb.colors[0].fg = 'rgb(250,250,250)';
  assert.deepEqual(failed(rgb), ['incomplete']);
  const short = base(); short.colors[0].fg = '#ccc';
  assert.deepEqual(failed(short), ['contrast']);
  const justUnder = base(); justUnder.colors[0] = { fg: '#5a5a5a', bg: '#ffffff', where: 'intro' }; // 6.9:1
  assert.deepEqual(failed(justUnder), ['contrast']);
  const wide = base();
  wide.frames.desktop['1280'].scroll_w = 1281; // sideways scroll at a wide width, not only at 320
  assert.deepEqual(failed(wide), ['horizontal-scroll']);
});

test('every law has its seeded fault, and a mutation must extend clean', async () => {
  const { checkMutations } = await import('./judge.mjs');
  const { cpSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(tmpdir() + '/mut-');
  try {
    cpSync(new URL('./mutations/', import.meta.url).pathname, dir, { recursive: true });
    rmSync(dir + '/overlap', { recursive: true });
    const stray = { extends: '../missing-alt/snapshot.json', set: { 'colors.0.fg': '#9a9a9a' } };
    writeFileSync(dir + '/contrast/snapshot.json', JSON.stringify(stray));
    const { problems } = checkMutations(dir);
    assert.ok(problems.some((p) => /overlap: no seeded fault/.test(p)), problems.join('; '));
    assert.ok(problems.some((p) => /contrast: a mutation must extend clean/.test(p)), problems.join('; '));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('an accepted law must name the human who accepted it', () => {
  const bundle = /** @type {any} */ (judge(load('clean')));
  bundle.laws[0] = { ...bundle.laws[0], status: 'accepted' };
  assert.match(shapeErrors(bundle, schema).join(), /missing accepted_by/);
  bundle.laws[0] = { ...bundle.laws[0], accepted_by: 'site owner' };
  assert.deepEqual(shapeErrors(bundle, schema), []);
});

test('missing measurements are never a pass', () => {
  const failed = (s) => judge(s).laws.filter((l) => l.status === 'fail').map((l) => l.id);
  const cases = {
    'a block never measured': (s) => {
      s.blocks.push({ id: 'ghost', kind: 'text', text: 'x', section: 'hero' });
      s.reading_order.push('ghost');
    },
    'no colour pairs': (s) => { s.colors = []; },
    'a block missing from one frame only': (s) => {
      s.frames.phone['320'].boxes = s.frames.phone['320'].boxes.filter((b) => b.block !== 'more');
    },
    'a text box without content size': (s) => { delete s.frames.phone['320'].boxes[0].content_h; },
    'a focal image without a crop': (s) => { delete s.frames.phone['320'].boxes[1].crop; },
    'a negative width': (s) => { s.frames.phone['320'].boxes[0].w = -5; },
  };
  for (const [name, edit] of Object.entries(cases)) {
    const s = load('clean'); edit(s);
    assert.ok(failed(s).includes('incomplete'), `${name}: ${failed(s).join(', ')}`);
  }
  const zwsp = load('clean'); zwsp.blocks[3].text = '\u200b';
  assert.deepEqual(failed(zwsp), ['empty-heading']);
  const notDecorative = load('clean');
  notDecorative.blocks[1] = { ...notDecorative.blocks[1], alt: '', decorative: 'no' };
  assert.deepEqual(failed(notDecorative), ['missing-alt']);
});
