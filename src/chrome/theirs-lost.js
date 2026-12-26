// Somebody else changed a part of a block while the author's words waited in the panel. When those go in: is anything
// they did gone, so that the bar can say so (words-gone.js)? What they did is what differs between the part as it would
// be without it (theirs-since.js) and the part as it is now.
const text = (/** @type {unknown} */ value) => JSON.stringify(value) ?? '';
export const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => text(a) === text(b);
/** @typedef {Map<string, unknown>} Parts */

/** The parts of a record. @param {unknown} value @returns {Parts | null} null: it is none */
const record = (value) => value && typeof value === 'object' && !Array.isArray(value)
  ? new Map(Object.entries(value)) : null;

/** A list's items by what they are, whole: words, tick, links and the list under them. Two alike are two.
 * @param {unknown[]} list @returns {Parts} */
function byWords(list) {
  /** @type {Map<string, number>} */ const seen = new Map();
  return new Map(list.map((item) => {
    const words = text(item), nth = (seen.get(words) ?? 0) + 1;
    seen.set(words, nth);
    return [`${nth} ${words}`, item];
  }));
}

/** Questions by their id. @param {unknown[]} list @returns {Parts | null} null: an id is missing, or used twice */
function byId(list) {
  const all = new Map(list.map((each) => [/** @type {any} */ (each)?.id, each]));
  return all.size === list.length && [...all.keys()].every((id) => typeof id === 'string' && id) ? all : null;
}

/** Questions that can't be told apart by id, by where they stand. @param {unknown[]} list @returns {Parts} */
const byPlace = (list) => new Map(list.map((each, i) => [String(i), each]));

/** Whether something they put in, changed or took away isn't so any more. @param {Parts} was @param {Parts} now
 * @param {Parts} next */
function partsLost(was, now, next) {
  for (const [key, value] of now) {
    if (was.has(key) && same(was.get(key), value)) continue;
    const [old, their, own] = [was.get(key) ?? {}, value, next.get(key)].map(record);
    if (!next.has(key) || (old && their && own ? partsLost(old, their, own) : !same(value, next.get(key)))) return true;
  }
  return [...was.keys()].some((key) => !now.has(key) && next.has(key));
}

/** Whether an order they made isn't so any more. @param {Parts} was @param {Parts} now @param {Parts} next
 * @param {boolean} unsure whether what is missing in `next` may be there with other words */
function orderLost(was, now, next, unsure) {
  const [old, own] = [was, next].map((parts) => new Map([...parts.keys()].map((key, i) => [key, i])));
  const all = [...now.keys()];
  return all.some((b, i) => all.slice(0, i).some((a) => {
    const [oldA = -1, oldB = -1, ownA = -1, ownB = -1] = [old.get(a), old.get(b), own.get(a), own.get(b)];
    const theirs = oldA < 0 || oldB < 0 || oldA > oldB;
    if (ownA >= 0 && ownB >= 0) return theirs && ownA > ownB;
    return unsure && oldA > oldB && oldB >= 0;
  }));
}

/** Items have no names, so an item with other words can be one of theirs that the author wrote over.
 * @param {unknown[]} began @param {unknown[]} theirs @param {unknown[]} mine */
function itemsLost(began, theirs, mine) {
  const [was, now, next] = [began, theirs, mine].map(byWords);
  if (partsLost(was, now, next) || orderLost(was, now, next, true)) return true;
  if (began.length === theirs.length && theirs.length === mine.length)
    return theirs.some((item, i) => !same(item, began[i]) && !same(item, mine[i]));
  // They took an item out, and the author wrote in it.
  const both = [...was.keys()].filter((key) => !now.has(key)).length;
  const agreed = [...now.keys()].filter((key) => !was.has(key)).length;
  return both > agreed && [...next.keys()].some((key) => !was.has(key) && !now.has(key));
}

/** @param {string} part of the block @param {unknown} began the part as it would be without what somebody else did
 * @param {unknown} theirs as it is now @param {unknown} mine as the author's words make it */
export function theirsLost(part, began, theirs, mine) {
  if (same(began, theirs) || same(theirs, mine)) return false;
  const all = [began, theirs, mine];
  if (all.every(Array.isArray)) {
    if (part === 'items') return itemsLost(all[0], all[1], all[2]);
    if (part !== 'questions') return true;
    const ids = all.map(byId), [was, now, next] = ids.every(Boolean) ? ids : all.map(byPlace);
    return partsLost(was, now, next) || orderLost(was, now, next, false);
  }
  const [was, now, next] = all.map(record);
  return !(was && now && next) || partsLost(was, now, next);
}

/** @param {Parts} was @param {Parts} now @param {Parts} next @returns {Parts} */
function merged(was, now, next) {
  /** @type {Parts} */ const all = new Map();
  for (const [key, value] of next) {
    const [old, their, own] = [was.get(key), now.get(key), value].map(record);
    if (!same(value, now.get(key)))
      all.set(key, old && their && own ? Object.fromEntries(merged(old, their, own)) : value);
    else if (was.has(key)) all.set(key, was.get(key));
  }
  for (const [key, value] of was) if (!now.has(key) && !next.has(key)) all.set(key, value);
  return all;
}

/** What the part is compared with after the author's own step has made `now` into `next`.
 * @param {string} part of the block @param {unknown} was it without what they did
 * @param {unknown} now @param {unknown} next @returns {unknown} */
export function withoutTheirs(part, was, now, next) {
  if (same(now, next)) return was;
  if (Array.isArray(was) && Array.isArray(now) && Array.isArray(next)) {
    if (part === 'items' && was.length === now.length && now.length === next.length)
      return next.map((item, i) => same(item, now[i]) ? was[i] : item);
    const parts = part === 'items' ? byWords : part === 'questions' ? byId : () => null;
    let [old, their, own] = [was, now, next].map(parts);
    // By place it is certain only while all of theirs stands there.
    if (part === 'questions' && !(old && their && own) && !theirsLost(part, was, now, next))
      [old, their, own] = [was, now, next].map(byPlace);
    return old && their && own ? [...merged(old, their, own).values()] : next;
  }
  const [old, their, own] = [was, now, next].map(record);
  return old && their && own ? Object.fromEntries(merged(old, their, own)) : next;
}
