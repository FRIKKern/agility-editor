// The plain words of a rich value: a string, inline runs, blocks of runs, or portable-doc text nodes. One reader for
// field display, paragraphs, callout and quote bodies, cards and list items. It reads own enumerable data properties
// only, so a getter, a prototype or a hole in a list never supplies words, and it returns plain text the surface
// escapes.

/** @param {unknown} input @param {string | number} key */
function own(input, key) {
  if (input !== null && typeof input === 'object') {
    const prop = Object.getOwnPropertyDescriptor(input, key);
    if (prop?.enumerable) return prop.value;
  }
}

/** @param {unknown[]} list @param {string} key */
const isIndex = (list, key) => /^(0|[1-9]\d*)$/.test(key) && Number(key) < list.length;

/** A portable-doc text node's words, `{ type: 'text', value }`: its own string `value`, else undefined.
 * @param {object} node */
function textNodeValue(node) {
  const value = own(node, 'type') === 'text' ? own(node, 'value') : undefined;
  return typeof value === 'string' ? value : undefined;
}

/**
 * Blocks are separated by spaces. Inline runs retain their original spacing. A text node (`{ type: 'text', value }`,
 * as the goldens store a paragraph's words) reads its string `value` when it has no other words key.
 * @param {unknown} value
 */
export function richText(value) {
  /** @type {{ node: unknown, leave?: boolean, blocks?: boolean }[]} */ const stack = [{ node: value }];
  const ancestors = new Set();
  const parts = [];
  while (stack.length) {
    const { node, leave, blocks } = stack.pop();
    if (typeof node === 'string') parts.push(node);
    else if (leave) ancestors.delete(node);
    else if (node !== null && typeof node === 'object' && !ancestors.has(node)) {
      ancestors.add(node);
      stack.push({ node, leave: true });
      if (Array.isArray(node)) {
        for (const key of Object.keys(node).reverse()) {
          if (!isIndex(node, key)) continue;
          if (blocks) stack.push({ node: ' ' });
          stack.push({ node: own(node, key) });
        }
      } else {
        const children = own(node, 'blocks');
        const text = own(node, 'heading') ?? own(node, 'text') ?? own(node, 'content') ?? own(node, 'inline')
          ?? own(node, 'runs') ?? own(node, 'children') ?? textNodeValue(node);
        stack.push(Array.isArray(children) ? { node: children, blocks: true } : { node: text });
      }
    }
  }
  return parts.join('');
}
