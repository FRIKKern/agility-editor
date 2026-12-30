// M3 "Derived frames ship at the default the M0 number chose", in real Chrome on the dev server's own editor
// page, its /live page and Check page. Both M0 kill-test scores choose pin-suggestion; initCompactFrame starts that
// frame. A section storing only wide draws exactly that frame on a phone: on the editor canvas and /live, each block on
// its M0 grid lines, its box on those tracks, and the same boxes the pinned M0 frame draws. Switching to Compact stores
// nothing. Wide and compact pass the judge, canvas equal to /live. The rules are proved without a browser in
// test/m3-derived-default.test.mjs and test/m3-wide-only-*.test.mjs.
// Without Chrome this fails ("no Chrome found"): it never skips.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { chromeUp, profileDir } from '../../scripts/lib/chrome.mjs';
import { M0, wideOnly } from './m3-derived-default-cases.mjs';
import { withDerivedEditor } from './m3-derived-default.mjs';

const ORDER = wideOnly().blocks.map(({ id }) => id);
const WIDE = wideOnly().layout.frames.wide;
const M0_PLACES = M0.section.layout.frames.compact.places;
const COMPACT_W = [320, 480], WIDE_W = [768, 1280, 1440];
// The judge's widths, by its names: phone draws compact, the rest wide.
const MEASURED = [['phone', 320], ['phone', 480], ['tablet', 768], ['desktop', 1280], ['desktop', 1440]];
const failed = (bundle) => bundle.laws.filter(({ status }) => status === 'fail').map(({ id }) => id);
const near = (a, b) => Math.abs(a - b) <= 0.5;

/** Chrome drew `places` on `cols` columns: every block in reading order, on its lines and their tracks. */
function assertDraws(drawn, places, cols, where) {
  assert.equal(drawn.cols.length, cols, `${where}: ${cols} columns`);
  assert.deepEqual(drawn.blocks.map(({ id }) => id), ORDER, `${where}: every block, in reading order`);
  for (const { id, area, box } of drawn.blocks) {
    const [r0, c0, r1, c1] = area;
    assert.deepEqual(area, places[id].area, `${where}: ${id} sits on its grid lines`);
    assert.ok(near(box.x, drawn.cols[c0 - 1][0]) && near(box.x + box.w, drawn.cols[c1 - 2][1]),
      `${where}: ${id} spans columns ${c0} to ${c1}: ${JSON.stringify(box)}`);
    // /live tops a block in its rows and spaces blocks by margin: a box may end above line r1.
    assert.ok(near(box.y, drawn.rows[r0 - 1][0]) && box.y + box.h <= drawn.rows[r1 - 2][1] + 0.5,
      `${where}: ${id} sits in rows ${r0} to ${r1}: ${JSON.stringify(box)}`);
  }
  assert.ok(drawn.scroll <= 0, `${where}: no sideways scroll`);
}

/** The editor canvas draws `places` in Compact; /live draws them at both phone widths, and wide at the rest. */
async function assertCompact(editor, places, where) {
  const canvas = await editor.canvas();
  assert.deepEqual([canvas.frame, canvas.drawn, canvas.columns], ['compact', 'compact', '8'], `${where}: Compact`);
  assertDraws(canvas, places, 8, `${where}, the canvas`);
  assert.deepEqual(canvas.painted, Object.fromEntries(ORDER.map((id) => [id, places[id].area.join(',')])));
  const live = await editor.live([...COMPACT_W, ...WIDE_W]);
  for (const w of COMPACT_W) assertDraws(live[w], places, 8, `${where}, /live at ${w}`);
  for (const w of WIDE_W) assertDraws(live[w], WIDE.places, 24, `${where}, /live at ${w}`);
}

/** Store `section`, open the editor on it, and pick the 375 px width: Compact. */
async function onPhone(editor, section) {
  await editor.store(section);
  await editor.open(1440);
  await editor.pick(375, 'compact');
}

/** Opened at Wide, then 375 px picked, the editor draws the M0 frame for `section` and stores nothing. */
async function draws(editor, section) {
  await editor.store(section);
  const { stored } = await editor.open(1440);
  assert.deepEqual(stored.section, section, 'stored as given');
  const wide = await editor.canvas();
  assert.deepEqual([wide.frame, wide.drawn], ['wide', 'wide'], 'Wide at 1440');
  assertDraws(wide, WIDE.places, 24, 'the canvas at 1440');
  await editor.pick(375, 'compact');
  await assertCompact(editor, M0_PLACES, 'switched to Compact');
  const after = await editor.draft();
  assert.deepEqual([after.rev, after.section], [stored.rev, section], 'switching to Compact stores nothing');
}

const boxes = (frames) => Object.fromEntries(Object.entries(frames).map(([frame, widths]) => [frame,
  Object.fromEntries(Object.entries(widths).map(([w, { boxes: list }]) =>
    [w, list.map(({ block, x, y, w: bw, h }) => ({ block, x, y, w: bw, h }))]))]));

/** The judge passes both frames on /live and the canvases, each canvas within parity drift of /live. */
function assertJudged({ graded, input }, name) {
  assert.deepEqual(failed(graded), [], name);
  assert.equal(graded.status, 'pass', name);
  assert.deepEqual(graded.diffs.map(({ frame, width }) => [frame, width]), MEASURED, `${name}: every width`);
  assert.ok(graded.diffs.every(({ changed_px }) => changed_px <= 1), `${name}: ${JSON.stringify(graded.diffs)}`);
  for (const kind of ['frames', 'canvas_frames']) {
    assert.deepEqual(Object.keys(input[kind].phone).map(Number), COMPACT_W, `${name}: phone ${kind}`);
  }
}

test('Derived frames ship at the M0 default in Chrome: the editor, /live, Check page and the judge', async (t) => {
  let owned;
  try {
    owned = await withDerivedEditor(async (editor) => {

      await t.test('a wide-only section draws the M0 frame on a phone, canvas and /live; switching stores nothing',
        () => draws(editor, wideOnly()));

      /** @type {Record<string, Awaited<ReturnType<typeof editor.judged>>>} */ const judged = {};
      await t.test('wide and compact pass the judge, drawing what the pinned M0 frame draws', async () => {
        const pages = /** @type {[string, any][]} */ ([['pinned', M0.section], ['wide-only', wideOnly()]]);
        for (const [name, section] of pages) {
          await editor.store(section);
          judged[name] = await editor.judged();
          assertJudged(judged[name], name);
        }
        for (const kind of ['frames', 'canvas_frames']) {
          assert.deepEqual(boxes(judged['wide-only'].input[kind]), boxes(judged.pinned.input[kind]), kind);
        }
        await onPhone(editor, wideOnly());
        const shown = await editor.check();
        assert.match(shown.state, /^Clean/, 'Check page passes the wide-only page');
        assert.deepEqual(shown.laws, judged['wide-only'].graded.laws, 'measured as Check page measured it');
      });
    });
  } finally {
    if (owned) {
      assert.throws(() => process.kill(owned.pid, 0), { code: 'ESRCH' }, 'the owned Chrome is gone');
      assert.equal(await chromeUp(owned.port), false);
      assert.equal(existsSync(profileDir(owned.port)), false, 'its profile is gone');
    }
  }
});
