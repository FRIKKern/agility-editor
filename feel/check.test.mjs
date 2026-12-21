// check.test.mjs — the feel-law checker must pass the corpus and fail every
// plant by id. Each case plants one defect in a temp copy of this folder.
//
//   node --test feel/check.test.mjs   (Node 22 will not take a bare folder)

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync, copyFileSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkAll } from "./check.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const registered = JSON.parse(readFileSync(join(here, "laws.json"), "utf8"));
const laws = registered.filter((l) => l.id !== "A11Y-1");
const failing = (root) => checkAll(root).filter((v) => !v.ok).map((v) => v.id);

function cli(root) {
  const r = spawnSync(process.execPath, [join(here, "check.mjs"), "--root", root], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
}

function inCopy(fn) {
  const root = mkdtempSync(join(tmpdir(), "feel-"));
  cpSync(here, root, { recursive: true });
  try {
    fn(root);
  } finally {
    rmSync(root, { recursive: true });
  }
}

test("the corpus holds all 13 laws and check.mjs exits 0", () => {
  assert.deepEqual(laws.map((l) => l.id), ["LAT-1", "LAT-2", "UNDO-1", "KEY-1", "SNAP-1", "SEAM-1",
    "SNAP-2", "ROW-1", "ROW-2", "GRAB-1", "STRESS-1", "MOTION-1", "TYPE-1"]);
  assert.ok(laws.every((l) => l.signer === "unsigned"));
  assert.deepEqual(failing(here), []);
  const r = cli(here);
  assert.equal(r.code, 0, r.out);
});

test("A11Y-1 is registered once and unsigned", () => {
  assert.equal(registered.length - laws.length, 1);
  assert.equal(registered.find((l) => l.id === "A11Y-1").signer, "unsigned");
});

for (const { id } of registered) {
  test(`${id}: its plant copied into the corpus fails that law, by id`, () =>
    inCopy((root) => {
      copyFileSync(join(root, "plants", `${id}.json`), join(root, "corpus", id, "planted.json"));
      assert.deepEqual(failing(root), [id]);
      const r = cli(root);
      assert.equal(r.code, 1);
      assert.match(r.out, new RegExp(`FAIL ${id}\\n`));
    }));

  test(`${id}: a plant the check passes fails the law`, () =>
    inCopy((root) => {
      const [sample] = readdirSync(join(root, "corpus", id));
      copyFileSync(join(root, "corpus", id, sample), join(root, "plants", `${id}.json`));
      const v = checkAll(root).find((x) => x.id === id);
      assert.equal(v.ok, false);
      assert.match(v.reasons.join("\n"), /passes its own plant/);
    }));
}

test("an empty laws file exits 1", () =>
  inCopy((root) => {
    writeFileSync(join(root, "laws.json"), "[]\n");
    assert.equal(cli(root).code, 1);
  }));

test("an empty corpus folder exits 1", () =>
  inCopy((root) => {
    rmSync(join(root, "corpus", "SEAM-1"), { recursive: true });
    mkdirSync(join(root, "corpus", "SEAM-1"));
    assert.deepEqual(failing(root), ["SEAM-1"]);
    assert.equal(cli(root).code, 1);
  }));

test("a missing plant fails its law", () =>
  inCopy((root) => {
    rmSync(join(root, "plants", "UNDO-1.json"));
    assert.deepEqual(failing(root), ["UNDO-1"]);
  }));

// Empty or partial recordings never pass, and a plant counts only for the defect it names.
import { CHECKS } from "./check.mjs";
const law = (id) => registered.find((l) => l.id === id);

test("a gesture missing its undo or redo state is a defect, not a pass", () => {
  const g = { name: "g", before: { a: 1 }, after: { a: 2 } };
  const d = CHECKS["one-undo-step"]({ gestures: [g] });
  assert.match(d.join(), /no undo, redo recorded/);
});

test("gestures without states cannot satisfy KEY-1", () => {
  const gestures = [{ name: "p", input: "pointer" }, { name: "k", input: "keyboard" }];
  assert.throws(() => CHECKS["keyboard-twin"]({ gestures }), /no before or after/);
});

test("a frame presented before its input is an error, and LAT needs its CPU throttle", () => {
  const ev = (input_frame, present_frame) => ({ input_frame, present_frame });
  const lat = law("LAT-1");
  const early = { cpu_throttle: 4, gestures: [{ events: [ev(3, 2)] }] };
  assert.throws(() => CHECKS["frames-missed"](early, lat), /before its input/);
  const slow = { cpu_throttle: 1, gestures: [{ events: [ev(0, 1)] }] };
  assert.match(CHECKS["frames-missed"](slow, lat).join(), /cpu_throttle 1/);
});

test("SEAM-1 refuses boxes without coordinates", () => {
  const t = { name: "t", before: [{ id: "a" }], editing: [{ id: "a" }], after: [{ id: "a" }] };
  assert.throws(() => CHECKS["seam-still"]({ transitions: [t] }), /without id, x, y, w and h/);
});

test("a plant that fails for another reason than its expect does not count", () => inCopy((root) => {
  const f = join(root, "plants", "UNDO-1.json");
  const plant = JSON.parse(readFileSync(f, "utf8"));
  plant.expect = "redo does not return";
  writeFileSync(f, JSON.stringify(plant));
  assert.deepEqual(failing(root), ["UNDO-1"]);
  assert.match(checkAll(root).find((v) => v.id === "UNDO-1").reasons.join(), /not with its expected defect/);
}));
