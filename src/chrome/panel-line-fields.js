// Which of the panel's fields stand in its line under the page (panel-line.js), and how they look there. The others are
// marked `data-form`, and are seen only as the form is open (index.html).
/** The fields that stand in the line, by name, and the room each asks for there. */
const IN_LINE = { level: '0 0 9rem', alt: '1 1 14rem', href: '1 1 16rem', src: '0 0 auto' };
/** Of the picture's address only this stands in the line. */
const CHOOSE = 'ui-button[aria-label="Choose image…"]', PARTS = 'ui-field-label, ui-input, ui-textarea';
/** In the line a field's name stands beside its box, and a long address is one line, which scrolls to its end. */
const FIELD = { display: 'flex', inlineSize: 'auto', flexDirection: 'row', alignItems: 'center',
  gap: '0.5rem', maxInlineSize: '28rem' };
const LABEL = { flex: 'none', whiteSpace: 'nowrap' }, BOX = { flex: '1 1 0', minInlineSize: '0' };
const ADDRESS = { fieldSizing: 'fixed', whiteSpace: 'pre', scrollbarWidth: 'none', minBlockSize: '0',
  blockSize: 'var(--line)', paddingBlock: '0', lineHeight: 'calc(var(--line) - 2px)' };

/** @param {Element} node @param {Record<string, string>} style
 * @returns {(on: boolean) => void} puts the style on, or gives back what was there */
function dress(node, style) {
  const now = /** @type {any} */ (node).style;
  const was = Object.fromEntries(Object.keys(style).map((key) => [key, now[key] ?? '']));
  return (on) => { Object.assign(now, on ? style : was); };
}

/** Marks what is only in the form. The list's and the form's own fields come and go, and are never in the line
 * (index.html). @param {Element} panel @param {Element[]} line what the line has besides fields
 * @returns {(shut: boolean, wide: boolean) => boolean} shapes the fields for the line or the form; false where the one
 * with the focus has no room in the line, before it is hidden */
export function markForm(panel, line) {
  const form = (/** @type {Element} */ node) => node.toggleAttribute('data-form', true);
  /** @type {Element[]} */ const fields = [];
  /** @type {((on: boolean) => void)[]} */ const looks = [];
  for (const node of panel.children) if (!line.includes(node) && !node.matches('[data-block-type]')) form(node);
  for (const field of panel.querySelectorAll('[data-block-type] > ui-field')) {
    const name = field.querySelector('input, textarea')?.getAttribute('name') ?? '';
    if (!Object.hasOwn(IN_LINE, name)) {
      form(field);
      continue;
    }
    for (const node of [field, field.parentElement]) node?.toggleAttribute('data-in-line', true);
    for (const part of field.children) {
      if (name === 'src' ? !part.querySelector(CHOOSE) : !part.matches(PARTS)) form(part);
      else if (name !== 'src') looks.push(dress(part, part.localName === 'ui-field-label' ? LABEL : BOX));
    }
    if (name === 'src') field.querySelectorAll(`ui-button:not(${CHOOSE})`).forEach(form);
    // The words get narrower before they leave the line, which has Move up and Move down too (panel-move.js).
    const flex = IN_LINE[/** @type {keyof typeof IN_LINE} */ (name)];
    looks.push(dress(field, { ...FIELD, flex, minInlineSize: flex.startsWith('1') ? '10rem' : '' }));
    const address = field.querySelector('textarea[name=href]');
    if (address) looks.push(dress(address, ADDRESS));
    fields.push(field);
  }
  return (shut, wide) => {
    for (const look of looks) look(shut);
    const group = shut && wide && panel.querySelector(':scope > [data-in-line]:not([hidden])');
    if (!group) return true;
    // With too little room the fields leave the line, the last one first, and are in the form. The buttons stay.
    const here = fields.filter((field) => field.parentElement === group);
    for (const field of here) field.toggleAttribute('data-form', false);
    while (here.length && group.scrollWidth > group.clientWidth) {
      const last = here.pop();
      if (last?.contains(panel.ownerDocument.activeElement)) return false;
      last?.toggleAttribute('data-form', true);
    }
    return true;
  };
}
