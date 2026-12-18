import { isDataRecord } from '../model/intent.js';
import { validateSection } from '../model/place.js';
import { opField } from './insert-after.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ op: 'move-block', section?: string, id: string, to: number }} MoveBlockOp */

/** @param {unknown} value @returns {value is string} */
const isId = (value) => typeof value === 'string' && value.trim().length > 0;

/**
 * Move a block in reading order (seam 1 rule 8) and return the op that puts it back.
 * @param {unknown} section @param {unknown} op
 * @returns {{ section: Section, inverse: MoveBlockOp }}
 */
export function applyMoveBlock(section, op) {
  if (!isDataRecord(op) || opField(op, 'op') !== 'move-block') throw new OpRefused('op', 'expected a move-block op');
  if (!isDataRecord(section) || !isId(section.id) || !Array.isArray(section.blocks)) {
    throw new OpRefused('section', 'expected a section id and a list of blocks');
  }
  const [sectionId, id, to] = ['section', 'id', 'to'].map((name) => opField(op, name));
  if (sectionId !== undefined && sectionId !== section.id) {
    throw new OpRefused('section', 'move-block names a different section');
  }
  if (!isId(id)) throw new OpRefused('id', 'move-block names one block id');
  if (typeof to !== 'number' || !Number.isInteger(to) || to < 0 || to >= section.blocks.length) {
    throw new OpRefused('to', 'move-block needs an index within the block list');
  }

  const blocks = [...section.blocks];
  if (blocks.some((block) => !isDataRecord(block) || !isId(block.id))) {
    throw new OpRefused('blocks', 'expected a list of blocks with ids');
  }
  const from = blocks.findIndex((block) => block.id === id);
  if (from === -1 || blocks.findLastIndex((block) => block.id === id) !== from) {
    throw new OpRefused('block', 'the block id must name exactly one child of this section');
  }
  const [block] = blocks.splice(from, 1);
  blocks.splice(to, 0, block);
  const next = /** @type {Section} */ ({ ...section, blocks });
  const findings = validateSection(next);
  if (findings.length) throw new OpRefused('invalid', `invalid section: ${findings[0].message}`, findings);
  return {
    section: next,
    inverse: { op: 'move-block', ...(sectionId !== undefined && { section: section.id }), id, to: from },
  };
}
