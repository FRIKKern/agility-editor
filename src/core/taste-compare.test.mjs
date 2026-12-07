import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateTasteComparison } from './taste-compare.js';

const CHILDREN = ['hero', 'intro', 'visit'];
const KIN = ['sheet', 'wide', 'compact'];
const rect = ([x, y, w, h], sx, sy) => ({ x: x * sx, y: y * sy, w: w * sx, h: h * sy });

function capture(width, height, boxes, sx = 1, sy = sx) {
  const blocks = boxes.map((area, i) => {
    const bounds = rect(area, sx, sy);
    return { id: CHILDREN[i], emphasis: [0.8, 0.4, 0.2][i],
      box: { ...bounds, content_w: bounds.w * 0.9, content_h: bounds.h * 0.9 }, bindings: [] };
  });
  blocks[0].bindings = [{ field: 'hero.image', mode: 'media', type: 'image',
    fallback: '/workshop.png', value: { src: '/entrance.png', alt: 'Workshop entrance', tags: ['entry', 'access'] } }];
  blocks[2].bindings = [{ field: 'visit.url', mode: 'link', value: '/visit' }];
  /** @type {import('./taste-compare.js').Binding[]} */
  const bindings = [{ field: 'event.number', mode: 'value', type: 'number', value: 0 }];
  return { width: width * sx, height: height * sy, unitAspect: sy / sx, blocks, bindings,
    flourishes: [{ id: 'spark', form: 'engraving', box: rect([32, 20, 48, 16], sx, sy) }] };
}

function captures(scales = [1, 1, 1]) {
  return {
    sheet: capture(800, 1120, [[120, 80, 560, 240], [120, 384, 560, 160], [120, 592, 560, 80]], scales[0]),
    wide: capture(1600, 960, [[160, 120, 640, 360], [880, 120, 560, 240], [160, 580, 640, 120]],
      scales[1], scales[1] === 1 ? 1 : scales[1] / 2),
    compact: capture(400, 800, [[24, 48, 352, 160], [24, 248, 352, 112], [24, 416, 352, 56]], scales[2]),
  };
}

function projections() {
  const target = captures([0.75, 0.1, 0.5]);
  target.wide.flourishes[0].form = 'half-block-art';
  target.compact.flourishes = [];
  return target;
}

function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

test('matches Web to Email, wide TUI and compact by kin and returns side-by-side evidence', () => {
  const web = freeze(captures());
  const target = freeze(projections());
  const result = evaluateTasteComparison(web, target);
  assert.deepEqual(result, evaluateTasteComparison(web, { compact: target.compact, ...target }));
  assert.equal(result.decision, 'use-stage-2');
  assert.deepEqual(result.comparisons.map(({ kin }) => kin), KIN);
  assert.deepEqual(result.comparisons.map(({ flourishes }) => flourishes[0]), [
    { id: 'spark', decision: 'keep', reason: 'retained-form' },
    { id: 'spark', decision: 'reinterpret', reason: 'adapted-form' },
    { id: 'spark', decision: 'omit-cleanly', reason: 'removed' },
  ]);
  for (const pair of result.comparisons) {
    assert.deepEqual(pair.issues, []);
    assert.equal(pair.decision, 'use-stage-2');
    assert.equal(pair.aspect.projection, pair.aspect.web);
    assert.ok(pair.aspect.preserved);
    assert.deepEqual(pair.readingOrder, { web: CHILDREN, projection: CHILDREN, preserved: true });
    assert.ok(pair.focalHierarchy.preserved);
    assert.equal(pair.focalHierarchy.projection[0].id, 'hero');
    assert.ok(pair.whitespaceRhythm.preserved);
  }
  assert.equal(result.comparisons[1].whitespaceRhythm.projection[0].gap, 0.05);
});

test('a reading-order stack can preserve the emphasis and pacing of a side-by-side layout', () => {
  const web = captures();
  const target = projections();
  target.wide = capture(160, 48, [[16, 2, 128, 8], [16, 12, 128, 8], [16, 26, 128, 6]]);
  target.wide.unitAspect = 0.5;
  target.wide.flourishes = [];
  const { comparisons: [, wide] } = evaluateTasteComparison(web, target);
  assert.equal(wide.decision, 'use-stage-2');
  assert.equal(wide.readingOrder.preserved, true);
  assert.equal(wide.whitespaceRhythm.projection[0].gap, 2 / 48);
});

