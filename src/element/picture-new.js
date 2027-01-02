// A dropped or pasted picture that becomes a new block. The file is made ready first, and the block is put in with its
// picture, so that is one step for Undo, and a file that can't be used leaves the page as it was. Reading a photo takes
// seconds, and the author goes on working: the bar says that it is on its way, leaving the page asks first
// (standalone-leave.js), and where it goes is worked out again when it goes in.
import { instantiateTemplate } from '../core/block-templates.js';
import { PAGE_FULL } from '../chrome/image-file.js';
import { insertionOps } from '../chrome/palette-insertion.js';
import { picturePage, replacedWords } from '../chrome/picture-page.js';
import { readInTurn } from '../chrome/picture-read.js';
import { comingWords, FAILED, landedWords, READY, REFUSED, SAID_NO, undoneWords } from '../chrome/picture-said.js';
import { shortOf } from '../chrome/said-fit.js';
import { putSaid, sayIn } from '../chrome/said-place.js';
import { draftPayload, draftTooLarge } from '../model/draft-size.js';
import { belowWords } from './below-words.js';
import { UNSAVED } from './open-words.js';

/** @typedef {import('../chrome/image-file.js').Chosen} Chosen */
/** @typedef {import('./bp-agility.js').BpAgility} BpAgility */
/** @typedef {import('./pasted-name.js').Name} Name of the file, in the text it was pasted in */

const PANEL = '[data-slot=agility-block-inspector]', ALT = `${PANEL} [data-block-type=figure] [name=alt]`;
/** As for a picture that takes another's place (../chrome/picture-jobs.js), in ms. */
const ASK = 200, REFUSAL_WAIT = 5000, TRIES = 3;

