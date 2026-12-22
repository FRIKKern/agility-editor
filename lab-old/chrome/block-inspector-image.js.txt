import { embeddedImageWords } from '../model/embedded-image.js';
import { safePageUrl } from '../model/page-url.js';
import { createChromeButton } from './button.js';
import { LOAD_ERROR, MAIL_HIDES, mailHides, PAGE_TIGHT, readImageFile, sizeWords } from './image-file.js';
import { bindingNote, setReadOnly } from './inspector-field.js';
import { createPictureNotes } from './picture-words.js';

export { picturePlace } from './picture-words.js';

const EMBEDDED_NOTE = 'Saved inside the page. Choose another image, or use a web address instead.';
const embeddedNote = (source) => safePageUrl(source, true) ? EMBEDDED_NOTE
  : "This image saved in the page can't be shown. Choose another image, or paste a web address.";
const REFUSED = 'The image was not added: the editor is busy or read-only. Try again.';
const CHANGED = 'The image was not added: the picture here changed while it was made ready. Choose it again.';
const SAME = 'This picture is already here.';
/** How long a picture that is ready waits for a save that is running, in ms, and how often it asks. */
const SAVE_WAIT = 5000, SAVE_ASK = 200;

/** @typedef {import('./block-inspector.js').Patch} Patch */
/** @typedef {import('./picture-words.js').PicturePlace} ImagePlace */

/**
 * Choose image… reads a file from the author's computer into the page as one patch-block, its own undo step, then
 * hands focus to Alt text, unless the author has gone on to something else. It says what it is doing while a large
 * one is made smaller, and how small it became. What goes wrong (not an image, no room, an address that does not
 * load) shows under the field until the source changes or the author types a new address. The author may select
 * another block meanwhile: the picture still goes where it was chosen, and its words wait there.
 * @param {Document} doc
 * @param {{ field: HTMLElement, input: HTMLInputElement | HTMLTextAreaElement, note: HTMLElement,
 *   error: HTMLElement | null, hint: string, bound: boolean, source: string, baseline: string }} draft
 * @param {() => void} refresh @param {() => boolean} locked @param {Set<Element>} composing @param {ImagePlace} place
 */
