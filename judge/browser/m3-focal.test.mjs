import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { chromeUp, findChrome, profileDir } from '../../scripts/lib/chrome.mjs';
import { resolvePlaces } from '../../src/canvas/grid.js';
import { createM1Page } from '../../src/model/m1-page.js';
import { judge } from '../judge.mjs';
import { measureFigureFrames, rampPng, SURFACES } from './m3-focal-frames.mjs';
import { measureFocalCrops, withFocalChrome } from './m3-focal.mjs';

const FOCAL_LAW = 'focal-outside-crop';
const widths = { compact: [320, 480], wide: [768, 1280, 1440] };
const passage = { id: FOCAL_LAW, status: 'pass', measured: 0, threshold: 0 };

test('Chrome cover crops hold the M1 focal points at five widths', { skip: !findChrome() }, async (t) => {
  const port = 27500 + (process.pid % 1000);
  let pid;
  try {
    await withFocalChrome(port, async (chromePid) => {
      pid = chromePid;
      /** @type {Awaited<ReturnType<typeof measureFocalCrops>>['snapshot']} */
      let measured;
      for (const scenario of /** @type {const} */ (['default', 'corner'])) {
        await t.test(scenario, async () => {
          const section = createM1Page();
          const focalOverride = scenario === 'corner' ? /** @type {const} */ ([0.9, 0.1]) : undefined;
          const { snapshot, proof, focals, focalLaws } = await measureFocalCrops({ port, section, focalOverride });
          if (scenario === 'default') measured = snapshot;
          assert.deepEqual(judge(snapshot), proof);
          assert.deepEqual(proof.laws.filter(({ status }) => status === 'fail'), []);
          assert.equal(proof.status, 'pass');
          assert.deepEqual(proof.laws.find(({ id }) => id === FOCAL_LAW), passage);
          assert.equal(proof.diffs.length, 5);
          assert.ok(proof.diffs.every(({ changed_px }) => changed_px === 0));

          for (const [frame, expectedWidths] of Object.entries(widths)) {
            const [x, y] = focalOverride ?? (frame === 'compact' ? [0.5, 0.5] : [0.5, 0.4]);
            assert.deepEqual(focals[frame].img, { x, y });
            assert.deepEqual(focalLaws[frame], passage);
            assert.deepEqual(Object.keys(snapshot.frames[frame]).map(Number), expectedWidths);
            for (const w of expectedWidths) {
              const { viewport, boxes } = snapshot.frames[frame][w];
              assert.equal(viewport.w, w);
              assert.deepEqual(boxes.map(({ block }) => block), section.blocks.map(({ id }) => id));
              const { crop, media } = boxes.find(({ block }) => block === 'img');
              assert.equal(media.objectFit, 'cover');
              assert.equal(media.objectPosition, `${100 * x}% ${100 * y}%`);
              assert.ok(0 <= crop.x && crop.x <= x && x <= crop.x + crop.w && crop.x + crop.w <= 1, `${w}px x`);
              assert.ok(0 <= crop.y && crop.y <= y && y <= crop.y + crop.h && crop.y + crop.h <= 1, `${w}px y`);
              assert.ok(crop.w > 0 && crop.h > 0 && (crop.w < 1 || crop.h < 1), `${w}px has a nonempty crop`);
              assert.deepEqual(media.cropPx, { x: crop.x * media.natural.w, y: crop.y * media.natural.h,
                w: crop.w * media.natural.w, h: crop.h * media.natural.h });
            }
          }
          assert.deepEqual(section, createM1Page());
        });
      }

      await t.test('an image focal moved outside a measured crop fails only the focal law', () => {
        const snapshot = structuredClone(measured);
        const crop = snapshot.frames.compact[320].boxes.find(({ block }) => block === 'img').crop;
        assert.ok(crop.x > 0);
        const image = snapshot.blocks.find(({ id }) => id === 'img');
        assert.ok('focal' in image);
        image.focal.x = 0;
        const proof = judge(snapshot);
        assert.equal(proof.status, 'fail');
        const failed = proof.laws.filter(({ status }) => status === 'fail');
        assert.deepEqual(failed.map(({ id }) => id), [FOCAL_LAW]);
        assert.ok(failed[0].measured > 0);
      });
    });
  } finally {
    if (pid) {
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
      assert.equal(await chromeUp(port), false);
      assert.equal(existsSync(profileDir(port)), false);
    }
  }
});

