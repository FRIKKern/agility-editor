// The stricter input rules each fire: partial or odd recordings are errors, never passes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHECKS } from "./check.mjs";

const lat = { cpu_throttle: 4, threshold: { p95: 0, p99: 1 } };
const ev = { input_frame: 0, present_frame: 1 };

test("LAT needs a law throttle of 4 or more", () => {
  const law = { threshold: lat.threshold };
  const data = { cpu_throttle: 1, gestures: [{ events: [ev] }] };
  assert.throws(() => CHECKS["frames-missed"](data, law), /cpu_throttle of 4/);
});

test("KEY-1 refuses an input that is neither pointer nor keyboard", () => {
  const g = (name, input) => ({ name, input, before: { a: 1 }, after: { a: 2 } });
  const gestures = [g("p", "pointer"), g("t", "touch")];
  assert.throws(() => CHECKS["keyboard-twin"]({ gestures }), /neither pointer nor keyboard/);
});

test("SEAM-1 refuses a repeated box id", () => {
  const b = { id: "a", x: 0, y: 0, w: 1, h: 1 };
  const t = { name: "t", before: [b, b], editing: [b], after: [b] };
  assert.throws(() => CHECKS["seam-still"]({ transitions: [t] }), /box id repeats/);
});

test("GRAB-1 needs two samples and pointer movement, but a drag may end where it began", () => {
  const s = (x) => ({ pointer_x: x, pointer_y: 0, block_x: x - 5, block_y: 0 });
  assert.throws(() => CHECKS["grab-offset"]({ drags: [{ samples: [s(0)] }] }), /fewer than two samples/);
  assert.throws(() => CHECKS["grab-offset"]({ drags: [{ samples: [s(0), s(0)] }] }), /never moved/);
  assert.deepEqual(CHECKS["grab-offset"]({ drags: [{ samples: [s(0), s(20), s(0)] }] }), []);
});

test("SNAP-2 refuses a gap that disagrees with the tracks, and a line that is not whole", () => {
  const grid = (gap, line) => ({ grids: [{ col_start: [0, 50], col_end: [40, 90], gap,
    cases: [{ line, d: 0, lo: 1, hi: 3, landed: line }] }] });
  assert.throws(() => CHECKS["snap-step"](grid(4, 1)), /not ascending, positive and gapped/);
  assert.throws(() => CHECKS["snap-step"](grid(10, 1.5)), /not whole/);
  assert.deepEqual(CHECKS["snap-step"](grid(10, 1)), []);
});

test("MOTION-1 needs at least two frames", () => {
  const t = { name: "t", reduced_motion: true, frames: [{ progress: 1 }] };
  assert.throws(() => CHECKS["reduced-motion-still"]({ transitions: [t] }), /fewer than two frames/);
});
