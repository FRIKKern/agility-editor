// The words beside a picture when another one takes its place. A description says what its picture shows, so it goes
// out in the same step as the old picture and the author is asked for a new one, never given one. A caption is the
// author's text on the page: it stays, and is marked as written for the old picture until they change or keep it.
import { STANDALONE_HISTORY } from '../history/stack.js';
import { cleanWords } from '../model/block-words.js';
import { safePageUrl } from '../model/page-url.js';
import { createChromeButton } from './button.js';
import { firstAlt, hasPicture } from './first-alt.js';
import { withShort } from './said-fit.js';

/** @typedef {import('./block-inspector.js').Patch} Patch */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ blocks: readonly Block[], sectionId?: string }} Page */
/** @typedef {{ src: string, alt: string, caption: string,
 *   kept: string }} Swap `alt` was taken out, `kept` was left for a repaired address */

export const NO_DESCRIPTION = withShort('This picture has no description yet. Write what it shows.',
  'No description yet.');
export const OLD_DESCRIPTION = withShort('This description was written for the old address. Does it still fit?',
  'Does the description still fit?');
export const OLD_CAPTION = withShort('This caption was written for the old picture. Does it still fit?',
  'Does the caption still fit?');

const filled = (/** @type {unknown} */ value) => typeof value === 'string' && value.trim() !== '';
const decorative = (/** @type {Block} */ { decorative: mark }) => mark === true || mark === 'yes';

/** Whether two addresses are the same picture: http:// gives way to https:// on the same host, or an address on this
 * site to its short form, with the same path. @param {string} old @param {string} next @param {string} site */
function samePicture(old, next, site) {
  try {
    const from = new URL(old), short = /^\/(?!\/)/.test(next), to = new URL(next, from);
    const safer = short ? from.origin === site
      : from.protocol === 'http:' && to.protocol === 'https:' && from.host === to.host;
    return safer && from.pathname + from.search === to.pathname + to.search;
  } catch { return false; } // the old one was no full address
}

/** What a new address means for the words: the 'same' picture, a 'repair' of one that was refused or did not load, or
 * 'another' picture. A chosen file is always another.
 * @param {string} old @param {string} next @param {string} broken the source that did not load @param {string} site */
function change(old, next, broken, site) {
  if (/^data:/i.test(next)) return 'another';
  if (samePicture(old, next, site)) return 'same';
  return old === broken || !safePageUrl(old, true) ? 'repair' : 'another';
}

/**
 * Where the panel's picture edits go: every edit that puts in another picture passes `onPatch` here, so a chosen file
 * and a new web address treat the old words alike.
 * @param {{ onPatch: (patch: Patch, explicit: boolean) => unknown, imageIssue?: (patch: Patch) => string,
 *   editor?: HTMLElement, linkPage?: () => Page }} options @param {() => Block | null} block the selected one
 */
