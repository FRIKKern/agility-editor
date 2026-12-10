// What the accessibility tree says about the canvas. The judge knows a block by its words, not by an exact name: the
// name may put the block's type before or after them, and may cut them short to a start that ends in "…". The judge
// still asks that every block has a name, that the name or the role description says the block's type, and that no
// two blocks can be mistaken for each other.

/** @typedef {{ name: string, roledescription: string, description: string | null }} BlockSaid */
/** @typedef {{ backendDOMNodeId?: number, nodeId: string, parentId?: string, childIds?: string[], ignored: boolean,
 *   role?: { value: string }, name?: { value: string }, description?: { value: string },
 *   properties?: { name: string, value: { value: unknown } }[] }} AXNode */

/**
 * Whether a name says these words: whole, between word edges, or cut short to a start of at least 24 characters
 * followed by "…" (a 48-grapheme cut keeps at least half). Self-contained, so pages can run it from its source.
 * @param {unknown} name @param {unknown} words
 */
export function saysWords(name, words) {
  const norm = (/** @type {unknown} */ s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const said = norm(name), want = norm(words);
  if (!said || !want) return false;
  const inWord = (/** @type {number} */ i) => i >= 0 && i < said.length && /[\p{L}\p{N}]/u.test(said[i]);
  for (let i = said.indexOf(want); i >= 0; i = said.indexOf(want, i + 1)) {
    if (!inWord(i - 1) && !inWord(i + want.length)) return true;
  }
  for (let end = said.indexOf('…'); end > 0; end = said.indexOf('…', end + 1)) {
    const before = said.slice(0, end).trimEnd();
    for (let start = 0; start < before.length; start++) {
      const kept = before.slice(start);
      if ([...kept].length < 24) break;
      if (!inWord(start - 1) && kept.length < want.length && want.startsWith(kept)) return true;
    }
  }
  return false;
}

/** The words a block is known by: its label, title, name, heading or text, the first that has any.
 * @param {Record<string, unknown>} block @returns {string} */
export function wordsOf(block) {
  const words = ['label', 'title', 'name', 'heading', 'text'].map((key) => block[key]);
  return /** @type {string} */ (words.find((w) => typeof w === 'string' && w.trim()) ?? '');
}

// The words that say a type, where they differ from the type itself.
const TYPE_WORDS = {
  figure: ['image', 'figure'], action: ['action', 'button', 'link'], paragraph: ['paragraph', 'text'],
};

/** Whether these words say the block's type. @param {string} type @param {string} text */
export function saysType(type, text) {
  const words = TYPE_WORDS[type] ?? [String(type).replace(/[-_]/g, ' ')];
  return words.some((word) => saysWords(text.toLowerCase(), word));
}

/** @param {AXNode | undefined} node @param {string} name */
export function axProperty(node, name) {
  return node?.properties?.find((p) => p.name === name)?.value.value;
}

/** What each block in `selector` says, by its data-block-id: its name, role description and description.
 * @param {{ send: Function }} tab @param {AXNode[]} nodes @param {string} selector
 * @returns {Promise<Map<string, BlockSaid>>} */
export async function blocksSaid(tab, nodes, selector) {
  const byBackendId = new Map(nodes.filter((n) => !n.ignored).map((n) => [n.backendDOMNodeId, n]));
  const { root } = await tab.send('DOM.getDocument');
  const { nodeIds } = await tab.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
  const said = new Map();
  for (const nodeId of nodeIds) {
    const { node } = await tab.send('DOM.describeNode', { nodeId });
    const attrs = node.attributes ?? [];
    const attr = (/** @type {string} */ name) => attrs.includes(name) ? attrs[attrs.indexOf(name) + 1] : null;
    const ax = byBackendId.get(node.backendNodeId);
    if (attr('data-block-id') === null) continue;
    said.set(attr('data-block-id'), { name: ax?.name?.value ?? '', description: ax?.description?.value ?? null,
      roledescription: String(axProperty(ax, 'roledescription') ?? '') });
  }
  return said;
}

/**
 * Every block's name: not empty, says the block's words, says its type (in the name or the role description), and
 * tells it apart (no other block has the same name or says the same words). No blocks fails.
 * @param {Map<string, BlockSaid>} said @param {{ id: string, type: string }[]} blocks
 */
export function namesAudit(said, blocks) {
  const names = blocks.map(({ id }) => said.get(id)?.name.trim() ?? '');
  const rows = blocks.map((block, i) => {
    const { roledescription = '' } = said.get(block.id) ?? {}, name = names[i], words = wordsOf(block);
    const type = saysType(block.type, `${name} ${roledescription}`);
    const apart = names.filter((other) => other === name).length === 1
      && names.filter((other) => saysWords(other, words)).length === 1;
    return { block: block.id, name, roledescription, type, words: saysWords(name, words), apart };
  });
  const ok = rows.length > 0 && rows.every((r) => r.name && r.type && r.words && r.apart);
  return { ok, blocks: rows };
}

/** The headings in reading order; one H1 first, no skipped level, every heading named. @param {AXNode[]} nodes */
export function headingOutline(nodes) {
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const pending = nodes.filter((node) => !node.parentId).reverse();
  const headings = [];
  while (pending.length) {
    const node = pending.pop();
    if (!node.ignored && node.role?.value === 'heading') {
      headings.push({ level: Number(axProperty(node, 'level')), text: node.name?.value.trim() ?? '' });
    }
    for (const id of [...(node.childIds ?? [])].reverse()) {
      if (byId.has(id)) pending.push(byId.get(id));
    }
  }
  const skippedLevels = headings.filter(({ level }, i) => level > (headings[i - 1]?.level ?? 0) + 1).length;
  const ok = headings[0]?.level === 1 && skippedLevels === 0
    && headings.every(({ level, text }) => Number.isInteger(level) && level >= 1 && level <= 6 && text);
  return { ok, headings, skippedLevels };
}
