// M5.1's sign-off state: each type's ledger is its targets' declared ledgers, no code signs for the owner, and the
// roadmap may call M5.1 met only once every ledger is signed.
import { isDeepStrictEqual } from 'node:util';
import { UNSIGNED } from './m5-contracts.mjs';

/** @typedef {import('./m5-contracts.mjs').Src} Src */

/** Each type's ledger: one declared ledger per suggested target, none signed by code; and the roadmap claims M5.1
 * met only when every ledger is signed. @param {Src} src @param {boolean} met */
export function auditSignoff(src, met) {
  const failures = [];
  let ledgers = 0;
  for (const type of Object.keys(src.TYPE_CONTRACTS)) {
    const own = src.typeLedger(type), c = src.TYPE_CONTRACTS[type];
    if (!isDeepStrictEqual(Object.keys(own.conversions), [...c.targets])) failures.push(`${type}: targets differ`);
    for (const target of c.targets) {
      ledgers++;
      if (!isDeepStrictEqual(own.conversions[target], src.lossLedger(type, target))) {
        failures.push(`${type} → ${target}: its type ledger differs`);
      }
    }
    if (!isDeepStrictEqual({ ...own.signoff }, UNSIGNED)) failures.push(`${type}: code signs for the owner`);
  }
  const state = src.ledgerSignoff();
  if (state.total !== Object.keys(src.TYPE_CONTRACTS).length || state.signed + state.unsigned.length !== state.total) {
    failures.push(`ledgerSignoff counts ${state.signed} + ${state.unsigned.length} of ${state.total}`);
  }
  if (met && state.signed !== state.total) failures.push(`M5.1 is marked met with ${state.signed} of 30 signed`);
  return { ledgers, signed: state.signed, total: state.total, failures };
}
