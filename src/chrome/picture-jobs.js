// A chosen file on its way into the page. Reading it, making it smaller and waiting for its turn all take time, and
// the author goes on working. So nothing decided before a wait is trusted after it: at the moment the picture is put
// on the page, in one go with no wait between, this asks again whether it is still the last thing chosen for its block,
// whether the page, the block and its old picture are still there, whether the author is in the middle of a text, and
// whether the page still has room.
import { cleanWords } from '../model/block-words.js';
import { MAIL_HIDES, mailHides, PAGE_FULL } from './image-file.js';
import { picturePage, replacedWords } from './picture-page.js';
import { readInTurn } from './picture-read.js';
import {
  CHANGED, comingWords, FAILED, landedWords, NEVER, READY, REFUSED, SAID_NO, SAME, STOPPED, undoneWords,
} from './picture-said.js';
import { withShort } from './said-fit.js';

/** @typedef {import('./block-inspector.js').Patch} Patch */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ alt: boolean, caption: boolean, page: unknown, stop: AbortController,
 *   late?: Promise<boolean | undefined> }} Job
 * which words the author has written since the file was chosen, the page it was chosen for, what gives it up, and the
 * answer of an app that takes its time (picture-page.js, `sends`) */

export { CHANGED, FAILED, READY, REFUSED, SAME, STOPPED, TOO_SLOW } from './picture-said.js';
/** How often a finished picture asks whether it can go in, in ms. It waits while the page is replaced or the author
 * writes, for as long as that takes; an editor that refuses it for another reason gets this long. */
const ASK = 200, REFUSAL_WAIT = 5000;
/** How often a picture is made ready again when the page has filled up meanwhile. */
const TRIES = 3;

const filled = (/** @type {unknown} */ value) => typeof value === 'string' && value.trim() !== '';

/**
 * @param {Window & typeof globalThis} win @param {import('./picture-words.js').PicturePlace} place
 * @param {HTMLInputElement} alt the Alt text field
 * @param {{ tell: (id: string | undefined, issue?: string, news?: string) => void, locked: () => boolean,
 *   landed: (id: string) => void, composing: Set<Element> }} panel
 */
