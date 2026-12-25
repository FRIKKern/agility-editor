// What somebody else has done to the block in the panel while the author's words stood there, so that the bar can say
// so (words-gone.js) when the author's go in and any of it is gone. It is about whether the panel sent a change, not
// about when the author began: what the panel itself sends is worked in as the author's own, also when an app accepts
// it late.
import { patchSet } from '../core/block-content.js';
import { FORM_INTRO_KEYS, formIntroKey } from '../model/form-words.js';
import { same, withoutTheirs } from './theirs-lost.js';

/** @typedef {Record<string, unknown>} Parts a block, or some of its parts */
/** `mine`: the parts where the author's words stand, and aren't in the page; `level`: a list's or a form's rows say
 * what is stored, or stand as the author has left them. @typedef {{ mine: Iterable<string>, level: boolean }} Held */

/** The parts of `block` the author's words would go in as it is now: somebody else's step can give a text another key.
 * @param {any} block @param {Iterable<[string, string]>} words by the key of their field
 * @param {Set<string>} mine where they would have gone before it */
const partsNow = (block, words, mine) => [...[...words].flatMap(([key, value]) =>
  Object.keys(patchSet(block, key, value))),
...block.type === 'form' && FORM_INTRO_KEYS.some((key) => mine.has(key)) ? [formIntroKey(block)] : []];

/** @param {Element} panel */
export function theirsSince(panel) {
  /** Parts that somebody else changed while the author's words stood there, as they would be without that. */
  let without = new Map();
  let mine = new Set(), level = true;
  /** What the author sent last to each block, by its id, until it is seen in the page. While an app thinks, nobody
   * else's step comes in. @type {Map<unknown, Parts>} */ const sent = new Map();
  /** @type {unknown} */ let id;

  /** @param {string} part @param {unknown} value @param {Parts} block */
  function put(part, value, block) {
    if (same(value, block[part])) without.delete(part);
    else without.set(part, value);
  }

  /** The block shown is another one than it `was`. @param {Parts | null} was @param {Parts | null} now
   * @param {Iterable<[string, string]>} [words] the author's that wait, by the key of their field */
  function moved(was, now, words = []) {
    if (!was || !now) return;
    const own = sent.get(now.id) ?? {};
    mine = new Set([...mine, ...partsNow(now, words, mine)]);
    const parts = Object.keys({ ...was, ...now }).filter((part) => !same(was[part], now[part]));
    if (parts.some((part) => part in own)) sent.delete(now.id);
    for (const part of parts) {
      if (part in own && same(own[part], now[part])) {
        if (without.has(part)) put(part, withoutTheirs(part, without.get(part), was[part], now[part]), now);
      } else if (mine.has(part)) put(part, without.has(part) ? without.get(part) : was[part], now);
      else without.delete(part); // the panel shows theirs
    }
  }

  panel.addEventListener('focusout', (event) => {
    if (panel.contains(/** @type {Node | null} */ (/** @type {FocusEvent} */ (event).relatedTarget))) return;
    const at = without, over = [...at.keys()].filter((part) => !mine.has(part));
    // Not when only the window is left, or when rows are drawn again under the caret.
    queueMicrotask(() => {
      if (!sent.has(id) && !panel.contains(panel.ownerDocument.activeElement)) for (const part of over) at.delete(part);
    });
  });

  return {
    moved,
    /** @param {Held} held */
    holds(held) { [mine, level] = [new Set(held.mine), held.level]; },
    held: () => ({ mine, level }),
    /** The block, with each part in `without` as it would be without somebody else's change.
     * @param {Parts | null} block */
    on: (block) => ({ ...block, ...Object.fromEntries(without) }),
    /** The panel shows theirs. @param {string} part */
    shown(part) { without.delete(part); },
    /** A list's or a form's rows are drawn again, as they are stored. If they said the same already, the author wrote
     * it, and it is still theirs. @param {string} part */
    drawn(part) { if (!level) without.delete(part); },
    /** Another block is shown. @param {Parts | null} block
     * @param {{ block: Parts, on: Parts, held: Held }} [kept] as it was when the author left words there
     * @param {Iterable<[string, string]>} [words] those in fields */
    again(block, kept, words) {
      id = block?.id;
      without = new Map();
      this.holds(kept?.held ?? { mine: [], level: true });
      if (kept) for (const part of Object.keys(kept.on)) put(part, kept.on[part], kept.block);
      if (kept) moved(kept.block, block, words);
    },
    /** What has come into the page is no longer on its way, whichever block is shown: the same from somebody else later
     * is theirs. @param {(id: any) => Parts | null | undefined} find
     * @param {ReadonlyMap<unknown, unknown>} kept words wait for these blocks, and are compared when they come back */
    landed(find, kept) {
      for (const [at, set] of sent) {
        const block = kept.has(at) ? null : find(at);
        if (block && Object.entries(set).every(([part, value]) => same(value, block[part]))) sent.delete(at);
      }
    },
    /** The author's own step goes out. @param {{ id: string, set: Parts }} patch
     * @param {Parts | null | undefined} block as it was @param {(() => void) | false | undefined} replaced says that
     * it took the place of theirs @param {() => unknown} go @returns {unknown} false: it wasn't taken */
    send(patch, block, replaced, go) {
      const before = sent.get(patch.id);
      const set = Object.entries(patch.set).filter(([part, value]) => !same(value, block?.[part]));
      if (set.length) sent.set(patch.id, Object.fromEntries(set));
      const taken = go();
      if (taken !== false && replaced) replaced();
      else if (taken === false && before) sent.set(patch.id, before);
      else if (taken === false) sent.delete(patch.id);
      return taken;
    },
    /** Another page is put in. */
    forget() { sent.clear(); },
  };
}
