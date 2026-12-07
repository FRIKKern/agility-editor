import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { judge, loadSnapshot } from '../judge.mjs';
import { auditSurfaceBundle } from './surface-audit.mjs';

const clean = () => loadSnapshot(join(import.meta.dirname, '..', 'mutations', 'clean', 'snapshot.json'));
const frame = (widths, capture) => Object.fromEntries(widths.map((width) => [width, capture(width)]));

/** @returns {import('./surface-audit.mjs').SurfaceBundle} */
function cleanBundle() {
  const snapshot = clean();
  const proof = judge(snapshot);
  assert.equal(proof.status, 'pass');
  const blocks = snapshot.blocks;
  blocks[0].bindings = [{ field: 'issue.title', mode: 'text', fallback: 'Reading list', value: blocks[0].text }];
  blocks[2].bindings = [
    { field: 'issue.featured', value: false },
    { field: 'issue.summary', value: { paragraphs: ['Six new books this spring.'], edition: 0 } },
  ];
  const webFrames = Object.fromEntries(Object.entries(snapshot.frames).map(([name, widths]) => [name,
    Object.fromEntries(Object.entries(widths).map(([width, { boxes }]) => [width, boxes.map((box) => ({
      ...structuredClone(blocks.find(({ id }) => id === box.block)),
      box: { ...box, content_w: box.content_w ?? box.w, content_h: box.content_h ?? box.h },
    }))])),
  ]));
  const stack = (width, height, textMedia) => blocks.map((source, index) => {
    const node = structuredClone(source);
    if (textMedia && node.kind === 'image') {
      node.kind = 'text';
      node.fallback = node.alt;
      delete node.alt;
    }
    return { ...node, box: { x: 1, y: index * height, w: width - 2, h: height, content_w: 30, content_h: 1 } };
  });
  return {
    proof,
    surfaces: {
      web: { blocks, frames: webFrames },
      mail: { frames: { mail: frame([320, 640], (w) => stack(w, 20, w === 320)) } },
      tui: { frames: { cell: frame([40, 80], (w) => stack(w, 2, true)) } },
    },
  };
}

const pass = { status: 'pass', failures: [] };
const targets = /** @type {const} */ ({ web: ['desktop', 1440], mail: ['mail', 640], tui: ['cell', 80] });
const surfaces = /** @type {(keyof typeof targets)[]} */ (Object.keys(targets));

/**
 * @param {keyof typeof targets} surface @param {string} name
 * @param {(rows: import('./surface-audit.mjs').Projection[]) => void} edit
 * @param {{check: string, block: string, field?: string}[]} expected
 */
function plant(surface, name, edit, expected) {
  test(`${surface} rejects ${name} at the affected viewport and blocks`, () => {
    const bundle = cleanBundle();
    const [frame, width] = targets[surface];
    edit(bundle.surfaces[surface].frames[frame][width]);
    const result = auditSurfaceBundle(bundle);
    assert.deepEqual(result, {
      status: 'fail',
      surfaces: {
        web: pass, mail: pass, tui: pass,
        [surface]: { status: 'fail', failures: expected.map((failure) => ({ ...failure, frame, width })) },
      },
    });
    assert.deepEqual(auditSurfaceBundle(bundle), result);
  });
}

test('a page proof with complete Web, Mail, and TUI projections passes without mutating its evidence', () => {
  const bundle = cleanBundle();
  const intro = bundle.surfaces.mail.frames.mail[640][2];
  intro.bindings.reverse();
  intro.bindings[0].value = { edition: 0, paragraphs: ['Six new books this spring.'] };
  const original = structuredClone(bundle);
  assert.deepEqual(auditSurfaceBundle(bundle), { status: 'pass', surfaces: { web: pass, mail: pass, tui: pass } });
  assert.deepEqual(bundle, original);
});

for (const surface of surfaces) {
  plant(surface, 'a missing Document Field binding', (rows) => { delete rows[0].bindings; }, [
    { check: 'missing-binding', block: 'title', field: 'issue.title' },
  ]);
  plant(surface, 'a changed typed Document Field value', (rows) => { rows[2].bindings[0].value = 0; }, [
    { check: 'altered-binding', block: 'intro', field: 'issue.featured' },
  ]);
}

