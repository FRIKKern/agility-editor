import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { before, describe, test } from 'node:test';
import { chromeUp, findChrome, profileDir } from '../../scripts/lib/chrome.mjs';
import { checkMutations, judge, LAWS } from '../judge.mjs';
import { FIVE_WIDTHS, measureM1Parity, withM1Chrome } from './m1-parity.mjs';

describe('M1 live page and editor canvas in headless Chrome', { skip: !findChrome() }, () => {
  const port = 22000 + (process.pid % 1500);
  /** @type {Awaited<ReturnType<typeof measureM1Parity>>} */
  let proof;

  before(async () => {
    proof = await withM1Chrome(port, () => measureM1Parity({ port }));
    assert.equal(await chromeUp(port), false);
    assert.equal(existsSync(profileDir(port)), false);
  });

  test('all laws and five widths pass with at most one pixel of drift', (t) => {
    const { snapshot, bundle } = proof;
    assert.deepEqual(bundle.laws.map(({ id }) => id), LAWS);
    assert.deepEqual(bundle.laws.filter(({ status }) => status !== 'pass'), []);
    assert.equal(bundle.status, 'pass', JSON.stringify(bundle.diffs));
    assert.equal(bundle.diffs.length, 5);
    assert.deepEqual(bundle.diffs.map(({ width }) => width), [320, 480, 768, 1280, 1440]);
    const drift = bundle.diffs.map(({ width, changed_px }) => [width, changed_px]);
    t.diagnostic(`changed_px by width: ${JSON.stringify(drift)}`);
    assert.ok(bundle.diffs.every(({ changed_px }) => changed_px <= 1));

    assert.deepEqual(snapshot.reading_order, ['h1', 'p1', 'img', 'a1']);
    for (const { name, w, h } of FIVE_WIDTHS) {
      for (const frames of [snapshot.frames, snapshot.canvas_frames]) {
        const measurement = frames[name][w];
        assert.deepEqual(measurement.viewport, { w, h });
        assert.equal(measurement.cols, name === 'compact' ? 8 : 24);
        assert.ok(measurement.scroll_w <= w);
        assert.deepEqual(measurement.boxes.map(({ block }) => block), snapshot.reading_order);
        const image = measurement.boxes.find(({ block }) => block === 'img');
        assert.deepEqual(image.focal, { x: 0.5, y: name === 'compact' ? 0.5 : 0.4 });
        const expectedCrop = { x: 0, y: image.focal.y / 4, w: 1, h: 0.75 };
        for (const [axis, expected] of Object.entries(expectedCrop)) {
          assert.ok(Math.abs(image.crop[axis] - expected) < 0.001, `${w}px crop ${axis}: ${image.crop[axis]}`);
        }
      }
    }

    assert.deepEqual([...new Set(bundle.contrast.map(({ where }) => where))].sort(), ['a1', 'h1', 'img', 'p1']);
    for (const { fg, bg, min, ratio, where } of bundle.contrast) {
      assert.match(fg, /^#[a-f0-9]{6}$/);
      assert.match(bg, /^#[a-f0-9]{6}$/);
      assert.equal(min, where === 'h1' ? 4.5 : 7);
      assert.ok(ratio >= min, `${where}: ${ratio} under ${min}`);
    }
  });

  test('a 3px shift in one measured live box fails parity alone', () => {
    const drifted = structuredClone(proof.snapshot);
    drifted.frames.wide[1280].boxes[0].x += 3;
    const bundle = judge(drifted);
    assert.equal(bundle.status, 'fail');
    assert.ok(bundle.laws.every(({ status }) => status === 'pass'));
    assert.ok(bundle.diffs.some(({ width, changed_px }) => width === 1280 && changed_px > 1));
  });
});

test('the clean snapshot passes and every seeded fault fails only its law', () => {
  const { names, problems } = checkMutations(join(import.meta.dirname, '..', 'mutations'));
  assert.deepEqual(problems, []);
  assert.deepEqual(names, ['clean', ...LAWS].sort());
});
