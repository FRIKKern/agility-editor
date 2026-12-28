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

const FOCUS = `(el => el ? [el.localName + (el.id ? '#' + el.id : ''), el.dataset.slot || '-',
  el.getAttribute('aria-label') ?? '-'].join('/') : 'outside')`;
const STOP = `${FOCUS}(document.activeElement)`;
const SECOND = `document.activeElement.matches('input[name=list-item][aria-label="Item 2"]')`;

// Measure the actual letters through both nested scroll boxes, the sticky sheet and the header.
// Keep the unrounded numbers for the check. Only round the compact failure report.
const SEEN = words => `(() => {
  const pre = ${PRE}, region = pre.closest('#tui-preview'), range = document.createRange();
  const node = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT).nextNode();
  const words = ${JSON.stringify(words)}, start = node.nodeValue.indexOf(words);
  const edges = r => [r.left, r.top, r.right, r.bottom].map(n => +n.toFixed(1));
  const box = el => ({ rect: edges(el.getBoundingClientRect()), scroll: [el.scrollLeft, el.scrollTop],
    client: [el.clientWidth, el.clientHeight] });
  const facts = { pre: box(pre), region: box(region), y: scrollY, target: pre.dataset.focusLine,
    header: edges(document.querySelector('.top').getBoundingClientRect()),
    sheet: edges(document.querySelector('.inspector').getBoundingClientRect()) };
  if (start < 0) return { ...facts, missing: words, seen: false };
  range.setStart(node, start);
  range.setEnd(node, start + words.length);
  const r = range.getBoundingClientRect();
  const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
  const inside = el => {
    const rect = el.getBoundingClientRect();
    return r.top >= rect.top - 1 && r.bottom <= rect.bottom + 1 && r.left >= rect.left && r.right <= rect.right;
  };
  const line = String(node.nodeValue.slice(0, start).split('\\n').length - 1);
  return { ...facts, line, rect: edges(r), hit: ${FOCUS}(hit), inside: [inside(pre), inside(region)],
    seen: pre.contains(hit) && [pre, region].every(inside) && r.width > 0 && r.height > 0 };
})()`;