// M3 "Focal points hold in every frame" in real Chrome: a compact frame derived from wide (no places of its own) crops
// its figure at the wide focal point on the editor canvas, the published page and the dev /live page, at every judge
// width, and a malformed point leaves every frame of every surface uncropped. The pages pick their frame themselves.
// The same model rules are proved without a browser in test/focal-frames.test.mjs.

/** A section whose compact frame is derived from wide, with this figure picture and wide focal point. */
function derivedSection(/** @type {string | undefined} */ src, /** @type {unknown} */ focal) {
  const section = createM1Page();
  section.layout.frames.compact = { cols: 8 };
  const figure = section.blocks.find(({ id }) => id === 'img');
  if (src) figure.src = src;
  if (focal !== undefined) section.layout.frames.wide.places.img.focal = /** @type {any} */ (focal);
  return section;
}

// The M1 drawing (3:2) loses height in the 2:1 figure; a 10:1 strip loses four fifths of its width and a 1:3 tower five
// sixths of its height, so a crop placed even a rounded percent off the point drops a point near those edges.
const PICTURES = { drawing: undefined, strip: rampPng(1000, 100), tower: rampPng(300, 900) };
// Each wide point, what it clamps to and the object-position Chrome computes for it. 1.5% rounded to 2% falls left of
// the strip's crop, 0.5% rounded to 1% above the tower's; a point outside the image is drawn at its edge.
const POINTS = [
  { focal: [0.015, 0.57], at: [0.015, 0.57], position: '1.5% 57%' },
  { focal: [0.33, 0.005], at: [0.33, 0.005], position: '33% 0.5%' },
  { focal: [0.9, 0.1], at: [0.9, 0.1], position: '90% 10%' },
  { focal: [1, 0], at: [1, 0], position: '100% 0%' },
  { focal: [1.5, -0.2], at: [1, 0], position: '100% 0%' },
];
// Unreadable points (test/focal-frames.test.mjs's list), as source: NaN, Infinity and holes cannot travel as JSON.
const MALFORMED = ['[]', '[0.5]', '[0.5, NaN]', '[NaN, NaN]', '[0.5, Infinity]', '[-Infinity, 0.5]', "['0.5', '0.5']",
  "['0.5', 0.5]", '[0.5, null]', '[0.5, 0.5, 0.5]', '({ 0: 0.5, 1: 0.5, length: 2 })', "'0.5 0.5'", '0.5', 'null',
  'Array(2)', '[, 0.5]', '[0.5, ,]', 'Object.assign(Array(2), { 0: 0.5 })'];
// Far below a layout pixel: a crop read back from Chrome's box is exact to floating point, not to the last bit.
const EPS = 1e-9;

/**
 * Own a Chrome for `run`, and prove it and its profile are gone afterwards.
 * @param {(port: number) => Promise<void>} run
 */
async function ownedChrome(run) {
  const port = 27500 + (process.pid % 1000);
  let pid;
  try {
    await withFocalChrome(port, async (chromePid) => {
      pid = chromePid;
      await run(port);
    });
  } finally {
    if (pid) {
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
      assert.equal(await chromeUp(port), false);
      assert.equal(existsSync(profileDir(port)), false);
    }
  }
}