test('aspect drift, flattened focal hierarchy and crowded whitespace ask for refinement', () => {
  const web = captures();
  const target = projections();
  target.wide.unitAspect = 1;
  target.sheet.blocks[0].emphasis = target.sheet.blocks[1].emphasis;
  target.compact.blocks[1].box.y = 104;
  const result = evaluateTasteComparison(web, target);
  const [sheet, wide, compact] = result.comparisons;
  assert.equal(result.decision, 'refine-stage-2');
  assert.equal(sheet.focalHierarchy.preserved, false);
  assert.equal(sheet.whitespaceRhythm.preserved, true);
  assert.equal(wide.aspect.preserved, false);
  assert.equal(wide.focalHierarchy.preserved, true);
  assert.equal(compact.whitespaceRhythm.preserved, false);
  assert.equal(compact.whitespaceRhythm.projection[0].gap, 0);
  for (const pair of result.comparisons) {
    assert.equal(pair.decision, 'refine-stage-2');
    assert.ok(pair.readingOrder.preserved);
    assert.deepEqual(pair.issues, []);
  }
});

test('uses normalized box area when no emphasis is supplied', () => {
  const web = captures();
  const target = projections();
  for (const { blocks } of [web.sheet, target.sheet]) for (const block of blocks) delete block.emphasis;
  const [sheet] = evaluateTasteComparison(web, target).comparisons;
  assert.deepEqual(sheet.focalHierarchy.web.map(({ id }) => id), CHILDREN);
  assert.deepEqual(sheet.focalHierarchy.web, sheet.focalHierarchy.projection);
  assert.ok(sheet.focalHierarchy.preserved);
});

test('distinguishes a decorative taste decision from a foreground obstruction', () => {
  const web = captures();
  const target = projections();
  const art = target.sheet.flourishes[0];
  art.native = false;
  let [sheet] = evaluateTasteComparison(web, target).comparisons;
  assert.equal(sheet.decision, 'refine-stage-2');
  assert.deepEqual(sheet.flourishes[0], { id: 'spark', decision: 'omit-cleanly', reason: 'unsuited-to-medium' });
  art.native = true;
  art.box = target.sheet.blocks[0].box;
  ({ comparisons: [sheet] } = evaluateTasteComparison(web, target));
  assert.equal(sheet.decision, 'rollback-to-stage-1');
  assert.deepEqual(sheet.flourishes[0], { id: 'spark', decision: 'omit-cleanly', reason: 'obscures-content' });
  assert.deepEqual(sheet.issues[0], {
    check: 'legibility', code: 'flourish-obscures-content', side: 'projection', blockId: 'hero',
  });
  art.background = true;
  ({ comparisons: [sheet] } = evaluateTasteComparison(web, target));
  assert.equal(sheet.decision, 'use-stage-2');
  art.box = { ...art.box, x: -1 };
  ({ comparisons: [sheet] } = evaluateTasteComparison(web, target));
  assert.equal(sheet.decision, 'refine-stage-2');
  assert.equal(sheet.flourishes[0].reason, 'out-of-frame');
});

test('rolls back only affected kin for measured legibility regressions, even with good visual kinship', () => {
  const web = captures();
  const target = projections();
  const { box } = target.sheet.blocks[0];
  box.content_w = box.w + 1;
  target.sheet.blocks[1].legible = false;
  target.sheet.blocks[2].box.x = target.sheet.width;
  const { decision, comparisons: [sheet, wide, compact] } = evaluateTasteComparison(web, target);
  assert.equal(decision, 'rollback-to-stage-1');
  assert.equal(sheet.decision, 'rollback-to-stage-1');
  assert.equal(wide.decision, 'use-stage-2');
  assert.equal(compact.decision, 'use-stage-2');
  assert.ok(sheet.focalHierarchy.preserved && sheet.whitespaceRhythm.preserved);
  assert.deepEqual(sheet.issues.map(({ code, blockId }) => [code, blockId]), [
    ['clipped-content', 'hero'], ['unreadable-content', 'intro'], ['clipped-content', 'visit'],
  ]);
});

