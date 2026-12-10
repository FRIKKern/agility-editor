import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { existsSync } from 'node:fs';
import { chromeUp, findChrome, profileDir } from '../../scripts/lib/chrome.mjs';
import { loadFeelLaws, verifyFeelLaws } from '../lib/feel-laws.mjs';
import { runM1FeelProof } from './m1-feel.mjs';

describe('M1 feel laws in headless Chrome', { skip: !findChrome() }, () => {
  const port = 23500 + (process.pid % 1500);
  /** @type {Awaited<ReturnType<typeof runM1FeelProof>>} */
  let result;
  before(async () => { result = await runM1FeelProof({ port }); });

  test('LAT-1, UNDO-1, KEY-1 and SEAM-1 pass on the recorded interactions', async () => {
    const { passed, verdicts, proof, trace } = result;
    assert.deepEqual(verdicts.map(({ id, status }) => [id, status]),
      ['LAT-1', 'UNDO-1', 'KEY-1', 'SEAM-1'].map((id) => [id, 'pass']), JSON.stringify(verdicts, null, 2));
    assert.equal(passed, true);
    assert.equal(trace.cpu_throttle, 4);
    const gestures = trace.events.filter((e) => e.type === 'gesture' && e.input === 'pointer');
    assert.deepEqual(gestures.map((e) => e.action), ['move', 'resize']);
    for (const [index, gesture] of gestures.entries()) {
      const expected = structuredClone(gesture.before);
      const { h1, img } = expected.layout.frames.wide.places;
      if (index === 0) { h1.area[1]++; h1.area[3]++; }
      else img.area[3]++;
      assert.deepEqual(gesture.after, expected);
      assert.deepEqual(gesture.undo, gesture.before);
      assert.deepEqual(gesture.redo, expected);
    }
    assert.equal(trace.events.filter(({ type }) => type === 'pointer-move').length, 56);
    const { visits } = trace.events.find(({ type }) => type === 'frame-switch');
    assert.deepEqual(visits.map(({ frame }) => frame), ['wide', 'compact', 'wide']);
    for (const { boxes } of visits) assert.deepEqual(boxes.map(({ block }) => block), proof.reading_order);
    assert.equal(await chromeUp(port), false);
    assert.equal(existsSync(profileDir(port)), false);
  });

  test('the walk steps one block at a time by the canvas model: Tab and Shift+Tab, or ArrowDown and ArrowUp', () => {
    const steps = result.trace.events.filter(({ type }) => type === 'tab');
    assert.deepEqual(steps.map(({ focus, selected }) => [...focus, selected]), [
      ['img', 'p1', 'p1'], ['p1', 'h1', 'h1'], ['h1', 'p1', 'p1'], ['p1', 'img', 'img'], ['img', 'a1', 'a1'],
    ]);
    const back = [true, true, false, false, false];
    const keys = JSON.stringify(steps.map(({ key, shift_key }) => [key, shift_key]));
    assert.ok([back.map((b) => ['Tab', b]), back.map((b) => [b ? 'ArrowUp' : 'ArrowDown', b])]
      .some((expected) => JSON.stringify(expected) === keys), keys);
  });

  test('UNDO-1 rejects a split drag in that browser trace', () => {
    const { proof, trace } = structuredClone(result);
    const index = trace.events.findIndex((event) => event.type === 'gesture' && event.input === 'pointer');
    assert.ok(index >= 0);
    trace.events[index].undo_steps = 2;
    const failed = verifyFeelLaws({ proof, trace }, loadFeelLaws()).filter(({ status }) => status === 'fail');
    assert.deepEqual(failed.map(({ id }) => id), ['UNDO-1']);
    assert.deepEqual(failed[0].failures, [{ event_index: index, metric: 'undo_steps', measured: 2, threshold: 1 }]);
  });
});
