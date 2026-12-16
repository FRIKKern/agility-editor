// M3 "Derived frames ship at the default the M0 number chose", in real Chrome on the dev server's own editor
// page, its /live page and Check page. Both M0 kill-test scores choose pin-suggestion; initCompactFrame starts that
// frame. A derived { cols: 8 } frame and a section storing only wide both draw exactly that frame on a phone: on the
// editor canvas and /live, each block on its M0 grid lines, its box on those tracks, and the same boxes the pinned M0
// frame draws. Switching to Compact stores nothing. A keyboard resize or Pin frame stores the M0 frame, wide and its
// focal point untouched; Undo leaves the section wide-only exactly, Redo stores it again, and Reset is { cols: 8 }.
// Wide and compact pass the judge, canvas equal to /live. Planted faults in the editor and in what the judge is given
// fail it. The rules are proved without a browser in test/m3-derived-default.test.mjs and test/m3-wide-only-*.test.mjs.
// Without Chrome this fails ("no Chrome found"): it never skips.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { chromeUp, profileDir } from '../../scripts/lib/chrome.mjs';
import { M0_DEFAULT_POLICY } from '../../src/geometry/compact-policy.js';
import { judge } from '../judge.mjs';
import { derived, M0, M0_MODES, PLANTED_FORWARDS, PLANTS, wideOnly } from './m3-derived-default-cases.mjs';
import { withDerivedEditor } from './m3-derived-default.mjs';

const ORDER = wideOnly().blocks.map(({ id }) => id);
const WIDE = wideOnly().layout.frames.wide;
const M0_PLACES = M0.section.layout.frames.compact.places;
const COMPACT_W = [320, 480], WIDE_W = [768, 1280, 1440];
// The judge's widths, by its names: phone draws compact, the rest wide.
const MEASURED = [['phone', 320], ['phone', 480], ['tablet', 768], ['desktop', 1280], ['desktop', 1440]];
const PIN = { by: 'owner', reason: 'Pin frame' };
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

const assertWideKept = (section, what) => {
  assert.deepEqual(section.layout.frames.wide, WIDE, `${what}: wide and its focal point are untouched`);
  assert.deepEqual(section.blocks, wideOnly().blocks, `${what}: the blocks are untouched`);
};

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

/** A keyboard resize in Compact stores the M0 frame, that box one column narrower; Undo, Redo. */
async function edits(editor) {
  await onPhone(editor, wideOnly());
  const edited = await editor.resizeKey('img');
  const [r0, c0, r1, c1] = M0_PLACES.img.area;
  const places = { ...M0_PLACES, img: { ...M0_PLACES.img, area: [r0, c0, r1, c1 - 1] } };
  assert.deepEqual(places.img.focal, WIDE.places.img.focal, 'the M0 frame carries the wide focal point');
  assert.deepEqual(edited.stored.section.layout.frames.compact, { cols: 8, places }, 'the edit stores the M0 frame');
  assertWideKept(edited.stored.section, 'the edit');
  await assertCompact(editor, places, 'after the edit');
  const undone = await editor.step('Undo');
  assert.deepEqual(undone.stored.section, wideOnly(), 'Undo leaves the section wide-only exactly');
  await assertCompact(editor, M0_PLACES, 'after Undo');
  const redone = await editor.step('Redo');
  assert.deepEqual(redone.stored.section, edited.stored.section, 'Redo stores the edited frame again');
  await assertCompact(editor, places, 'after Redo');
}

