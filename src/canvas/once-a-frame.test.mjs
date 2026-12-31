// At most one drawing a frame, whichever way frames are counted, and the newest is always drawn in the end.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { onceAFrame } from './once-a-frame.js';

/** A window whose frames are drawn by hand, and what was drawn. */
function setup() {
  const queue = [], drawn = [];
  let newest = 0;
  const work = onceAFrame({ requestAnimationFrame: (run) => queue.push(run) }, () => drawn.push(newest));
  return { drawn, work, frame: () => { for (const run of queue.splice(0)) run(0); },
    move: () => { newest++; work.now(); }, change: () => { newest++; work.later(); }, newest: () => newest,
    queued: () => queue.length };
}

test('a move right after the frame that drew the one before it waits for the next frame', () => {
  const { drawn, move, frame, change } = setup();
  move();
  move();
  deepEqual(drawn, [1], 'the first is drawn at once');
  frame();
  deepEqual(drawn, [1], 'the frame it was drawn for gets no other');
  frame();
  deepEqual(drawn, [1, 2]);
  move();
  deepEqual(drawn, [1, 2], 'that frame has its drawing');
  frame();
  deepEqual(drawn, [1, 2, 3]);
  frame();
  move();
  deepEqual(drawn, [1, 2, 3, 4], 'after a frame at rest it is drawn at once again');
  frame();
  change();
  frame();
  deepEqual(drawn, [1, 2, 3, 4, 5], 'a change is drawn with the pointer at rest');
});

test('2000 frames of moves and changes in any order', () => {
  const { drawn, move, frame, change, newest } = setup();
  let seed = 11, inFrame = 0;
  const some = (/** @type {number} */ n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 2000; i++) {
    const start = drawn.length;
    for (let n = some(4); n > 0; n--) (some(4) ? move : change)();
    const heard = drawn.length;
    frame();
    // A frame shows what came before its callback, and what the callback drew.
    ok(drawn.length - start <= 1, `frame ${i}: ${drawn.length - start} as it is painted`);
    // Counted from one callback to the next.
    ok(inFrame + heard - start <= 1, `frame ${i}: ${inFrame + heard - start} from its callback on`);
    inFrame = drawn.length - heard;
  }
  for (let i = 0; i < 3; i++) frame();
  equal(drawn.at(-1), newest());
});

test('once it is over nothing is drawn, and no frame is asked for', () => {
  const { drawn, work, move, change, frame, queued } = setup();
  move();
  move();
  work.end();
  frame();
  change();
  move();
  equal(queued(), 0);
  deepEqual(drawn, [1]);
  let runs = 0;
  const bare = onceAFrame(null, () => { runs++; });
  bare.now();
  bare.later();
  equal(runs, 2);
  bare.end();
  bare.later();
  equal(runs, 2);
});
