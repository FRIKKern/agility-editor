// Change one measurement at a time and compare with hand-calculated outcomes from feel/laws.json.
// These synthetic recordings exercise the scorers. They do not capture frames, drive input or measure layout.
import { deepEqual, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { CHECKS } from '../../feel/check.mjs';

test('LAT-2 checks both percentiles for each typing run and needs a later presentation frame', () => {
  const law = { cpu_throttle: 4, threshold: { p95: 0, p99: 1 } };
  const run = (late, missed) => ({
    events: Array.from({ length: 20 }, (_, i) => ({
      input_frame: 4 * i, present_frame: 4 * i + 1 + (i < late ? missed : 0),
    })),
  });
  const score = sample => CHECKS['frames-missed']({ cpu_throttle: 4, gestures: [run(0, 0), sample] }, law);
  // The 19th and 20th ordered samples give p95 and p99 respectively.
  deepEqual(score(run(1, 1)), []);
  deepEqual(score(run(2, 1)), ['gesture 1: missed frames p95=1 p99=1']);
  deepEqual(score(run(1, 2)), ['gesture 1: missed frames p95=0 p99=2']);
  throws(() => score(run(1, -1)), /frame presented before its input/);
});

test('SNAP-1 checks both z and row count even when the area matches', () => {
  const recorded = { area: '1 / 2 / 3 / 5', z: 2, rows: 3 };
  const score = change => CHECKS['replay-lands']({ replays: [{ recorded, replayed: { ...recorded, ...change } }] });
  deepEqual(score({}), []);
  deepEqual(score({ z: 1 }), ['replay 0: z 1 != 2']);
  deepEqual(score({ rows: 4 }), ['replay 0: rows 4 != 3']);
});

test('ROW-1 allows half a pixel but catches a larger difference in the last row', () => {
  const score = last => CHECKS['rows-uniform']({ drags: [{ rows_after_normalize: [20, 20, last] }] });
  deepEqual(score(20.5), []);
  deepEqual(score(20.75), ['drag 0: rows differ by 0.75 px after normalizing']);
});

test('ROW-2 rounds to the nearest row after subtracting half the gap', () => {
  const score = (d, rows) => CHECKS['rows-from-pixels']({ moves: [{ pitch: 20, gap: 4, d, rows }] });
  // 11px gives 9/20 of a pitch. 13px gives 11/20.
  deepEqual(score(11, 0), []);
  deepEqual(score(13, 1), []);
  deepEqual(score(11, 1), ['move 0: moved 1 rows, the rule says 0']);
  deepEqual(score(13, 0), ['move 0: moved 0 rows, the rule says 1']);
});

test('GRAB-1 catches a two-pixel vertical slip during an otherwise steady drag', () => {
  const score = y => CHECKS['grab-offset']({ drags: [{ samples: [
    { pointer_x: 10, pointer_y: 20, block_x: 5, block_y: 12 },
    { pointer_x: 20, pointer_y: 30, block_x: 15, block_y: y },
    { pointer_x: 30, pointer_y: 40, block_x: 25, block_y: 32 },
  ] }] });
  deepEqual(score(23), []);
  deepEqual(score(24), ['drag 0: the grab offset moved in 1 samples']);
});

test('STRESS-1 checks horizontal clipping, unpinned overlap and sideways scrolling separately', () => {
  const names = ['text+40%', 'heading-3x', 'rtl', 'zoom-200', 'missing-image'];
  const score = edit => {
    const cases = names.map(name => ({
      name, viewport_w: 320, scroll_w: 320, boxes: [
        { id: 'a', x: 0, y: 0, w: 100, h: 20, content_w: 100, content_h: 20 },
        { id: 'b', x: 110, y: 0, w: 100, h: 20, content_w: 90, content_h: 20 },
      ],
    }));
    edit(cases[2]);
    return CHECKS['stress-holds']({ cases });
  };
  deepEqual(score(() => {}), []);
  deepEqual(score(c => { c.boxes[0].content_w = 101; }), ['case rtl: a is clipped']);
  deepEqual(score(c => { c.boxes[1].x = 99; }), ['case rtl: a overlaps b']);
  deepEqual(score(c => { c.scroll_w = 321; }), ['case rtl: scrolls sideways (321 > 320)']);
});

test('MOTION-1 requires reduced motion and only the two endpoints', () => {
  const score = (progress, reduced_motion = true) => CHECKS['reduced-motion-still']({
    transitions: [{ reduced_motion, frames: [{ progress: 0 }, { progress }, { progress: 1 }] }],
  });
  deepEqual(score(1), []);
  deepEqual(score(-0.1), ['transition 0: overshoots outside 0..1']);
  deepEqual(score(1.1), ['transition 0: overshoots outside 0..1']);
  throws(() => score(1, false), /not recorded under reduced motion/);
});
