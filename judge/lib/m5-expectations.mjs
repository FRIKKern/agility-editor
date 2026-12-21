// M5.1 compares the public contract of each kind with hand-authored JSON in docs/TYPE-CONTRACTS.md group order.
// Each tuple lists role, declared paths, binding modes and suggested targets in order. A registry dump has objects
// instead of tuples and fails. Keep these literals independent of the registry and of the ledgers computed from it.
// Required paths are promises of the contract. This says nothing about which values an individual block must store,
// actual usage frequency, rendering or owner approval. Coordinated edits to both sides still need independent review.
import { isDeepStrictEqual } from 'node:util';
import literals from '../cases/m5-contracts.json' with { type: 'json' };

/** @param {import('./m5-contracts.mjs').Src['TYPE_CONTRACTS']} registry @param {Record<string, unknown>} rows */
export function compareContracts(registry, rows = literals) {
  const failures = [];
  const types = Object.keys(rows);
  if (types.length !== 30) failures.push(`expected 30 literal contracts, got ${types.length}`);
  if (!isDeepStrictEqual(Object.keys(registry).sort(), types.sort())) {
    failures.push('contract types differ from literals');
  }
  for (const type of types) {
    const tuple = rows[type];
    if (!Array.isArray(tuple) || tuple.length !== 4) {
      failures.push(`${type}: expected a literal tuple`);
      continue;
    }
    const [role, fields, bindingModes, targets] = tuple;
    const expected = { type, role, fields, bindingModes, targets };
    const actual = registry[type];
    if (!isDeepStrictEqual(actual, expected)) {
      failures.push(`${type}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
  }
  return failures;
}
