import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateFoldBudget, TIER1_FOLD_VIEWPORTS } from './fold-budget.js';

/** @typedef {import('./fold-budget.js').FoldBlock} FoldBlock */
/** @typedef {ReturnType<typeof evaluateFoldBudget>} Report */

const web = TIER1_FOLD_VIEWPORTS[0];
const tui = TIER1_FOLD_VIEWPORTS[5];

/** @param {string} id @param {string} type @param {number} x @param {number} y
 * @param {number} width @param {number} height @param {Partial<FoldBlock>} [metadata]
 */
const block = (id, type, x, y, width, height, metadata) => ({ id, type, x, y, width, height, ...metadata });

/** @param {Report} report */
const findings = (report) => report.findings.map(({ code, path, blockId }) => [code, path, blockId]);

for (const viewport of [web, TIER1_FOLD_VIEWPORTS[4], tui]) {
  const { surface, width, height } = viewport;
  test(`${surface} ${width}x${height} accepts the fold edge and flags content one unit past it`, () => {
    const targetWidth = Math.floor(width / 4);
    const targetHeight = surface === 'tui' ? 2 : 44;
    const blocks = [
      block('intro', 'hero', 0, 0, width, Math.floor(height / 2)),
      block('title', 'heading', 0, 0, targetWidth, targetHeight, { level: 1 }),
      block('start', 'action', width - targetWidth, height - targetHeight, targetWidth, targetHeight),
    ];
    const exact = evaluateFoldBudget(viewport, blocks);
    assert.equal(exact.surface, surface);
    assert.equal(exact.unit, surface === 'tui' ? 'cell' : 'px');
    assert.deepEqual(exact.firstScreen, { x: 0, y: 0, width, height });
    assert.equal(exact.foldY, height);
    assert.deepEqual(exact.heroes, [{ id: 'intro', visibility: 'full', visibleFraction: 1 }]);
    assert.deepEqual(exact.headings, [{ id: 'title', visibility: 'full', visibleFraction: 1, primary: true }]);
    assert.deepEqual(exact.actions, [
      { id: 'start', visibility: 'full', visibleFraction: 1, primary: true, reachable: true },
    ]);
    assert.deepEqual(exact.findings, []);

    const past = evaluateFoldBudget(viewport, [blocks[0], { ...blocks[1], y: height },
      { ...blocks[2], y: blocks[2].y + 1 }]);
    assert.equal(past.headings[0].visibility, 'outside');
    assert.equal(past.actions[0].visibility, 'clipped');
    assert.equal(past.actions[0].visibleFraction, (targetHeight - 1) / targetHeight);
    assert.equal(past.actions[0].reachable, false);
    assert.deepEqual(findings(past), [
      ['buried-primary-heading', 'blocks[1]', 'title'], ['unreachable-primary-cta', 'blocks[2]', 'start'],
    ]);

    const crowded = evaluateFoldBudget(viewport, [block('copy', 'paragraph', 0, 0, width, height + 1)]);
    assert.deepEqual(crowded.density, { ratio: 1, limit: 0.75 });
    assert.deepEqual(findings(crowded), [['overcrowded-first-screen', 'firstScreen', undefined]]);
  });
}

test('hero visibility measures both axes and accepts exactly half its area', () => {
  const report = evaluateFoldBudget(web, [
    block('half', 'hero', -50, 10, 100, 60),
    block('quarter', 'hero', -50, -30, 100, 60),
    block('past', 'hero', 0, 720, 100, 60),
    block('hidden', 'hero', 0, 0, 100, 60, { visible: false }),
  ]);
  assert.deepEqual(report.heroes, [
    { id: 'half', visibility: 'clipped', visibleFraction: 0.5 },
    { id: 'quarter', visibility: 'clipped', visibleFraction: 0.25 },
    { id: 'past', visibility: 'outside', visibleFraction: 0 },
    { id: 'hidden', visibility: 'outside', visibleFraction: 0 },
  ]);
  assert.deepEqual(findings(report), [
    ['hero-visibility', 'blocks[1]', 'quarter'], ['hero-visibility', 'blocks[2]', 'past'],
    ['hero-visibility', 'blocks[3]', 'hidden'],
  ]);
  assert.equal(report.density.ratio, 0);
});

test('primary heading falls back to the first eligible level one, then the first eligible heading', () => {
  const eyebrow = block('eyebrow', 'heading', 0, 0, 160, 28, { level: 2 });
  const ignored = block('nav-title', 'heading', 0, 28, 160, 28, { level: 1, primary: false });
  const title = block('title', 'heading', 0, 700, 250, 28, { level: 1 });
  const next = block('next', 'heading', 0, 728, 250, 28, { level: 1 });
  const report = evaluateFoldBudget(web, [eyebrow, ignored, title, next]);
  assert.deepEqual(report.headings.map(({ primary }) => primary), [false, false, true, false]);
  assert.equal(report.headings[2].visibleFraction, 20 / 28);
  assert.deepEqual(findings(report), [['buried-primary-heading', 'blocks[2]', 'title']]);
  assert.equal(evaluateFoldBudget(web, [ignored, eyebrow]).headings[1].primary, true);
  assert.equal(evaluateFoldBudget(web, [ignored]).headings[0].primary, false);
});

test('a screen at the density limit passes and each additional occupied cell counts', () => {
  const copy = block('copy', 'paragraph', 0, 0, 80, 18);
  const additional = block('extra', 'text', 79, 18, 1, 1);
  const at = evaluateFoldBudget(tui, [copy]);
  assert.deepEqual(at.density, { ratio: 0.75, limit: 0.75 });
  assert.deepEqual(at.findings, []);
  const past = evaluateFoldBudget(tui, [copy, additional]);
  assert.ok(Math.abs(past.density.ratio - 1441 / 1920) <= Number.EPSILON);
  assert.deepEqual(findings(past), [['overcrowded-first-screen', 'firstScreen', undefined]]);
});
