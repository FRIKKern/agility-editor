/** @type {WeakMap<HTMLElement, object>} */
const turns = new WeakMap();

/**
 * Run `work`, which redraws `box`, and once the promise it returns has settled (a microtask when it returns none or
 * throws), keep `box` at least as tall as it was. A Terminal width change that shortens the list of differences then
 * never pulls the frame below it up under the reader. The new rows and their words show at once; only the room under
 * them stays. With `free`, `box` takes its own height again instead: after a save, once its comparison is in. A newer
 * call on the same box takes over from an older one.
 * @template T @param {HTMLElement | null | undefined} box @param {() => T} work @param {boolean} [free]
 * @returns {T}
 */
export function keepRoom(box, work, free = false) {
  if (!box) return work();
  const turn = {};
  turns.set(box, turn);
  const before = free ? 0 : box.getBoundingClientRect().height;
  const settle = () => {
    if (turns.get(box) !== turn) return;
    box.style.minBlockSize = '';
    if (before && box.getBoundingClientRect().height < before) box.style.minBlockSize = `${before}px`;
  };
  /** @type {T | undefined} */ let result;
  try {
    result = work();
  } finally {
    Promise.resolve(result).then(settle, settle);
  }
  return result;
}