for (const width of [1440, 390]) {
  test(`Checklist to Terminal and back by keyboard at ${width}`, { skip: !findChrome(), timeout: 120000 }, async t => {
    const { send, evaluate, view, open, choose } = await lookTab(t, BLOCKS);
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
    const visible = async words => {
      await until(() => evaluate(`${PRE}?.textContent.includes(${JSON.stringify('☐ ' + words)})`), Boolean);
      await paint();
      equal(await evaluate(`${PRE}.dataset.focusBlock`), 'kit');
      const facts = await evaluate(SEEN(words));
      const message = `the same line is visible at ${width} ${JSON.stringify(facts)}`;
      if (!facts.seen || facts.line !== facts.target) await shot('clipped');
      ok(facts.seen, message);
      equal(facts.target, facts.line, message);
      equal(await evaluate(`document.activeElement === ${PRE}`), true, 'the saved frame still has focus');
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
    await paint();
    equal(await evaluate(`${EDITOR}.focusBlock('kit')`), true);
    await paint();
    const stops = [await evaluate(STOP)];
    equal(await evaluate('document.activeElement.dataset.blockId'), 'kit', stops[0]);
    await press('Enter');
    await paint();
    stops.push('Enter ' + await evaluate(STOP));
    for (let n = 0; n < 15 && !await evaluate(SECOND); n++) {
      await press('Tab');
      await paint();
      stops.push(await evaluate(STOP));
    }
    t.diagnostic(width + ' px ' + stops.join(' → '));
    if (!await evaluate(SECOND)) await shot('missed-item');
    equal(await evaluate(SECOND), true, 'Tab reached the second task. ' + stops.join(' → '));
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
    await visible('Pack botle');
    await shot('2-terminal');
    const layout = await evaluate(`(() => {
      const pre = ${PRE}, region = pre.closest('#tui-preview'), node = pre.firstChild;
      const range = document.createRange();
      range.setStart(node, node.data.indexOf('┏'));
      range.setEnd(node, node.data.lastIndexOf('┛') + 1);
      const ink = range.getBoundingClientRect();
      const top = el => el.getBoundingClientRect().top + el.clientTop;
      const sheet = document.querySelector('.inspector').getBoundingClientRect().top;
      const bar = document.querySelector('[data-slot=agility-bar] > [data-slot=segmented-control]');
      const title = document.querySelector('[data-block-id=title] h1').getBoundingClientRect();
      const hint = region.querySelector('[data-slot=agility-tui-hint]');
      const buttons = region.querySelector('[data-slot=agility-tui-focus-actions]').getBoundingClientRect();
      const first = Math.max(top(pre), top(region), document.querySelector('.top').getBoundingClientRect().bottom);
      const last = Math.min(top(pre) + pre.clientHeight, top(region) + region.clientHeight, sheet);
      return { space: last - ink.bottom, whole: ink.height > 0 && ink.top >= first - 1 && ink.bottom <= last,
        cols: region.querySelector('ui-segmented-control').value, overflow: pre.scrollWidth - pre.clientWidth,
        offset: bar.getBoundingClientRect().left - pre.getBoundingClientRect().left,
        split: buttons.top < top(region) - 1 && buttons.bottom > top(region) + 1,
        short: hint.hidden && hint.nextElementSibling.getBoundingClientRect().height > 0,
        dot: getComputedStyle(pre).backgroundImage.split('radial-gradient').length === 4,
        titleCut: title.top < sheet && title.bottom > sheet };
    })()`);
    const geometry = JSON.stringify(layout);
    ok(layout.whole && layout.space >= 4 && layout.dot, geometry);
    equal(layout.overflow, 0, geometry);
    equal(layout.cols, width === 390 ? '48' : '80', geometry);
    ok(Math.abs(layout.offset) <= 2, geometry);
    if (width === 1440) equal(layout.titleCut, false, geometry);
    else {
      ok(layout.short, geometry);
      equal(layout.split, false, geometry);
      const { nodes } = await send('Accessibility.getFullAXTree');
      const frame = nodes.find(n => n.name?.value === 'Rendered terminal preview' && !n.ignored);
      ok(/Tab.*Esc.*Ctrl\+Shift\+F8/.test(frame?.description?.value), 'screen readers keep all the keys');
    }
    await back();
    deepEqual(await evaluate(HERE), before, 'same field, caret, page and sheet scroll');
    await press('t');
    equal((await evaluate(HERE))[1], 'Pack bottle', 'the next letter completes the word');
    await shot('3-back');

    await go();
    await visible('Pack bottle');
    await press('Tab');
    await paint();
    const left = await evaluate(STOP);
    equal(await evaluate(`document.activeElement === ${PRE}`), false, 'Tab leaves in one step. ' + left);
    await press('Tab', 8);
    await paint();
    equal(await evaluate(`document.activeElement === ${PRE}`), true, left + ' → ' + await evaluate(STOP));
    await visible('Pack bottle');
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
    const items = () => evaluate(`fetch('/api/draft').then(r => r.json()).then(d =>
      d.section.blocks.find(b => b.id === 'kit').items)`);
    const saved = await items();
    deepEqual(saved.map(item => item.text), ['Check weather', 'Pack bottle', 'Take map']);
    equal(saved[0].checked, true);
    t.diagnostic(`${width} px: returned to item 2 at offset 8, scroll ${before[4]}, completed and saved`);

    // Leave a selection, then write in a different item while the frame is open.
    await press('Escape');
    await paint();
    equal(await evaluate(`${EDITOR}.focusBlock('kit')`), true);
    await paint();
    await press('Enter');
    await paint();
    const item = n => `document.querySelector('input[name=list-item][aria-label="Item ${n}"]')`;
    await evaluate(`${item(2)}.focus(); ${item(2)}.select()`);
    await go();
    await evaluate(`${item(3)}.focus(); ${item(3)}.setSelectionRange(8, 8)`);
    await press('s');
    equal((await evaluate(HERE))[1], 'Take maps');
    await choose('web');
    await paint();
    equal(await evaluate('document.activeElement.dataset.blockId'), 'kit');
    const edited = await until(items, rows => rows[2].text === 'Take maps');
    deepEqual(edited.map(row => row.text), ['Check weather', 'Pack bottle', 'Take maps']);
  });
}
