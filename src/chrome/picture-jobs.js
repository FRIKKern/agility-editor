// A chosen file on its way into the page. Reading it, making it smaller and waiting for its turn all take time, and
// the author goes on working. So nothing decided before a wait is trusted after it: at the moment the picture is put
// on the page, in one go with no wait between, this asks again whether it is still the last thing chosen for its block,
// whether the page, the block and its old picture are still there, whether the author is in the middle of a text, and
// whether the page still has room.
import { cleanWords } from '../model/block-words.js';
import { MAIL_HIDES, mailHides, PAGE_FULL, PAGE_TIGHT, readImageFile, sizeWords } from './image-file.js';
import { picturePage, replacedWords } from './picture-page.js';

/** @typedef {import('./block-inspector.js').Patch} Patch */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ alt: boolean, caption: boolean, page: unknown, stop: AbortController }} Job which words the
 * author has written since the file was chosen, the page it was chosen for, and what gives it up */

export const REFUSED = 'The image was not added: the editor is busy or read-only. Try again.';
export const CHANGED = 'The image was not added: the picture here changed while it was made ready. Choose it again.';
export const STOPPED = 'The chosen image was not added, since you began to write an address.';
export const TOO_SLOW = 'The image was not added: it took too long to open. Try again, or choose another file.';
export const FAILED = 'The image was not added: something went wrong on the way. Choose it again.';
export const SAME = 'This picture is already here.';
export const READY = 'The image is ready. It goes in when you have finished the text you are writing.';
/** How often a finished picture asks whether it can go in, in ms. It waits while the page is replaced or the author
 * writes, for as long as that takes; an editor that refuses it for another reason gets this long. */
const ASK = 200, REFUSAL_WAIT = 5000;
/** The longest one file may take to be read and made smaller, in ms. A large photo takes a few seconds. A browser that
 * never answers must not leave the author waiting, or asked about unsaved work, for ever. */
const MOST_TIME = 60000;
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
  /** The last file chosen for each block. @type {Map<string, Job>} */ const jobs = new Map();
  /** Blocks whose picture an address stopped, and the source they had. */ const stopped = new Map();
  /** The file behind each block's picture, to know it when it is chosen again. */
  const marks = /** @type {Map<string, { src: string, mark?: string }>} */ (new Map());
  const group = alt.closest('[data-block-type]');
  const caption = /** @type {HTMLInputElement | null} */ (group?.querySelector('[name="caption"]') ?? null);
  const page = picturePage(alt.ownerDocument, /** @type {Element} */ (group?.parentElement));
  let mark = page.mark();
  /** The photos before the next one: a large one takes hundreds of MB to open, so they are opened one at a time. */
  let line = /** @type {Promise<unknown>} */ (Promise.resolve());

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

  /** Runs `land`, which fills the panel's fields anew, and gives the author what they were typing in back as it was: a
   * space at its end and the caret too. @param {() => unknown} land */
  function whileTyping(land) {
    const field = [alt, caption].find((one) => one && one === one.ownerDocument?.activeElement);
    if (!field || field.readOnly) return land();
    const { value, selectionStart, selectionEnd } = field, done = land();
    if (field.value !== value && field.value === cleanWords(value)) {
      field.value = value;
      field.setSelectionRange(selectionStart, selectionEnd);
    }
    return done;
  }

  /** Puts the picture on the page once the editor takes steps and no text is open.
   * @param {Block} start the block as the file was chosen @param {Job} job
   * @param {import('./image-file.js').Chosen} made
   * @param {() => Block | null | undefined} find
   * @returns {Promise<'in' | 'stopped' | 'replaced' | 'gone' | 'full' | string>} what became of it, or what is wrong */
  async function put(start, job, { src, width, height }, find) {
    for (let waited = 0; ;) {
      const now = find(), writing = page.writing() || composing.size > 0;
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
        if (whileTyping(() => place.onPatch(patch, false)) !== false) return 'in';
      }
      if (waited >= REFUSAL_WAIT || (!writing && place.block()?.id === start.id && locked())) return REFUSED;
      if (!writing && !page.replacing()) waited += ASK;
      await new Promise((done) => win.setTimeout(done, ASK));
    }
  }

  /** Waits for its turn, unless it is no longer wanted by then. One given up lets the next one in at once.
   * @param {File} chosen @param {(src: string) => boolean} fits @param {Job} job @param {() => boolean} wanted
   * @returns {Promise<import('./image-file.js').Chosen>} */
  function ready(chosen, fits, job, wanted) {
    const mine = line.then(() => wanted() ? read(chosen, fits, job.stop.signal) : {});
    line = mine.then(() => {}, () => {}); // not the photo itself, which would be kept until the next one
    return mine;
  }

  /** Reads the file and makes it smaller, or says that it took too long. @param {File} chosen
   * @param {(src: string) => boolean} fits @param {AbortSignal} given
   * @returns {Promise<import('./image-file.js').Chosen>} */
  async function read(chosen, fits, given) {
    let timer = 0;
    const over = new Promise((done) => { given.addEventListener('abort', () => done({}), { once: true }); });
    const late = new Promise((done) => { timer = win.setTimeout(() => done({ issue: TOO_SLOW }), MOST_TIME); });
    try {
      return await Promise.race([readImageFile(win, chosen, fits, given), late, over]);
    } finally {
      win.clearTimeout(timer);
    }
  }

  /** Every chosen file gets an answer, whatever goes wrong. @param {File} chosen @param {Block} start */
  async function add(chosen, start) {
    const job = { alt: false, caption: false, page: page.mark(), stop: new win.AbortController() };
    set(start.id, job);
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
    tell(id, '', `Getting “${chosen.name}” ready for the page…`);
    let made = await ready(chosen, fits, job, wanted), became = '', same = false;
    for (let tries = 1; ; tries++) {
      const src = made.src ?? '', now = find();
      same = Boolean(src) && (src === start.src || (known?.src === start.src && known?.mark === made.mark));
      if (jobs.get(id) !== job) return;
      if (page.mark() !== job.page) became = 'replaced';
      else if (!now) became = 'gone';
      else if (made.issue || now.src !== start.src) became = made.issue || CHANGED;
      else became = same ? 'in' : await put(start, job, made, find);
      if (became !== 'full' || tries === TRIES) break;
      made = await ready(chosen, fits, job, wanted); // another edit took the room: make it fit what is left
    }
    if (jobs.get(id) !== job) return; // another file, or an address, took its place and says so itself
    set(id);
    // After whatever the reset or the load itself has to say.
    if (became === 'replaced') return void win.setTimeout(() => page.say(replacedWords(chosen.name)));
    if (became !== 'in') return tell(id, became === 'gone' ? '' : became === 'full' ? PAGE_FULL : became);
    const { src = '', mark, from = 0, to = 0, worse } = made;
    if (!same) marks.set(id, { src, mark });
    const smaller = to && to < from
      ? `Added to the page as a smaller copy: ${sizeWords(from)} is now ${sizeWords(to)}.` : '';
    tell(id, '', [same ? SAME : smaller, worse && !same ? PAGE_TIGHT : '', mailHides(src) ? MAIL_HIDES : '']
      .filter(Boolean).join(' '));
    if (!same) landed(id);
  }

  return {
    add,
    has: (/** @type {string} */ id) => jobs.has(id),
    /** Whether the page is another one than when this was last asked. What was known of its pictures goes with it. */
    replaced() {
      if (page.mark() === mark) return false;
      mark = page.mark();
      stopped.clear();
      marks.clear();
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
