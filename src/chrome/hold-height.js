/** @type {WeakMap<HTMLElement, object>} */
const holds = new WeakMap();

/**
 * Run `work` with `node` held at its current height until the promise `work` returns has settled, or a microtask
 * when it returns none or throws. Content that hides at once and comes back later then never shortens the page under
 * the reader, which would clamp the page's scroll. A newer hold on the same node takes over from an older one.
 * @template T @param {HTMLElement | null} node @param {() => T} work @returns {T}
 */
export function holdHeight(node, work) {
  if (!node) return work();
  const hold = {};
  holds.set(node, hold);
  node.style.minBlockSize = `${node.getBoundingClientRect().height}px`;
  const release = () => {
    if (holds.get(node) === hold) node.style.minBlockSize = '';
  };
  /** @type {T | undefined} */ let result;
  try {
    result = work();
  } finally {
    Promise.resolve(result).then(release, release);
  }
  return result;
}
