// A chosen file on its way into the page. Reading it, making it smaller and waiting for a save all take time, and the
// author goes on working. So nothing decided before a wait is trusted after it: at the moment the picture is put on the
// page, in one go with no wait between, this asks again whether it is still the last thing chosen for its block,
// whether the block and its old picture are still there, and whether the page still has room.
import { MAIL_HIDES, mailHides, PAGE_FULL, PAGE_TIGHT, readImageFile, sizeWords } from './image-file.js';

/** @typedef {import('./block-inspector.js').Patch} Patch */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ alt: boolean, caption: boolean }} Job which words the author has written since the file was chosen */

export const REFUSED = 'The image was not added: the editor is busy or read-only. Try again.';
export const CHANGED = 'The image was not added: the picture here changed while it was made ready. Choose it again.';
export const STOPPED = 'The chosen image was not added, since you began to write an address.';
export const SAME = 'This picture is already here.';
/** How long a finished picture waits for a save, in ms, and how often it asks. */
const SAVE_WAIT = 30000, SAVE_ASK = 200;
/** How often a picture is made ready again when the page has filled up meanwhile. */
const TRIES = 3;

const filled = (/** @type {unknown} */ value) => typeof value === 'string' && value.trim() !== '';

/**
 * @param {Window & typeof globalThis} win @param {import('./picture-words.js').PicturePlace} place
 * @param {HTMLInputElement} alt the Alt text field
 * @param {{ tell: (id: string | undefined, issue?: string, news?: string) => void, locked: () => boolean,
 *   landed: (id: string) => void }} panel
 */
export function createPictureJobs(win, place, alt, { tell, locked, landed }) {
  /** The last file chosen for each block. @type {Map<string, Job>} */ const jobs = new Map();
  /** Blocks whose picture an address stopped, and the source they had. */ const stopped = new Map();
  /** The file behind each block's picture, to know it when it is chosen again. */
  const marks = /** @type {Map<string, { src: string, mark?: string }>} */ (new Map());
  const doc = win.document, group = alt.closest('[data-block-type]');

  group?.addEventListener('input', ({ target }) => {
    const job = jobs.get(place.block()?.id ?? ''), name = /** @type {Element} */ (target).getAttribute('name');
    if (job && (name === 'alt' || name === 'caption')) job[name] = true;
  });

  /** Leaving asks first, as it does for a page that is not saved. @param {Event} event */
  const leaving = (event) => event.preventDefault();
  /** @param {string} id @param {Job} [job] a new one, or none to end it */
  function set(id, job) {
    if (job) jobs.set(id, job);
    else jobs.delete(id);
    win[jobs.size ? 'addEventListener' : 'removeEventListener']('beforeunload', leaving);
  }

  /** While a save runs the editor is read-only. An edit tried then would also apply the panel's own fields later. */
  const saving = () => {
    const editor = /** @type {{ readOnly?: boolean } | null} */ (doc.querySelector('bp-agility'));
    return editor?.readOnly === true;
  };

  /** The words the author has written for this picture since choosing it: the ones in the field, or already applied.
   * @param {Job} job @param {Block} start @param {Block} now @returns {Record<string, unknown>} */
  function written(job, start, now) {
    /** @type {Record<string, unknown>} */ const words = {};
    const stored = typeof now.alt === 'string' ? now.alt : '';
    const typed = place.block()?.id === now.id && !alt.readOnly && filled(alt.value)
      && alt.value !== stored.replace(/[\r\n]+/g, ' ');
    if (typed) words.alt = alt.value;
    else if (job.alt && now.alt !== start.alt && filled(now.alt)) words.alt = now.alt;
    if (job.caption && now.caption !== start.caption && filled(now.caption)) words.caption = now.caption;
    return words;
  }

  /** Puts the picture on the page once no save is running.
   * @param {Block} start the block as the file was chosen @param {Job} job @param {string} src
   * @param {() => Block | null | undefined} find
   * @returns {Promise<'in' | 'stopped' | 'gone' | 'full' | string>} what became of it, or what went wrong */
  async function put(start, job, src, find) {
    for (let waited = 0; ; waited += SAVE_ASK) {
      const now = find();
      if (jobs.get(start.id) !== job) return 'stopped';
      if (!now) return 'gone';
      if (now.src !== start.src) return CHANGED;
      if (!saving()) {
        const set = { src, ...written(job, start, now) };
        /** @type {Patch} */ const patch = { op: 'patch-block', id: start.id, set };
        if (place.imageIssue?.(patch)) return 'full';
        if (place.onPatch(patch, false) !== false) return 'in';
      }
      if (waited >= SAVE_WAIT || (place.block()?.id === start.id && locked())) return REFUSED;
      await new Promise((done) => win.setTimeout(done, SAVE_ASK));
    }
  }

  /** @param {File} chosen @param {Block} start */
  async function add(chosen, start) {
    const { id } = start, page = place.page(), job = { alt: false, caption: false };
    const find = () => place.page() === page ? place.find(id) : null;
    const fits = (/** @type {string} */ src) => !place.imageIssue?.({ op: 'patch-block', id, set: { src } });
    const known = marks.get(id);
    set(id, job);
    stopped.delete(id);
    tell(id, '', `Getting “${chosen.name}” ready for the page…`);
    let made = await readImageFile(win, chosen, fits), became = '', same = false;
    for (let tries = 1; ; tries++) {
      const src = made.src ?? '', now = find();
      same = Boolean(src) && (src === start.src || (known?.src === start.src && known?.mark === made.mark));
      if (jobs.get(id) !== job) return;
      became = !now ? 'gone' : made.issue || (now.src !== start.src ? CHANGED : same ? 'in'
        : await put(start, job, src, find));
      if (became !== 'full' || tries === TRIES) break;
      made = await readImageFile(win, chosen, fits); // another edit took the room: make it fit what is left
    }
    if (jobs.get(id) !== job) return; // another file, or an address, took its place and says so itself
    set(id);
    if (became !== 'in') return tell(id, became === 'gone' ? '' : became === 'full' ? PAGE_FULL : became);
    const { src = '', mark, from = 0, to = 0, worse } = made;
    if (!same) marks.set(id, { src, mark });
    const smaller = to && to < from
      ? `Saved inside the page as a smaller copy: ${sizeWords(from)} is now ${sizeWords(to)}.` : '';
    tell(id, '', [same ? SAME : smaller, worse && !same ? PAGE_TIGHT : '', mailHides(src) ? MAIL_HIDES : '']
      .filter(Boolean).join(' '));
    if (!same) landed(id);
  }

  return {
    add,
    has: (/** @type {string} */ id) => jobs.has(id),
    /** The author began something else for this block. @param {string | undefined} id */
    stop(id) {
      const now = id === undefined ? null : place.find(id);
      if (id !== undefined && now && jobs.has(id)) {
        set(id);
        stopped.set(id, now.src);
      }
      tell(id, '', now && stopped.has(id) && stopped.get(id) === now.src ? STOPPED : '');
    },
  };
}