plant('mail', 'a redirected binding', (rows) => { rows[0].bindings[0].field = 'issue.subtitle'; }, [
  { check: 'missing-binding', block: 'title', field: 'issue.title' },
  { check: 'unexpected-binding', block: 'title', field: 'issue.subtitle' },
]);
plant('tui', 'a changed binding fallback', (rows) => { rows[0].bindings[0].fallback = 'Other list'; }, [
  { check: 'altered-binding', block: 'title', field: 'issue.title' },
]);
plant('mail', 'a duplicate binding', (rows) => { rows[0].bindings.push(rows[0].bindings[0]); }, [
  { check: 'invalid-binding', block: 'title', field: 'issue.title' },
]);
plant('mail', 'authored reading order drift', (rows) => { [rows[1], rows[2]] = [rows[2], rows[1]]; }, [
  { check: 'reading-order', block: 'cover' }, { check: 'reading-order', block: 'intro' },
]);
plant('tui', 'an omitted bound block', (rows) => { rows.splice(2, 1); }, [
  { check: 'reading-order', block: 'intro' }, { check: 'missing-binding', block: 'intro', field: 'issue.featured' },
  { check: 'missing-binding', block: 'intro', field: 'issue.summary' },
]);
plant('web', 'a skipped heading level', (rows) => { rows[3].level = 3; }, [
  { check: 'skipped-heading-level', block: 'more' },
]);
plant('mail', 'an empty heading', (rows) => { rows[3].text = ' \n '; }, [{ check: 'empty-heading', block: 'more' }]);
plant('tui', 'a heading rendered as ordinary text', (rows) => { rows[3].kind = 'text'; }, [
  { check: 'missing-heading', block: 'more' },
]);
plant('mail', 'media without alternative text', (rows) => { delete rows[1].alt; }, [
  { check: 'missing-alt', block: 'cover' },
]);
plant('tui', 'media with retained metadata and no rendered fallback', (rows) => {
  rows[1].alt = rows[1].fallback;
  delete rows[1].fallback;
}, [{ check: 'missing-alt', block: 'cover' }]);
plant('mail', 'vertical content clipping', (rows) => { rows[2].box.content_h = rows[2].box.h + 1; }, [
  { check: 'clipped-projection', block: 'intro' },
]);
plant('tui', 'a box beyond the last terminal column', (rows) => { rows[2].box.x = 3; }, [
  { check: 'clipped-projection', block: 'intro' },
]);
plant('web', 'a zero-width projection', (rows) => { rows[1].box.w = 0; }, [
  { check: 'zero-width', block: 'cover' },
]);
plant('web', 'missing extent evidence', (rows) => { delete rows[2].box.content_w; }, [
  { check: 'incomplete', block: 'intro' },
]);

test('authored decorative media can omit alternative text on each surface', () => {
  const bundle = cleanBundle();
  bundle.surfaces.web.blocks[1].decorative = true;
  for (const { frames } of Object.values(bundle.surfaces)) {
    for (const widths of Object.values(frames)) {
      for (const rows of Object.values(widths)) {
        delete rows[1].alt;
        delete rows[1].fallback;
      }
    }
  }
  assert.equal(auditSurfaceBundle(bundle).status, 'pass');
});

test('empty input, a missing surface, and an omitted Web viewport fail closed', () => {
  const empty = auditSurfaceBundle(undefined);
  assert.equal(empty.status, 'fail');
  assert.ok(Object.values(empty.surfaces).every(({ status }) => status === 'fail'));

  const bundle = cleanBundle();
  delete bundle.surfaces.tui;
  delete bundle.surfaces.web.frames.desktop[1440];
  assert.deepEqual(auditSurfaceBundle(bundle), {
    status: 'fail',
    surfaces: {
      web: { status: 'fail', failures: [{ check: 'incomplete', block: null, frame: 'desktop', width: 1440 }] },
      mail: pass,
      tui: { status: 'fail', failures: [{ check: 'incomplete', block: null }] },
    },
  });
});
