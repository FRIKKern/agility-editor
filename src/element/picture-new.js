// A picture dropped where there is none: it goes in as a block of its own, after the block it was dropped at. Nothing
// is on the page until the file has been read, and then block and picture go in as one step, so one Undo takes both.
// A file that can't be used leaves the page as it was. All of it is said in the bar, as there is no block to say it at.
// The author goes on working meanwhile, so at the moment it goes in this asks again whether the page is the same one,
// whether the block it was dropped at is still there, and whether a text is open.
import { PAGE_FULL } from '../chrome/image-file.js';
import { insertionOps } from '../chrome/palette-insertion.js';
import { landedWords, readInTurn } from '../chrome/picture-line.js';
import { picturePage, replacedWords } from '../chrome/picture-page.js';
import { putSaid, sayIn } from '../chrome/said-place.js';
import { withShort, shortOf } from '../chrome/said-fit.js';
import { instantiateTemplate } from '../core/block-templates.js';
import { draftPayload, draftTooLarge } from '../model/draft-size.js';

/** @typedef {import('./bp-agility.js').BpAgility} BpAgility */
/** @typedef {import('../chrome/image-file.js').Chosen} Chosen */

/** On the bar's line for as long as a picture isn't in the page (standalone-leave.js). */
export const COMING = 'data-agility-picture';
export const goneWords = (/** @type {string} */ name) => withShort(
  `“${name}” was not added, since the block it was dropped at is gone.`, `“${name}” was not added.`);
export const REFUSED = withShort('The picture was not added: the editor is busy or read-only. Try again.',
  'The picture was not added. Try again.');
const FAILED = 'The picture was not added. Try again.';
const READY = withShort('The picture is ready. It goes in when you have finished the text you are writing.',
  'Ready. It goes in after the open text.');
/** How often a finished picture asks whether it can go in, how long an editor that refuses it gets, both in ms, and how
 * often it is made ready again when the page has filled up meanwhile. */
const ASK = 200, REFUSAL_WAIT = 5000, TRIES = 3;

/** @param {Document} doc @param {BpAgility} editor @param {(words: string) => void} say answers in the bar
 * @param {(id: string) => void} show chooses the picture that went in, and goes to its description
 * @param {typeof readInTurn} [read] a test reads its own */
export function newPictures(doc, editor, say, show, read = readInTurn) {
  const win = /** @type {Window & typeof globalThis} */ (doc.defaultView), page = picturePage(doc, doc.body);
  const note = doc.createElement('p');
  note.setAttribute('role', 'status');
  note.style.cssText = 'margin:0';
  /** The pictures that aren't in yet, by the block they were dropped at. @type {{ name: string, after: string }[]} */
  const coming = [];
  /** The last one that went in below a block, while more for it are on their way: they lie as they were dropped.
   * @type {Map<string, string>} */ const below = new Map();
  /** How often the author has pressed anything. */ let presses = 0;
  for (const type of ['pointerdown', 'keydown']) win.addEventListener(type, () => { presses++; }, true);
  /** Leaving asks first, as it does for a page that is not saved. @param {Event} event */
  const leaving = (event) => event.preventDefault();
  let placed = false, told = '';

  /** Stands in the bar until all of them are in, below errors and answers. */
  function tell(words = '') {
    const empty = () => { told = ''; sayIn(note, ''); };
    placed ||= putSaid(editor, [note], 'stands', { fits: true, empty });
    const [one, more] = coming;
    const text = words || (more ? `Getting ${coming.length} pictures ready for the page…`
      : one ? `Getting “${one.name}” ready for the page…` : '');
    note.toggleAttribute(COMING, coming.length > 0);
    win[one ? 'addEventListener' : 'removeEventListener']('beforeunload', leaving);
    // The place may write fewer words than these, so what it was told is kept here.
    if (told !== text) sayIn(note, told = text, { short: shortOf(text) });
  }

  const has = (/** @type {string} */ id) => Boolean(editor.section?.blocks.some((block) => block.id === id));

  /** The page with the picture in it, and the one step that makes it so. @param {string} after @param {string} src */
  function plan(after, src) {
    const { section } = editor, last = below.get(after);
    const made = instantiateTemplate('image',
      /** @type {any} */ ({ section, doc: {}, schema: { type: 'page', fields: [] } }),
      { frame: editor.frame === 'compact' ? 'compact' : 'wide' });
    const [id] = made.blockIds, { state } = made;
    const blocks = state.section.blocks.map((block) => block.id === id ? { ...block, src } : block);
    const whole = { ...state.section, blocks };
    return { id, label: made.label, page: whole,
      ops: insertionOps(/** @type {any} */ (section), { ...made, state: { ...state, section: whole } },
        last && has(last) ? last : after) };
  }
  const tooLarge = (/** @type {any} */ section) => draftTooLarge(draftPayload(section, editor.fields, editor.rev,
    undefined, /** @type {any} */ (editor).values));

  /** Puts it in once the editor takes steps and no text is open.
   * @param {string} after @param {Chosen} made @param {unknown} from the page it was dropped on
   * @returns {Promise<{ id: string } | string>} the new block, or why there is none */
  async function put(after, { src = '' }, from) {
    for (let waited = 0; ;) {
      const writing = page.writing();
      if (page.mark() !== from) return 'replaced';
      if (!has(after)) return 'gone';
      if (writing) tell(READY);
      else if (!page.locked()) {
        const { id, label, ops, page: whole } = plan(after, src);
        if (tooLarge(whole)) return PAGE_FULL;
        if (editor.apply(ops, label)) return { id };
      }
      if (waited >= REFUSAL_WAIT) return REFUSED;
      if (!writing && !page.replacing()) waited += ASK;
      await new Promise((done) => win.setTimeout(done, ASK));
    }
  }

  /** @param {string} after @param {File} file @param {unknown} from
   * @returns {Promise<{ id: string, made: Chosen } | string>} */
  async function bring(after, file, from) {
    const { signal } = new win.AbortController();
    const wanted = () => page.mark() === from && has(after);
    const fits = (/** @type {string} */ src) => !wanted() || !tooLarge(plan(after, src).page);
    for (let tries = 1; ; tries++) {
      const made = await read(win, file, fits, signal, wanted);
      if (page.mark() !== from) return 'replaced';
      if (!has(after)) return 'gone';
      if (made.issue || !made.src) return made.issue || FAILED;
      const done = await put(after, made, from);
      if (typeof done !== 'string') return { ...done, made };
      if (done !== PAGE_FULL || tries === TRIES) return done; // else make it fit what is left
    }
  }

  /** @param {string} after the block it was dropped at @param {File} file */
  return async function add(after, file) {
    const job = { name: file.name, after }, from = page.mark(), was = presses;
    coming.push(job);
    tell();
    /** @type {Awaited<ReturnType<typeof bring>>} */ let done;
    try { done = await bring(after, file, from); } catch { done = FAILED; }
    coming.splice(coming.indexOf(job), 1);
    const more = coming.some((other) => other.after === after);
    if (typeof done !== 'string' && more) below.set(after, done.id);
    if (!more) below.delete(after);
    tell();
    // After whatever the reset or the load itself has to say.
    if (done === 'replaced') return void win.setTimeout(() => page.say(replacedWords(file.name)));
    if (typeof done === 'string') return say(done === 'gone' ? goneWords(file.name) : done);
    // An author who has gone on to something else is left there, and told.
    const stayed = presses === was;
    if (stayed) show(done.id);
    const words = [stayed ? '' : `“${file.name}” is on the page now.`, landedWords(done.made)].filter(Boolean)
      .join(' ');
    if (words) say(words);
  };
}
