import { embeddedImageWords } from '../model/embedded-image.js';
import { safePageUrl } from '../model/page-url.js';
import { createChromeButton } from './button.js';
import { LOAD_ERROR, readImageFile } from './image-file.js';
import { bindingNote, setReadOnly } from './inspector-field.js';

const EMBEDDED_NOTE = 'Saved inside the page. Choose another image, or use a web address instead.';
const embeddedNote = (source) => safePageUrl(source, true) ? EMBEDDED_NOTE
  : "This image saved in the page can't be shown. Choose another image, or paste a web address.";
const REFUSED = 'The image was not added: the editor is busy or read-only. Try again.';

/** @typedef {import('./block-inspector.js').Patch} Patch */
/** @typedef {{ onPatch: (patch: Patch, explicit: boolean) => unknown, imageIssue?: (patch: Patch) => string,
 *   id: () => string | undefined }} ImagePlace */

/**
 * Choose image… reads a file from the author's computer into the page as one patch-block, its own undo step, then
 * hands focus to Alt text with its words selected, so typing replaces a description of the old image. What goes
 * wrong (not an image, too large, an address that does not load) shows under the field until the source changes or
 * the author types a new address.
 * @param {Document} doc
 * @param {{ field: HTMLElement, input: HTMLInputElement | HTMLTextAreaElement, note: HTMLElement,
 *   error: HTMLElement | null, hint: string, bound: boolean, source: string, baseline: string }} draft
 * @param {() => void} refresh @param {() => boolean} locked @param {Set<Element>} composing @param {ImagePlace} place
 */
export function createInspectorImage(doc, draft, refresh, locked, composing, place) {
  let words = '', replacing = false, checked = '';
  const win = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const group = /** @type {HTMLElement} */ (draft.field.parentElement);
  const file = /** @type {HTMLInputElement} */ (group.querySelector('input[type="file"]'));
  const alt = /** @type {HTMLInputElement} */ (group.querySelector('[name="alt"]'));
  const problem = doc.createElement('ui-field-error');
  problem.dataset.slot = 'field-error';
  problem.setAttribute('role', 'alert');
  problem.hidden = true;
  (draft.error ?? draft.note).after(problem);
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
  draft.input.addEventListener('input', () => say(''));
  file.addEventListener('change', async () => {
    const [chosen] = file.files ?? [], at = place.id();
    if (!chosen || locked()) return;
    // Until it is in the page it isn't saved, and leaving would lose it (../element/open-words.js).
    group.setAttribute('data-agility-unsaved', 'true');
    const { src, issue } = await readImageFile(win, chosen).finally(() =>
      group.removeAttribute('data-agility-unsaved'));
    if (place.id() !== at) return; // another block was selected while the file was read
    /** @type {Patch} */ const patch = { op: 'patch-block', id: String(at), set: { src } };
    const refused = issue || place.imageIssue?.(patch) || (place.onPatch(patch, false) === false ? REFUSED : '');
    say(refused);
    if (refused) return;
    alt.focus();
    alt.select(); // the words described the old image: typing replaces them
  });

  /** @param {string} text */
  function say(text) {
    if (problem.textContent !== text) problem.textContent = text;
    problem.hidden = !text;
  }

  /** A web address that does not load says so; one saved in the page was checked as it was chosen. */
  function check(/** @type {string} */ source) {
    checked = source;
    say('');
    const url = /^data:/i.test(source) ? '' : safePageUrl(source, true);
    if (!url) return;
    const probe = new win.Image();
    probe.addEventListener('error', () => checked === source && say(LOAD_ERROR));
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
      return { value: replacing ? '' : words || undefined, hint: words ? embeddedNote(source) : draft.hint };
    },
  };
}
