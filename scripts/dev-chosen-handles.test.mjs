// In Chrome with a mouse: the three handles on a chosen block. They stand on its own lines, whatever its height, and
// take no press that is meant for a neighbour, or for the middle of a narrow block.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { until } from '../test-support/look-tab.mjs';
import { editor, node, openPage, options, text } from '../test-support/mark-page.mjs';

test('the width’s 24 px square is whole, and nobody else’s, while a low block grows in place', options, async t => {
  const { evaluate, choose, paint } = await openPage(t);
  const grow = height => evaluate(`Object.assign(${node('b3')}.style, { height: '${height}px', padding: 0 }); true`);
  await grow(47);
  await choose('b3');
  const found = {};
  for (const height of [47, 48, 50, 60, 68]) {
    await grow(height);
    await paint();
    // Every pixel of the square, and the handles that are drawn.
    found[height] = await evaluate(`(() => { const block = ${node('b3')}, wide = block.querySelector('[data-resize=e]');
      const r = wide.firstElementChild.getBoundingClientRect();
      let mine = 0;
      for (let x = 0; x < 24; x++) for (let y = 0; y < 24; y++)
        if (document.elementFromPoint(r.left + x + 0.5, r.top + y + 0.5)?.closest('[data-resize]') === wide) mine++;
      return [Math.round(r.width), Math.round(r.height), mine,
        [...block.querySelectorAll('[data-resize]')].filter(h => h.checkVisibility()).length]; })()`);
  }
  const whole = [24, 24, 24 * 24];
  deepEqual(found, { 47: [...whole, 1], 48: [...whole, 3], 50: [...whole, 3], 60: [...whole, 3], 68: [...whole, 3] });
});

for (const width of [1440, 390]) {
  test(`the middle of a block one column wide moves it, and opens its words, at ${width} px`, options, async t => {
    const list = [{ id: 'thin', type: 'paragraph', text: 'We go to sea.', wide: [1, 1, 3, 2], compact: [1, 1, 3, 2] },
      { id: 'rest', type: 'paragraph', text, wide: [3, 1, 4, 25], compact: [3, 1, 4, 9] }];
    const { evaluate, mouse, paint, key } = await openPage(t, list, width,
      section => { section.layout.article = false; });
    const frame = width === 390 ? 'compact' : 'wide', area = () => evaluate(
      `${editor}.section.layout.frames.${frame}.places.thin.area`);
    const middle = () => evaluate(`(() => { const r = ${node('thin')}.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: Math.round(r.width), height: r.height }; })()`);
    const { width: across, height, ...at } = await middle();
    ok(across <= 48 && height > 50, `${across} × ${height}`);
    const press = async clickCount => {
      await mouse('mousePressed', { ...at, clickCount }, 1);
      await mouse('mouseReleased', { ...at, clickCount });
      await paint();
    };
    await press(1);
    equal(await evaluate(`${editor}.selected.join()`), 'thin');
    equal(await evaluate("document.activeElement.localName"), 'textarea', 'a click writes');
    await evaluate('new Promise(done => setTimeout(() => done(true), 700))');
    await press(1);
    await press(2);
    equal(await evaluate("document.activeElement.localName"), 'textarea', 'a double-click writes');
    await key('Escape', 'Escape');
    await until(() => evaluate(`${editor}.readOnly`), locked => !locked);
    const { x, y } = await middle(), rev = await evaluate(`${editor}.rev`);
    deepEqual(await area(), [1, 1, 3, 2]);
    await mouse('mousePressed', { x, y }, 1);
    for (const dx of [12, 2 * across + 24]) await mouse('mouseMoved', { x: x + dx, y }, 1);
    await mouse('mouseReleased', { x: x + 2 * across + 24, y });
    await until(() => evaluate(`${editor}.readOnly === false && ${editor}.rev !== '${rev}'`), Boolean);
    const [, left, , right] = await area();
    ok(left > 1, 'a drag moves it');
    equal(right - left, 1, 'and it is as wide as before');
  });
}

test('the two lower handles stand on the lower line, or are not there on a block under 48 px', options, async t => {
  const { evaluate, choose, paint } = await openPage(t);
  const found = {};
  for (const height of [20, 47, 47.9, 48, 48.1, 49]) {
    await evaluate(`Object.assign(${node('b4')}.style, { height: '${height}px', padding: 0 }); true`);
    await choose('b4');
    await paint();
    found[height] = await evaluate(`(() => { const block = ${node('b4')}, b = block.getBoundingClientRect();
      return [...block.querySelectorAll('[data-resize]')].filter(h => h.checkVisibility({ visibilityProperty: true,
        opacityProperty: true })).map(h => { const r = h.getBoundingClientRect(), y = (r.top + r.bottom) / 2;
        return h.dataset.resize === 'e' ? ['e', y > b.top && y < b.bottom]
          : [h.dataset.resize, Math.abs(y - b.bottom) < 2]; }); })()`);
    await evaluate(`${editor}.select([]); true`);
  }
  const one = [['e', true]], all = [['e', true], ['s', true], ['se', true]];
  deepEqual(found, { 20: one, 47: one, 47.9: one, 48: all, 48.1: all, 49: all });
});

test('a handle takes no press that is meant for the block below', options, async t => {
  const { evaluate, choose, away } = await openPage(t);
  const at = (where, dy) => evaluate(`(() => { const r = ${node('b4')}.getBoundingClientRect();
    const hit = document.elementFromPoint(${where}, r.bottom + ${dy});
    return hit?.closest('[data-resize]') ? 'handle' : hit?.closest('[data-block-id]')?.dataset.blockId ?? 'none';
  })()`);
  await choose('b4');
  await away();
  for (const where of ['r.left + r.width / 2', 'r.right - 8']) {
    equal(await at(where, -12), 'handle', 'inside the block');
    for (const dy of [6, 9, 12]) ok(await at(where, dy) !== 'handle', `${dy} px below the line`);
  }
});
