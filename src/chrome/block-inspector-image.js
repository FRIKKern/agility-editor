import { completeAddress } from '../core/web-address.js';
import { embeddedImageWords } from '../model/embedded-image.js';
import { safePageUrl } from '../model/page-url.js';
import { createChromeButton } from './button.js';
import { sayCancelled } from './fields-said.js';
import { LOAD_ERROR } from './image-file.js';
import { bindingNote, setReadOnly } from './inspector-field.js';
import { createPictureJobs } from './picture-jobs.js';
import { createPictureNotes } from './picture-words.js';

export { picturePlace } from './picture-words.js';

let problems = 0;
const EMBEDDED_NOTE = 'The picture is inside the page. Choose another image, or use a web address instead.';
const embeddedNote = (source) => safePageUrl(source, true) ? EMBEDDED_NOTE
  : "This image saved in the page can't be shown. Choose another image, or paste a web address.";

/** @typedef {import('./block-inspector.js').Patch} Patch */
/** @typedef {import('./picture-words.js').PicturePlace} ImagePlace */

/**
 * Choose image… puts a file from the author's computer in the page (picture-jobs.js), then hands focus to Alt text,
 * unless the author has gone on to something else. What it is doing, how small the picture became and what goes wrong
 * (not an image, no room, an address that does not load) show under the field until the source changes or the author
 * types a new address. Each block keeps its own words, so they wait there while another one is selected.
 * @param {Document} doc
 * @param {{ field: HTMLElement, input: HTMLInputElement | HTMLTextAreaElement, note: HTMLElement,
 *   error: HTMLElement | null, hint: string, bound: boolean, source: string, baseline: string }} draft
 * @param {() => void} refresh @param {() => boolean} locked @param {Set<Element>} composing @param {ImagePlace} place
 */
export function createInspectorImage(doc, draft, refresh, locked, composing, place) {
  let words = '', replacing = false, checked = '';
  /** What was last said, by the block's id. */ const told = new Map();
  const win = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const group = /** @type {HTMLElement} */ (draft.field.parentElement);
  const file = /** @type {HTMLInputElement} */ (group.querySelector('input[type="file"]'));
  const alt = /** @type {HTMLInputElement} */ (group.querySelector('[name="alt"]'));
  // Not a <ui-field-error>: this field isn't marked, so BarkUI would hide that again when focus moves.
  const problem = doc.createElement('p');
  problem.dataset.slot = 'field-error';
  problem.style.margin = '0';
  problem.id = `agility-picture-problem-${++problems}`;
  // Read with the field while it says something. BarkUI keeps the ids it finds here beside its own.
  draft.input.setAttribute('aria-describedby', problem.id);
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
    button.host.hidden = button !== choose;
    row.append(button.host);
  }
  cancel.slot.dataset.variant = 'ghost';
  draft.field.append(row);
  draft.field.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || composing.size
      || !replacing || draft.input.value.trim()) return;
    event.preventDefault();
    event.stopPropagation();
    edit(false);
  });
  const jobs = createPictureJobs(win, place, alt, {
    tell, locked, composing,
    landed(id) {
      notes();
      const at = doc.activeElement;
      if (place.block()?.id !== id) return;
      if (away || (at && at !== doc.body && !draft.field.contains(at))) return; // the author is busy somewhere else
      alt.focus();
      alt.select();
    },
  });
  /** Whether the author has pressed elsewhere since a file was chosen, also where nothing takes the focus. */
  let away = false;
  doc.addEventListener?.('pointerdown', ({ target }) => {
    if (!draft.field.contains(/** @type {Node} */ (target))) away = true;
  }, true);
  // The last thing the author does wins: an address begun meanwhile stops a picture on its way.
  draft.input.addEventListener('input', () => jobs.stop(place.block()?.id));
  file.addEventListener('change', () => {
    const [chosen] = file.files ?? [], block = place.block();
    if (!chosen || !block || locked()) return;
    away = false;
    void jobs.add(chosen, block);
  });

  /** Keeps what a block's picture has to say, and shows it while that block is the selected one. A block that is gone
   * has nothing to say. @param {string | undefined} id */
  function tell(id, issue = '', news = '') {
    if (id !== undefined && !place.find(id)) told.delete(id);
    else if (id !== undefined) told.set(id, { issue, news, src: place.find(id)?.src ?? '' });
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

  /** Cancel: the bar names the address, until the picture has it. A picture pasted as data is too long to name.
   * @param {string} address */
  function sayDropped(address) {
    const id = place.block()?.id, editor = /** @type {any} */ (address && doc.querySelector('bp-agility'));
    const url = completeAddress('src', address), name = /^data:/i.test(address) ? '' : address;
    // The page itself: the panel hears of a step after the bar does.
    const src = () => editor.section?.blocks.find((/** @type {any} */ block) => block.id === id)?.src?.trim?.();
    if (editor) sayCancelled(editor, () => [address, url].includes(src()) ? null : name, address, id);
  }

  function edit(open) {
    const dropped = open ? '' : draft.input.value.trim();
    if (open) jobs.stop(place.block()?.id);
    replacing = open;
    words = open ? '' : embeddedImageWords(draft.source);
    draft.baseline = draft.input.value = words;
    setReadOnly(draft.input, locked() || !open, !open);
    bindingNote(draft.note, '', [], open ? draft.hint : embeddedNote(draft.source));
    buttons();
    (open ? draft.input : replace.slot).focus();
    refresh();
    sayDropped(dropped);
  }

  return {
    get embedded() { return Boolean(words); },
    sync(/** @type {string} */ source, /** @type {boolean} */ reset, /** @type {boolean} */ restore) {
      if (jobs.replaced()) {
        told.clear();
        place.swaps.clear();
        place.before.clear();
        place.puts.clear();
        place.first?.forget();
        place.broken = '';
        show();
      }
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
