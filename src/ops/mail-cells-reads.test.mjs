import { equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { CALLOUT_CELL, CHIP_LINK, CHIP_OPEN, QUOTE_CELL, cellOf, chip } from './mail-cells.js';
import { METRIC_CELL } from './mail-metric.js';

const ownKeys = Reflect.ownKeys;
const apply = Reflect.apply, isFrozen = Object.isFrozen;
const NO_CHIP = { name: 'TypeError', message: 'a chip is made from a string address, words and direction' };
const CHIP = `${CHIP_OPEN}<a href="#news"${CHIP_LINK} dir="auto">Read more</a></td></tr></table>`;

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
