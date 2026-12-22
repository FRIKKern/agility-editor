// What a new layout means for readers, in a sentence for each block: where it goes and how big it gets. No number, name
// or setting from the layout is ever said.
import { isRecord, own } from './publish-words.js';

/** `note` says what is new about the block `id`, or about the whole section when there is no id. `stored`: readers see
 * the same. @typedef {{ id?: string, note: string, stored?: boolean }} LayoutChange */

const ON = new Map([['wide', 'On wide screens'], ['compact', 'On small screens']]);
const SPACING = 'The space between the blocks, or the height of the rows, is different.';
const LINES = 'How the blocks line up with each other is different.';
const OTHER = 'How the blocks are arranged is different.';
const COLUMNS = 'How many columns the blocks are placed in is different.';
const OWN = 'The small screen has its own arrangement now, apart from the wide one.';
const FOLLOWS = 'The small screen follows the arrangement of the wide one again.';

/** @param {any} a @param {any} b @returns {boolean} */
export function sameStoredData(a, b) {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) =>
    sameStoredData(item, b[i]));
  if (!isRecord(a)) return a === b;
  const keys = Object.keys(a);
  return isRecord(b) && keys.length === Object.keys(b).length
    && keys.every((key) => Object.hasOwn(b, key) && sameStoredData(a[key], b[key]));
}
const both = (/** @type {string[]} */ list) => list.join(' and ');
/** `value` without these keys. @param {any} value @param {string[]} gone */
const without = (value, gone) => isRecord(value)
  ? Object.fromEntries(Object.entries(value).filter(([key]) => !gone.includes(key))) : value;
/** @param {any} value @returns {value is number[]} */
const isArea = (value) => Array.isArray(value) && value.length === 4 && value.every(Number.isFinite);

/** What is new about one block's place, after "it". @param {any} a @param {any} b @param {boolean} grid whether the
 * columns can be compared */
function moved(a, b, grid) {
  const from = own(a, 'area'), to = own(b, 'area');
  /** @type {string[]} */ const out = [];
  if (!sameStoredData(from, to)) {
    if (!isArea(from) || !isArea(to) || !grid) out.push('has a new place or size');
    else {
      const [top, left, bottom, right] = from, [top2, left2, bottom2, right2] = to;
      const wide = (right2 - left2) - (right - left), tall = (bottom2 - top2) - (bottom - top);
      const way = [...(left2 === left ? [] : ['sideways']), ...(top2 === top ? [] : [top2 > top ? 'down' : 'up'])];
      const size = [...(wide ? [wide > 0 ? 'wider' : 'narrower'] : []),
        ...(tall ? [tall > 0 ? 'taller' : 'shorter'] : [])];
      if (way.length) out.push(`moves ${both(way)}`);
      if (size.length) out.push(`gets ${both(size)}`);
    }
  }
  if (!sameStoredData(own(a, 'focal'), own(b, 'focal'))) out.push('shows another part of its picture');
  if (!sameStoredData(own(a, 'z'), own(b, 'z'))) out.push('lies in front of or behind other blocks differently');
  if (!out.length) out.push('is arranged differently');
  return both(out);
}

/** Everything that differs between two layouts, never empty when they do. @param {any} from @param {any} to
 * @param {(id: string) => number} pages on how many of the two pages a block is @returns {LayoutChange[]} */
export function layoutChanges(from, to, pages) {
  /** @type {LayoutChange[]} */ const out = [];
  const old = own(from, 'frames'), now = own(to, 'frames');
  if (!isRecord(old) || !isRecord(now)) return [{ note: OTHER }];
  const places = (/** @type {any} */ frame) => {
    const list = own(frame, 'places');
    return isRecord(list) && Object.keys(list).length ? list : null;
  };
  const names = [...new Set([...Object.keys(old), ...Object.keys(now)])];
  // A frame without places of its own follows the wide one, so what is said holds on every screen.
  const apart = names.some((name) => name !== 'wide' && (places(own(old, name)) || places(own(now, name))));
  /** @type {Map<string, string[]>} */ const blocks = new Map();
  let gone = false;
  for (const name of names) {
    const a = own(old, name), b = own(now, name);
    if (sameStoredData(a, b)) continue;
    const was = places(a), is = places(b), before = out.length;
    if (was && is) {
      const grid = own(a, 'cols') === own(b, 'cols');
      if (!grid) out.push({ note: COLUMNS });
      for (const id of new Set([...Object.keys(was), ...Object.keys(is)])) {
        if (sameStoredData(own(was, id), own(is, id))) continue;
        // A block that came or went is said for itself. A place for a block that isn't there shows nothing.
        if (pages(id) < 2) {
          gone ||= pages(id) === 1;
          continue;
        }
        const where = apart ? `${ON.get(name) ?? 'On some screens'} it` : 'It';
        const said = own(was, id) && own(is, id) ? moved(was[id], is[id], grid) : 'has a new place or size';
        blocks.set(id, [...(blocks.get(id) ?? []), `${where} ${said}.`]);
      }
    } else if (was || is) out.push({ note: name === 'compact' ? is ? OWN : FOLLOWS : OTHER });
    else if (own(a, 'cols') !== own(b, 'cols')) out.push({ note: COLUMNS });
    // Who chose the arrangement and why is Agility's own note.
    const [rest, rest2] = [a, b].map((frame) => without(frame, ['places', 'cols', 'pin']));
    if (!sameStoredData(rest, rest2) && out.length === before) out.push({ note: OTHER });
  }
  for (const [id, notes] of blocks) out.push({ id, note: notes.join(' ') });
  if (!sameStoredData(own(from, 'grid'), own(to, 'grid'))) out.push({ note: SPACING });
  if (!sameStoredData(own(from, 'relations'), own(to, 'relations'))) out.push({ note: LINES });
  const [a, b] = [from, to].map((layout) => without(layout, ['frames', 'grid', 'relations']));
  if (!sameStoredData(a, b)) out.push({ note: OTHER });
  if (!out.length && !gone) out.push({ note: '', stored: true });
  return out;
}
