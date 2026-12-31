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

test('explicit primary marks win, and each primary is checked', () => {
  const report = evaluateFoldBudget(web, [
    block('default-title', 'heading', 0, 0, 200, 28, { level: 1 }),
    block('nav', 'link', 0, 28, 80, 20),
    block('title', 'heading', 0, 48, 200, 28, { primary: true }),
    block('signup', 'button', 0, 76, 80, 44, { primary: true }),
    block('other-title', 'heading', 0, 120, 200, 28, { primary: true, visible: false }),
    block('continue', 'action', 1200, 120, 90, 44, { primary: true }),
  ]);
  assert.deepEqual(report.headings.map(({ primary }) => primary), [false, true, true]);
  assert.deepEqual(report.actions.map(({ primary, reachable }) => [primary, reachable]), [
    [false, true], [true, true], [true, false],
  ]);
  assert.deepEqual(findings(report), [
    ['buried-primary-heading', 'blocks[4]', 'other-title'], ['unreachable-primary-cta', 'blocks[5]', 'continue'],
  ]);
});

test('opted-out links stay secondary and disabled CTAs stay unreachable', () => {
  const nav = block('nav', 'link', 0, 0, 12, 1, { primary: false });
  const report = evaluateFoldBudget(tui, [nav, block('next', 'button', 0, 1, 12, 1, { interactive: false }),
    block('help', 'action', 0, 2, 12, 1)]);
  assert.deepEqual(report.actions.map(({ primary, reachable }) => [primary, reachable]), [
    [false, true], [true, false], [false, true],
  ]);
  assert.equal(report.actions[1].visibility, 'full');
  assert.deepEqual(findings(report), [['unreachable-primary-cta', 'blocks[1]', 'next']]);
  assert.deepEqual(evaluateFoldBudget(tui, [nav]).findings, []);
});

test('edge contact and collapsed width or height leave no visible area', () => {
  const report = evaluateFoldBudget(tui, [
    block('left', 'heading', -12, 0, 12, 1), block('right', 'heading', 80, 0, 12, 1),
    block('top', 'heading', 0, -2, 12, 2), block('bottom', 'heading', 0, 24, 12, 1),
    block('collapsed-width', 'heading', 0, 0, 0, 1), block('collapsed-height', 'heading', 0, 0, 12, 0),
  ]);
  assert.deepEqual(report.headings.map(({ visibility }) => visibility), Array(6).fill('outside'));
  assert.equal(report.density.ratio, 0);
  assert.deepEqual(findings(report), [['buried-primary-heading', 'blocks[0]', 'left']]);
});

test('the mail sheet and viewport insets bound visibility and reading density', () => {
  const viewport = /** @type {const} */ ({ surface: 'mail', width: 720, height: 480,
    insets: { left: 20, right: 40, top: 10, bottom: 20 } });
  const report = evaluateFoldBudget(viewport, [
    block('title', 'heading', 20, 0, 60, 30),
    block('cta', 'link', 80, 440, 60, 20),
    block('after', 'paragraph', 50, 460, 600, 200),
  ]);
  assert.deepEqual(report.firstScreen, { x: 50, y: 10, width: 600, height: 450 });
  assert.equal(report.foldY, 460);
  assert.equal(report.headings[0].visibleFraction, 0.5 * (20 / 30));
  assert.equal(report.actions[0].reachable, true);
  assert.ok(Math.abs(report.density.ratio - 1800 / 270000) <= Number.EPSILON);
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

test('frozen input yields independent results', () => {
  const viewport = Object.freeze({ ...tui, insets: Object.freeze({ right: 1, bottom: 1 }) });
  const blocks = Object.freeze([
    Object.freeze(block('next', 'action', 76, 22, 4, 2)),
    Object.freeze(block('intro', 'heading', 0, 0, 10, 1)),
  ]);
  const first = evaluateFoldBudget(viewport, blocks);
  const second = evaluateFoldBudget(viewport, blocks);
  assert.deepEqual(first, second);
  assert.equal(first.actions[0].visibleFraction, 3 / 8);
  first.actions[0].reachable = true;
  first.findings.length = 0;
  first.firstScreen.width = 1;
  assert.deepEqual(second, evaluateFoldBudget(viewport, blocks));
  assert.equal(blocks[0].width, 4);
});

test('empty, ambiguous and invalid geometry throws instead of passing the budget', () => {
  const title = block('title', 'heading', 0, 0, 12, 1);
  assert.throws(() => evaluateFoldBudget(tui, []), /at least one fold block/);
  assert.throws(() => evaluateFoldBudget(tui, [title, title]), /unique, nonempty ids/);
  assert.throws(() => evaluateFoldBudget(tui, [{ ...title, id: ' ' }]), /unique, nonempty ids/);
  assert.throws(() => evaluateFoldBudget(tui, [{ ...title, type: '' }]), /need a type/);
  assert.throws(() => evaluateFoldBudget(tui, [{ ...title, y: 0.5 }]), /whole cells/);
  assert.throws(() => evaluateFoldBudget(tui, [{ ...title, x: Number.MAX_SAFE_INTEGER }]), /whole cells/);
  assert.throws(() => evaluateFoldBudget(web, [{ ...title, height: -1 }]), /bounds in pixels/);
  assert.throws(() => evaluateFoldBudget(web, [{ ...title, width: Infinity }]), /bounds in pixels/);
  assert.throws(() => evaluateFoldBudget(web, [{ ...title, y: NaN }]), /bounds in pixels/);
  const invalidFlag = { ...title, reading: /** @type {any} */ ('yes') };
  assert.throws(() => evaluateFoldBudget(web, [invalidFlag]), /reading must be a boolean/);
  const unbounded = /** @type {any} */ ({ surface: 'mail', width: 600 });
  assert.throws(() => evaluateFoldBudget(unbounded, [title]), /needs a viewport height/);
  assert.throws(() => evaluateFoldBudget({ ...tui, insets: { top: 24 } }, [title]), /must leave room/);
});
