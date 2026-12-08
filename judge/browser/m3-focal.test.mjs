import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { chromeUp, findChrome, profileDir } from '../../scripts/lib/chrome.mjs';
import { createM1Page } from '../../src/model/m1-page.js';
import { judge } from '../judge.mjs';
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
