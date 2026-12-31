import { equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { CALLOUT_GAP } from './mail-callout-gap.js';
import { CALLOUT_CELL, CHIP_LINK, CHIP_OPEN, QUOTE_CELL, RULED, cellOf, chip } from './mail-cells.js';
import { METRIC_CELL } from './mail-metric.js';
import { renderMailHtml } from './mail-render.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const remove = Reflect.deleteProperty, apply = Reflect.apply, isFrozen = Object.isFrozen;
const setAdd = Set.prototype.add, setDelete = Set.prototype.delete;

const NO_CHIP = { name: 'TypeError', message: 'a chip is made from a string address, words and direction' };
const CHIP = `${CHIP_OPEN}<a href="#news"${CHIP_LINK} dir="auto">Read more</a></td></tr></table>`;
const PARAGRAPHS = [{ id: 'p1', type: 'paragraph', content: { text: 'One' } },
  { id: 'p2', type: 'paragraph', content: { text: 'Two' } }];

/** Puts RULED's own Set entries back to callout and quote, whatever a test did to them. */
function restore() {
  for (const type of ['paragraph', 'heading']) apply(setDelete, RULED, [type]);
  for (const type of ['callout', 'quote']) apply(setAdd, RULED, [type]);
  for (const key of ['has', 'add', 'delete', 'clear']) if (describe(RULED, key)?.writable) remove(RULED, key);
}

/** Whether `html` draws a callout gap between the two paragraphs. @param {string} html */
const gapped = (html) => html.includes(CALLOUT_GAP);

test('a Set.prototype member called on RULED itself changes no answer of has', () => {
  try {
    apply(setAdd, RULED, ['paragraph']);
    apply(setDelete, RULED, ['quote']);
    equal(RULED.has('paragraph'), false, 'a type added through Set.prototype.add is not ruled');
    equal(RULED.has('quote'), true, 'a type deleted through Set.prototype.delete stays ruled');
    equal(gapped(renderMailHtml(PARAGRAPHS)), false);
  } finally {
    restore();
  }
});

test('a chip is made only from strings: no toString, valueOf, proxy trap or trap error runs', () => {
  const seen = { ran: 0 };
  const sly = { toString() { seen.ran += 1; return '#news'; }, valueOf() { seen.ran += 1; return '#news'; },
    [Symbol.toPrimitive]() { seen.ran += 1; return '#news'; } };
  const trap = () => { seen.ran += 1; throw new Error('trap'); };
  const hostile = new Proxy({}, { get: trap, getOwnPropertyDescriptor: trap, ownKeys: trap, has: trap,
    getPrototypeOf: trap });
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  equal(chip('#news', 'Read more'), CHIP, 'strings make the chip as before');
  equal(chip('#news', 'Read more', undefined), CHIP, 'no direction is the default one');
  equal(chip('#news', 'Read more', ''), CHIP.replace(' dir="auto"', ''));
  for (const bad of [sly, hostile, revoked.proxy, new String('#news'), 7, 1n, null, Symbol('x'), ['#news']]) {
    throws(() => chip(/** @type {any} */ (bad), 'Read more'), NO_CHIP);
    throws(() => chip('#news', /** @type {any} */ (bad)), NO_CHIP);
    throws(() => chip('#news', 'Read more', /** @type {any} */ (bad)), NO_CHIP);
  }
  throws(() => /** @type {any} */ (chip)('#news'), NO_CHIP, 'missing words are refused, not drawn as undefined');
  equal(seen.ran, 0, 'no conversion or trap ran');
  equal(cellOf('quote', false), QUOTE_CELL);
  equal(cellOf('callout', true), METRIC_CELL);
  equal(cellOf('callout', false), CALLOUT_CELL);
  equal(cellOf(sly, true), '');
});
