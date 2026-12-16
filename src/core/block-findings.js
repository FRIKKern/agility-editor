// The rules a new block's fields meet wherever one is added: a composition's members (composition-admission.js)
// and an agent's insert-after (agent-proposal.js). Each holds a value patch-block would write to that type.

import { applyBlockPatch } from '../ops/patch-block.js';
import { OpRefused } from '../ops/place.js';

/** @import { Finding, Section } from '../model/types.js' */

// Each part starts with a letter, so a minted suffix (-1, -2) never reads as part of an id or key.
export const TOKEN = /^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/;
export const TYPES = ['heading', 'paragraph', 'figure', 'quote', 'action', 'callout', 'list', 'form'];
// Look fields the catalogue sets and patch-block does not edit; each is a lowercase token.
const LOOKS = new Set(['tone', 'kind']);

/**
 * Findings for the block at `index` of a valid section: its type is one the palette makes, it binds no document
 * field, and every other field holds a value patch-block would write to that type (or is a look token).
 * @param {Section} section @param {number} index @param {string} at @returns {Finding[]}
 */
export function blockFindings(section, index, at) {
  const block = /** @type {Record<string, any>} */ (section.blocks[index]);
  if (!TYPES.includes(block.type))
    return [{ code: 'block-type', path: `${at}.type`, message: `type is one of ${TYPES.join(', ')}` }];
  if (Object.hasOwn(block, 'binding'))
    return [{ code: 'block-binding', path: `${at}.binding`, message: 'a new block binds no document field' }];
  return Object.entries(block).flatMap(([field, value]) => {
    if (field === 'type' || field === 'id') return [];
    try {
      applyBlockPatch(section, { op: 'patch-block', id: block.id, set: { [field]: value } });
      return [];
    } catch (error) {
      if (!(error instanceof OpRefused)) throw error;
      if (error.code === 'field' && LOOKS.has(field) && typeof value === 'string' && TOKEN.test(value)) return [];
      return [{ code: 'block-field', path: `${at}.${field}`, message: `${field}: ${error.message}` }];
    }
  });
}

/** @template T @param {T} value @returns {T} */
export function deepFreeze(value) {
  if (value && typeof value === 'object') for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