export function createInspectorImage(doc, draft, refresh, locked, composing, place) {
  let words = '', replacing = false, checked = '';
  /** What is being made ready, and what was last said, each by its block's id. */
  const jobs = new Map(), told = new Map();
  /** @type {{ src: string, mark?: string } | undefined} */ let last;
  const win = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const group = /** @type {HTMLElement} */ (draft.field.parentElement);
  const file = /** @type {HTMLInputElement} */ (group.querySelector('input[type="file"]'));
  const alt = /** @type {HTMLInputElement} */ (group.querySelector('[name="alt"]'));
  const problem = doc.createElement('ui-field-error');
  problem.dataset.slot = 'field-error';
  problem.setAttribute('role', 'alert');
  problem.hidden = true;
  const status = doc.createElement('ui-field-description');
  status.dataset.slot = 'field-description';
  status.setAttribute('role', 'status');
  status.style.color = 'var(--ui-foreground)';
  status.hidden = true;
  (draft.error ?? draft.note).after(problem, status);
  const notes = createPictureNotes(doc, group, place, locked);
  const replace = createChromeButton(doc, 'Use a web address', () => edit(true));
  const cancel = createChromeButton(doc, 'Cancel', () => edit(false));
  const choose = createChromeButton(doc, 'Choose image…', () => {
    file.value = '';
    file.click();
  });
  cancel.host.dataset.inspectorCancel = '';
  const row = doc.createElement('div');
  row.style.cssText = 'display:flex;flex-wrap:wrap;gap:var(--agility-gap-s, calc(var(--ui-spacing)*2))';
  for (const button of [replace, cancel, choose]) {
    button.slot.dataset.size = 'sm';
    button.host.hidden = button !== choose;
    row.append(button.host);
  }
  cancel.slot.dataset.variant = 'ghost';
  draft.field.append(row);
  draft.field.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing || composing.size || !replacing) return;
    event.preventDefault();
    event.stopPropagation();
    edit(false);
  });
  draft.input.addEventListener('input', () => tell(place.block()?.id));
  file.addEventListener('change', () => {
    const [chosen] = file.files ?? [], block = place.block();
    if (chosen && block && !locked()) void add(chosen, block);
  });

  /** @param {File} chosen @param {import('../model/types.js').Block} block */
  async function add(chosen, { id, src: before }) {
    const job = {}, page = place.page();
    const patch = (/** @type {string} */ src) => /** @type {Patch} */ ({ op: 'patch-block', id, set: { src } });
    jobs.set(id, job);
    tell(id, '', `Getting “${chosen.name}” ready for the page…`);
    const made = await readImageFile(win, chosen, (src) => !place.imageIssue?.(patch(src)));
    if (jobs.get(id) !== job) return; // another file was chosen for this block meanwhile
    const now = place.page() === page ? place.find(id) : null;
    const src = made.src ?? '', same = src === before
      || (last !== undefined && last.src === before && last.mark === made.mark);
    let issue = made.issue || (now && now.src !== before ? CHANGED : '');
    if (now && !issue && !same) issue = await put(patch(src));
    jobs.delete(id);
    if (!now) return told.delete(id); // the block is gone, and its picture with it
    if (!issue && !same) last = { src, mark: made.mark };
    const smaller = made.from && made.to && made.to < made.from
      ? `Saved inside the page as a smaller copy: ${sizeWords(made.from)} is now ${sizeWords(made.to)}.` : '';
    const news = [same ? SAME : smaller, made.worse && !same ? PAGE_TIGHT : '', mailHides(src) ? MAIL_HIDES : '']
      .filter(Boolean).join(' ');
    tell(id, issue, issue ? '' : news);
    notes();
    if (issue || place.block()?.id !== id) return;
    const at = doc.activeElement;
    if (at && at !== doc.body && !draft.field.contains(at)) return; // the author is busy somewhere else
    alt.focus();
    alt.select();
  }

  /** Puts the picture in, once a save that is running has ended. Words the author wrote for it meanwhile go along.
   * @param {Patch} patch @returns {Promise<string>} what went wrong, or '' */
  async function put(patch) {
    for (let waited = 0; ; waited += SAVE_ASK) {
      const block = place.block(), here = block?.id === patch.id;
      const stored = here && typeof block?.alt === 'string' ? block.alt.replace(/[\r\n]+/g, ' ') : '';
      const typed = here && !alt.readOnly && alt.value.trim() && alt.value !== stored;
      const set = typed ? { ...patch.set, alt: alt.value } : patch.set;
      if (place.onPatch({ ...patch, set }, false) !== false) return '';
      if (waited >= SAVE_WAIT || (here && locked())) return REFUSED;
      await new Promise((done) => win.setTimeout(done, SAVE_ASK));
    }
  }

  /** Keeps what a block's picture has to say, and shows it while that block is the selected one.
   * @param {string | undefined} id */
  function tell(id, issue = '', news = '') {
    if (id !== undefined) told.set(id, { issue, news, src: place.find(id)?.src ?? '' });
    show();
  }

  function show() {
    const { issue = '', news = '' } = told.get(place.block()?.id) ?? {};
    if (problem.textContent !== issue) problem.textContent = issue;
    problem.hidden = !issue;
    if (status.textContent !== news) status.textContent = news;
    status.hidden = !news;
    // In place of the hint, not under it, so the buttons below stay in view.
    draft.note.style.display = news ? 'none' : '';
  }

  /** A web address that does not load says so; one saved in the page was checked as it was chosen. */
  function check(/** @type {string} */ source) {
    checked = source;
    const id = place.block()?.id;
    // A block selected again still says that its picture is on the way, or why it was not added.
    const kept = told.get(id);
    if (!jobs.has(id) && (source !== kept?.src || kept.issue === LOAD_ERROR)) told.delete(id);
    show();
    const url = /^data:/i.test(source) ? '' : safePageUrl(source, true);
    if (!url) return;
    const probe = new win.Image();
    probe.addEventListener('error', () => {
      if (checked !== source || place.block()?.id !== id) return;
      place.broken = source;
      tell(id, LOAD_ERROR);
    });
    probe.src = url;
  }

  function buttons() {
    replace.host.hidden = !words;
    replace.setDisabled(locked() || !words);
    cancel.host.hidden = !replacing;
    cancel.setDisabled(!replacing);
    choose.setDisabled(locked());
  }

  function edit(open) {
    replacing = open;
    words = open ? '' : embeddedImageWords(draft.source);
    draft.baseline = draft.input.value = words;
    setReadOnly(draft.input, locked() || !open, !open);
    bindingNote(draft.note, '', [], open ? draft.hint : embeddedNote(draft.source));
    buttons();
    (open ? draft.input : replace.slot).focus();
    refresh();
  }

  return {
    get embedded() { return Boolean(words); },
    sync(/** @type {string} */ source, /** @type {boolean} */ reset, /** @type {boolean} */ restore) {
      const stored = draft.bound ? '' : embeddedImageWords(source);
      if (reset || draft.bound) replacing = restore && Boolean(stored);
      if (reset) check(draft.bound ? '' : source);
      words = replacing ? '' : stored;
      buttons();
      notes();
      return { value: replacing ? '' : words || undefined, hint: words ? embeddedNote(source) : draft.hint };
    },
  };
}