/** Pin frame stores the M0 frame; Undo, Redo; Reset is { cols: 8 } and draws it again; Undo twice. */
async function pins(editor) {
  await onPhone(editor, wideOnly());
  const pinned = await editor.placeButton('pin');
  assert.deepEqual(pinned.stored.section.layout.frames.compact, { cols: 8, pin: PIN, places: M0_PLACES }, 'Pin');
  assertWideKept(pinned.stored.section, 'Pin frame');
  await assertCompact(editor, M0_PLACES, 'pinned');
  assert.deepEqual((await editor.step('Undo')).stored.section, wideOnly(), 'Undo takes the pinned frame out');
  assert.deepEqual((await editor.step('Redo')).stored.section, pinned.stored.section, 'Redo pins it again');
  const reset = await editor.placeButton('reset');
  assert.deepEqual(reset.stored.section, derived(), 'Reset returns to the { cols: 8 } derived default');
  await assertCompact(editor, M0_PLACES, 'after Reset');
  assert.deepEqual((await editor.step('Undo')).stored.section, pinned.stored.section, 'Undo pins it again');
  assert.deepEqual((await editor.step('Undo')).stored.section, wideOnly(), 'and Undo leaves it wide-only');
  await assertCompact(editor, M0_PLACES, 'undone to wide-only');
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
      await t.test('the M0 number chose pin-suggestion, and its frame is the 8-column suggestion', () => {
        assert.deepEqual(M0_MODES, ['pin-suggestion', 'pin-suggestion']);
        assert.deepEqual([M0.mode, M0_DEFAULT_POLICY.defaultMode], ['pin-suggestion', 'pin-suggestion']);
        assert.deepEqual(M0.section.layout.frames.compact, { cols: 8, pin: M0.section.layout.frames.compact.pin,
          places: M0.suggestion });
        assert.deepEqual(Object.keys(M0_PLACES), ORDER);
      });

      const pages = /** @type {[string, () => any][]} */ ([['a derived { cols: 8 } frame', derived],
        ['a wide-only section', wideOnly]]);
      for (const [name, section] of pages) {
        await t.test(`${name} draws the M0 frame on a phone, canvas and /live; switching stores nothing`,
          () => draws(editor, section()));
      }
      await t.test('a keyboard resize stores the M0 frame, wide untouched; Undo is wide-only, Redo stores it',
        () => edits(editor));
      await t.test('Pin frame stores the M0 frame; Undo, Redo; Reset is { cols: 8 }', () => pins(editor));

      /** @type {Record<string, Awaited<ReturnType<typeof editor.judged>>>} */ const judged = {};
      await t.test('wide and compact pass the judge, drawing what the pinned M0 frame draws', async () => {
        const pages = /** @type {[string, any][]} */ ([['pinned', M0.section], ['wide-only', wideOnly()],
          ['derived', derived()]]);
        for (const [name, section] of pages) {
          await editor.store(section);
          judged[name] = await editor.judged();
          assertJudged(judged[name], name);
        }
        for (const name of ['wide-only', 'derived']) {
          for (const kind of ['frames', 'canvas_frames']) {
            assert.deepEqual(boxes(judged[name].input[kind]), boxes(judged.pinned.input[kind]), `${name} ${kind}`);
          }
        }
        await onPhone(editor, wideOnly());
        const shown = await editor.check();
        assert.match(shown.state, /^Clean/, 'Check page passes the wide-only page');
        assert.deepEqual(shown.laws, judged['wide-only'].graded.laws, 'measured as Check page measured it');
      });

      await t.test('planted faults in the editor fail this proof', async () => {
        const steps = { draw: () => draws(editor, wideOnly()), edit: () => edits(editor), pin: () => pins(editor) };
        for (const [name, { path, plant, fails, said }] of Object.entries(PLANTS)) {
          editor.plant({ path, plant });
          try {
            await assert.rejects(steps[fails](), (error) => error instanceof assert.AssertionError
              && said.test(error.message), name);
            if (fails !== 'draw') continue;
            await editor.store(wideOnly());
            const { graded } = await editor.judged();
            assert.equal(graded.status, 'fail', `${name}: the judge finds the canvas off /live`);
            assert.ok(graded.diffs.some(({ frame, changed_px }) => frame === 'phone' && changed_px > 1), name);
          } finally {
            editor.plant(null);
          }
        }
      });

      await t.test('planted faults in what the judge is given fail it', () => {
        const { input } = judged['wide-only'];
        assert.equal(judge(structuredClone(input)).status, 'pass');
        for (const [name, forward] of Object.entries(PLANTED_FORWARDS)) {
          const graded = judge(forward(structuredClone(input)));
          assert.equal(graded.status, 'fail', name);
          assert.throws(() => assertJudged({ graded, input }, name), assert.AssertionError, name);
        }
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
