// Counts the frames from a pointer's move to the one that shows it. It runs in the page: m1-feel.mjs sends its source.
// The first of a frame's callbacks looks for the move, and numbers the frame. A move that is there has that number.
// The editor may also draw in a later callback of the same frame (src/canvas/once-a-frame.js). So the last callback
// looks once more, and the message that comes after the frame adds the slots its callbacks took. The answer is given
// where the first callback sees the move, in the next frame. That one's number is the most it can be, and it stands
// when the ruler can't tell: the message came too late, or the move was drawn after the last callback.
// A slot skipped before the paint counts. One skipped after it doesn't, when the move was drawn in a later callback.

/** @param {(expected: any) => boolean} shown whether the page shows what the move asked for */
export function frameRuler(shown) {
  let frame = 0, last, interval, next, sample;
  const gaps = [], after = new MessageChannel();
  after.port1.onmessage = ({ data }) => {
    if (data !== frame || !(next?.input_frame < frame)) return;
    // Less than an eighth of a slot from the next one is too near to tell, and counts as gone.
    next.painted ??= interval ? frame + Math.floor((performance.now() - last) / interval + 1 / 8) : Infinity;
  };
  function tick(stamp) {
    if (last && gaps.length < 9 && gaps.push(stamp - last) === 9) interval = gaps.sort((a, b) => a - b)[4];
    // Count vsync slots skipped between callbacks.
    frame += interval ? Math.max(1, Math.round((stamp - last) / interval)) : 1;
    last = stamp;
    if (next?.input_frame !== undefined && shown(next.expected)) {
      next.resolve({ input_frame: next.input_frame, present_frame: Math.min(frame, next.painted ?? Infinity) });
      next = null;
    }
    globalThis.requestAnimationFrame(tick);
  }
  function close() {
    if (!next) return;
    if (shown(next.expected)) after.port2.postMessage(frame);
    else globalThis.requestAnimationFrame(close);
  }
  globalThis.requestAnimationFrame(tick);
  return {
    /** The move has come, and the editor hasn't had it yet. */
    moved() { if (next) Object.assign(next, { input_frame: frame, painted: undefined }); },
    /** The editor has had it, and has asked for its callback: one asked for now comes after that, in every frame. */
    heard() { if (next?.input_frame !== undefined) globalThis.requestAnimationFrame(close); },
    arm(expected) { sample = new Promise((resolve) => { next = { expected, resolve }; }); },
    sample: () => sample,
  };
}
