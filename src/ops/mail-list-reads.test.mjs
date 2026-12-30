import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { listBox } from './mail-list-style.js';
import { mailList } from './mail-list.js';

const LIST = { ordered: true, start: 9, items: ['Arrive & <sign>', { text: 'Leave' }] };
const DRAWN = mailList(LIST);
const EMPTY = '<p></p>';

test('the list draws as before: numbered from its start, its words escaped', () => {
  equal(DRAWN, `<ol start="9"${listBox(0, 'decimal')}><li style="margin: 0 0 4px;"><div dir="auto">`
    + 'Arrive &amp; &lt;sign&gt;</div></li><li style="margin: 0 0 4px;"><div dir="auto">Leave</div></li></ol>');
});

test('a list whose own length is past 65,535 has no items, however few it holds', () => {
  const items = ['Arrive'];
  items.length = 65536;
  equal(mailList({ items }), EMPTY);
  const fits = ['Arrive'];
  fits.length = 65535;
  ok(mailList({ items: fits })?.includes('Arrive'));
});

/** What the counting copy of the module kept while reading and drew, in its last call. */
const count = { kept: 0, drawn: 0 };
// Room above the most a refused list keeps here, 523,874 values; the same content read to its end keeps 1,020,502 or
// more. Past it the copy stops, so a missing refusal is red at once, not after 100,000,000 values.
const MOST = 600_000;

/** A fresh copy of the module that counts: both built-ins are taken at load, so they are replaced only then. */
async function countingCopy() {
  const define = Object.defineProperty, toWellFormed = String.prototype.toWellFormed;
  Object.defineProperty = (target, key, field) => {
    if ((count.kept += 1) > MOST) throw new Error(`not refused in time: more than ${MOST} values kept`);
    return define(target, key, field);
  };
  String.prototype.toWellFormed = function () { count.drawn += 1; return Reflect.apply(toWellFormed, this, []); };
  try {
    // @ts-expect-error: the query gives a fresh instance of the module, which tsc does not resolve.
    return /** @type {{ mailList: typeof mailList }} */ (await import('./mail-list.js?counting')).mailList;
  } finally {
    Object.defineProperty = define;
    String.prototype.toWellFormed = toWellFormed;
  }
}
const countingList = await countingCopy();

/** Asks that `content` is refused in time, with at most `drawn` texts drawn. @param {any} content
 * @param {number} drawn */
function refused(content, drawn) {
  count.kept = count.drawn = 0;
  ok(countingList(content) === EMPTY, 'no markup');
  ok(count.kept <= MOST, `refused while reading: ${count.kept} values kept`);
  ok(count.drawn <= drawn, `refused before more is drawn: ${count.drawn} texts drawn`);
}

test('shared content past 1,000,000 values draws as an empty list, at once', () => {
  const leaf = { type: 'list', items: Array(100).fill('w') };
  const middle = { type: 'list', items: Array(100).fill({ text: 'm', children: [leaf] }) };
  refused({ items: Array(100).fill({ text: 't', children: [middle] }) }, 0);
  ok(mailList({ items: Array(20000).fill('x'.repeat(40)) }) === EMPTY, 'markup past 1,000,000 characters');
});