test('Chrome crops a derived compact frame at the wide focal point on the canvas and both live pages',
  { skip: !findChrome() }, async (t) => {
    await ownedChrome(async (port) => {
      for (const [picture, src] of Object.entries(PICTURES)) {
        for (const { focal, at, position } of POINTS) {
          await t.test(`${picture} at ${focal}`, async () => {
            const section = derivedSection(src, focal);
            assert.equal(section.layout.frames.compact.places, undefined, 'compact is derived');
            // Chrome's drawing is checked first, so a frame that loses the point fails on what readers would see.
            const drawn = await measureFigureFrames({ port, section });
            const crops = [];
            for (const surface of SURFACES) {
              for (const [w, figure] of Object.entries(drawn[surface])) {
                const where = `${surface} ${w}px`;
                const { cols, objectFit, objectPosition, aspectRatio, box, natural, crop } = figure;
                assert.equal(cols, Number(w) < 768 ? 8 : 24, `${where} draws its own frame`);
                assert.deepEqual([objectFit, objectPosition, aspectRatio], ['cover', position, '2 / 1'], where);
                assert.ok(Math.abs(box.w - 2 * box.h) <= 1, `${where}: a 2:1 box, ${box.w} × ${box.h}`);
                // Cover shows the box's share of the image on each axis, split around the point by object-position.
                const shown = [Math.min(1, 2 * natural.h / natural.w), Math.min(1, natural.w / (2 * natural.h))];
                assert.ok(shown[0] < 1 || shown[1] < 1, `${where} crops`);
                const want = { x: at[0] * (1 - shown[0]), y: at[1] * (1 - shown[1]), w: shown[0], h: shown[1] };
                for (const key of /** @type {const} */ (['x', 'y', 'w', 'h'])) {
                  assert.ok(Math.abs(crop[key] - want[key]) <= 1e-6,
                    `${where}: crop ${key} ${crop[key]}, want ${want[key]}`);
                }
                assert.ok(crop.x - EPS <= at[0] && at[0] <= crop.x + crop.w + EPS, `${where} holds x ${at[0]}`);
                assert.ok(crop.y - EPS <= at[1] && at[1] <= crop.y + crop.h + EPS, `${where} holds y ${at[1]}`);
                crops.push(crop);
              }
            }
            assert.equal(crops.length, SURFACES.length * 5);
            assert.deepEqual(resolvePlaces(section, 'compact').img.focal, at, 'the derived frame has the point');
            assert.deepEqual(section, derivedSection(src, focal), 'measuring leaves the section alone');
          });
        }
      }

      await t.test('the judge passes the derived frame’s focal law with its own point', async () => {
        const section = derivedSection(undefined, [0.015, 0.57]);
        const { snapshot, proof, focals, focalLaws } = await measureFocalCrops({ port, section });
        assert.deepEqual(focals.compact.img, { x: 0.015, y: 0.57 });
        assert.deepEqual(focalLaws.compact, passage);
        assert.deepEqual(focalLaws.wide, passage);
        assert.equal(proof.status, 'pass');
        assert.deepEqual(judge(snapshot), proof);
        for (const w of widths.compact) {
          const { crop, media } = snapshot.frames.compact[w].boxes.find(({ block }) => block === 'img');
          assert.equal(media.objectPosition, '1.5% 57%');
          assert.ok(crop.x <= 0.015 && 0.015 <= crop.x + crop.w, `${w}px x`);
          assert.ok(crop.y <= 0.57 && 0.57 <= crop.y + crop.h, `${w}px y`);
          assert.ok(crop.w < 1 || crop.h < 1, `${w}px crops`);
        }
      });

      for (const focal of MALFORMED) {
        await t.test(`a malformed wide point ${focal} leaves every frame uncropped`, async () => {
          const section = derivedSection(undefined, undefined);
          const planted = structuredClone(section);
          planted.layout.frames.wide.places.img.focal = new Function(`return ${focal}`)();
          const drawn = await measureFigureFrames({ port, section, focal });
          for (const surface of SURFACES) {
            for (const [w, figure] of Object.entries(drawn[surface])) {
              const where = `${surface} ${w}px`;
              const { cols, objectFit, aspectRatio, box, natural, crop } = figure;
              assert.equal(cols, Number(w) < 768 ? 8 : 24, `${where} draws its own frame`);
              assert.deepEqual([objectFit, aspectRatio], ['fill', 'auto'], `${where} is not cropped`);
              assert.deepEqual(crop, { x: 0, y: 0, w: 1, h: 1 }, where);
              assert.ok(Math.abs(box.h - box.w * natural.h / natural.w) <= 1, `${where}: natural shape`);
            }
          }
          assert.equal('focal' in resolvePlaces(planted, 'compact').img, false, 'not copied into compact');
        });
      }
    });
  });
