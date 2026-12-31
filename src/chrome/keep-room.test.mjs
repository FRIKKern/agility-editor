import { equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { keepRoom } from './keep-room.js';

/** A box as tall as its rows, or its min-block-size when that is taller. @param {number} rows */
function box(rows) {
  const node = { rows, style: { minBlockSize: '' } };
  return Object.assign(node, {
    getBoundingClientRect: () => ({ height: Math.max(node.rows, parseFloat(node.style.minBlockSize) || 0) }),
  });
}
const as = (/** @type {ReturnType<typeof box>} */ node) => /** @type {HTMLElement} */ (/** @type {unknown} */ (node));
/** @returns {[Promise<void>, () => void]} */
const later = () => {
  let done = () => {};
  return [new Promise((resolve) => { done = resolve; }), () => done()];
};

test('a shorter list keeps its room once the work has settled, and its rows show at once', async () => {
  const node = box(200);
  const [work, done] = later();
  const result = keepRoom(as(node), () => work);
  node.rows = 100;
  equal(node.style.minBlockSize, '', 'nothing is held while the comparison runs');
  done();
  await result;
  await Promise.resolve();
  equal(node.style.minBlockSize, '200px');
  equal(node.getBoundingClientRect().height, 200);
});

test('a longer list takes its own height, and a list that grows into the room keeps it', async () => {
  const node = box(100);
  await keepRoom(as(node), () => { node.rows = 150; });
  await Promise.resolve();
  equal(node.style.minBlockSize, '');
  await keepRoom(as(node), () => { node.rows = 60; });
  await Promise.resolve();
  equal(node.style.minBlockSize, '150px');
  await keepRoom(as(node), () => { node.rows = 120; });
  await Promise.resolve();
  equal(node.style.minBlockSize, '150px', 'back to a longer list, still in the room');
});

test('free gives the room back once a save is compared', async () => {
  const node = box(200);
  await keepRoom(as(node), () => { node.rows = 50; });
  await Promise.resolve();
  equal(node.style.minBlockSize, '200px');
  const [work, done] = later();
  const result = keepRoom(as(node), () => work, true);
  equal(node.style.minBlockSize, '200px', 'held until the comparison is in');
  done();
  await result;
  await Promise.resolve();
  equal(node.style.minBlockSize, '');
});

test('a newer call takes over, and work that throws still settles', async () => {
  const node = box(200);
  const [one, first] = later();
  keepRoom(as(node), () => one);
  node.rows = 100;
  await keepRoom(as(node), () => undefined, true);
  await Promise.resolve();
  first();
  await one;
  await Promise.resolve();
  equal(node.style.minBlockSize, '', 'the older width change no longer holds');
  const tall = box(80);
  throws(() => keepRoom(as(tall), () => { tall.rows = 40; throw new TypeError('seen'); }), TypeError);
  await Promise.resolve();
  equal(tall.style.minBlockSize, '80px');
});

test('without a box the work just runs', () => equal(keepRoom(null, () => 7), 7));
