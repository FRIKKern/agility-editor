// M3 "Focal points hold in every frame", proved without a browser: in the wide frame, a pinned compact frame and a
// compact frame derived from wide, the canvas (src/canvas/grid.js) and the live page (scripts/lib/live-page.mjs) crop a
// figure with object-position at that frame's own focal point, clamped to the image. The cover crop that position
// gives (src/geometry/focal.js) holds the point at every image shape. The point survives a frame switch, an edit in a
// derived frame, pinning, Undo, Redo and a save and reload through the editor's own controller.
// Chrome measures the same crops in judge/browser/m3-focal.test.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { FIGURE_CROP_RATIO, figureCropStyle } from '../src/canvas/figure.js';
import { renderCanvas, resolvePlaces } from '../src/canvas/grid.js';
import { createController } from '../src/element/controller.js';
import { initCompactFrame } from '../src/geometry/compact-policy.js';
import { suggestCompact } from '../src/geometry/derive.js';
import { computeCoverCrop, focalInsideCrop } from '../src/geometry/focal.js';
import { createM1Page } from '../src/model/m1-page.js';
import { validateSection } from '../src/model/place.js';
import { renderLiveCss } from '../scripts/lib/live-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('<!doctype html>').window;

/** @typedef {import('../src/model/types.js').Section} Section */
/** @typedef {[number, number]} Focal */

// Natural image sizes from a sliver to a strip: wider, as wide as and taller than the 2:1 crop.
const SHAPES = [[4000, 10], [1000, 100], [1200, 600], [600, 600], [300, 900], [10, 4000]];
const BOX_H = 240;

/** The object-position a crop style names, as normalized coordinates. @param {string} style @returns {Focal} */
function position(style) {
  const m = style.match(/aspect-ratio: (\d+) \/ 1; object-fit: cover; object-position: ([\d.]+)% ([\d.]+)%;/);
  assert.ok(m, `a cover crop: ${style}`);
  assert.equal(Number(m[1]), FIGURE_CROP_RATIO);
  return [Number(m[2]) / 100, Number(m[3]) / 100];
}

/** Equal to the last bits a percentage can carry: a millionth of a millionth, far below a layout pixel. */
function near(/** @type {Focal} */ at, /** @type {Focal} */ focal, /** @type {string} */ message) {
  assert.ok(at.every((v, i) => Math.abs(v - focal[i]) <= 1e-12), `${message}: ${at} for ${focal}`);
}

/** Every image shape, cropped to the figure's box at `at`, still shows `focal`. @param {Focal} at @param {Focal} focal */
function holdsAtEveryShape(at, focal, where) {
  for (const [w, h] of SHAPES) {
    const crop = computeCoverCrop(w, h, FIGURE_CROP_RATIO * BOX_H, BOX_H, at);
    assert.ok(focalInsideCrop(focal, crop), `${where}: ${w}×${h} crops ${crop} around ${focal}`);
  }
}

/** The canvas img style and the live page's crop rule for the figure `id` in `frame`. */
function drawn(/** @type {Section} */ section, /** @type {string} */ frame, id = 'img') {
  const canvas = document.createElement('section');
  renderCanvas(canvas, section, frame, { selected: [], lifted: null });
  const img = canvas.querySelector(`[data-block-id="${id}"] img`);
  const nth = section.blocks.findIndex((b) => b.id === id) + 1;
  const rule = renderLiveCss(section, { frame }).match(
    new RegExp(`:nth-child\\(${nth}\\) > :is\\(img\\[data-block\\], img\\.live-image-size\\) \\{ ([^}]*) \\}`));
  return { canvas: img?.getAttribute('style') ?? '', live: rule?.[1] ?? '' };
}

/** Both surfaces crop at `focal` in `frame`, and the crop holds it. @param {Section} section @param {string} frame */
function assertHeld(section, frame, /** @type {Focal} */ focal, id = 'img') {
  assert.deepEqual(resolvePlaces(section, frame)[id]?.focal, focal, `${frame} keeps its focal point`);
  const { canvas, live } = drawn(section, frame, id);
  for (const [surface, style] of [['canvas', canvas], ['live', live]]) {
    const at = position(style);
    near(at, focal, `${surface} ${frame} positions the crop at the focal point`);
    holdsAtEveryShape(at, focal, `${surface} ${frame}`);
  }
}

function derivedCompact() {
  const section = createM1Page();
  section.layout.frames.compact = { cols: 8 };
  return section;
}

