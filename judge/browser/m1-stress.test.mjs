import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, describe, test } from 'node:test';
import { chromeUp, profileDir } from '../../scripts/lib/chrome.mjs';
import { createM1Page } from '../../src/model/m1-page.js';
import { renderM1StressPage, runM1StressProof } from './m1-stress.mjs';

const port = 26500 + (process.pid % 1000);
const widths = [320, 480, 768, 1280, 1440];
const layoutLaws = ['clipped-text', 'overlap', 'horizontal-scroll'];
const failed = (proof) => proof.laws.filter(({ status }) => status === 'fail');

// No Chrome is a failure, not a skip: a skipped proof would read as a held one.
describe('standalone M1 stress proof in headless Chrome', () => {
  afterEach(async () => {
    assert.equal(await chromeUp(port), false, `Chrome still answers on ${port}`);
    assert.equal(existsSync(profileDir(port)), false, `Chrome profile remains for ${port}`);
  });

  test('all five STRESS-1 cases hold at all five widths', async () => {
    const section = createM1Page();
    const html = renderM1StressPage(section, 'text+40%');
    const [, paragraph, figure, action] = section.blocks;
    const originalText = { p1: paragraph.text, 'img-caption': figure.caption, a1: action.label };
    for (const [id, original] of Object.entries(originalText)) {
      const base = String(original);
      const grown = html.match(new RegExp(`data-block="${id}"[^>]*>([^<]+)<`))?.[1] ?? '';
      assert.ok(grown.startsWith(base), id);
      assert.equal(grown.length - base.length, Math.ceil(base.length * 0.4), id);
    }

    const { results, passed } = await runM1StressProof({ port });
    assert.deepEqual(section, createM1Page());
    assert.deepEqual(results.map(({ name }) => name), ['text+40%', 'heading-3x', 'rtl', 'zoom-200', 'missing-image']);
    for (const { name, proof } of results) {
      assert.deepEqual(proof.diffs.map(({ width }) => width), widths, name);
      assert.deepEqual(proof.reading_order, ['h1', 'p1', 'img', 'img-caption', 'a1'], name);
      for (const id of layoutLaws) {
        assert.equal(proof.laws.find((law) => law.id === id)?.measured, 0, `${name}: ${id}`);
      }
      assert.deepEqual(failed(proof), [], name);
      assert.equal(proof.status, 'pass', name);
    }
    assert.equal(passed, true);

    const [expanded, heading, rtl, zoomed, missing] = results.map(({ proof }) => proof);
    const h1 = (proof, frame, width) => proof.boxes[frame][width].find((box) => box.block === 'h1');
    assert.equal(heading.outline[0].text, 'Welcome Welcome Welcome');
    assert.ok(rtl.boxes.desktop[1280].find((box) => box.block === 'h1').x
      > expanded.boxes.desktop[1280].find((box) => box.block === 'h1').x);
    assert.ok(missing.boxes.phone[320].find((box) => box.block === 'img').h
      < expanded.boxes.phone[320].find((box) => box.block === 'img').h);
    // At 200% a 1280 px window is 640 CSS px: the compact grid draws the heading full width at twice its height.
    assert.ok(h1(zoomed, 'desktop', 1280).w > h1(expanded, 'desktop', 1280).w);
    assert.ok(h1(zoomed, 'desktop', 1280).h >= 2 * h1(expanded, 'desktop', 1280).h);
    assert.ok(h1(zoomed, 'phone', 320).x + h1(zoomed, 'phone', 320).w <= 320);
  });
});
