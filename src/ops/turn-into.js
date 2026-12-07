// Seam 2 rule 3: an acknowledged conversion and its exact, single-op inverse.

import { BLOCK_CONTRACTS, planTurnInto, TurnIntoPlanError } from '../model/contracts.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ id: string, section?: string, ifRev?: string }} OpTarget */
/** @typedef {OpTarget & { op: 'turn-into', type: string, map: Record<string, string>, drops: string[] }} TurnIntoOp */
/** @typedef {OpTarget & { op: 'replace-block', block: Block }} ReplaceBlockOp */

/** @param {Block} block @param {TurnIntoOp} op @returns {Block} */
function converted(block, op) {
  let plan;
  try {
    plan = planTurnInto(block, op.type, op.map);
  } catch (error) {
    if (error instanceof TurnIntoPlanError) throw new OpRefused(error.code, error.message);
    throw error;
  }
  const { fields, drops } = plan;
  const stated = op.drops;
  if (!Object.hasOwn(op, 'drops') || !Array.isArray(stated) || stated.length !== drops.length
      || drops.some((path, index) => !Object.hasOwn(stated, index) || path !== stated[index])) {
    throw new OpRefused('drops', 'turn-into needs the exact sorted loss ledger');
  }
  return { id: block.id, type: op.type, ...fields };
}

/** @param {ReplaceBlockOp} op @returns {Block} */
function restored(op) {
  if (!op.block || op.block.id !== op.id) throw new OpRefused('id', 'the inverse must restore the same block id');
  if (typeof op.block.type !== 'string' || !Object.hasOwn(BLOCK_CONTRACTS, op.block.type)) {
    throw new OpRefused('type', 'the inverse block type has no conversion contract');
  }
  return structuredClone(op.block);
}

/**
 * Apply one conversion or its replace-block inverse. The inverse snapshots the whole prior block so legacy or
 * dropped fields return in one history step. The caller checks and stamps the revision fence when submitting ops.
 * @param {Section} section @param {TurnIntoOp | ReplaceBlockOp} op
 * @returns {{ section: Section, inverse: ReplaceBlockOp }}
 */
export function applyTurnInto(section, op) {
  if (op?.op !== 'turn-into' && op?.op !== 'replace-block') {
    throw new OpRefused('op', 'expected turn-into or its replace-block inverse');
  }
  if (op.section !== undefined && op.section !== section?.id) {
    throw new OpRefused('section', 'the op names a different section');
  }
  if (typeof op.id !== 'string' || !op.id) throw new OpRefused('id', 'turn-into names one block id');
  const blocks = section?.blocks;
  const index = Array.isArray(blocks) ? blocks.findIndex((block) => block?.id === op.id) : -1;
  if (index === -1 || blocks.findLastIndex((block) => block?.id === op.id) !== index) {
    throw new OpRefused('block', 'the block id must name exactly one child of this section');
  }
  const block = blocks[index];
  const next = blocks.slice();
  next[index] = op.op === 'turn-into' ? converted(block, op) : restored(op);
  return {
    section: { ...section, blocks: next },
    inverse: {
      op: 'replace-block', id: block.id, block: structuredClone(block),
      ...(op.section !== undefined && { section: op.section }),
      ...(op.ifRev !== undefined && { ifRev: op.ifRev }),
    },
  };
}