/** The editor's own controller on `section`, drawing the frame `view.frame`. @param {Section} section */
function editor(section) {
  const view = { frame: 'wide' };
  const ctrl = createController({
    getFrame: () => view.frame, isReadOnly: () => false, onRender: () => {}, onSyncChrome: () => {},
    onSyncSelection: () => {}, onFocusSelected: () => {}, onEmit: () => {},
  });
  ctrl.setSection(section);
  return { ctrl, view };
}

test('every frame of the starting page crops its figure at that frame’s own focal point, on canvas and live', () => {
  const section = createM1Page();
  assertHeld(section, 'wide', [0.5, 0.4]);
  assertHeld(section, 'compact', [0.5, 0.5]);
  // A frame the section lacks draws its fallback frame's focal point, as it draws that frame's areas.
  const wideOnly = createM1Page();
  delete wideOnly.layout.frames.compact;
  assertHeld(wideOnly, 'compact', [0.5, 0.4]);
});

test('a compact frame derived from wide crops at the wide focal point; it used to draw the picture uncropped', () => {
  const section = derivedCompact();
  assertHeld(section, 'compact', [0.5, 0.4]);
  const wide = section.layout.frames.wide.places.img;
  wide.focal = [0.2, 0.85];
  assertHeld(section, 'compact', [0.2, 0.85]);
  // The derived point is a copy: editing it can never reach into the wide frame.
  resolvePlaces(section, 'compact').img.focal[0] = 0.99;
  assert.deepEqual(wide.focal, [0.2, 0.85]);
});

test('a new compact frame pinned from the suggestion starts with the wide focal points', () => {
  const { section, suggestion } = initCompactFrame(derivedCompact(), { mode: 'pin-suggestion' });
  assert.deepEqual(suggestion.img.focal, [0.5, 0.4]);
  assert.deepEqual(section.layout.frames.compact.places.img.focal, [0.5, 0.4]);
  assert.deepEqual(validateSection(section), []);
  assertHeld(section, 'compact', [0.5, 0.4]);
  // Only a place that had a focal point gets one.
  assert.deepEqual(Object.entries(suggestion).filter(([, p]) => 'focal' in p).map(([id]) => id), ['img']);
});

test('moving a figure in a derived frame pins the frame with its focal point; Undo derives it again', () => {
  const { ctrl, view } = editor(derivedCompact());
  view.frame = 'compact';
  const derived = resolvePlaces(ctrl.section, 'compact');
  const area = [1, 1, 7, 9];
  assert.ok(ctrl.apply({ op: 'place', frame: 'compact', id: 'img', area, derived }, 'Move'));
  const moved = ctrl.section;
  assert.ok(moved.layout.frames.compact.places, 'the edit pinned the frame');
  assert.deepEqual(moved.layout.frames.compact.places.img, { area, focal: [0.5, 0.4] });
  assertHeld(moved, 'compact', [0.5, 0.4]);
  assert.ok(ctrl.undo());
  assert.equal(ctrl.section.layout.frames.compact.places, undefined, 'Undo derives the frame again');
  assertHeld(ctrl.section, 'compact', [0.5, 0.4]);
  assert.ok(ctrl.redo());
  assert.deepEqual(ctrl.section, moved);
});

test('a focal edit stays in its own frame through frame switches, Undo, Redo and a save and reload', () => {
  const { ctrl, view } = editor(createM1Page());
  view.frame = 'compact';
  const { area } = ctrl.section.layout.frames.compact.places.img;
  assert.ok(ctrl.apply({ op: 'place', frame: 'compact', id: 'img', area, focal: [0.9, 0.1] }, 'Focal point'));
  const edited = ctrl.section;
  for (const frame of ['wide', 'compact', 'wide', 'compact']) {
    view.frame = frame;
    assertHeld(ctrl.section, frame, frame === 'wide' ? [0.5, 0.4] : [0.9, 0.1]);
  }
  assert.ok(ctrl.undo());
  assertHeld(ctrl.section, 'compact', [0.5, 0.5]);
  assertHeld(ctrl.section, 'wide', [0.5, 0.4]);
  assert.ok(ctrl.redo());
  assert.deepEqual(ctrl.section, edited);

  // Save and reload: the draft goes out as JSON and comes back through the editor's own validation.
  const saved = JSON.parse(JSON.stringify(ctrl.section));
  const reloaded = editor(saved).ctrl.section;
  assert.deepEqual(validateSection(reloaded), []);
  assertHeld(reloaded, 'compact', [0.9, 0.1]);
  assertHeld(reloaded, 'wide', [0.5, 0.4]);
});

