// A test-only model of Barkpark's Patch (api/lib/barkpark/portable_doc/patch.ex) for the three block-list verbs, on
// a whole page whose sections nest their blocks: append-block goes to the page's top-level `blocks` and ignores
// `section`; insert-after and remove-block find their id anywhere in the tree; a remove of a missing block is a
// no-op; keys a verb does not know are ignored. block-verbs.test.mjs holds it to Barkpark's goldens, so the element's
// verbs, which act on one section, can be checked against what the host does to the page.

/** @param {any[]} blocks @returns {string[]} */
const ids = (blocks) => blocks.flatMap((b) => [b.id, ...(b.type === 'section' ? ids(b.blocks ?? []) : [])]);

/** @param {any[]} blocks @param {string} id @param {(b: any) => any[]} at @returns {any[] | null} */
function around(blocks, id, at) {
  const out = [];
  let found = false;
  for (const b of blocks) {
    if (!found && b.id === id) { out.push(...at(b)); found = true; continue; }
    if (!found && b.type === 'section' && Array.isArray(b.blocks)) {
      const inner = around(b.blocks, id, at);
      if (inner) {
        const next = { ...b, blocks: inner };
        if (inner.length < b.blocks.length && next.layout?.frames) {
          next.layout = structuredClone(next.layout);
          for (const frame of Object.values(next.layout.frames)) if (frame.places) delete frame.places[id];
        }
        out.push(next);
        found = true;
        continue;
      }
    }
    out.push(b);
  }
  return found ? out : null;
}

/** Applies one op to a page as Barkpark's Patch does. Throws where Patch returns an error. */
export function patchPage(/** @type {{ blocks: any[] }} */ page, /** @type {any} */ op) {
  const doc = structuredClone(page);
  if ((op.op === 'append-block' || op.op === 'insert-after') && ids(doc.blocks).includes(op.block.id))
    throw new Error(`duplicate_id ${op.block.id}`);
  if (op.op === 'append-block') return { ...doc, blocks: [...doc.blocks, structuredClone(op.block)] };
  if (op.op === 'insert-after') {
    const blocks = around(doc.blocks, op.afterId, (b) => [b, structuredClone(op.block)]);
    if (!blocks) throw new Error(`block_not_found ${op.afterId}`);
    return { ...doc, blocks };
  }
  if (op.op === 'remove-block') return { ...doc, blocks: around(doc.blocks, op.id, () => []) ?? doc.blocks };
  throw new Error(`invalid_op ${op.op}`);
}

/** The page's block ids as a tree: a section is [id, [...its ids]]. */
export const idTree = (/** @type {any[]} */ blocks) =>
  blocks.map((b) => (b.type === 'section' ? [b.id, idTree(b.blocks ?? [])] : b.id));

/** The page with section `id` swapped for `section`. */
export const withSection = (/** @type {{ blocks: any[] }} */ page, /** @type {any} */ section) =>
  ({ ...page, blocks: page.blocks.map((b) => (b.id === section.id ? section : b)) });