/** @param {Document} doc @param {BpAgility} editor @param {(words: string) => void} say */
export function newPictures(doc, editor, say) {
  const win = /** @type {Window & typeof globalThis} */ (doc.defaultView), page = picturePage(doc, doc.body);
  /** What is said of each picture on its way, the newest last. `at` is the block it follows, on a page that had
   * the blocks `before`. @type {Map<{ at: string, before: string[] }, string>} */ const coming = new Map();
  /** Stands in the bar while there is one. @type {HTMLElement | undefined} */ let line;
  /** Says so to what asks before the author leaves. */ const holds = doc.createElement('span');
  holds.hidden = true;
  holds.setAttribute(UNSAVED, 'true');
  /** Counts what the author does: they have gone on to something else since. */ let did = 0;
  for (const type of ['pointerdown', 'keydown']) win.addEventListener(type, () => { did++; }, true);

  /** @param {{ at: string, before: string[] }} one @param {string} [words] none when it is over */
  function tell(one, words) {
    if (words) coming.set(one, words);
    else coming.delete(one);
    if (!coming.size) holds.remove();
    else if (!holds.isConnected) doc.querySelector(PANEL)?.append(holds);
    if (!line) {
      line = doc.createElement('p');
      line.setAttribute('role', 'status');
      line.style.margin = '0';
      putSaid(editor, [line], 'stands', { fits: true });
    }
    const now = [...coming.values()].at(-1) ?? '';
    if (line.textContent !== now) sayIn(line, now, { short: shortOf(now) });
  }

  const ids = () => editor.section?.blocks.map(({ id }) => id) ?? [];

  /** The step that puts it in below `after`, on the page as it is now. @param {string} after @param {string} src */
  function step(after, src) {
    const section = /** @type {NonNullable<typeof editor.section>} */ (editor.section);
    const insertion = instantiateTemplate('image', /** @type {any} */ (
      { section, doc: {}, schema: { type: 'page', fields: [] } }),
    { frame: editor.frame === 'compact' ? 'compact' : 'wide' });
    const ops = insertionOps(section, insertion, after)
      .map((op) => op.op === 'insert-after' ? { ...op, block: { ...op.block, src } } : op);
    return { ops, label: insertion.label, id: insertion.blockIds[0] };
  }

  /** Whether the page can be saved with it. The new block's places are counted as the step writes them, which is a
   * little more than they take. @param {ReturnType<typeof step>} made */
  function fits({ ops }) {
    const { section, fields, rev, values } = editor;
    return !draftTooLarge(draftPayload({ ...section, blocks: [...section?.blocks ?? [], ...ops] }, fields, rev,
      undefined, values));
  }

  /** Puts it in once the editor takes steps and no text is open. @param {() => string} after
   * @param {string} src @param {() => boolean} same whether the page is still the one it was dropped on
   * @param {() => void} waits @param {Name} [own] @returns {Promise<{ id?: string, why?: string, late?: any }>} */
  async function put(after, src, same, waits, own) {
    const wait = () => new Promise((done) => win.setTimeout(done, ASK));
    for (let waited = 0; ;) {
      if (!same()) return {};
      const writing = page.writing();
      let why = REFUSED;
      if (writing) waits();
      else if (!page.locked()) {
        const made = step(after(), src);
        if (!fits(made)) return { why: PAGE_FULL };
        const { taken, no, late } = page.sends(() => editor.apply(own?.step(made.ops) ?? made.ops, made.label), wait);
        if (taken) return { id: made.id, late };
        if (no) why = SAID_NO;
      }
      if (waited >= REFUSAL_WAIT) return { why };
      if (!writing && !page.replacing()) waited += ASK;
      await wait();
    }
  }

  /** The new picture is chosen and asks for its description, unless the author is busy with something else.
   * @param {string} id @param {string} after the block they had chosen @param {number} since */
  function follow(id, after, since) {
    const at = doc.activeElement, [chosen, other] = editor.selected;
    if (did !== since || other || chosen !== after || (at && at !== doc.body && !editor.contains(at))) return;
    if (!editor.focusBlock(id)) return;
    const alt = /** @type {HTMLInputElement | null} */ (doc.querySelector(ALT));
    alt?.focus();
    alt?.select();
  }

  /** @param {string} chosen the block it follows, which is chosen @param {File} file @param {Name} [own] */
  async function bring(chosen, file, own) {
    const one = { at: chosen, before: ids() }, mark = page.mark(), since = did, stop = new win.AbortController();
    const same = () => page.mark() === mark && !stop.signal.aborted;
    // The block it follows may be deleted meanwhile: then it follows the one before that.
    const after = () => own?.at() ?? (!own && ids().includes(one.at) ? one.at : belowWords(one.at, one.before, ids()));
    say(''); // what was said before would cover this
    tell(one, comingWords(file.name));
    page.undoes(stop.signal, () => {
      stop.abort();
      tell(one);
      say(undoneWords(file.name));
    });
    /** @type {Chosen} */ let made = {};
    /** @type {Awaited<ReturnType<typeof put>>} */ let became = {};
    try {
      for (let tries = 1; tries <= TRIES; tries++) {
        // Again when another edit took the room meanwhile: then it is made to fit what is left.
        made = await readInTurn(win, file, (src) => fits(step(after(), src)), same, stop.signal);
        if (made.src && did === since) await own?.close();
        became = made.src && same() ? await put(after, made.src, same, () => tell(one, READY), own)
          : { why: made.issue };
        if (became.why !== PAGE_FULL || made.issue) break;
      }
    } catch {
      became = { why: FAILED };
    }
    if (stop.signal.aborted) return; // Undo has said so
    const kept = same(), later = [...coming.keys()];
    stop.abort();
    tell(one);
    // After whatever the reset or the load itself has to say.
    if (!kept) return void win.setTimeout(() => page.say(replacedWords(file.name)));
    if (own && became.late && !await became.late) became = { why: SAID_NO };
    if (became.id === undefined) return say(became.why || FAILED);
    // One dropped or pasted after it on the same block comes below it.
    for (const next of later.slice(later.indexOf(one) + 1)) {
      if (next.at === one.at) Object.assign(next, { at: became.id, before: ids() });
    }
    follow(became.id, own ? editor.selected[0] : chosen, since);
    const words = landedWords(made);
    if (words) say(words);
  }

  return { bring };
}
