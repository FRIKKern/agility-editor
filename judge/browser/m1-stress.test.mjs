import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, describe, test } from 'node:test';
import { chromeUp, findChrome, profileDir } from '../../scripts/lib/chrome.mjs';
import { createM1Page } from '../../src/model/m1-page.js';
import { judgeM1StressPages, renderM1StressPage, runM1StressProof } from './m1-stress.mjs';

const port = 26500 + (process.pid % 1000);
const widths = [320, 480, 768, 1280, 1440];
const layoutLaws = ['clipped-text', 'overlap', 'horizontal-scroll'];
const failed = (proof) => proof.laws.filter(({ status }) => status === 'fail');

describe('standalone M1 stress proof in headless Chrome', { skip: !findChrome() }, () => {
  afterEach(async () => {
    assert.equal(await chromeUp(port), false, `Chrome still answers on ${port}`);
    assert.equal(existsSync(profileDir(port)), false, `Chrome profile remains for ${port}`);
  });

  test('all four variants hold at all five widths', async () => {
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
    assert.deepEqual(results.map(({ name }) => name), ['text+40%', 'heading-3x', 'rtl', 'missing-image']);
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

    const [expanded, heading, rtl, missing] = results.map(({ proof }) => proof);
    assert.equal(heading.outline[0].text, 'Welcome Welcome Welcome');
    assert.ok(rtl.boxes.desktop[1280].find((box) => box.block === 'h1').x
      > expanded.boxes.desktop[1280].find((box) => box.block === 'h1').x);
    assert.ok(missing.boxes.phone[320].find((box) => box.block === 'img').h
      < expanded.boxes.phone[320].find((box) => box.block === 'img').h);
  });

  test('a fixed-height heading fails clipped-text at all five widths', async () => {
    const html = renderM1StressPage(createM1Page(), 'heading-3x').replace('</head>',
      '<style>h1 { height: 16px; overflow: hidden; }</style></head>');
    const [{ proof }] = await judgeM1StressPages([{ name: 'fixed-height', html }], { port });
    assert.equal(proof.status, 'fail');
    assert.deepEqual(failed(proof), [{ id: 'clipped-text', status: 'fail', measured: widths.length, threshold: 0 }]);
    assert.deepEqual(proof.diffs.map(({ width }) => width), widths);
    for (const { frame, width } of proof.diffs) {
      assert.equal(proof.boxes[frame][width].find((box) => box.block === 'h1').h, 16, `width ${width}`);
    }
  });
});
