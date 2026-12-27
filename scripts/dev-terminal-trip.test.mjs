// A real checklist, a long document and only keys from the chosen block. Optional full-window evidence lives
// outside the repository. The demonstration command in the proof bundle requires Chrome even outside CI.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, keyboard, MOD, PAINT } from './lib/keyboard-journey.mjs';

const EVIDENCE = process.env.AGILITY_TERMINAL_SHOTS;
if (process.env.AGILITY_REQUIRE_TERMINAL === '1' && !findChrome()) throw new Error('Chrome required. Set CHROME.');
const TEXT = 'At the bend, turn left and follow the ridge to the lake. '.repeat(6).trim();
const BLOCKS = [
  { id: 'title', type: 'heading', level: 1, heading: 'Before the walk' },
  ...Array.from({ length: 12 }, (_, i) => ({ id: 'p' + i, type: 'paragraph', text: TEXT })),
  { id: 'kit', type: 'list', task: true, items: [
    { text: 'Check weather', checked: true }, { text: 'Pack water' }, { text: 'Take map' },
  ] },
  { id: 'after', type: 'paragraph', text: 'Meet by the gate.' },
  { id: 'end', type: 'paragraph', text: TEXT },
].map((b, i) => ({ ...b, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const PRE = "document.querySelector('#tui-preview pre')";
const HERE = `(() => {
  const box = document.activeElement;
  return [box.getAttribute('aria-label'), box.value, box.selectionStart, box.selectionEnd,
    scrollY, document.querySelector('.inspector').scrollTop];
})()`;

// Measure the actual letters through both nested scroll boxes, the sticky sheet and the header.
const SEEN = `(() => {
  const pre = ${PRE}, region = pre.closest('#tui-preview'), range = document.createRange();
  const node = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT).nextNode();
  const start = node.nodeValue.indexOf('Pack botle');
  if (start < 0) return false;
  range.setStart(node, start);
  range.setEnd(node, start + 'Pack botle'.length);
  const r = range.getBoundingClientRect();
  const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
  return pre.contains(hit) && [pre, region].every(el => {
    const rect = el.getBoundingClientRect();
    return r.top >= rect.top - 1 && r.bottom <= rect.bottom + 1 && r.left >= rect.left && r.right <= rect.right;
  });
})()`;

for (const width of [1440, 390]) {
  test(`Checklist to Terminal and back by keyboard at ${width}`, { skip: !findChrome(), timeout: 120000 }, async t => {
    const { send, evaluate, view, open } = await lookTab(t, BLOCKS);
    const { press, type } = keyboard(send);
    const paint = () => evaluate(PAINT);
    const shot = async name => {
      if (!EVIDENCE) return;
      await mkdir(EVIDENCE, { recursive: true });
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(EVIDENCE, `${width}-${name}.png`), Buffer.from(data, 'base64'));
    };
    const go = async () => {
      for (const type of ['rawKeyDown', 'keyUp']) {
        const press = { type, key: 'F8', code: 'F8', windowsVirtualKeyCode: 119, modifiers: 10 };
        await send('Input.dispatchKeyEvent', press);
      }
      await paint();
      equal(await evaluate(`document.activeElement === ${PRE}`), true, 'focus is in the frame');
    };
    const back = async () => {
      await press('Escape');
      await paint();
      equal(await evaluate("document.getElementById('tui-preview').hidden"), true);
    };
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await view(width, 'light', width === 390 ? 844 : 900);
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await open('/', `${EDITOR}?.readOnly === false`, 'light');
    await evaluate('document.fonts.ready.then(() => true)');
    equal(await evaluate(`${EDITOR}.focusBlock('kit')`), true);
    await press('Enter');
    for (let n = 0; n < 15 && (await evaluate(HERE))[0] !== 'Item 2'; n++) await press('Tab');
    equal((await evaluate(HERE))[0], 'Item 2', 'Tab reached the second task');
    await press('a', MOD);
    await type('Pack botle');
    for (let i = 0; i < 2; i++) {
      for (const type of ['rawKeyDown', 'keyUp']) {
        await send('Input.dispatchKeyEvent', { type, key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
      }
    }
    await paint();
    const before = await evaluate(HERE);
    deepEqual(before.slice(0, 4), ['Item 2', 'Pack botle', 8, 8]);
    ok(before[4] > 0, 'the page is scrolled');
    await shot('1-writing');
    await go();
    await until(() => evaluate(`${PRE}?.textContent.includes('☐ Pack botle')`), Boolean);
    await paint();
    equal(await evaluate(`${PRE}.dataset.focusBlock`), 'kit');
    ok(await evaluate(SEEN), 'the same line is visible');
    await shot('2-terminal');
    await back();
    deepEqual(await evaluate(HERE), before, 'same field, caret, page and sheet scroll');
    await press('t');
    equal((await evaluate(HERE))[1], 'Pack bottle', 'the next letter completes the word');
    await shot('3-back');

    await go();
    await until(() => evaluate(`${PRE}?.textContent.includes('☐ Pack bottle')`), Boolean);
    await press('Tab');
    equal(await evaluate(`document.activeElement === ${PRE}`), false, 'Tab leaves in one step');
    await press('Tab', 8);
    equal(await evaluate(`document.activeElement === ${PRE}`), true);
    await press('ArrowDown');
    equal(await evaluate(`${PRE}.dataset.focusBlock`), 'after');
    await back();
    const paragraph = `document.querySelector('[data-block-id=after] [data-slot=agility-text]')`;
    equal(await evaluate(`document.activeElement === ${paragraph}`), true);
    deepEqual((await evaluate(HERE)).slice(1, 4), ['Meet by the gate.', 0, 0]);
    await press('ArrowDown', 8);
    const selected = await evaluate(HERE);
    ok(selected[3] > selected[2], 'Shift+Down selected text');
    await go();
    await back();
    deepEqual(await evaluate(HERE), selected, 'inline selection restored');
    const saved = await evaluate(`fetch('/api/draft').then(r => r.json()).then(d =>
      d.section.blocks.find(b => b.id === 'kit').items)`);
    deepEqual(saved.map(item => item.text), ['Check weather', 'Pack bottle', 'Take map']);
    equal(saved[0].checked, true);
    t.diagnostic(`${width} px: returned to item 2 at offset 8, scroll ${before[4]}, completed and saved`);
  });
}
