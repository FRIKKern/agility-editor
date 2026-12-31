import { instantiateTemplate, listBlockTemplates } from '../core/block-templates.js';
import { OpRefused } from '../ops/place.js';
import { blockDrawing } from './block-drawings.js';
import { createChromeButton } from './button.js';
import { reveal } from './palette-fit.js';
import { DETAILS, LOOK, make, PLAIN, QUIET } from './palette-row.js';

/** @typedef {Parameters<typeof instantiateTemplate>[1]} TemplateState */
/** @typedef {Parameters<typeof instantiateTemplate>[2]} TemplateOptions */
/** @typedef {ReturnType<typeof instantiateTemplate>} Insertion */
/** @typedef {Partial<Omit<TemplateState, 'section'>> & { section?: TemplateState['section'] | null,
 * frame?: TemplateOptions['frame'], readOnly?: boolean, unavailableReason?: string }} View */
/** @typedef {{ item: HTMLElement, add: ReturnType<typeof createChromeButton>, title: string, searchText: string,
 *   line?: HTMLElement, owner: { node: HTMLElement, heading: HTMLElement, list: HTMLElement } }} Entry */

const FILTER_LABEL = 'Find a block';
// The words stay the same while the author types on, so the status line isn't read out at every key.
export const NO_MATCH = 'No block matches that. Clear the filter to see every block.';
const GROUPS = [['basics', 'Basics'], ['side', 'Side by side'], ['layouts', 'Layouts']];
const SIDE = ['two-columns', 'three-columns'];
let palettes = 0;

/** @param {Document} doc */
function createFilter(doc) {
  const field = doc.createElement('ui-field');
  field.dataset.slot = 'field';
  const host = doc.createElement('ui-input');
  host.setAttribute('aria-label', FILTER_LABEL);
  const input = /** @type {HTMLInputElement} */ (doc.createElementNS('http://www.w3.org/1999/xhtml', 'input'));
  input.dataset.slot = 'input';
  input.type = 'search';
  input.placeholder = FILTER_LABEL;
  input.setAttribute('aria-label', FILTER_LABEL);
  host.append(input);
  field.append(host);
  return { field, input };
}

/**
 * Builds a controlled palette: a filter over rows, each row the button that adds its block. One row is chosen, and
 * Enter adds it: the first the filter leaves, until the arrows or the pointer choose another. The arrows take focus to
 * the row they choose, so a screen reader reads it as it reads any button; a letter typed there goes on in the filter.
 * Commit the insertion plan as one edit, then sync the committed state.
 * @param {Document} doc
 * @param {{ onInsert: (insertion: Insertion) => void, refresh?: () => void }} options `refresh` syncs the palette with
 *   the page as a block is chosen: a save, a photo or someone else's step can have changed it since the last sync
 */
