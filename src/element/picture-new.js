// A picture dropped where there is none: it goes in as a block of its own, after the block it was dropped at. Nothing
// is on the page until the file has been read, and then block and picture go in as one step, so one Undo takes both.
// A file that can't be used leaves the page as it was. All of it is said in the bar, as there is no block to say it at.
// The author goes on working meanwhile, so at the moment it goes in this asks again whether the page is the same one,
// whether the block it was dropped at is still there, and whether a text is open. A host may answer late, or say no:
// until it has answered the picture is on its way, and what became of it is said after that.
import { mailHides, PAGE_FULL } from '../chrome/image-file.js';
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
  `“${name}” was not added, since the block it was dropped at is gone.`, 'Not added: the block there is gone.');
export const REFUSED = withShort('The picture was not added: the editor is busy or read-only. Try again.',
  'The picture was not added. Try again.');
const FAILED = 'The picture was not added. Try again.';
/** The host's words can be any length: on a phone they are cut at a word. @param {string} text */
const oneLine = (text) => text.length <= LINE ? text : `${text.slice(0, LINE).replace(/[\s.,:;]+\S*$/, '')}…`;
/** @param {string} name @param {string} why the host's own words */
export const refusedWords = (name, why) => withShort(`“${name}” was not added. ${why}`, oneLine(`Not added: ${why}`));
export const hereWords = (/** @type {string} */ name) => `“${name}” is on the page now.`;
/** For an author who has gone on. What there may be to do about it goes first.
 * @param {string} name @param {Chosen} made */
export function lookWords(name, made) {
  const about = landedWords(made), here = hereWords(name);
  return withShort(`${here} ${about}`.trim(), made.worse || mailHides(made.src ?? '') ? shortOf(about) : here);
}
export const allComing = (/** @type {string[]} */ [name, ...more]) => more.length
  ? withShort(`Getting ${more.length + 1} pictures ready for the page…`, `Getting ${more.length + 1} pictures ready…`)
  : name === undefined ? '' : comingWords(name);
/** The letters one line on a phone has room for. */ const LINE = 44;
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
  let placed = false, told = '', watch = 0;
  const tick = () => new Promise((done) => win.setTimeout(done, ASK));

  /** Stands in the bar until all of them are in, below errors and answers. */
  function tell(words = '') {
    const empty = () => { told = ''; sayIn(note, ''); };
    placed ||= putSaid(editor, [note], 'stands', { fits: true, empty });
    const some = coming.length > 0, text = words || allComing(coming.map(({ name }) => name));
    note.toggleAttribute(COMING, some);
    win[some ? 'addEventListener' : 'removeEventListener']('beforeunload', leaving);
    if (!some) win.clearInterval(watch);
    watch = some ? watch || win.setInterval(stopLost, ASK) : 0;
    // The place may write fewer words than these, so what it was told is kept here.
    if (told !== text) sayIn(note, told = text, { short: shortOf(text) });
  }

  const has = (/** @type {string} */ id) => Boolean(editor.section?.blocks.some((block) => block.id === id));
  /** Reading goes on for as long as it is the same page: a block that is gone may come back with Undo.
   * @param {typeof coming[number]} job */
  const wanted = ({ from }) => page.mark() === from;
  function stopLost() { for (const job of coming) if (!wanted(job)) job.stop.abort(); }
  /** The block it lands after: the last one of a layout, whose parts stay together. @param {string} after */
  function endOf(after) {
    const blocks = editor.section?.blocks ?? [], at = blocks.findIndex(({ id }) => id === after);
    return at < 0 ? after : templateGroupAt(blocks, at).at(-1) ?? after;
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

  /** Takes the step, and looks at the page once the editor is done with it: a host may answer late, or never, and
   * then the picture is still on its way. @param {string} id @param {() => boolean} take @param {string} name
   * @returns {Promise<string | null>} '' when the block is there, why it isn't, or null for not now */
  async function taken(id, take, name) {
    const from = page.mark();
    /** @type {{ code?: string, message?: string } | undefined} */ let no;
    // While the editor waits for the answer, an error is about something else. The first one after that is the answer.
    const hear = (/** @type {any} */ { detail }) => { if (!editor.busy) no ??= detail; };
    editor.addEventListener('bp-agility:error', hear);
    try {
      if (!take() && (!no || no.code === 'readonly')) return null;
      while (editor.busy && !no && !has(id) && page.mark() === from) await tick();
    } finally {
      editor.removeEventListener('bp-agility:error', hear);
    }
    if (page.mark() !== from) return 'replaced';
    return has(id) ? '' : no?.message ? refusedWords(name, no.message) : FAILED;
  }

  /** Puts it in once it is its turn, the editor takes steps and no text is open.
   * @param {typeof coming[number]} job @param {Chosen} made
   * @returns {Promise<{ id: string } | string>} the new block, or why there is none */
  async function put(job, { src = '' }) {
    const { after, from } = job;
    for (let waited = 0; ;) {
      const writing = page.writing();
      if (page.mark() !== from) return 'replaced';
      if (!has(after)) return 'gone';
      const turn = forEnd(endOf(after))[0] === job, { busy } = editor;
      tell(writing ? READY : '');
      if (turn && !writing && !busy && !page.locked()) {
        const { id, label, ops, page: whole } = plan(after, src);
        if (tooLarge(whole)) return PAGE_FULL;
        const why = await taken(id, () => editor.apply(ops, label), job.name);
        if (why !== null) return why || { id };
      }
      if (waited >= REFUSAL_WAIT) return REFUSED;
      if (turn && !writing && !busy && !page.replacing()) waited += ASK;
      await tick();
    }
  }

  /** @param {typeof coming[number]} job @param {File} file @returns {Promise<{ id: string, made: Chosen } | string>} */
  async function bring(job, file) {
    const fits = (/** @type {string} */ src) => !wanted(job) || !has(job.after)
      || !tooLarge(plan(job.after, src).page);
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
    const words = stayed ? about : lookWords(name, done.made);
    if (words) say(words);
  };
}
