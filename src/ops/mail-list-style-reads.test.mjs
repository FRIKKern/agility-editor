import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { LIST_ITEM, listBox, readList } from './mail-list-style.js';
import { mailList } from './mail-list.js';

const ownKeys = Reflect.ownKeys;
const assign = Object.assign, create = Object.create;
const LIST = { ordered: true, start: 9, items: ['Arrive & <sign>', { text: 'Leave', children: [
  { type: 'list', task: true, items: [{ text: 'Pack', checked: true }, 'Lock up'] }] }, 7] };
const DRAWN = mailList(LIST) ?? '';
const BOXES = [listBox(0), listBox(1), listBox(2, 'none'), listBox(5, 'decimal')];

/** @param {number} depth @param {string} inner */
const nested = (depth, inner) => `<ul${listBox(depth)}><li${LIST_ITEM}>x${inner}</li></ul>`;
/** Lists nested `count` deep, the deepest drawn by `deepest`. @param {number} count @param {string} deepest */
function deep(count, deepest) {
  let html = deepest;
  for (let depth = count - 1; depth >= 0; depth -= 1) html = nested(depth, html);
  return html;
}

test('valid lists read and style exactly as before', () => {
  equal(readList(DRAWN, 0), DRAWN.length);
  equal(readList(`ab${DRAWN}`, 2), DRAWN.length + 2);
  equal(readList(DRAWN, 1), -1);
  equal(readList(deep(7, ''), 0), deep(7, '').length, 'seven levels read');
  equal(readList(deep(8, ''), 0), -1, 'an eighth level is refused');
  equal(BOXES[0], ' style="margin: 1em 0 1em 24px; padding: 0; list-style-type: disc;"');
  equal(BOXES[1], ' style="margin: 4px 0 0 24px; padding: 0; list-style-type: circle;"');
  equal(BOXES[2], ' style="margin: 4px 0 0 24px; padding: 0; list-style-type: none;" role="list"');
  equal(BOXES[3], ' style="margin: 4px 0 0 24px; padding: 0; list-style-type: decimal;"');
  equal(listBox(3), listBox(0).replace('1em 0 1em', '4px 0 0'));
});
