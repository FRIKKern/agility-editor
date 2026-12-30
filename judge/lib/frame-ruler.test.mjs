// The ruler of LAT-1 on frames drawn by hand: it counts from the move to the frame that is painted with it, wherever
// in that frame the editor drew it, and a drawing that comes a frame late is late.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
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
 * `slots` after the one before, or at the first slot after that one's work.
 * @param {{ event?: () => void, slots?: number, task?: () => void, mailLate?: boolean }} [how] */
function frame({ event, slots = 1, task, mailLate = false } = {}) {
  stamp += Math.max(slots, Math.floor((now - stamp) / SLOT) + 1) * SLOT;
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