export function createPictureJobs(win, place, alt, { tell, locked, landed, composing }) {
  /** The file on its way into each block. @type {Map<string, Job>} */ const jobs = new Map();
  /** The last file chosen for each block, also when that is over. @type {Map<string, Job>} */ const last = new Map();
  /** Blocks whose picture an address stopped, and the source they had. */ const stopped = new Map();
  /** The file behind each block's picture, to know it when it is chosen again. */
  const marks = /** @type {Map<string, { src: string, mark?: string }>} */ (new Map());
  const group = alt.closest('[data-block-type]');
  const caption = /** @type {HTMLInputElement | null} */ (group?.querySelector('[name="caption"]') ?? null);
  const page = picturePage(alt.ownerDocument, /** @type {Element} */ (group?.parentElement));
  let mark = page.mark();

  group?.addEventListener('input', ({ target }) => {
    const job = jobs.get(place.block()?.id ?? ''), name = /** @type {Element} */ (target).getAttribute('name');
    if (job && (name === 'alt' || name === 'caption')) job[name] = true;
  });

  /** Leaving asks first, as it does for a page that is not saved. @param {Event} event */
  const leaving = (event) => event.preventDefault();
  /** @param {string} id @param {Job} [job] a new one, or none to end it */
  function set(id, job) {
    jobs.get(id)?.stop.abort();
    if (job) jobs.set(id, job);
    else jobs.delete(id);
    win[jobs.size ? 'addEventListener' : 'removeEventListener']('beforeunload', leaving);
    // Until it is in the page it isn't saved (../element/standalone-leave.js).
    if (jobs.size) group?.setAttribute('data-agility-unsaved', 'true');
    else group?.removeAttribute('data-agility-unsaved');
  }

  /** A later Image can have the same id. @param {string} id */
  function gone(id) {
    const job = jobs.get(id);
    if (!job || job.page !== page.mark()) return;
    set(id);
    last.delete(id);
    tell(id);
  }

  // A single step can remove the block and put another with its id in its place.
  alt.ownerDocument?.querySelector?.('bp-agility')?.addEventListener('bp-agility:ops', (event) => {
    if (!jobs.size) return;
    const ops = /** @type {CustomEvent} */ (event).detail?.ops ?? [];
    for (const op of ops) if (op.op === 'remove-block') gone(op.id);
  });

  /** The words the author has written for this picture since choosing it: the ones in the field, or already applied.
   * @param {Job} job @param {Block} start @param {Block} now @returns {Record<string, unknown>} */
  function written(job, start, now) {
    /** @type {Record<string, unknown>} */ const words = {};
    const chosen = place.block()?.id === now.id;
    for (const [name, field] of /** @type {const} */ ([['alt', alt], ['caption', caption]])) {
      const typed = chosen && field && !field.readOnly ? cleanWords(field.value) : '';
      if (filled(typed) && typed !== cleanWords(String(now[name] ?? ''))) words[name] = typed;
      else if (job[name] && now[name] !== start[name] && filled(now[name])) words[name] = now[name];
    }
    return words;
  }

  /** Called before the panel's fields are filled anew. The answer, called after it, gives the author what they were
   * typing in back as it was: a space at its end and the caret too. @returns {() => void} */
  function typing() {
    const field = [alt, caption].find((one) => one && one === one.ownerDocument?.activeElement);
    if (!field || field.readOnly) return () => {};
    const { value, selectionStart, selectionEnd } = field;
    return () => {
      if (field.value === value || field.value !== cleanWords(value)) return;
      field.value = value;
      field.setSelectionRange(selectionStart, selectionEnd);
    };
  }

  /** Puts the picture on the page once the editor takes steps and no text is open.
   * @param {Block} start the block as the file was chosen @param {Job} job
   * @param {import('./image-file.js').Chosen} made
   * @param {() => Block | null | undefined} find
   * @returns {Promise<'in' | 'stopped' | 'replaced' | 'gone' | 'full' | string>} what became of it, or what is wrong */
  async function put(start, job, { src, width, height }, find) {
    const wait = () => new Promise((done) => win.setTimeout(done, ASK));
    for (let waited = 0; ;) {
      const now = find(), writing = page.writing() || composing.size > 0;
      let why = REFUSED;
      if (jobs.get(start.id) !== job) return 'stopped';
      if (page.mark() !== job.page) return 'replaced';
      if (!now) return 'gone';
      if (now.src !== start.src) return CHANGED;
      if (writing) tell(start.id, '', READY);
      else if (!page.locked()) {
        // The old picture's stored size would give the new one the wrong room.
        const size = width && height && now.width !== undefined && now.height !== undefined ? { width, height } : {};
        const set = { src, ...size, ...written(job, start, now) };
        /** @type {Patch} */ const patch = { op: 'patch-block', id: start.id, set };
        if (place.imageIssue?.(patch)) return 'full';
        const back = typing();
        const { taken, no, late } = page.sends(() => place.onPatch(patch, false, true), wait, (ops) => {
          const mine = ops.some((op) => op.id === start.id && (op.patch ?? op.set)?.src === src);
          if (mine) queueMicrotask(typing());
          return mine;
        });
        back();
        job.late = late;
        if (taken) return 'in';
        if (no?.technical) return NEVER;
        if (no) why = SAID_NO;
      }
      if (waited >= REFUSAL_WAIT || (!writing && place.block()?.id === start.id && locked())) return why;
      if (!writing && !page.replacing()) waited += ASK;
      await wait();
    }
  }

  /** Every chosen file gets an answer, whatever goes wrong. @param {File} chosen @param {Block} start */
  async function add(chosen, start) {
    const job = { alt: false, caption: false, page: page.mark(), stop: new win.AbortController() };
    set(start.id, job);
    last.set(start.id, job);
    page.undoes(job.stop.signal, () => {
      set(start.id);
      tell(start.id);
      page.say(undoneWords(chosen.name));
    });
    try {
      await bring(chosen, start, job);
    } catch {
      if (jobs.get(start.id) !== job) return;
      set(start.id);
      tell(start.id, FAILED);
    }
  }

  /** @param {File} chosen @param {Block} start @param {Job} job */
  async function bring(chosen, start, job) {
    const { id } = start, section = place.page();
    const find = () => place.page() === section ? place.find(id) : null;
    const fits = (/** @type {string} */ src) => !place.imageIssue?.({ op: 'patch-block', id, set: { src } });
    const wanted = () => jobs.get(id) === job && page.mark() === job.page && Boolean(find());
    const known = marks.get(id);
    stopped.delete(id);
    page.clear();
    tell(id, '', comingWords(chosen.name));
    const ready = () => readInTurn(win, chosen, fits, wanted, job.stop.signal);
    let made = await ready(), became = '', same = false;
    for (let tries = 1; ; tries++) {
      const src = made.src ?? '', now = find();
      same = Boolean(src) && (src === start.src || (known?.src === start.src && known?.mark === made.mark));
      if (jobs.get(id) !== job) return;
      if (page.mark() !== job.page) became = 'replaced';
      else if (!now) became = 'gone';
      else if (made.issue || now.src !== start.src) became = made.issue || CHANGED;
      else became = same ? 'in' : await put(start, job, made, find);
      if (became !== 'full' || tries === TRIES) break;
      made = await ready(); // another edit took the room: make it fit what is left
    }
    if (jobs.get(id) !== job) return; // another file, or an address, took its place and says so itself
    set(id);
    // After whatever the reset or the load itself has to say.
    if (became === 'replaced') return void win.setTimeout(() => page.say(replacedWords(chosen.name)));
    if (became !== 'in') return tell(id, became === 'gone' ? '' : became === 'full' ? PAGE_FULL : became);
    const { src = '', mark } = made;
    if (!same) marks.set(id, { src, mark });
    if (same) return tell(id, '', withShort([SAME, mailHides(src) ? MAIL_HIDES : ''].filter(Boolean).join(' '), SAME));
    // Until an app has answered, the panel goes on saying that the picture is on its way.
    tell(id, '', job.late ? comingWords(chosen.name) : landedWords(made));
    landed(id);
    if (!job.late) return;
    const yes = await job.late, now = find();
    // A file chosen after this one has the say, also when it is over: it may have been told no meanwhile.
    if (last.get(id) !== job || page.mark() !== job.page) return;
    if (!now) tell(id); // deleted, and with nothing left to say of it if Undo brings it back
    else if (now.src === src) tell(id, '', landedWords(made));
    // It isn't there: after a yes the author has taken it back. Without an answer the step was dropped.
    else if ((now.src ?? '') === (start.src ?? '')) tell(id, yes ? '' : yes === false ? SAID_NO : FAILED);
  }

  return {
    add,
    has: (/** @type {string} */ id) => jobs.has(id),
    /** Whether the page is another one than when this was last asked. What was known of its pictures goes with it. */
    replaced() {
      if (page.mark() === mark) {
        // Somebody else's deletion comes through the panel without an ops event.
        for (const id of jobs.keys()) if (!place.find(id) && place.page() !== undefined) gone(id);
        return false;
      }
      mark = page.mark();
      stopped.clear();
      marks.clear();
      last.clear();
      return true;
    },
    /** The author began something else for this block. @param {string | undefined} id */
    stop(id) {
      const now = id === undefined ? null : place.find(id);
      if (id !== undefined && now && jobs.get(id)?.page === page.mark() && jobs.has(id)) {
        set(id);
        stopped.set(id, now.src);
      }
      tell(id, '', now && stopped.has(id) && stopped.get(id) === now.src ? STOPPED : '');
    },
  };
}