export function picturePlace({ editor, onPatch, imageIssue, linkPage }, block) {
  const follow = (/** @type {any} */ (editor))?.[STANDALONE_HISTORY]?.()?.follow;
  /** @type {WeakMap<object, Swap>} */ const notes = new WeakMap();
  const place = {
    imageIssue, block,
    /** The questions for each picture now. @type {Map<string, Swap>} */
    swaps: new Map(),
    /** The last picture the author put in each block, from here or as an address. @type {Map<string, string>} */
    puts: new Map(),
    /** Whether that is in the block now, and came after they began to write an address there. Then the address gives
     * way: the last thing the author does wins. @param {string} id @param {unknown} began the picture as the
     * panel last read it, without the changes by somebody else that theirs-since.js remembers */
    came(id, began) {
      const put = place.puts.get(id);
      return put !== undefined && put !== began && place.find(id)?.src === put;
    },
    /** The source that did not load. */ broken: '',
    /** The origin the editor is on. */ site: '',
    page: () => linkPage?.().sectionId,
    /** An alt text for a picture without one (first-alt.js). @type {{ forget: () => void,
     *   send: (patch: Patch, run: (patch: Patch) => unknown) => unknown, sent: (patch: Patch) => void,
     *   says: (id: string | undefined, words: string) => string } | undefined} */
    first: undefined,
    /** Gives the author back words that an app took and then refused (block-inspector-kept.js).
     * @param {Block} _block as it is @param {Record<string, unknown>} _set those words */
    back(_block, _set) {},
    /** A checkpoint took the page back. */
    restored() {},
    /** @param {string} id @returns {Block | null | undefined} */
    find: (id) => block()?.id === id ? block() : place.inPage(id),
    /** The panel's own copy can be older, as under a press. @param {string} id @returns {Block | undefined} */
    inPage: (id) => linkPage?.().blocks.find((other) => other.id === id),
    /** @param {Patch} patch @param {boolean} explicit @param {boolean} [tells] it says itself what became of it
     * @returns {unknown} as `first.send` */
    onPatch(patch, explicit, tells = false) {
      const run = (/** @type {Patch} */ now) => place.put(now, explicit);
      const done = place.first && !tells ? place.first.send(patch, run) : run(patch);
      if (done !== false) place.first?.sent(patch);
      return done;
    },
    /** @param {Patch} patch @param {boolean} explicit */
    put(patch, explicit) {
      const old = place.find(patch.id), { src, alt } = patch.set;
      if (filled(src)) place.puts.set(patch.id, String(src));
      if (!old || !filled(src) || !filled(old.src) || src === old.src || old.binding != null)
        return onPatch(patch, explicit);
      const kind = change(String(old.src), String(src), place.broken, place.site);
      if (kind === 'same') return onPatch(patch, explicit);
      const stale = alt === undefined && filled(old.alt) && !decorative(old);
      const empties = stale && kind === 'another';
      const swap = { src: String(src), alt: empties ? String(old.alt) : '',
        kept: stale && !empties ? String(old.alt) : '',
        caption: patch.set.caption === undefined && filled(old.caption) ? String(old.caption) : '' };
      const sent = empties ? { ...patch, set: { ...patch.set, alt: '' } } : patch;
      if (follow) notes.set(sent, swap);
      const done = onPatch(sent, explicit);
      if (!follow && done !== false) place.swaps.set(patch.id, swap);
      return done;
    },
  };
  // Each accepted change leaves the previous questions with its inverse, also on Undo and Redo.
  follow?.((_before, _after, _own, ops, back, source) => {
    back.forEach((op, i) => {
      const patch = op.op === 'patch-block' || op.op === 'keep-value';
      const changed = patch && (op.set ?? op.patch).src !== (ops[i].set ?? ops[i].patch).src;
      const id = changed || op.op === 'remove-block' ? op.id
        : op.op === 'insert-after' || op.op === 'restore-removed-block' ? op.block.id : undefined;
      if (!id) return;
      const was = place.swaps.get(id), next = notes.get(source ?? ops[i]);
      if (was) notes.set(op, was);
      if (next) place.swaps.set(id, next);
      else place.swaps.delete(id);
    });
  }, place.swaps, () => place.restored());
  return place;
}

/** @typedef {ReturnType<typeof picturePlace>} PicturePlace */

/** One note under a field, with its buttons. @param {Document} doc @param {Element} field @param {string} words
 * @param {[string, () => void][]} actions */
