// In Chrome with a mouse: the three handles on a chosen block. They stand on its own lines, whatever its height, and
// take no press that is meant for a neighbour, or for the middle of a narrow block.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { until } from '../test-support/look-tab.mjs';
import { editor, node, openPage, options, text } from '../test-support/mark-page.mjs';

for (const width of [1440]) {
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