export function createBlockPalette(doc, { onInsert, refresh: read }) {
  const number = ++palettes;
  const panel = make(doc, 'section', LOOK.panel);
  panel.dataset.slot = 'agility-block-palette';
  panel.setAttribute('aria-label', 'Block palette');
  const { field, input } = createFilter(doc);
  const status = make(doc, 'p', LOOK.status);
  status.dataset.slot = 'agility-block-palette-status';
  status.setAttribute('role', 'status');
  // the status sits under the filter and stays there with it, so a refusal is seen without scrolling the list
  const head = make(doc, 'div', LOOK.head);
  head.append(field, status);
  const groups = GROUPS.map(([name, title]) => {
    const node = make(doc, 'div', LOOK.group);
    node.dataset.slot = 'agility-block-palette-group';
    node.dataset.group = name;
    const heading = make(doc, 'h3', LOOK.heading, title), list = make(doc, 'ul', LOOK.list);
    list.dataset.slot = 'agility-block-palette-list';
    // Safari takes the list away with its bullets, and with it the group's name.
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', title);
    node.append(heading, list);
    return { name, title, node, heading, list };
  });
  panel.append(head, ...groups.map(({ node }) => node));

  /** @type {TemplateState | null} */ let target = null;
  /** @type {TemplateOptions['frame']} */ let activeFrame;
  /** @type {Entry | undefined} */ let chosen;
  /** Where the pointer was. @type {string | undefined} */ let at;
  let availabilityMessage = '';

  /** @param {string} id @param {string} title */
  function insert(id, title) {
    read?.();
    if (!target) return;
    let insertion;
    try {
      insertion = instantiateTemplate(id, target, { frame: activeFrame });
    } catch (error) {
      if (!(error instanceof OpRefused)) throw error;
      status.textContent = `Could not add ${title} to this section.`;
      return;
    }
    status.textContent = '';
    onInsert(insertion);
  }

  /** @type {Entry[]} */
  const entries = listBlockTemplates().map(({ id, title, group }) => {
    const { category = '', words = '', also = '' } = Object.hasOwn(DETAILS, id) ? DETAILS[id] : {};
    const item = doc.createElement('li');
    item.dataset.templateId = id;
    const add = createChromeButton(doc, `Add ${title}`, () => insert(id, title)), { slot } = add;
    slot.style.cssText = LOOK.row;
    slot.textContent = '';
    slot.setAttribute('aria-label', `Add ${title}`);
    const text = make(doc, 'span', LOOK.text);
    text.append(make(doc, 'span', LOOK.name, title));
    const line = words ? make(doc, 'span', LOOK.words, words) : undefined;
    if (line) {
      line.id = `agility-block-palette-words-${number}-${id}`;
      slot.setAttribute('aria-describedby', line.id);
      text.append(line);
    }
    // without a drawing its place is left open, so the names stand in one line
    slot.append(blockDrawing(doc, id) ?? make(doc, 'span', LOOK.drawing), text);
    item.append(add.host);
    const owner = groups.find(({ name }) => name === (SIDE.includes(id) ? 'side' : group)) ?? groups[2];
    owner.list.append(item);
    const searchText = `${title} ${category} ${owner.title} ${words} ${also}`.toLowerCase();
    return { item, add, owner, title, searchText, line };
  });
  // as they stand in the menu
  const inOrder = groups.flatMap((group) => entries.filter(({ owner }) => owner === group));
  const ready = () => inOrder.filter(({ item, add }) => !item.hidden && !add.host.hasAttribute('disabled'));

  /** Marks one row as chosen, for the eye and for a screen reader. @param {Entry | undefined} next */
  function choose(next) {
    if (chosen) {
      chosen.add.slot.style.background = 'none';
      if (chosen.line) chosen.line.style.color = QUIET;
      chosen.add.slot.removeAttribute('aria-current');
    }
    chosen = next;
    if (next) {
      next.add.slot.style.background = LOOK.chosen;
      if (next.line) next.line.style.color = PLAIN;
      next.add.slot.setAttribute('aria-current', 'true');
      input.setAttribute('aria-description', `Enter adds ${next.title}.`);
    } else input.removeAttribute('aria-description');
  }

  /** The first the filter leaves, one whose name starts with the filter first: "par" is a Paragraph, though Heading's
   * "part of the page" matches too. */
  function chooseFirst() {
    const typed = input.value.trim().toLowerCase(), all = ready();
    choose(all.find(({ title }) => title.toLowerCase().startsWith(typed)) ?? all[0]);
  }

  /** Scrolls a row into sight. The first of a group brings its heading. @param {Entry} entry */
  function show({ item, owner }) {
    const first = ready().find((each) => each.owner === owner)?.item === item;
    if (panel.parentElement) reveal(panel.parentElement, head, item, first ? owner.heading : undefined);
  }

  /** The menu gets its new height after the filter has left other rows, so the row is shown once more then. */
  let filtered = false;
  function fitted() {
    if (filtered && chosen) show(chosen);
    filtered = false;
  }

  function refresh() {
    const terms = input.value.trim().toLowerCase().split(/\s+/);
    let hasMatches = false;
    for (const group of groups) group.node.hidden = true;
    for (const { item, add, owner, searchText } of entries) {
      const matches = terms.every((term) => searchText.includes(term));
      item.hidden = !matches;
      add.setDisabled(!target || !matches);
      if (matches) owner.node.hidden = false;
      hasMatches ||= matches;
    }
    const filterMessage = hasMatches ? '' : NO_MATCH;
    const message = [availabilityMessage, filterMessage].filter(Boolean).join(' ');
    if (status.textContent !== message) status.textContent = message;
    if (!chosen || !ready().includes(chosen)) chooseFirst();
  }

  /** @param {View} [view] */
  function sync(view = {}) {
    const { section, frame, readOnly = false, unavailableReason = '', doc: values = {},
      schema = { type: 'page', fields: [] } } = view;
    target = section && !readOnly && !unavailableReason ? { section, doc: values, schema } : null;
    activeFrame = frame;
    if (readOnly) availabilityMessage = 'Read-only. Blocks cannot be added.';
    else availabilityMessage = section ? unavailableReason : 'Select a section to add blocks.';
    refresh();
  }

  /** As it opens: every block, from the top, the first one chosen. */
  function reset() {
    input.value = '';
    refresh();
    chooseFirst();
    at = undefined;
    if (panel.parentElement) panel.parentElement.scrollTop = 0;
  }

  // A row that gets focus from the pointer must not move away under it.
  let byPointer = false;
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'keydown']) {
    panel.addEventListener(type, () => { byPointer = type === 'pointerdown'; }, true);
  }
  panel.addEventListener('keydown', (event) => {
    // One a row has used itself, or one that belongs to a letter being composed.
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    if (key === 'Enter' && chosen) {
      event.preventDefault();
      // The key that opened the menu can still be down.
      if (!event.repeat) chosen.add.slot.dispatchEvent(new Event('click'));
    } else if ((key === 'ArrowDown' || key === 'ArrowUp') && !event.shiftKey && chosen) {
      event.preventDefault();
      const all = ready(), to = all.indexOf(chosen) + (key === 'ArrowDown' ? 1 : -1);
      if (to < 0) { input.focus(); return; }
      const next = all[Math.min(to, all.length - 1)];
      choose(next);
      next.add.slot.focus({ preventScroll: true });
      show(next);
    } else if (event.target !== input && (key === 'Backspace' || (key.length === 1 && key !== ' '))) input.focus();
  });
  panel.addEventListener('focusin', (event) => {
    const entry = entries.find(({ add }) => add.slot === event.target);
    if (!entry) return;
    choose(entry);
    if (!byPointer) show(entry);
  });
  // The list can scroll under a pointer that rests, and then the pointer chooses nothing.
  panel.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    const was = at;
    at = `${event.clientX} ${event.clientY}`;
    if (was === undefined || was === at) return;
    const entry = ready().find(({ item }) => item.contains(/** @type {Node} */ (event.target)));
    if (!entry || entry === chosen) return;
    choose(entry);
    if (doc.activeElement === input || !panel.contains(doc.activeElement)) return;
    byPointer = true;
    entry.add.slot.focus({ preventScroll: true });
    byPointer = false;
  });
  input.addEventListener('input', () => {
    refresh();
    chooseFirst();
    if (chosen) show(chosen);
    filtered = true;
  });
  sync();
  return { panel, head, sync, reset, fitted };
}
