// A document's values with every rich one in the spelling Email and Terminal read (respelled.js), so a value stored the
// PortableDoc way fills a block instead of stopping the email. Handed back as they are when nothing changes.
import { isList } from './own-data.js';
import { plainRuns, richText, textOf } from './plain-runs.js';
import { joined, listItems, recordOf, rowsOf } from './plain-tools.js';
import { mailReads } from './respelled.js';

const MAX_DEPTH = 16, call = Reflect.apply, keysOf = Object.keys;

/** Whether a list holds blocks or runs, not plain values. @param {unknown} list */
function isRich(list) {
  const items = listItems(list);
  for (let i = 0; i < items.length; i++) if (typeof recordOf(items[i])?.type !== 'string') return false;
  return items.length > 0;
}

/** A rich value's words on one row. @param {unknown} value */
export const plainWords = (value) => joined(rowsOf(textOf(plainRuns(value))), ' ');

/** @template V @param {V} value @returns {V} */
export function readableValues(value, depth = 0) {
  if (value === null || typeof value !== 'object' || depth > MAX_DEPTH) return value;
  const d = recordOf(value), rich = d ? isList(d.blocks) : isRich(value);
  // A block in a value that a field fills in turn stays, so a field that fills itself is still refused.
  if (rich) return d && mailReads(value, true) ? value : /** @type {any} */ (richText(plainRuns(value), false));
  if (!d) return value;
  const keys = call(keysOf, undefined, [d]);
  let same = true;
  for (let i = 0; i < keys.length; i++) {
    const next = readableValues(d[keys[i]], depth + 1);
    if (next === d[keys[i]]) continue;
    d[keys[i]] = next;
    same = false;
  }
  return same ? value : /** @type {any} */ ({ ...d });
}
