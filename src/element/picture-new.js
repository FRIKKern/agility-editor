// A picture dropped where there is none: it goes in as a block of its own, after the block it was dropped at. Nothing
// is on the page until the file has been read, and then block and picture go in as one step, so one Undo takes both.
// A file that can't be used leaves the page as it was. All of it is said in the bar, as there is no block to say it at.
// The author goes on working meanwhile, so at the moment it goes in this asks again whether the page is the same one,
// whether the block it was dropped at is still there, and whether a text is open. A host may answer late, or say no:
// until it has answered the picture is on its way, and what became of it is said after that.
import { PAGE_FULL } from '../chrome/image-file.js';
import { readInTurn } from '../chrome/picture-line.js';
import { picturePage, replacedWords } from '../chrome/picture-page.js';
import { landedWords } from '../chrome/picture-said.js';
import { putSaid, sayIn } from '../chrome/said-place.js';
import { shortOf } from '../chrome/said-fit.js';
import { templateGroupAt } from '../core/block-templates.js';
import { draftPayload, draftTooLarge } from '../model/draft-size.js';
import { allComing, FAILED, goneWords, lookWords, readyWords, REFUSED, refusedWords } from './picture-new-words.js';
import { pictureStep } from './picture-place.js';

/** @typedef {import('./bp-agility.js').BpAgility} BpAgility */
/** @typedef {import('../chrome/image-file.js').Chosen} Chosen */

/** On the bar's line for as long as a picture isn't in the page (standalone-leave.js). */
export const COMING = 'data-agility-picture';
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
   * @type {{ name: string, after: string, stop: AbortController, from: unknown, ready?: boolean }[]} */
  const coming = [];
  /** Those that went in below a block or a layout, and where they then stood, while more for it are on their way:
   * they lie as they were dropped. @type {Map<string, { id: string, at: string }[]>} */ const below = new Map();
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
    // One for a page that was replaced goes nowhere: what is said of it comes after what the reset says.
    const mine = coming.filter(wanted), some = mine.length > 0;
    const text = words || allComing(mine.map(({ name }) => name));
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
    return pictureStep(/** @type {any} */ (editor.section), editor.frame, lastBelow(endOf(after)) || after, src);
  }
  /** Where a picture stands from the end of the block it was dropped at, in each frame. @param {string} end
   * @param {string} id */
  const from = (end, id) => JSON.stringify(Object.values(editor.section?.layout.frames ?? {}).map(({ places }) => {
    const [a, b] = [places?.[end]?.area, places?.[id]?.area];
    return a && b && [b[0] - a[2], b[1], b[3]];
  }));
  /** The last of those that went in below it and still lie there. One the author has moved is no longer followed.
   * @param {string} end */
  function lastBelow(end) {
    const blocks = editor.section?.blocks ?? [];
    let next = blocks.findIndex(({ id }) => id === end) + 1, last = '';
    for (const { id, at } of below.get(end) ?? []) {
      if (blocks[next]?.id === id && from(end, id) === at) [last, next] = [id, next + 1];
    }
    return last;
  }
  const tooLarge = (/** @type {any} */ section) => draftTooLarge(draftPayload(section, editor.fields, editor.rev,
    undefined, /** @type {any} */ (editor).values));

  /** Takes the step, and looks at the page once the editor is done with it: a host may answer late, or never, and
   * then the picture is still on its way. @param {() => boolean} there
   * @param {() => boolean} take @param {string} name
   * @returns {Promise<string | null>} '' when the block is there, why it isn't, or null for not now */
  async function taken(there, take, name) {
    const from = page.mark();
    /** @type {{ code?: string, message?: string } | undefined} */ let no;
    // While the editor waits for the answer, an error is about something else. The first one after that is the answer.
    const hear = (/** @type {any} */ { detail }) => { if (!editor.busy) no ??= detail; };
    editor.addEventListener('bp-agility:error', hear);
    try {
      if (!take() && (!no || no.code === 'readonly')) return null;
      while (editor.busy && !no && !there() && page.mark() === from) await tick();
    } finally {
      editor.removeEventListener('bp-agility:error', hear);
    }
    // A host may put in the page it has stored, with the picture in it.
    if (there()) return '';
    if (page.mark() !== from) return 'replaced';
    return no?.message ? refusedWords(name, no.message) : FAILED;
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
      job.ready = true;
      tell(!writing || coming.some(({ ready }) => !ready) ? '' : readyWords(coming.length));
      if (turn && !writing && !busy && !page.locked()) {
        const { id, label, ops, page: whole } = plan(after, src);
        if (tooLarge(whole)) return PAGE_FULL;
        const there = () => Boolean(editor.section?.blocks.some((block) => block.id === id && block.src === src));
        const why = await taken(there, () => editor.apply(ops, label), job.name);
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
    say(''); // what was said of the one before
    coming.push(job);
    tell();
    /** @type {Awaited<ReturnType<typeof bring>>} */ let done;
    try { done = await bring(job, file); } catch { done = FAILED; }
    coming.splice(coming.indexOf(job), 1);
    const end = endOf(after), more = forEnd(end).length > 0;
    if (typeof done !== 'string' && more) {
      below.set(end, [...below.get(end) ?? [], { id: done.id, at: from(end, done.id) }]);
    }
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
