// What a key press types, and typing it for the author later, when the page could not take it at once.

/** The character a press types, or ''. A shortcut types nothing. Option on a Mac types signs such as [ and |.
 * @param {KeyboardEvent} ev */
export function letterOf(ev) {
  const { key = '', metaKey, ctrlKey, altKey } = ev;
  const apple = /mac|iphone|ipad/i.test(ev.view?.navigator?.platform ?? '');
  const types = !metaKey && ((!ctrlKey && (!altKey || apple)) || ev.getModifierState?.('AltGraph'));
  return types && [...key].length === 1 ? key : '';
}

/** Adds a press to `keys`: a character, Enter, one of `others`, or Backspace taking the last character away. False
 * for any other key. @param {string[]} keys @param {KeyboardEvent} ev @param {string[]} [others] */
export function keepKey(keys, ev, others = []) {
  const letter = letterOf(ev), plain = !ev.metaKey && !ev.ctrlKey && !ev.altKey;
  if (letter) keys.push(letter);
  else if (ev.key === 'Backspace' && plain) { if ([...keys.at(-1) ?? ''].length === 1) keys.pop(); }
  else if (others.includes(ev.key) && plain && !ev.shiftKey) keys.push(ev.key);
  else if (ev.key !== 'Enter' || !plain) return false;
  // A held Enter, or one pressed again before any words, is still the press that began the wait.
  else if (!ev.repeat && keys.length) keys.push(ev.shiftKey ? '\n' : 'Enter');
  ev.preventDefault();
  ev.stopPropagation();
  return true;
}

/** `keys` as the words they spell. @param {string[]} keys */
export const spelled = (keys) => keys.map((key) => [...key].length > 1 ? ' ' : key).join('')
 .replace(/\s+/g, ' ').trim();

/** Types `text` over the selection of the field in focus, as its own step for the browser's undo.
 * @param {HTMLElement} field @param {string} text */
export function typeInto(field, text) {
  const doc = field.ownerDocument;
  if (doc.execCommand?.('insertText', false, text)) return;
  const box = /** @type {HTMLTextAreaElement} */ (field);
  if (typeof box.value !== 'string') return;
  const { selectionStart: from, selectionEnd: to, value } = box;
  box.value = value.slice(0, from) + text + value.slice(to);
  box.setSelectionRange(from + text.length, from + text.length);
  box.dispatchEvent(new (doc.defaultView?.Event ?? Event)('input', { bubbles: true }));
}
