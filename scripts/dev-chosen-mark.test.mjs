// In Chrome with a mouse: the mark round what is chosen. One thin line by mouse, a thicker one by keyboard. Three small
// handles on one chosen block, whether the pointer is there or not, and none on several. Blocks chosen together share
// one frame only when all inside it are chosen. A thin line comes with the mouse on a block's handle, and goes at a
// key. A drag shows the open place alone, and the drop moves neither the page nor the panel. AGILITY_EVIDENCE_DIR keeps
// pictures.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { OPEN_DETAILS } from '../test-support/details.mjs';
import { contrast, lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const words = 'The water comes from the harbour and is warmed by the old engine before it reaches the pool. ';
const LONG = Array.from({ length: 14 }, (_, i) => ({ id: 'b' + i, type: 'paragraph', text: words.repeat(1 + i % 3),
  wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const COLUMNS = LONG.slice(0, 5).map((b, i) => ({ ...b, wide: i && i < 4 ? [2, 1 + (i - 1) * 8, 3, 1 + i * 8]
  : [i ? 3 : 1, 1, i ? 4 : 2, 25] }));
const editor = query('bp-agility'), canvas = '[data-slot=agility-canvas]', SHIFT = 8;
const node = id => query(`${canvas} [data-block-id=${id}]`);

/** Each chosen block's line and seen handles, and the common frame. */
const MARK = `(() => {
  const line = el => { const css = getComputedStyle(el); return css.borderTopColor === 'rgba(0, 0, 0, 0)' ? 0
    : parseFloat(css.borderTopWidth) + (css.outlineStyle === 'solid' && css.outlineOffset === '0px'
      && css.outlineColor === css.borderTopColor ? parseFloat(css.outlineWidth) : 0); };
  const seen = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    && el.getBoundingClientRect().bottom > el.parentElement.getBoundingClientRect().top - 20;
  const chosen = [...document.querySelectorAll('${canvas} [aria-selected=true]')];
  return { lines: chosen.map(line),
    handles: chosen.flatMap(el => [...el.querySelectorAll('[data-resize]')].filter(seen).map(h => h.dataset.resize)),
    frames: [...document.querySelectorAll('[data-slot=agility-chosen]')].map(line) };
})()`;

async function openPage(t, blocks, width, theme) {
  const tab = await lookTab(t, blocks, undefined, { mouse: true }), { send, evaluate } = tab;
  await tab.view(width, theme, width === 390 ? 844 : 900);
  await tab.open('/', `${editor}?.readOnly === false && !!${editor}.section`, theme);
  const mouse = (type, at, buttons = 0) => send('Input.dispatchMouseEvent',
    { type, ...at, buttons, ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }) });
  const paint = () => evaluate('new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame))'
    + '.then(() => true)');
  const middle = id => evaluate(`(() => { const r = ${node(id)}.getBoundingClientRect();
    return { x: r.left + r.width / 3, y: r.top + Math.min(r.height / 2, 60) }; })()`);
  /** The middle of a block's handle, which comes when the mouse is over the block. */
  const grip = async id => {
    const over = await middle(id);
    await mouse('mouseMoved', { ...over, x: over.x + 1 });
    await mouse('mouseMoved', over);
    return evaluate(`(() => { const r = ${node(id)}.querySelector('[data-grip]').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  };
  /** Chooses a block by its handle: a click in its words writes there. */
  const click = async (id, modifiers = 0) => {
    await evaluate(`${node(id)}.scrollIntoView({ block: 'center' }); true`);
    await paint();
    const at = { ...await grip(id), modifiers };
    await mouse('mouseMoved', at);
    await mouse('mousePressed', at, 1);
    await mouse('mouseReleased', at);
  };
  const shot = async name => {
    await paint();
    if (!process.env.AGILITY_EVIDENCE_DIR) return;
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    await writeFile(join(process.env.AGILITY_EVIDENCE_DIR, `mark-${width}-${theme}-${name}.jpg`),
      Buffer.from(data, 'base64'));
  };
  const mark = async (name, want) => {
    await shot(name);
    deepEqual(await evaluate(MARK), { lines: [], handles: [], frames: [], ...want }, name);
  };
  const away = () => mouse('mouseMoved', { x: 3, y: 3 });
  const media = features => send('Emulation.setEmulatedMedia', { features:
    [{ name: 'prefers-color-scheme', value: theme }, ...features] });
  return { ...tab, mouse, middle, grip, click, away, shot, mark, media, paint };
}

for (const width of [1440, 390]) for (const theme of ['light', 'dark']) {
  test(`one and two chosen at ${width} px, ${theme}`, { timeout: 90000, skip: !findChrome() }, async t => {
    const { click, away, mark, media, evaluate, key, shot } = await openPage(t, LONG, width, theme);
    const all = ['e', 's', 'se'];
    await click('b4');
    await mark('mouse', { lines: [1], handles: all });
    const [line, ground] = await evaluate(`[getComputedStyle(${node('b4')}).borderTopColor,
      getComputedStyle(${query(canvas)}).backgroundColor]`);
    if (/^rgb\(/.test(ground)) ok(contrast(line, ground) >= 3, `${line} on ${ground}`);
    await away();
    await mark('mouse-away', { lines: [1], handles: all });
    await click('b5', SHIFT);
    await mark('two-by-mouse', { lines: [0, 0], frames: [1] });
    await key('Escape', 'Escape');
    await evaluate(`${editor}.focusBlock('b4')`);
    await away();
    await mark('keyboard', { lines: [2], handles: all });
    await key('ArrowDown', 'ArrowDown', SHIFT);
    // The keyboard's line is drawn over all blocks too, so that no neighbour covers a side of it.
    await mark('two-by-keyboard', { lines: [0, 2], frames: [1, 2] });
    await media([{ name: 'forced-colors', value: 'active' }]);
    // The browser picks the colours then, one for a border and maybe another for an outline.
    const forced = await evaluate(`[${node('b4')}, ${node('b5')}].map(el => { const css = getComputedStyle(el);
      const seen = colour => colour !== css.backgroundColor && colour !== 'rgba(0, 0, 0, 0)';
      return { border: seen(css.borderTopColor) && css.borderTopWidth,
        outline: css.outlineStyle === 'solid' && seen(css.outlineColor) && css.outlineWidth }; })`);
    deepEqual(forced[1], { border: '1px', outline: '1px' }, 'the keyboard has its thicker line');
    equal(forced[0].outline, false, 'and the other one chosen has not');
    equal((await evaluate(MARK)).frames[0], 1);
    await click('b4');
    await shot('forced');
    const edges = await evaluate(`[${node('b4')}, ${node('b6')}].map(el => { const css = getComputedStyle(el);
      return [css.borderTopColor, css.outlineColor, css.backgroundColor]; })`);
    ok(edges[0][0] !== edges[0][2], `the chosen one has a line in forced colours: ${edges[0]}`);
    deepEqual(edges[1].slice(0, 2), [edges[1][2], edges[1][2]], 'and the others have none');
  });
  test(`a drag and its drop at ${width} px, ${theme}`, { timeout: 90000, skip: !findChrome() }, async t => {
    const { click, mouse, middle, mark, evaluate, paint } = await openPage(t, LONG, width, theme);
    const place = `(() => ({ scroll: Math.round(scrollY),
      panel: Math.round(${query('.inspector')}.getBoundingClientRect().top + scrollY) }))()`;
    await click('b5');
    await evaluate(OPEN_DETAILS);
    await paint();
    const from = await middle('b5'), to = await middle('b6'), rev = await evaluate(`${editor}.rev`);
    await mouse('mouseMoved', from);
    await mouse('mousePressed', from, 1);
    await mouse('mouseMoved', { x: from.x, y: from.y + 12 }, 1);
    await mouse('mouseMoved', { x: from.x, y: to.y }, 1);
    await until(() => evaluate("document.querySelectorAll('[data-slot=agility-ghost]').length"), n => n === 1);
    await mark('dragging', { lines: [0] });
    // It isn't pale in its place any more: it is in the hand, and the place it will get stands open.
    deepEqual(await evaluate(`(() => { const block = ${node('b5')};
      return [getComputedStyle(block).outlineStyle, getComputedStyle(block.firstElementChild).visibility,
        document.querySelectorAll('[data-held] [data-block-id=b5]').length,
        document.querySelectorAll('[data-slot=agility-place]').length]; })()`), ['none', 'hidden', 1, 1]);
    const held = await evaluate(place);
    await mouse('mouseReleased', { x: from.x, y: to.y });
    await until(() => evaluate(`${editor}.readOnly === false && ${editor}.rev !== '${rev}'`), Boolean);
    // The line and the handles come when the block has landed.
    await paint();
    await until(() => evaluate(`${node('b5')}.getAnimations({ subtree: true }).length`), n => n === 0);
    await mark('dropped', { lines: [1], handles: ['e', 's', 'se'] });
    equal((await evaluate(place)).scroll, held.scroll, 'the page stays');
    const low = `${query('.inspector')}.hasAttribute('data-low')`;
    equal(await evaluate(low), true, 'the panel stays low');
    await click('b5');
    await paint();
    equal(await evaluate(low), false, 'until the author does something else');
  });
}

// The words are for writing, so the mouse over them draws nothing round the block. Over the handle the line shows what
// it holds.
test('the thin line comes with the mouse on the handle, and goes at a key, until the mouse moves', {
  timeout: 90000, skip: !findChrome(),
}, async t => {
  const { mouse, middle, grip, evaluate, key, paint } = await openPage(t, LONG, 1440, 'light');
  const faint = async () => { await paint(); return evaluate(`getComputedStyle(${node('b2')}).borderTopColor`); };
  await evaluate(`${editor}.focusBlock('b4')`);
  const at = await middle('b2'), none = 'rgba(0, 0, 0, 0)';
  equal(await faint(), none);
  await mouse('mouseMoved', at);
  equal(await faint(), none, 'over the words');
  await mouse('mouseMoved', await grip('b2'));
  ok(await faint() !== none, 'over the handle');
  await key('ArrowDown', 'ArrowDown');
  equal(await faint(), none);
  // The key may scroll the page, and so may the author: a pointer that stands still doesn't bring the line back.
  await evaluate(`${node('b2')}.scrollIntoView({ block: 'center' }); true`);
  const now = await middle('b2');
  equal(await faint(), none);
  await mouse('mouseMoved', { ...now, x: now.x + 9 });
  await mouse('mouseMoved', await grip('b2'));
  ok(await faint() !== none);
});

test('one frame only when all inside it are chosen', { timeout: 90000, skip: !findChrome() }, async t => {
  const { click, mark } = await openPage(t, COLUMNS, 1440, 'light');
  await click('b1');
  await click('b3', SHIFT);
  await mark('first-and-third', { lines: [1, 1] });
  await click('b2', SHIFT);
  await mark('whole-row', { lines: [0, 0, 0], frames: [1] });
});

