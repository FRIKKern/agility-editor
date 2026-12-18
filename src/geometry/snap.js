// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// snapColumn and snapRow, logic unchanged (FE:G4). Pure: they read only a snapshot's numbers.
// A snapshot is read as own data: no getter or prototype member runs or supplies a field or an edge, each list and its
// length is read once, and a hostile proxy is bad input whose own error never escapes. A line, distance or bound that
// is not a number, or a snapshot that cannot be read or whose edges overflow, holds the pointer on its line. Valid
// finite input whose arithmetic overflows is answered as before, so a caller can still refuse an infinite step.

/** @typedef {import('./snapshot.js').Snapshot} Snapshot */

// Saved at load, so a page that later replaces one cannot steer a snap.
const describe = Object.getOwnPropertyDescriptor;
const hasOwn = Object.hasOwn;
const ownKeys = Reflect.ownKeys;
const isArray = Array.isArray;
const finite = Number.isFinite;
const safeInteger = Number.isSafeInteger;
const toNumber = Number;
const toText = String;
const Float64 = Float64Array;
const abs = Math.abs;
const max = Math.max;
const round = Math.round;
const sign = Math.sign;

/** The own data value at `key`, or undefined: a getter, a prototype or a trap that throws supplies none.
 * @param {unknown} value @param {PropertyKey} key @param {boolean} [enumerable] */
function own(value, key, enumerable = true) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
  try {
    const entry = describe(value, key);
    if (entry === undefined || !hasOwn(entry, 'value')) return undefined;
    return !enumerable || entry.enumerable === true ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** The own finite number at `key`, or NaN. @param {unknown} value @param {string} key */
function num(value, key) {
  const n = own(value, key);
  return typeof n === 'number' && finite(n) ? n : NaN;
}

/** A list's own length, read once, when it is a safe integer up to 2^32 - 1 and every index below it is an own key;
 * else -1. Holes are found from the list's own keys, so a long sparse list is not walked hole by hole.
 * @param {unknown} list */
function lengthOf(list) {
  /** @type {PropertyKey[]} */ let keys;
  try {
    if (!isArray(list)) return -1;
    keys = ownKeys(/** @type {object} */ (list));
  } catch {
    return -1;
  }
  const length = own(list, 'length', false);
  if (!safeInteger(length) || length < 0 || length > 0xffffffff) return -1;
  let count = 0;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const index = typeof key === 'string' ? toNumber(key) : -1;
    if (safeInteger(index) && index >= 0 && index < length && toText(index) === key) count += 1;
  }
  return count === length ? length : -1;
}

/** A copy of the first `length` entries of `list` when each is an own finite number, or undefined.
 * @param {unknown} list @param {number} length */
function numbers(list, length) {
  const out = new Float64(length);
  for (let i = 0; i < length; i += 1) {
    const n = own(list, i);
    if (typeof n !== 'number' || !finite(n)) return undefined;
    out[i] = n;
  }
  return out;
}

/**
 * The thresholds a column line moves past, from own data only, or undefined. `fwd[l]` is where the pointer steps
 * from line l to l + 1 (l = 1..n); `back[l]` is where it steps from line l to l - 1 (l = 2..n + 1); `at[l]` is line
 * l itself. One list given as both edges is read once and used for both.
 * @param {unknown} m
 */
function columns(m) {
  const startList = own(m, 'colStart');
  const endList = own(m, 'colEnd');
  const cg = num(m, 'cg');
  const n = lengthOf(startList);
  const ends = startList === endList ? n : lengthOf(endList);
  if (!finite(cg) || n < 1 || ends !== n) return undefined;
  const start = numbers(startList, n);
  const end = startList === endList ? start : numbers(endList, n);
  if (start === undefined || end === undefined) return undefined;
  const at = new Float64(n + 2);
  const half = new Float64(n + 1);
  const fwd = new Float64(n + 1);
  const back = new Float64(n + 2);
  for (let l = 1; l <= n; l += 1) at[l] = start[l - 1];
  at[n + 1] = end[n - 1] + cg;
  // An outer track counts as its width less one gap, plus one pixel.
  for (let t = 1; t <= n; t += 1) {
    const width = end[t - 1] - start[t - 1];
    half[t] = t === 1 || t === n ? (width - cg + 1) / 2 : width / 2;
    if (!finite(width) || !finite(half[t])) return undefined;
  }
  for (let l = 1; l <= n; l += 1) {
    const edge = at[l] + cg;
    fwd[l] = edge + half[l];
    if (!finite(edge) || !finite(fwd[l])) return undefined;
  }
  for (let l = 2; l <= n + 1; l += 1) {
    const edge = at[l] - cg;
    back[l] = edge - half[l - 1];
    if (!finite(at[l]) || !finite(edge) || !finite(back[l])) return undefined;
  }
  return { n, at, fwd, back };
}

/**
 * A grid line held by the pointer moves when the leading edge passes the middle of the next track, so the first
 * step takes half a track plus a gap. An outer track counts as its width less one gap, plus one pixel.
 * Lines are 1-based: line l is the left edge of track l; line n + 1 is the right edge of the grid.
 * A line off the grid does not move.
 * @param {Snapshot} m
 * @param {number} line the line the pointer started on
 * @param {number} d the pointer's distance from `line`
 * @param {number} lo the lowest line it may reach
 * @param {number} hi the highest line it may reach
 * @returns {number}
 */
export function snapColumn(m, line, d, lo, hi) {
  if (typeof line !== 'number') return NaN;
  if (!safeInteger(line) || typeof d !== 'number' || typeof lo !== 'number' || typeof hi !== 'number') return line;
  const grid = columns(m);
  if (grid === undefined || line < 1 || line > grid.n + 1) return line;
  // A pointer infinitely far off still steps to the bound it heads for, and a NaN one stays, as before.
  const p = grid.at[line] + d;
  let l = line;
  while (l < hi && l <= grid.n && p >= grid.fwd[l]) l += 1;
  while (l > lo && l >= 2 && p <= grid.back[l]) l -= 1;
  return l;
}

/**
 * The same rule for rows, on a uniform pitch, past half a row gap, also past the last row (FE:T0013, FE:T0014).
 * A distance that is not a number, a pitch or gap that is not an own finite number, or a pitch that is not positive,
 * holds the line. Otherwise the step is answered as before, even NaN or past the safe integers or Infinity, for the
 * caller to refuse.
 * @param {Snapshot} m
 * @param {number} line
 * @param {number} d
 * @returns {number}
 */
export function snapRow(m, line, d) {
  if (typeof line !== 'number') return NaN;
  if (typeof d !== 'number') return line;
  const rg = num(m, 'rg');
  const pitch = num(m, 'pitch');
  if (!finite(rg) || !finite(pitch) || pitch <= 0) return line;
  return line + sign(d) * max(0, round((abs(d) - rg / 2) / pitch));
}