test('detects authored reorder, visual-only reorder, missing blocks and overlap', () => {
  const web = captures();
  const target = projections();
  const [hero, intro, visit] = target.sheet.blocks;
  target.sheet.blocks = [intro, hero, visit];
  const [compactHero, compactIntro] = target.compact.blocks;
  [compactHero.box, compactIntro.box] = [compactIntro.box, compactHero.box];
  target.wide.blocks.pop();
  target.wide.blocks[1].box.x -= 16;
  const { comparisons: [sheet, wide, compact] } = evaluateTasteComparison(web, target);
  assert.ok(sheet.issues.some(({ code }) => code === 'changed-order'));
  assert.deepEqual(compact.readingOrder.web, compact.readingOrder.projection);
  assert.equal(compact.readingOrder.preserved, false);
  assert.equal(compact.issues[0].code, 'reversed-visual-order');
  assert.deepEqual(wide.issues.map(({ code }) => code), ['overlapping-content', 'missing-block', 'missing-binding']);
  for (const pair of [sheet, wide, compact]) assert.equal(pair.decision, 'rollback-to-stage-1');
});

test('compares binding identity, mode, fallback and resolved JSON value at each owner', () => {
  const web = captures();
  const target = projections();
  const [image] = target.sheet.blocks[0].bindings;
  image.value = { tags: ['entry', 'access'], alt: 'Workshop entrance', src: '/entrance.png' };
  assert.equal(evaluateTasteComparison(web, target).decision, 'use-stage-2');
  image.value.tags.reverse();
  target.sheet.bindings[0].value = '0';
  target.wide.blocks[0].bindings[0].mode = 'text';
  delete target.compact.blocks[0].bindings[0].fallback;
  target.compact.blocks[1].bindings = target.compact.blocks[2].bindings.splice(0);
  const result = evaluateTasteComparison(web, target);
  assert.equal(result.decision, 'rollback-to-stage-1');
  const [sheet, wide, compact] = result.comparisons;
  for (const pair of result.comparisons) {
    assert.equal(pair.decision, 'rollback-to-stage-1');
    assert.ok(pair.readingOrder.preserved);
    assert.ok(pair.issues.every(({ check }) => check === 'bindings'));
  }
  assert.deepEqual(sheet.issues.map(({ field }) => field), ['event.number', 'hero.image']);
  assert.equal(wide.issues[0].code, 'changed-binding');
  assert.deepEqual(compact.issues.map(({ code, blockId }) => [code, blockId]), [
    ['changed-binding', 'hero'], ['added-binding', 'intro'], ['missing-binding', 'visit'],
  ]);
});

test('empty, missing and malformed evidence fails closed', () => {
  const empty = evaluateTasteComparison(null, null);
  assert.equal(empty.decision, 'rollback-to-stage-1');
  for (const pair of empty.comparisons) assert.equal(pair.issues.length, 2);

  const web = captures();
  web.sheet.height = 0;
  const target = projections();
  delete target.compact;
  target.sheet.blocks.push(target.sheet.blocks[0]);
  target.wide.blocks[0].box.content_h = 0;
  target.wide.blocks[0].bindings.push({ field: 'hero.image' }, { field: 'unsafe.__proto__' });
  const invalid = evaluateTasteComparison(web, target);
  assert.equal(invalid.decision, 'rollback-to-stage-1');
  assert.deepEqual(invalid.comparisons.map(({ issues }) => issues.map(({ code, side }) => [code, side])), [
    [['incomplete-snapshot', 'web'], ['invalid-block-id', 'projection']],
    [['invalid-content-box', 'projection'], ['duplicate-binding', 'projection'], ['invalid-binding', 'projection']],
    [['incomplete-snapshot', 'projection'], ...CHILDREN.map(() => ['missing-block', 'projection']),
      ...CHILDREN.map(() => ['missing-binding', 'projection'])],
  ]);
});
