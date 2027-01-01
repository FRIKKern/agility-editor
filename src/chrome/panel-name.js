// The panel's heading says what it is about: "Heading", "Image", "2 blocks". With nothing chosen there is only one line
// to read, and the heading stays unseen as the region's name.
import { typeName } from '../model/block-type-name.js';
import { fillField } from './inspector-field.js';

/** @typedef {HTMLElement & { selected: string[], section?: import('../model/types.js').Section | null }} Named */

const NONE = 'Block content';

/** @param {Named} editor @param {HTMLElement} panel @returns {() => void} names it again, after another page */
export function namePanel(editor, panel) {
  const title = panel.querySelector('h2');
  const note = /** @type {HTMLElement | null} */ (panel.querySelector('[data-slot=agility-block-empty]'));
  // "2 blocks" and what to do with them on one line, where there is room.
  if (note) Object.assign(note.style, { flex: '1 1 12rem', alignSelf: 'center' });
  for (const field of panel.querySelectorAll('[data-block-type] > ui-field')) {
    fillField(/** @type {HTMLElement} */ (field));
  }
  const place = /** @type {HTMLElement} */ (panel.querySelector('[data-slot=agility-place-inspector]'));
  if (place) {
    Object.assign(place.style, { display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start',
      gap: '.5rem', width: '100%' });
    const status = /** @type {HTMLElement} */ (place.querySelector('[data-slot=agility-place-status]'));
    Object.assign(status.style, { flexBasis: '100%', margin: '0', fontSize: '.8125rem',
      color: 'var(--bark-inverse-muted-pressed, var(--ui-foreground))' });
    for (const field of place.querySelectorAll('ui-field')) fillField(/** @type {HTMLElement} */ (field), true);
  }
  const name = () => {
    if (!title) return;
    const { selected = [], section } = editor, [id, other] = selected;
    const block = section?.blocks.find((one) => one.id === id);
    const text = other ? `${selected.length} blocks` : block ? typeName(block.type) : NONE;
    if (title.textContent !== text) title.textContent = text;
    title.hidden = text === NONE;
  };
  for (const type of ['select', 'ops']) editor.addEventListener(`bp-agility:${type}`, name);
  name();
  return name;
}