test('a resize keeps the focal point, and taking it out draws the picture uncropped in that frame only', () => {
  const { ctrl } = editor(createM1Page());
  assert.ok(ctrl.apply({ op: 'place', frame: 'wide', id: 'img', area: [4, 13, 9, 24] }, 'Resize'));
  assertHeld(ctrl.section, 'wide', [0.5, 0.4]);
  assert.ok(ctrl.apply({ op: 'place', frame: 'wide', id: 'img', area: [4, 13, 9, 24], focal: null }, 'No focal'));
  assert.deepEqual(drawn(ctrl.section, 'wide').canvas, 'width: 100%;');
  assert.equal(drawn(ctrl.section, 'wide').live, '');
  assertHeld(ctrl.section, 'compact', [0.5, 0.5]);
  assert.ok(ctrl.undo());
  assertHeld(ctrl.section, 'wide', [0.5, 0.4]);
});

test('edge and fractional focal points crop at the point itself, never at a rounded one', () => {
  // A 10:1 strip in a 2:1 box shows a fifth of its width. Rounded to 2%, a point at 1.5% fell outside that fifth.
  const focal = /** @type {Focal} */ ([0.015, 0.57]);
  const strip = (/** @type {Focal} */ at) => computeCoverCrop(1000, 100, FIGURE_CROP_RATIO * BOX_H, BOX_H, at);
  assert.equal(focalInsideCrop(focal, strip([0.02, 0.57])), false, 'the planted rounded crop loses the point');
  const at = position(figureCropStyle({ area: [1, 1, 2, 2], focal }));
  assert.deepEqual(at, focal, 'these short points are written exactly');
  assert.ok(focalInsideCrop(focal, strip(at)));
  for (const point of [[0, 0], [1, 1], [0, 1], [1, 0], [0.001, 0.999], [0.333, 0.667], [0.07, 0.29]]) {
    const exact = /** @type {Focal} */ (point);
    holdsAtEveryShape(position(figureCropStyle({ area: [1, 1, 2, 2], focal: exact })), exact, String(exact));
  }
});

test('a focal point outside the image is clamped to its edge in every frame, and an unreadable one crops nothing', () => {
  assert.match(figureCropStyle({ area: [1, 1, 2, 2], focal: [1.5, -0.2] }), /object-position: 100% 0%;/);
  for (const focal of [[0.5], [0.5, Number.NaN], ['0.5', 0.5], [0.5, Infinity], null, Array(2), [, 0.5], [0.5, ,]]) {
    assert.equal(figureCropStyle(/** @type {any} */ ({ area: [1, 1, 2, 2], focal })), '');
  }
  const derived = suggestCompact({ blocks: [{ id: 'img' }] },
    { cols: 24, places: { img: { area: [1, 1, 5, 9], focal: [1.2, -3] } } }, 8);
  assert.deepEqual(derived.img, { area: [1, 1, 5, 9], focal: [1, 0] });
});

test('a malformed focal point crops nothing in wide and is not copied into a derived frame', () => {
  const malformed = [[], [0.5], [0.5, Number.NaN], [Number.NaN, Number.NaN], [0.5, Infinity], [-Infinity, 0.5],
    ['0.5', '0.5'], ['0.5', 0.5], [0.5, null], [0.5, 0.5, 0.5], { 0: 0.5, 1: 0.5, length: 2 }, '0.5 0.5', 0.5, null,
    // Sparse: every() skips holes, so each index must be read.
    Array(2), [, 0.5], [0.5, ,], Object.assign(Array(2), { 0: 0.5 })];
  for (const focal of malformed) {
    const name = JSON.stringify(focal) ?? String(focal);
    const section = derivedCompact();
    section.layout.frames.wide.places.img.focal = /** @type {any} */ (focal);
    // Pin frame, a move in a derived frame and initCompactFrame all start from this suggestion.
    assert.equal('focal' in suggestCompact(section, section.layout.frames.wide, 8).img, false, `${name} is not copied`);
    assert.equal('focal' in resolvePlaces(section, 'compact').img, false, `${name}: derived compact has no focal`);
    for (const frame of ['wide', 'compact']) {
      assert.deepEqual(drawn(section, frame), { canvas: 'width: 100%;', live: '' }, `${name}: ${frame} is uncropped`);
    }
  }
});

test('a sweep of focal points holds in every frame of a derived and a pinned section', () => {
  let seed = 7;
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let k = 0; k < 40; k++) {
    const wide = /** @type {Focal} */ ([next(), next()]), compact = /** @type {Focal} */ ([next(), next()]);
    const pinned = createM1Page();
    pinned.layout.frames.wide.places.img.focal = wide;
    pinned.layout.frames.compact.places.img.focal = compact;
    const derived = derivedCompact();
    derived.layout.frames.wide.places.img.focal = wide;
    assertHeld(pinned, 'wide', wide);
    assertHeld(pinned, 'compact', compact);
    assertHeld(derived, 'compact', wide);
  }
});
