// The loss ledger of each type contract (M5): what a turn-into keeps and drops of the fields and binding modes the
// two contracts declare, and what a round trip back restores. A stored block's own drops (legacy keys, values that
// are absent) are planned per block by planTurnInto. A ledger is signed only by the owner, so every ledger here says
// unsigned until that sign-off is recorded: nothing in code signs on the owner's behalf.

import { getTypeContract, TYPE_CONTRACTS } from './type-contracts.js';

/** @typedef {import('./type-contracts.js').TypeContract} TypeContract */
/** @typedef {Readonly<{ kept: readonly string[], dropped: readonly string[] }>} Split */
/** @typedef {Readonly<{ version: number, from: string, to: string, kept: readonly string[],
 *   dropped: readonly string[], bindingModes: Split,
 *   roundTrip: Readonly<{ exact: boolean, restores: readonly string[], loses: readonly string[] }> }>} LossLedger */
/** @typedef {Readonly<{ status: 'unsigned', signer: 'owner' }>} Signoff */
/** @typedef {Readonly<{ version: number, type: string, role: string, fields: readonly string[],
 *   bindingModes: readonly string[], conversions: Readonly<Record<string, LossLedger>>,
 *   signoff: Signoff }>} TypeLedger */

export const LEDGER_VERSION = 1;

/** Who must sign and that nobody has yet. A signed ledger needs the owner's recorded sign-off, never this code. */
export const SIGNOFF = /** @type {Signoff} */ (Object.freeze({ status: 'unsigned', signer: 'owner' }));

/** @param {unknown} type @param {string} side @returns {TypeContract} */
function contractOf(type, side) {
  const found = getTypeContract(type);
  if (!found) throw new RangeError(`the ${side} type has no contract`);
  return found;
}

/** @param {readonly string[]} source @param {readonly string[]} target @returns {Split} */
function split(source, target) {
  const kept = source.filter((item) => target.includes(item)).sort();
  const dropped = source.filter((item) => !target.includes(item)).sort();
  return Object.freeze({ kept: Object.freeze(kept), dropped: Object.freeze(dropped) });
}

/**
 * The declared ledger for turning one contract type into another, copying each field to the same path. Kept
 * fields come back on the way home; the round trip is exact only when nothing, binding modes included, is dropped.
 * @param {unknown} from @param {unknown} to @returns {LossLedger}
 */
export function lossLedger(from, to) {
  const source = contractOf(from, 'source');
  const target = contractOf(to, 'target');
  const fields = split(source.fields, target.fields);
  const bindingModes = split(source.bindingModes, target.bindingModes);
  return Object.freeze({
    version: LEDGER_VERSION, from: source.type, to: target.type, kept: fields.kept, dropped: fields.dropped,
    bindingModes,
    roundTrip: Object.freeze({
      exact: fields.dropped.length === 0 && bindingModes.dropped.length === 0,
      restores: fields.kept, loses: fields.dropped,
    }),
  });
}

/** One type's ledger: a loss ledger for each declared target and its sign-off state.
 * @param {unknown} type @returns {TypeLedger} */
export function typeLedger(type) {
  const found = contractOf(type, 'block');
  const conversions = Object.fromEntries(found.targets.map((target) => [target, lossLedger(found.type, target)]));
  return Object.freeze({
    version: LEDGER_VERSION, type: found.type, role: found.role, fields: found.fields,
    bindingModes: found.bindingModes, conversions: Object.freeze(conversions), signoff: SIGNOFF,
  });
}

/** The sign-off state across every contract: which ledgers still wait for the owner. */
export function ledgerSignoff() {
  const types = Object.keys(TYPE_CONTRACTS);
  const unsigned = types.filter((type) => typeLedger(type).signoff.status === 'unsigned');
  const signed = types.length - unsigned.length;
  return Object.freeze({ total: types.length, signed, unsigned: Object.freeze(unsigned) });
}