function fieldNote(doc, field, words, actions) {
  const note = doc.createElement('div'), text = doc.createElement('p'), row = doc.createElement('div');
  note.dataset.slot = 'agility-picture-note';
  note.setAttribute('role', 'status');
  note.style.cssText = 'display:grid;gap:var(--agility-gap-s, calc(var(--ui-spacing)*2));'
    + 'border-inline-start:3px solid var(--ui-primary);padding-inline-start:calc(var(--ui-spacing)*2)';
  text.style.cssText = 'margin:0;color:var(--ui-foreground);font-size:.8125rem;font-weight:600';
  row.style.cssText = 'display:flex;flex-wrap:wrap;gap:var(--agility-gap-s, calc(var(--ui-spacing)*2))';
  const buttons = actions.map(([label, press]) => createChromeButton(doc, label, press, true));
  row.append(...buttons.map(({ host }) => host));
  note.append(text, row);
  note.hidden = true;
  field.append(note);
  return {
    /** @param {boolean} shown @param {boolean} usable whether the buttons can do anything @param {string} [now] */
    show(shown, usable, now = words) {
      const said = shown ? now : '';
      if (text.textContent !== said) text.textContent = said;
      note.hidden = !shown;
      note.style.display = shown ? 'grid' : 'none';
      row.hidden = !usable;
      row.style.display = usable ? 'flex' : 'none';
      for (const { setDisabled } of buttons) setDisabled(!shown || !usable);
    },
  };
}

/** The notes under Alt text and Caption. @param {Document} doc @param {Element} group @param {PicturePlace} place
 * @param {() => boolean} locked */
export function createPictureNotes(doc, group, place, locked) {
  place.site = doc.defaultView?.location?.origin ?? '';
  const alt = /** @type {HTMLInputElement} */ (group.querySelector('[name="alt"]'));
  const caption = /** @type {HTMLInputElement} */ (group.querySelector('[name="caption"]'));
  const swapped = () => place.swaps.get(place.block()?.id ?? '');
  /** @param {Record<string, unknown>} set @param {HTMLInputElement} input */
  const put = (set, input) => {
    const block = place.block();
    if (!block || locked()) return;
    place.onPatch({ op: 'patch-block', id: block.id, set }, false);
    input.focus();
  };
  /** @type {Swap | undefined} */ let offered;
  const asks = fieldNote(doc, /** @type {Element} */ (alt.closest('ui-field')), NO_DESCRIPTION,
    [['Use the old description', () => {
      const was = offered;
      sync();
      if (was && was === offered) put({ alt: was.alt }, alt);
    }]]);
  const kept = fieldNote(doc, /** @type {Element} */ (alt.closest('ui-field')), OLD_DESCRIPTION,
    [['Keep description', () => {
      Object.assign(swapped() ?? {}, { kept: '' });
      sync();
      alt.focus();
    }]]);
  const old = fieldNote(doc, /** @type {Element} */ (caption.closest('ui-field')), OLD_CAPTION,
    [['Keep caption', () => {
      Object.assign(swapped() ?? {}, { caption: '' });
      sync();
      caption.focus();
    }], ['Remove caption', () => put({ caption: '' }, caption)]]);
  const unsent = fieldNote(doc, /** @type {Element} */ (alt.closest('ui-field')), '', []);
  const first = place.first = firstAlt(doc, group, place, () => queueMicrotask(sync));
  alt.addEventListener('input', sync);
  caption.addEventListener('input', sync);

  function sync() {
    // A checkpoint changes the page before the panel draws it.
    const drawn = place.block(), block = drawn && (place.inPage(drawn.id) ?? drawn), swap = swapped();
    const image = block?.type === 'figure' || block?.type === 'image', bound = image && block?.binding != null;
    const picture = image && filled(block?.src) && !bound;
    const same = Boolean(picture && swap && swap.src === block?.src);
    const empty = picture && !filled(block?.alt) && !decorative(/** @type {Block} */ (block)) && !filled(alt.value);
    const says = image && hasPicture(block) && !filled(block.alt) && !locked() ? first.says(block?.id, alt.value) : '';
    unsent.show(Boolean(says), false, says);
    offered = empty && same && filled(swap?.alt) && !locked() ? swap : undefined;
    asks.show(empty, !!offered);
    kept.show(same && filled(swap?.kept) && block?.alt === swap?.kept, !locked());
    // Not under words the author has begun: they are not the old picture's.
    old.show(same && filled(swap?.caption) && block?.caption === swap?.caption
      && cleanWords(caption.value) === cleanWords(swap?.caption ?? ''), !locked());
  }
  // After the panel has filled its fields: Image URL comes before the two these read.
  return place.restored = () => queueMicrotask(sync);
}
