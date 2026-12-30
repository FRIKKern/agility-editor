import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyParity } from './parity.mjs';

const measure = () => ({ boxes: [
  { block: 'title', x: 16, y: 16, w: 272, h: 40 },
  { block: 'intro', x: 16, y: 72, w: 272, h: 72 },
] });
const frames = () => ({
  phone: { 320: measure(), 480: measure() },
  tablet: { 768: measure() },
  desktop: { 1280: measure(), 1440: measure() },
});

test('parity matches block ids and reports the largest absolute coordinate delta per frame and width', () => {
  const canvas = frames();
  const live = frames();
  live.phone[320].boxes[0].x -= 1;
  live.phone[320].boxes[0].y += 0.5;
  live.phone[320].boxes.reverse();
  live.phone[480].boxes[1].y += 0.75;
  live.tablet[768].boxes[0].w -= 1;
  live.desktop[1280].boxes[1].h += 0.25;
  assert.deepEqual(verifyParity(canvas, live), {
    complete: true,
    status: 'pass',
    diffs: [
      { frame: 'phone', width: 320, changed_px: 1 },
      { frame: 'phone', width: 480, changed_px: 0.75 },
      { frame: 'tablet', width: 768, changed_px: 1 },
      { frame: 'desktop', width: 1280, changed_px: 0.25 },
      { frame: 'desktop', width: 1440, changed_px: 0 },
    ],
  });

  live.desktop[1280].boxes[1].h += 1;
  const drift = verifyParity(canvas, live);
  assert.equal(drift.complete, true);
  assert.equal(drift.status, 'fail');
  assert.deepEqual(drift.diffs[3], { frame: 'desktop', width: 1280, changed_px: 1.25 });
});

test('parity fails when either surface has a missing or extra block', () => {
  const edits = {
    missing: (boxes) => boxes.pop(),
    extra: (boxes) => boxes.push({ ...boxes[0], block: 'extra' }),
    replaced: (boxes) => { boxes[0].block = 'different'; },
  };
  for (const edit of Object.values(edits)) {
    const changed = frames();
    edit(changed.phone[480].boxes);
    for (const [canvas, live] of [[changed, frames()], [frames(), changed]]) {
      const result = verifyParity(canvas, live);
      assert.equal(result.status, 'fail');
      assert.equal(result.complete, false);
      assert.deepEqual(result.diffs.map(({ width }) => width), [320, 768, 1280, 1440]);
    }
  }
});

test('parity requires five distinct paired widths and rejects any unpaired width', () => {
  assert.deepEqual(verifyParity({}, {}), { complete: false, status: 'fail', diffs: [] });
  const repeated = frames();
  repeated.tablet[320] = repeated.desktop[1440];
  delete repeated.desktop[1440];
  const result = verifyParity(repeated, repeated);
  assert.equal(result.diffs.length, 5);
  assert.equal(result.status, 'fail');

  const extra = frames();
  extra.desktop[1600] = measure();
  assert.equal(verifyParity(frames(), extra).status, 'fail');
  assert.equal(verifyParity(extra, frames()).status, 'fail');
});

test('parity requires nonempty boxes with unique ids and measurable coordinates', () => {
  const edits = {
    empty: (boxes) => { boxes.length = 0; },
    duplicate: (boxes) => { boxes[1].block = boxes[0].block; },
    'invalid coordinate': (boxes) => { boxes[0].x = NaN; },
    'invalid dimensions': (boxes) => { boxes[0].w = -1; },
  };
  for (const [name, edit] of Object.entries(edits)) {
    const changed = frames();
    edit(changed.tablet[768].boxes);
    assert.equal(verifyParity(changed, changed).status, 'fail', name);
  }
});
