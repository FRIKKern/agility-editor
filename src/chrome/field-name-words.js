// What Field name says about the name typed in it, and the way it offers to a name the document already has: that
// field is in Document field above, so the words name it there and a button picks it. While the author types, the
// error keeps in view under the box, at 200 % text on a phone too.
import { fieldPath } from '../model/binding.js';
import { TOO_MANY_FIELDS } from '../model/doc-fields.js';
import { shortFieldTitle } from '../model/bound-display.js';
import { createChromeButton } from './button.js';

const FIELD_NAME = /^[a-zA-Z][a-zA-Z0-9_]*$/;
export const NAME_REQUIRED = 'Enter a field name.';

/** Says that no more fields fit. @param {Document} doc */
export function limitLine(doc) {
  const line = doc.createElement('p');
  line.dataset.slot = 'agility-field-limit';
  line.textContent = TOO_MANY_FIELDS;
  line.setAttribute('aria-live', 'polite');
  line.hidden = true;
  return line;
}

/**
 * How Document field names each field: by its short title, with its name after a title two fields share.
 * @param {{ name: string, title?: string }[]} fields @returns {Map<string, string>}
 */
export function fieldLabels(fields) {
  const entries = fields.map((field) => [field.name, shortFieldTitle(field.name, [field])]);
  const counts = new Map();
  for (const [, label] of entries) counts.set(label, (counts.get(label) ?? 0) + 1);
  return new Map(entries.map(([name, label]) => [name, counts.get(label) > 1 ? `${label} (${name})` : label]));
}

/**
 * @param {string} name the trimmed name @param {ReadonlySet<string>} taken the document's field names
 * @param {string} [offered] how Document field names that field for this block, when it offers it
 */
export function fieldNameIssue(name, taken, offered) {
  if (name && taken.has(name)) {
    return `“${name}” already exists. ${offered ? `Pick ${offered} from Document field above to fill this block.`
      : 'It can’t fill this block. Choose another name.'}`;
  }
  if (!name) return NAME_REQUIRED;
  if (!FIELD_NAME.test(name)) return 'Start with a letter and use only letters, numbers, or underscores.';
  if (!fieldPath(name)) return 'This field name is reserved.';
  return '';
}

/**
 * The button under a taken name, shown by `offer(label)` while Document field offers that field. `pick` chooses it.
 * The error and the button follow the box into view as they change.
 * @param {Document} doc @param {Element} field the name's ui-field @param {() => void} pick
 */
export function createTakenPick(doc, field, pick) {
  const button = createChromeButton(doc, 'Pick', pick);
  button.host.hidden = true;
  button.setDisabled(false);
  button.host.style.marginBlockStart = 'var(--ui-spacing)';
  // Leave the focus ring in view when the next Tab reaches the newly offered button.
  button.slot.style.scrollMarginBlock = '8px';
  field.append(button.host);
  const error = field.querySelector('ui-field-error');
  let said = '';
  /** @param {string} label empty hides it */
  function offer(label) {
    const words = label && `Pick ${label}`;
    button.host.hidden = !words;
    if (words && button.slot.textContent !== words) {
      button.slot.textContent = words;
      button.host.setAttribute('aria-label', `${words} from Document field`);
    }
    const now = field.hasAttribute('invalid') ? `${error?.textContent}${words}` : '';
    if (now && now !== said && field.contains(doc.activeElement)) {
      (words ? button.slot : error)?.scrollIntoView?.({ block: 'nearest' });
    }
    said = now;
  }
  return { button, offer };
}
