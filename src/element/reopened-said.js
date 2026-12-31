// The page is opened again while a move, a new size or a copy waits for the app's answer (save-turns.js). What is said
// of it on the page that came: that it isn't stored only when that is known, and nothing when the page shows it.
import { resolvePlaces } from '../canvas/grid.js';
import { unsureSaid } from './late-answer.js';
import { lastPlaces, laterParts, refusedSaid, storedAt } from './move-said.js';

/** @typedef {import('../model/types.js').Section} Section */

/** The page that came has the block in a place, or a size, that is neither an old one nor the one that was sent. The
 * app may have stored the step before the page changed, or still can.
 * @param {string} label @param {number} [count] how many blocks @returns {[string, string]} */
export function changedSaid(label, count = 1) {
  const { did, what, many } = laterParts(label), who = many && count > 1 ? `${count} blocks` : what;
  const [made, step, see] = did === 'Resized'
    ? ['resized', 'new size', many ? 'how they look' : 'how it looks']
    : ['moved', 'move', many ? 'where they are' : 'where it is'];
  return [`The page has changed since you ${made} ${who}, and the ${step} may not be stored.`
    + ` When your work is saved, open the page again to see ${see}.`,
  'Page changed since, may not be stored. Save, then open the page again.'];
}

/** What to say of the step that waits, or null if the page that came shows it. If it wasn't sent, or a save ended while
 * it waited, it isn't stored. Else the app may have stored it, or still can.
 * A place and a size are one `area`, and somebody else can have changed just one of them. So a move is told by where
 * the block starts, and a new size by how large it is. Where the step left that as it was, by all of the `area`: in an
 * article a block can get a row of its own and start where it did.
 * It is back where it was if it is as on the page before, or as on the one last saved: with `discard` the author's own
 * steps since then go too. After a save whose answer was lost, only the page before can have what is stored.
 * @param {import('./late-answer.js').Pending | null} req @param {Section} was the page before
 * @param {Section} saved the page as it was last saved, for all the editor knows
 * @param {import('../model/bound-display.js').FieldTitles} [fields]
 * @returns {(now: Section) => typeof refusedSaid | null} */
export const reopenedSaid = (req, was, saved, fields) => (now) => {
  if (!req || req.over) return refusedSaid;
  const { ops, ids, move } = req;
  const made = ops.flatMap(({ op, block }) => op === 'insert-after' ? [block.id] : []);
  if (now.blocks.some(({ id }) => made.includes(id))) return null;
  const { name } = storedAt(was, ops, ids, 'wide', false, fields);
  const unsure = (/** @type {string} */ label) => unsureSaid(label, false, name);
  if (made.length) return unsure;
  const size = /^Resized/.test(move);
  const part = (/** @type {number[]} */ [top, left, bottom, right]) =>
    String(size ? [bottom - top, right - left] : [top, left]);
  const places = lastPlaces(ops).filter(({ id }) => ids.includes(id)).map(({ frame, id, area: sent }) => {
    const [old, kept, shown] = [was, saved, now].map((page) => resolvePlaces(page, frame)[id]?.area);
    const read = old && part(old) === part(sent) ? String : part;
    return { old: old && read(old), kept: kept && read(kept), sent: read(sent), shown: shown && read(shown) };
  });
  if (places.length && places.every(({ shown, sent }) => shown === sent)) return null;
  // A new block that was never saved isn't on the saved page either. That is no place it is back in.
  const back = places.every(({ shown, old, kept }) => shown === old || (kept && shown === kept));
  return back ? unsure : (label) => changedSaid(label, ids.length);
};
