// How the judge walks the canvas by keyboard. The canvas has one of two models, read from its blocks' tabindex:
// 'roving' when exactly one block holds tabindex 0 and every other holds -1 (the canvas is one Tab stop, arrows go
// between blocks), else 'per-block' (every block its own Tab stop). 'per-block' is the strict default: a canvas whose
// blocks are neither all Tab stops nor one roving stop is walked with Tab and fails where a block cannot be reached.

const SHIFT = 8;
const BLOCK = '[data-slot="agility-block"]';

/** @param {(string | null)[]} tabindexes each block's tabindex attribute, in reading order */
export function modelOf(tabindexes) {
  const stops = tabindexes.filter((t) => t === '0').length;
  const rest = tabindexes.filter((t) => t === '-1').length;
  return tabindexes.length > 1 && stops === 1 && rest === tabindexes.length - 1 ? 'roving' : 'per-block';
}

/** The canvas's model and how many of its blocks are Tab stops.
 * @param {(expression: string) => Promise<any>} evaluate @param {string} canvas the canvas's selector */
export async function canvasModel(evaluate, canvas) {
  /** @type {(string | null)[]} */
  const tabindexes = await evaluate(`[...document.querySelectorAll(${JSON.stringify(`${canvas} ${BLOCK}`)})]
    .map((node) => node.getAttribute('tabindex'))`);
  return { model: modelOf(tabindexes), tabStops: tabindexes.filter((t) => t === '0').length };
}

/** Waits two animation frames, so a walk's first key comes after the page has settled from a click as a person's
 * would, not inside the same task burst. @param {(expression: string) => Promise<any>} evaluate */
export function settle(evaluate) {
  return evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
}

/** The key that takes focus one block on in reading order, or one back.
 * @param {string} model @param {boolean} back @returns {{ key: string, modifiers: number }} */
export function stepKey(model, back) {
  if (model === 'roving') return { key: back ? 'ArrowUp' : 'ArrowDown', modifiers: 0 };
  return { key: 'Tab', modifiers: back ? SHIFT : 0 };
}

/**
 * The keys that walk every block from the control before the canvas, and the stop each key should leave focus on.
 * per-block: Tab to each block in reading order, then Tab to `exit`.
 * roving: Tab enters on `entry`; End and Home reach the last and first block; ArrowDown steps through the rest in
 * reading order; Home goes back to the first, one Tab leaves the canvas for `exit`, and Shift+Tab comes back to it.
 * @param {string} model @param {string[]} order block ids in reading order @param {string} entry @param {string} exit
 * @returns {{ key: string, modifiers: number, stop: string }[]}
 */
export function walkPlan(model, order, entry, exit) {
  const block = (/** @type {string} */ id) => `block:${id}`;
  const tab = { key: 'Tab', modifiers: 0 };
  if (model !== 'roving') return [...order.map((id) => ({ ...tab, stop: block(id) })), { ...tab, stop: exit }];
  const [first] = order, last = order.at(-1);
  return [
    { ...tab, stop: block(entry) },
    { key: 'End', modifiers: 0, stop: block(last) },
    { key: 'Home', modifiers: 0, stop: block(first) },
    ...order.slice(1).map((id) => ({ ...stepKey(model, false), stop: block(id) })),
    { key: 'Home', modifiers: 0, stop: block(first) },
    { ...tab, stop: exit },
    { key: 'Tab', modifiers: SHIFT, stop: block(first) },
  ];
}

/** Presses one key, with CDP's modifier bits (8 is Shift). @param {{ send: Function }} tab @param {string} key */
export async function press(tab, key, modifiers = 0) {
  for (const type of ['rawKeyDown', 'keyUp']) {
    await tab.send('Input.dispatchKeyEvent', { type, key, code: key, modifiers });
  }
}

/**
 * What the accessibility tree says each block's place is: its description must start "i of n", i its place in
 * reading order and n the block count.
 * @param {{ send: Function }} tab @param {{ backendDOMNodeId?: number, ignored: boolean,
 *   description?: { value: string } }[]} nodes @param {string} selector the blocks' @param {string[]} order
 */
export async function positions(tab, nodes, selector, order) {
  const byBackendId = new Map(nodes.filter((n) => !n.ignored).map((n) => [n.backendDOMNodeId, n]));
  const { root } = await tab.send('DOM.getDocument');
  const { nodeIds } = await tab.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
  const said = new Map();
  for (const nodeId of nodeIds) {
    const { node } = await tab.send('DOM.describeNode', { nodeId });
    const attrs = node.attributes ?? [];
    const at = attrs.indexOf('data-block-id');
    if (at >= 0) said.set(attrs[at + 1], byBackendId.get(node.backendNodeId)?.description?.value ?? null);
  }
  return order.map((block, i) => {
    const description = said.get(block) ?? null;
    const ok = new RegExp(`^${i + 1} of ${order.length}(?![0-9])`).test(description ?? '');
    return { block, description, ok };
  });
}
