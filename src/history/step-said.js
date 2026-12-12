// What Undo or Redo would do, said in the present tense for its tooltip and its accessible description. A step's
// label is what was done ('Edited Heading “Harbour notes”', labels.js keeps it); the button says what it will do:
// "Undo: edit to Heading “Harbour notes”", "Redo: delete Paragraph “Shapes snap…”". A label that does not open with a
// verb it knows, such as an agent's name, is said as it is: "Undo: copy-agent".
import { titleOf } from './labels.js';

/** @typedef {'undo' | 'redo'} Side */

const VERBS = /** @type {Record<string, string>} */ ({
  Edit: 'edit', Edited: 'edit', Typed: 'typing', Deleted: 'delete', Moved: 'move', Resized: 'resize',
  Inserted: 'insert', Duplicated: 'duplicate', Added: 'add', Removed: 'remove', Changed: 'change', Renamed: 'rename',
  Bound: 'bind', Unbound: 'unbind', Filled: 'fill', Stopped: 'stop', Restored: 'restore', Replaced: 'replace',
  Cleared: 'clear', Turned: 'turn',
});

/** Whether `word` opens a step's label as a verb the editor knows ('Moved', 'Deleted'). @param {string} word */
export const isStepVerb = (word) => Object.hasOwn(VERBS, word);

/** What Undo (or Redo) would do: "Undo: move Heading “Welcome”", or plain "Undo" when the step has no label.
 * @param {Side} side @param {string} label */
export function saidOf(side, label) {
  const verb = titleOf(side, '');
  const [, past = '', rest = ''] = /^(\S+)([\s\S]*)$/.exec(label.trim()) ?? [];
  if (!past) return verb;
  const now = VERBS[past];
  if (!now) return `${verb}: ${label.trim()}`;
  return `${verb}: ${now}${now === 'edit' && rest.includes('“') ? ' to' : ''}${rest}`;
}

/** A titleOf() title said as saidOf() says it: "Undo Edited Heading “Welcome”" as "Undo: edit to Heading “Welcome”".
 * @param {string} title */
export function sayTitle(title) {
  const [, side = 'Undo', label = ''] = /^(Undo|Redo)(?: ([\s\S]*))?$/.exec(title) ?? [];
  return saidOf(side === 'Redo' ? 'redo' : 'undo', label);
}
