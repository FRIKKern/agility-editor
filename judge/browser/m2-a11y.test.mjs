import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, describe, test } from 'node:test';
import { chromeUp, findChrome, profileDir } from '../../scripts/lib/chrome.mjs';
import { createM1Page } from '../../src/model/m1-page.js';
import { runM2A11yProof } from './m2-a11y.mjs';

describe('M2 accessibility proof in headless Chrome', { skip: !findChrome() }, () => {
  const port = 28500 + (process.pid % 1000);

  afterEach(async () => {
    assert.equal(await chromeUp(port), false, 'Chrome must exit after each proof');
    assert.equal(existsSync(profileDir(port)), false, 'Chrome must leave no profile');
  });

  test('the M1 page passes Seam 5, Tab order, heading outline and AAA canvas text contrast', async () => {
    const proof = await runM2A11yProof({ port });
    assert.equal(proof.ok, true, JSON.stringify(proof, null, 2));
    assert.equal(proof.ax.ok, true);
    // The canvas's model is read from its blocks, and each model has its own walk (canvas-walk.mjs).
    const roving = proof.keyboard.model === 'roving';
    // The frame group is found by its values; its name is the chrome's words, so any name that is not blank passes.
    const [frame, ...parts] = proof.ax.checks;
    assert.equal(frame.role, 'radiogroup');
    assert.match(frame.name ?? '', /\S/);
    assert.deepEqual(parts.map(({ role, name }) => [role, name]), [
      ['radio', 'Wide'], ['radio', 'Compact'],
      ['toolbar', 'Edit'], ['button', 'Undo'], ['button', 'Redo'], ['button', 'Publish request'],
      ...roving ? [['group', 'Canvas']] : [], ['group', 'Hero'], ['group', 'Figure'], ['slider', 'Figure width'],
    ]);
    assert.deepEqual(proof.ax.checks.filter(({ state }) => state).map(({ name, state, actual }) =>
      [name, state, actual]), [
      ['Wide', 'checked', 'true'], ['Compact', 'checked', 'false'],
      ['Publish request', 'disabled', true], ['Figure width', 'focused', true],
    ]);
    // A block is found by its words; the name it was found by may add its type or cut them (ax-said.mjs).
    assert.equal(proof.names.ok, true);
    assert.deepEqual(proof.names.blocks.map(({ block, type, words, apart }) => [block, type, words, apart]),
      ['h1', 'p1', 'img', 'a1'].map((block) => [block, true, true, true]));
    assert.equal(proof.keyboard.ok, true);
    if (roving) {
      // One Tab stop: Tab enters on Hero and leaves from it; End, Home and ArrowDown reach every block.
      assert.equal(proof.keyboard.tabStops, 1);
      assert.deepEqual(proof.keyboard.stops, ['frame:wide', 'block:h1', 'block:a1', 'block:h1', 'block:p1',
        'block:img', 'block:a1', 'block:h1', 'after-editor', 'block:h1']);
      assert.deepEqual(proof.keyboard.positions.map(({ block, description, ok }) => [block, description, ok]), [
        ['h1', '1 of 4', true], ['p1', '2 of 4', true], ['img', '3 of 4, selected', true], ['a1', '4 of 4', true],
      ]);
    } else {
      assert.equal(proof.keyboard.tabStops, 4);
      assert.deepEqual(proof.keyboard.stops, ['frame:wide', 'block:h1', 'block:p1', 'block:img', 'block:a1',
        'after-editor']);
      assert.equal(proof.keyboard.positions, null);
    }
    assert.equal(proof.keyboard.traps, 0);
    assert.equal(proof.keyboard.bodyDrops, 0);
    assert.equal(proof.keyboard.returnedFromSlider, true);
    assert.deepEqual(proof.outline, { ok: true, headings: [{ level: 1, text: 'Welcome' }], skippedLevels: 0 });
    assert.equal(proof.contrast.ok, true);
    assert.deepEqual(proof.contrast.samples.map(({ block, min }) => [block, min]),
      [['h1', 4.5], ['p1', 7], ['img', 7], ['a1', 7]]);
    for (const { ratio, min, text } of proof.contrast.samples) assert.ok(ratio >= min, text);
  });

  test('planted: the figure drawn beside the heading is walked in drawn order, not the page\'s order', async () => {
    const section = createM1Page();
    // The page lists h1, p1, img, a1. Drawn, the figure now sits beside the heading: h1, img, p1, a1.
    section.layout.frames.wide.places.img.area = [1, 14, 5, 22];
    const proof = await runM2A11yProof({ port, section });
    assert.equal(proof.ok, true, JSON.stringify(proof, null, 2));
    if (proof.keyboard.model === 'roving') {
      // The arrows, Home and End and each block's "i of n" go by where the blocks are drawn.
      assert.deepEqual(proof.keyboard.stops, ['frame:wide', 'block:img', 'block:a1', 'block:h1', 'block:img',
        'block:p1', 'block:a1', 'block:h1', 'after-editor', 'block:h1']);
      assert.deepEqual(proof.keyboard.positions.map(({ block, description, ok }) => [block, description, ok]), [
        ['h1', '1 of 4', true], ['img', '2 of 4, selected', true], ['p1', '3 of 4', true], ['a1', '4 of 4', true],
      ]);
    } else {
      // Tab goes by the page's order, wherever the blocks are drawn.
      assert.deepEqual(proof.keyboard.stops, ['frame:wide', 'block:h1', 'block:p1', 'block:img', 'block:a1',
        'after-editor']);
    }
  });

  test('an H3 after H1 fails the outline audit', async () => {
    const section = createM1Page();
    section.blocks.push({ type: 'heading', id: 'details', level: 3, heading: 'Details' });
    const proof = await runM2A11yProof({ port, section });
    assert.equal(proof.ok, false);
    assert.deepEqual(proof.outline, {
      ok: false, headings: [{ level: 1, text: 'Welcome' }, { level: 3, text: 'Details' }], skippedLevels: 1,
    });
    assert.ok(proof.ax.ok && proof.keyboard.ok && proof.contrast.ok, JSON.stringify(proof, null, 2));
  });

  test('planted: two blocks named Hero cannot be told apart, so the names audit and the Hero check fail', async () => {
    const section = createM1Page();
    section.blocks.push({ type: 'heading', id: 'h2', level: 2, label: 'Hero', heading: 'More' });
    const proof = await runM2A11yProof({ port, section });
    assert.equal(proof.ok, false);
    assert.equal(proof.names.ok, false);
    assert.deepEqual(proof.names.blocks.filter(({ apart }) => !apart).map(({ block }) => block), ['h1', 'h2']);
    assert.deepEqual(proof.ax.checks.filter(({ ok }) => !ok).map(({ name }) => name), ['Hero']);
    assert.ok(proof.keyboard.ok && proof.outline.ok && proof.contrast.ok, JSON.stringify(proof, null, 2));
  });
});
