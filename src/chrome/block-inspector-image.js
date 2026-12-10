import { embeddedImageWords } from '../model/embedded-image.js';
import { safePageUrl } from '../model/page-url.js';
import { createChromeButton } from './button.js';
import { bindingNote, setReadOnly } from './inspector-field.js';

const EMBEDDED_NOTE = 'Saved inside the page. Replace it with a URL or an image data URL.';
const embeddedNote = (source) => safePageUrl(source, true) ? EMBEDDED_NOTE
  : "This embedded image can't be shown. Replace it with a URL or a supported image data URL.";

/**
 * @param {Document} doc
 * @param {{ field: HTMLElement, input: HTMLInputElement | HTMLTextAreaElement, note: HTMLElement,
 *   hint: string, bound: boolean, source: string, baseline: string }} draft
 * @param {() => void} refresh @param {() => boolean} locked @param {Set<Element>} composing
 */
export function createInspectorImage(doc, draft, refresh, locked, composing) {
  let words = '', replacing = false;
  const replace = createChromeButton(doc, 'Replace image', () => edit(true));
  const cancel = createChromeButton(doc, 'Cancel', () => edit(false));
  cancel.host.dataset.inspectorCancel = '';
  const row = doc.createElement('div');
  for (const button of [replace, cancel]) {
    button.slot.dataset.size = 'sm';
    button.host.hidden = true;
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

  function buttons() {
    replace.host.hidden = !words;
    replace.setDisabled(locked() || !words);
    cancel.host.hidden = !replacing;
    cancel.setDisabled(!replacing);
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
      words = replacing ? '' : stored;
      buttons();
      return { value: replacing ? '' : words || undefined, hint: words ? embeddedNote(source) : draft.hint };
    },
  };
}
