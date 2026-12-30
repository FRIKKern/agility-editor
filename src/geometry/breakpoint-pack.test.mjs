import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { packBreakpoint, packBreakpoints } from './breakpoint-pack.js';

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
