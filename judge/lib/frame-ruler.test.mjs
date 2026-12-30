// The ruler of LAT-1 on frames drawn by hand: it counts from the move to the frame that is painted with it, wherever
// in that frame the editor drew it, and a drawing that comes a frame late is late.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { onceAFrame } from '../../src/canvas/once-a-frame.js';
import { frameRuler } from '../browser/frame-ruler.mjs';

const { requestAnimationFrame, MessageChannel, performance } = globalThis;
const real = { requestAnimationFrame, MessageChannel, performance }, SLOT = 16;
let queue, mail, stamp, now, ghost, ruler;
const raf = (run) => queue.push(run);
beforeEach(() => {
  [queue, mail, stamp, now, ghost, ruler] = [[], [], 0, 0, null, null];
  Object.assign(globalThis, { requestAnimationFrame: raf, performance: { now: () => now }, MessageChannel: class {
    port1 = { onmessage: null };
    port2 = { postMessage: (data) => mail.push(() => this.port1.onmessage({ data })) };
  } });
});
afterEach(() => { Object.assign(globalThis, real); });

/** One frame: the events that waited for it, its callbacks, a task after the paint, and then the messages. It begins
 * `slots` after the one before, or at the first slot after that one's work. One that is `behind` has the time of its
 * slot, but its callbacks waited for that work. @param {{ event?: () => void, slots?: number, task?: () => void,
 * mailLate?: boolean, behind?: boolean }} [how] */
function frame({ event, slots = 1, task, mailLate = false, behind = false } = {}) {
  stamp += (behind ? slots : Math.max(slots, Math.floor((now - stamp) / SLOT) + 1)) * SLOT;
  now = Math.max(now, stamp);
  event?.();
  if (event) ruler.heard();
  for (const run of queue.splice(0)) run(stamp);
  task?.();
  if (!mailLate) for (const run of mail.splice(0)) run();
}
/** The editor works for so many ms, and then the move is drawn. */
const draw = (move, ms = 0) => { now += ms; ghost = move; };

function ready() {
  ruler = frameRuler((expected) => ghost === expected);
  for (let i = 0; i < 12; i++) frame();
  return ruler;
}

/** How many frames late. A move that was drawn in a later callback is answered in the next frame.
 * @param {ReturnType<typeof ready>} ruler */
const late = async (ruler) => {
  const answer = () => Promise.race([ruler.sample(), new Promise((done) => setImmediate(done))]);
  let seen = await answer();
  if (!seen) { frame(); seen = await answer(); }
  return seen && seen.present_frame - seen.input_frame - 1;
};

test('a move is counted to the frame it is painted in, drawn in the event or in a later callback', async () => {
  const ruler = ready();
  ruler.arm(1);
  frame({ event: () => { ruler.moved(); ghost = 1; } });
  assert.equal(await late(ruler), 0);
  ruler.arm(2);
  frame({ event: () => { ruler.moved(); raf(() => { ghost = 2; }); } });
  assert.equal(await late(ruler), 0);
});

test('one and two frames late are counted as that, and so is a slot skipped before the paint', async () => {
  const ruler = ready();
  ruler.arm(1);
  frame({ event: () => { ruler.moved(); raf(() => raf(() => { ghost = 1; })); } });
  frame();
  assert.equal(await late(ruler), 1);
  ruler.arm(2);
  frame({ event: () => { ruler.moved(); raf(() => raf(() => raf(() => { ghost = 2; }))); } });
  frame();
  frame();
  assert.equal(await late(ruler), 2);
  ruler.arm(3);
  frame({ slots: 3, event: () => { ruler.moved(); ghost = 3; } });
  assert.equal(await late(ruler), 2);
});

test('a message that comes after the next frame has begun says nothing about the one before', async () => {
  const ruler = ready();
  ruler.arm(1);
  frame({ mailLate: true, event: () => { ruler.moved(); raf(() => raf(() => { ghost = 1; })); } });
  frame();
  assert.equal(await late(ruler), 1);
});

test('the second move, right after the block was taken up, counts to the frame the editor drew it in', async () => {
  const ruler = ready();
  let x = 0;
  const work = onceAFrame({ requestAnimationFrame: raf }, () => { ghost = x; });
  const move = (to) => () => { ruler.moved(); x = to; work.now(); };
  ruler.arm(1);
  frame({ event: () => { move(1)(); work.later(); } });
  assert.equal(await late(ruler), 0);
  frame();
  ruler.arm(2);
  // Taking the block up was long, so a slot went by. That one is late, and no more than that.
  frame({ slots: 2, event: move(2) });
  assert.equal(await late(ruler), 1);
});

