// In Chrome with a mouse: the handle beside a block. It stands 8 px outside what is seen, takes no letter's place, and
// chooses, adds and moves. AGILITY_EVIDENCE_DIR keeps pictures of it, and of a text that was opened with one click.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { BLOCKS, editor, node, openPage, OPTIONS } from '../test-support/one-click-page.mjs';
import { until } from '../test-support/look-tab.mjs';

const SHIFT = 8;
test('it stands 8 px outside what is seen, takes no letter’s place, chooses and moves', OPTIONS, async (t) => {
  const { evaluate, mouse, paint, shot, send, key } = await openPage(t);
  const over = async (/** @type {string} */ id) => {
    await evaluate(`${node(id)}.scrollIntoView({ block: 'center', behavior: 'instant' }); true`);
    await paint();
    const at = await evaluate(`(() => { const block = ${node(id)}, r = block.firstElementChild.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 14) }; })()`);
    await mouse('mouseMoved', { ...at, x: at.x + 1 });
    await mouse('mouseMoved', at);
    return evaluate(`(() => { const block = ${node(id)}, grip = block.querySelector('[data-grip]');
      const dots = grip.firstElementChild.getBoundingClientRect(), box = grip.getBoundingClientRect();
      const host = block.querySelector('blockquote > p') ?? block.firstElementChild, range = document.createRange();
      const words = /^(P|H\\d)$/.test(host.tagName);
      range.selectNodeContents(host);
      const lines = words ? [...range.getClientRects()] : [host.getBoundingClientRect()];
      const rtl = getComputedStyle(host).direction === 'rtl', line = lines[0];
      const mid = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      const edge = rtl ? Math.max(...lines.map((l) => l.right)) : Math.min(...lines.map((l) => l.left));
      const room = (rtl ? innerWidth - edge : edge) - 28;
      return { mid, edge, side: Math.abs((rtl ? box.left - edge : edge - box.right) - Math.min(8, room)) < 1,
        inside: box.left >= 0 && box.right <= innerWidth,
        level: !words || Math.abs((line.top + line.bottom) / 2 - mid.y) < 2,
        hit: document.elementFromPoint(mid.x, mid.y)?.closest('[data-grip]') === grip,
        size: [dots.width, dots.height, box.width, box.height] }; })()`);
  };
  /** @type {Record<string, any>} */ const found = {};
  for (const { id } of BLOCKS) {
    if (id === 'empty') continue;
    const { mid: _mid, edge, ...rest } = await over(id);
    found[id] = rest;
    if (id === 'left') ok(edge >= 30, `at least 2 px of air in the outermost column: ${edge}`);
    if (['title', 'quote', 'list', 'photo', 'rtl', 'right'].includes(id)) await shot(`handle-${id}`);
  }
  const want = { side: true, inside: true, level: true, hit: true, size: [10, 16, 28, 28] };
  deepEqual(found, Object.fromEntries(Object.keys(found).map((id) => [id, want])));

  // A click chooses, Shift adds, and a drag moves the text with its words as they are.
  const { mid } = await over('long');
  await mouse('mouseMoved', mid);
  await paint();
  await shot('handle-under-mouse');
  await mouse('mousePressed', mid, 1);
  await mouse('mouseReleased', mid);
  deepEqual(await evaluate(`[${editor}.selected.join(), document.activeElement.dataset.blockId]`), ['long', 'long']);
  const next = await over('spaces');
  await mouse('mousePressed', { ...next.mid, modifiers: SHIFT }, 1);
  await mouse('mouseReleased', { ...next.mid, modifiers: SHIFT });
  equal(await evaluate(`${editor}.selected.join()`), 'long,spaces');
  await key('Escape');
  await evaluate(`${editor}.select([]); true`);
  const order = `${editor}.section.blocks.map((b) => b.id).join()`, was = await evaluate(order);
  const from = (await over('spaces')).mid, to = await evaluate(`(() => { const r = ${node('long')}
    .getBoundingClientRect(); return r.top + 6; })()`);
  await mouse('mousePressed', from, 1);
  await mouse('mouseMoved', { x: from.x, y: from.y - 12 }, 1);
  await mouse('mouseMoved', { x: from.x, y: to }, 1);
  await until(() => evaluate(`document.querySelectorAll('[data-slot=agility-ghost]').length`), (n) => n === 1);
  await mouse('mouseMoved', { x: from.x + 1, y: to }, 1);
  await paint();
  await shot('handle-drag');
  deepEqual(await evaluate(`[...document.querySelectorAll('[data-held] [data-grip]')].map((el) => el.style.color)`),
    ['var(--ui-foreground)'], 'the handle is in the hand with the block, and as dark');
  await mouse('mouseReleased', { x: from.x, y: to });
  const moved = await until(() => evaluate(`${editor}.readOnly === false && ${order}`), (now) => now && now !== was);
  ok(moved.indexOf('spaces') < moved.indexOf('long'), moved);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
  await over('title');
  await shot('handle-forced');
});

for (const theme of ['light', 'dark']) for (const width of [1440, 768, 390]) {
  test(`pictures: at ${width} px, ${theme}`, { ...OPTIONS, skip: OPTIONS.skip || !process.env.AGILITY_EVIDENCE_DIR },
    async (t) => {
      const { click, aim, paint, shot, mouse, evaluate } = await openPage(t, width, { theme });
      for (const id of ['title', 'long', 'list', 'photo', 'left', 'right', 'quote']) {
        await evaluate(`${node(id)}.scrollIntoView({ block: 'center', behavior: 'instant' }); true`);
        await paint();
        const middle = (/** @type {string} */ of) => evaluate(`(() => { const r = ${of}.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 14) }; })()`);
        const at = await middle(`${node(id)}.firstElementChild`);
        await mouse('mouseMoved', { ...at, x: at.x + 1 });
        await mouse('mouseMoved', at);
        await paint();
        await shot(`${width}-${theme}-${id}`);
        if (id !== 'long') continue;
        await mouse('mouseMoved', await middle(`${node(id)}.querySelector('[data-grip]')`));
        await paint();
        await shot(`${width}-${theme}-${id}-on-handle`);
      }
      await click((await aim('left', 0.5)).at);
      await paint();
      await shot(`${width}-${theme}-caret`);
    });
}
