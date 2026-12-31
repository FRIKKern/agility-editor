import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';

/** @template T @param {T} value @returns {T} */
function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
import {
  ASPECT_KINSHIP, evaluateKinship, packBreakpoint, packBreakpoints, TIER1_VIEWPORTS,
} from './breakpoint-pack.js';

test('wide kin retain the authored split while the sheet and compact kin stack in reading order', () => {
  const { frames, kinship } = packBreakpoints(createM1Page());
  assert.deepEqual(kinship, [
    { id: 'wide', members: ['web-1280', 'tui-160x48'], issues: [], ok: true },
    { id: 'sheet', members: ['email-600', 'web-768'], issues: [], ok: true },
    { id: 'compact', members: ['web-360', 'email-375', 'tui-80x24'], issues: [], ok: true },
  ]);
  for (const index of [0, 5]) {
    const { bounds, boxes: [, text, figure] } = frames[index];
    assert.equal(text.y, figure.y);
    assert.ok(text.x + text.width < figure.x);
    assert.ok(Math.abs(text.width / bounds.width - 10 / 24) < 1 / bounds.width);
    assert.deepEqual(figure.focal, [0.5, 0.4]);
  }
  for (const index of [1, 2, 3, 4, 6, 7]) {
    const { bounds, boxes } = frames[index];
    assert.ok(boxes.every(({ x, width }) => x === bounds.x && width === bounds.width));
    assert.ok(boxes.slice(1).every(({ y }, i) => y === boxes[i].y + boxes[i].height));
  }
  assert.deepEqual(frames[1].bounds, { x: 84, y: 0, width: 600, height: 700 });
  assert.deepEqual(frames[2].boxes[2].focal, [0.5, 0.5]);
});

test('mail and email resolve to the same sheet and honor insets and an optional height budget', () => {
  const section = createM1Page();
  for (const width of [600, 375]) {
    const viewport = freeze({ width, height: 70, insets: { left: 12, right: 8, top: 5, bottom: 10 } });
    const email = packBreakpoint(section, { ...viewport, surface: 'email' });
    assert.deepEqual(packBreakpoint(section, { ...viewport, surface: 'mail' }), email);
    assert.equal(email.viewport.surface, 'email');
    assert.deepEqual(email.bounds, { width: width - 20, height: 55, x: 12, y: 5 });
    assert.equal(email.ok, false);
    assert.ok(email.issues.some(({ code }) => code === 'vertical-spill'));
  }
});

test('detects viewport overflow and a locally starved split column', () => {
  const section = createM1Page();
  section.blocks[1].text = 'x'.repeat(70);
  const pack = packBreakpoints(section);
  const [wide, sheet, compact] = pack.frames;
  assert.deepEqual(wide.issues.map(({ code, blockId }) => [code, blockId]), [
    ['horizontal-overflow', 'p1'], ['column-starvation', 'p1'],
  ]);
  assert.equal(wide.issues[0].delta, wide.boxes[1].requiredWidth - wide.boxes[1].width);
  assert.equal(sheet.ok, true);
  assert.deepEqual(compact.issues.map(({ code, delta }) => [code, delta]), [['horizontal-overflow', 200]]);
  assert.equal(pack.kinship[0].ok, false);
  assert.equal(pack.kinship[1].ok, true);
  assert.equal(pack.kinship[2].ok, false);
  assert.equal(pack.ok, false);
});

test('grows wrapped rows together and reports vertical spill on the middle TUI viewport', () => {
  const section = createM1Page();
  section.blocks[1].text = Array.from({ length: 30 }, () => 'one line').join('\n');
  const pack = packBreakpoints(section);
  const frame = pack.frames[6];
  assert.equal(frame.boxes[1].height, 30);
  assert.equal(frame.boxes[2].y, frame.boxes[1].y + 30);
  assert.equal(frame.ok, false);
  assert.ok(pack.issues.some(({ code, viewportId, delta }) => code === 'vertical-spill'
    && viewportId === 'tui-100x32' && delta === 1));
  const [wide, , , , , terminal] = pack.frames;
  assert.ok(wide.boxes[1].height >= 600);
  assert.equal(terminal.boxes[1].y, terminal.boxes[2].y);
  assert.ok(terminal.boxes[3].y >= terminal.boxes[1].y + terminal.boxes[1].height);
});

test('each kinship group reports a changed structure even when the ids stay in authored order', () => {
  const frames = packBreakpoints(createM1Page()).frames;
  for (const [index, group] of [[5, 'wide'], [1, 'sheet'], [7, 'compact']]) {
    const candidate = structuredClone(frames);
    const { viewport, boxes } = candidate[index];
    boxes[2].y = group === 'wide' ? boxes[1].y + boxes[1].height : boxes[1].y;
    const reports = evaluateKinship(freeze(candidate));
    const divergence = reports.flatMap(({ issues }) => issues).filter(({ code }) => code === 'kinship-divergence');
    assert.deepEqual(divergence.map(({ path }) => path), [`kinship.${group}.${viewport.id}`]);
    assert.equal(reports.find(({ id }) => id === group).ok, false);
  }
  assert.ok(evaluateKinship(frames.slice(0, 1)).every(({ ok }) => !ok));
});

test('wide kin flag a changed split proportion after allowing for track rounding', () => {
  const { frames } = packBreakpoints(createM1Page());
  frames[5].boxes[2].width /= 2;
  const [wide, sheet, compact] = evaluateKinship(frames);
  assert.deepEqual(wide.issues.map(({ code }) => code), ['kinship-divergence']);
  assert.ok(sheet.ok && compact.ok);
});

test('packs frozen inputs and detaches placements, viewports and kinship members', () => {
  const section = freeze(createM1Page());
  const before = structuredClone(section);
  const viewport = freeze(/** @type {const} */ ({ surface: 'mail', width: 375, insets: { right: 10 } }));
  const expected = packBreakpoint(section, viewport);
  const result = packBreakpoints(section);
  result.frames[0].boxes[2].focal[0] = 0;
  result.frames[0].boxes[2].area[0] = 42;
  result.frames[0].viewport.width = 1;
  result.kinship[0].members.pop();
  assert.deepEqual(section, before);
  assert.deepEqual(result.frames[5].boxes[2].focal, [0.5, 0.4]);
  assert.equal(TIER1_VIEWPORTS[0].width, 1280);
  assert.deepEqual(ASPECT_KINSHIP.wide, ['web-1280', 'tui-160x48']);
  assert.deepEqual(packBreakpoint(section, viewport), expected);
});

test('derives a stack and places previously unplaced ids without losing their order', () => {
  const section = createM1Page();
  section.layout.frames.compact = { cols: 8 };
  section.blocks.splice(1, 0, { id: '__proto__', type: 'paragraph', text: 'More context' });
  const { frames } = packBreakpoints(section);
  for (const { boxes } of frames) assert.deepEqual(boxes.map(({ id }) => id), ['h1', '__proto__', 'p1', 'img', 'a1']);
  assert.ok(frames[0].boxes[1].y >= frames[0].boxes[4].y + frames[0].boxes[4].height);
  assert.ok(frames[2].boxes[1].y < frames[2].boxes[2].y);
  assert.throws(() => packBreakpoints({ ...section, blocks: [] }), /expected section blocks/);
  assert.throws(() => packBreakpoint(section, { surface: 'tui', width: 80, height: 25 }), /Tier-1 viewport/);
});
