// A picture dropped where there is none: it goes in as a block of its own, after the block it was dropped at. Nothing
// is on the page until the file has been read, and then block and picture go in as one step, so one Undo takes both.
// A file that can't be used leaves the page as it was. All of it is said in the bar, as there is no block to say it at.
// The author goes on working meanwhile, so at the moment it goes in this asks again whether the page is the same one,
// whether the block it was dropped at is still there, and whether a text is open. A host may answer late, or say no:
// until it has answered the picture is on its way, and what became of it is said after that.
import { PAGE_FULL } from '../chrome/image-file.js';
import { insertionOps } from '../chrome/palette-insertion.js';
import { readInTurn } from '../chrome/picture-line.js';
import { picturePage, replacedWords } from '../chrome/picture-page.js';
import { comingWords, landedWords } from '../chrome/picture-said.js';
import { putSaid, sayIn } from '../chrome/said-place.js';
import { withShort, shortOf } from '../chrome/said-fit.js';
import { instantiateTemplate, templateGroupAt } from '../core/block-templates.js';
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
/** @param {string} name @param {string} why the host's own words */
export const refusedWords = (name, why) => withShort(`“${name}” was not added. ${why}`, `“${name}” was not added.`);
export const hereWords = (/** @type {string} */ name) => `“${name}” is on the page now.`;
export const allComing = (/** @type {string[]} */ [name, ...more]) => more.length
  ? withShort(`Getting ${more.length + 1} pictures ready for the page…`, `Getting ${more.length + 1} pictures ready…`)
  : name === undefined ? '' : comingWords(name);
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
  /** The pictures that aren't in yet, and the block each was dropped at. The first one dropped goes in first.
   * @type {{ name: string, after: string, stop: AbortController, from: unknown }[]} */ const coming = [];
  /** The last one that went in below a block or a layout, while more for it are on their way: they lie as they were
   * dropped. @type {Map<string, string>} */ const below = new Map();
  /** How often the author has pressed anything. */ let presses = 0;
  for (const type of ['pointerdown', 'keydown']) win.addEventListener(type, () => { presses++; }, true);
  /** Leaving asks first, as it does for a page that is not saved. @param {Event} event */
  const leaving = (event) => event.preventDefault();
  let placed = false, told = '';

  /** Stands in the bar until all of them are in, below errors and answers. */
  function tell(words = '') {
    const empty = () => { told = ''; sayIn(note, ''); stopLost(); };
    placed ||= putSaid(editor, [note], 'stands', { fits: true, empty });
    const some = coming.length > 0, text = words || allComing(coming.map(({ name }) => name));
    note.toggleAttribute(COMING, some);
    win[some ? 'addEventListener' : 'removeEventListener']('beforeunload', leaving);
    // The place may write fewer words than these, so what it was told is kept here.
    if (told !== text) sayIn(note, told = text, { short: shortOf(text) });
  }

  const has = (/** @type {string} */ id) => Boolean(editor.section?.blocks.some((block) => block.id === id));
  const wanted = (/** @type {typeof coming[number]} */ { from, after }) => page.mark() === from && has(after);
  /** Reading stops for a picture that has nowhere to go any more. */
  const stopLost = () => { for (const job of coming) if (!wanted(job)) job.stop.abort(); };
  editor.addEventListener('bp-agility:ops', stopLost);
  /** The block it lands after: the last one of a layout, whose parts stay together. @param {string} after */
  function endOf(after) {
    const blocks = editor.section?.blocks ?? [];
    return templateGroupAt(blocks, Math.max(0, blocks.findIndex(({ id }) => id === after))).at(-1) ?? after;
  }
  /** @param {string} end */
  const forEnd = (end) => coming.filter(({ after }) => endOf(after) === end);

  /** The page with the picture in it, and the one step that makes it so. @param {string} after @param {string} src */
  function plan(after, src) {
    const { section } = editor, last = below.get(endOf(after));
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

  /** What the host says to the step that was just taken: '' once the block is there. @param {string} id
   * @param {unknown} from @returns {Promise<string>} */
  const answered = (id, from) => new Promise((done) => {
    /** @type {[string, (event: any) => void][]} */ const heard = [['bp-agility:ops', () => { if (has(id)) end(''); }],
      // A key pressed meanwhile is refused too, and says nothing of this step.
      ['bp-agility:error', ({ detail }) => { if (detail?.code !== 'readonly') end(detail?.message || FAILED); }]];
    const timer = win.setInterval(() => { if (page.mark() !== from) end('replaced'); }, ASK);
    function end(/** @type {string} */ words) {
      win.clearInterval(timer);
      for (const [type, hear] of heard) editor.removeEventListener(type, hear);
      done(words);
    }
    for (const [type, hear] of heard) editor.addEventListener(type, hear);
    if (has(id)) end('');
  });

  /** Puts it in once it is its turn, the editor takes steps and no text is open.
   * @param {typeof coming[number]} job @param {Chosen} made
   * @returns {Promise<{ id: string } | string>} the new block, or why there is none */
  async function put(job, { src = '' }) {
    const { after, from } = job;
    for (let waited = 0; ;) {
      const writing = page.writing();
      if (page.mark() !== from) return 'replaced';
      if (!has(after)) return 'gone';
      const turn = forEnd(endOf(after))[0] === job;
      if (writing) tell(READY);
      else if (turn && !page.locked()) {
        const { id, label, ops, page: whole } = plan(after, src);
        if (tooLarge(whole)) return PAGE_FULL;
        if (editor.apply(ops, label)) {
          const why = await answered(id, from);
          return !why ? { id } : why === 'replaced' || why === FAILED ? why : refusedWords(job.name, why);
        }
      }
      if (waited >= REFUSAL_WAIT) return REFUSED;
      if (turn && !writing && !page.replacing()) waited += ASK;
      await new Promise((done) => win.setTimeout(done, ASK));
    }
  }

  /** @param {typeof coming[number]} job @param {File} file @returns {Promise<{ id: string, made: Chosen } | string>} */
  async function bring(job, file) {
    const fits = (/** @type {string} */ src) => !wanted(job) || !tooLarge(plan(job.after, src).page);
    for (let tries = 1; ; tries++) {
      const made = await read(win, file, fits, job.stop.signal, () => wanted(job));
      if (page.mark() !== job.from) return 'replaced';
      if (!has(job.after)) return 'gone';
      if (made.issue || !made.src) return made.issue || FAILED;
      const done = await put(job, made);
      if (typeof done !== 'string') return { ...done, made };
      if (done !== PAGE_FULL || tries === TRIES) return done; // else make it fit what is left
    }
  }

  /** @param {string} after the block it was dropped at @param {File} file */
  return async function add(after, file) {
    const { name } = file, was = presses;
    const job = { name, after, stop: new win.AbortController(), from: page.mark() };
    page.clear();
    coming.push(job);
    tell();
    /** @type {Awaited<ReturnType<typeof bring>>} */ let done;
    try { done = await bring(job, file); } catch { done = FAILED; }
    coming.splice(coming.indexOf(job), 1);
    const end = endOf(after), more = forEnd(end).length > 0;
    if (typeof done !== 'string' && more) below.set(end, done.id);
    if (!more) below.delete(end);
    tell();
    if (!editor.isConnected) return; // it was taken away, and there is nobody to tell
    // After whatever the reset or the load itself has to say.
    if (done === 'replaced') return void win.setTimeout(() => page.say(replacedWords(name)));
    if (typeof done === 'string') return say(done === 'gone' ? goneWords(name) : done);
    // An author who has gone on to something else is left there, and told.
    const stayed = presses === was, about = landedWords(done.made);
    if (stayed) show(done.id);
    const words = stayed ? about : withShort(`${hereWords(name)} ${about}`.trim(), hereWords(name));
    if (words) say(words);
  };
}