test('the slots that a long callback takes are counted once, and not on the next move', async () => {
  const ruler = ready();
  let move = 0;
  for (const between of [0, 1, 4]) {
    for (const [ms, slots] of [[2, 0], [20, 1], [40, 2], [60, 3]]) {
      ruler.arm(++move);
      frame({ event: () => { ruler.moved(); raf(() => draw(move, ms)); } });
      assert.equal(await late(ruler), slots, `${ms} ms`);
      for (let i = 0; i < between; i++) frame();
      ruler.arm(++move);
      frame({ event: () => { ruler.moved(); draw(move); } });
      assert.equal(await late(ruler), 0, `the next move, after ${ms} ms and ${between} frames`);
    }
  }
});

test('a move drawn in time is not late when the message comes after the next frame has begun', async () => {
  const ruler = ready();
  ruler.arm(1);
  frame({ mailLate: true, event: () => { ruler.moved(); draw(1); } });
  frame({ slots: 2 });
  assert.equal(await late(ruler), 0);
});

test('a message that comes two frames late says nothing about the next move', async () => {
  const ruler = ready();
  ruler.arm(1);
  frame({ mailLate: true, event: () => { ruler.moved(); raf(() => draw(1)); } });
  frame({ mailLate: true });
  assert.equal(await late(ruler), 1);
  ruler.arm(2);
  frame({ event: () => { ruler.moved(); raf(() => raf(() => draw(2))); } });
  frame();
  assert.equal(await late(ruler), 1);
});

test('when the ruler cannot tell, it says the higher number', async () => {
  const ruler = ready();
  ruler.arm(1);
  frame({ mailLate: true, event: () => { ruler.moved(); raf(() => draw(1)); } });
  frame();
  assert.equal(await late(ruler), 1, 'its message came too late');
  ruler.arm(2);
  frame({ event: () => ruler.moved(), task: () => draw(2) });
  assert.equal(await late(ruler), 1, 'drawn after the paint');
  ruler.arm(3);
  frame({ event: () => { ruler.moved(); raf(() => draw(3, SLOT - 1)); } });
  assert.equal(await late(ruler), 1, 'done 1 ms before the slot was over');
});

test('a gap of nearly two slots is two', async () => {
  const ruler = ready();
  ruler.arm(1);
  frame({ slots: 1.9, event: () => { ruler.moved(); draw(1); } });
  assert.equal(await late(ruler), 1);
});

test('one, two and three whole frames late are that many', async () => {
  const ruler = ready();
  for (const frames of [1, 2, 3]) {
    ruler.arm(frames);
    frame({ event: () => ruler.moved() });
    for (let i = 1; i < frames; i++) frame();
    frame({ event: () => draw(frames) });
    assert.equal(await late(ruler), frames, 'before the callbacks');
    ruler.arm(-frames);
    const wait = (left) => raf(() => { if (left) wait(left - 1); else draw(-frames); });
    frame({ event: () => { ruler.moved(); wait(frames); } });
    for (let i = 0; i < frames; i++) frame();
    assert.equal(await late(ruler), frames, 'in a callback');
  }
});

test('the count is never higher than the number of the frame that sees the move', async () => {
  const ruler = ready();
  ruler.arm(1);
  // The message comes nearly two slots after the frame began, and the next frame is still only one slot on.
  frame({ event: () => { ruler.moved(); raf(() => draw(1)); }, task: () => { now += 2 * SLOT - 1; } });
  frame({ behind: true });
  assert.equal(await late(ruler), 1);
});

test('of two moves in one frame, the one that is drawn in its callback is on time', async () => {
  const ruler = ready();
  ruler.arm(1);
  frame({ event: () => {
    ruler.moved();
    ruler.heard();
    ruler.moved();
    raf(() => draw(1));
  } });
  assert.equal(await late(ruler), 0);
});

test('a second move forgets the frame that the first was painted in', async () => {
  const ruler = ready();
  ruler.arm(1);
  frame({ event: () => { ruler.moved(); raf(() => draw(1)); } });
  frame({ event: () => ruler.moved() });
  assert.equal(await late(ruler), 0);
});

test('a second move that comes after the paint is not counted to that frame', async () => {
  const ruler = ready();
  ruler.arm(1);
  frame({ event: () => { ruler.moved(); raf(() => draw(1)); }, task: () => { ruler.moved(); ruler.heard(); } });
  assert.equal(await late(ruler), 0);
});

test('a move that never comes gets no answer', async () => {
  const ruler = ready();
  ruler.arm(1);
  frame({ event: () => { ruler.moved(); draw('another'); } });
  for (let i = 0; i < 50; i++) frame();
  assert.equal(await late(ruler), undefined);
});
