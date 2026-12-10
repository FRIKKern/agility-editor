// How Email draws a list block: one paragraph per item, its marker in its words ("•", "3.", "☐"), each nesting
// level two em spaces further in. Not `<ul>`/`<ol>`: the mail grammar (mail-markup.js) is a flat allowlist that the
// renderer, the editor's preview and the dark-mode and client checks all read, and Outlook's Word engine and Gmail
// each move list indents and markers their own way. A marker that is part of the words reads the same in every client,
// in the plain-text part and in the inbox snippet; numbering and markers come from the same reader as Web and
// Terminal (list-items.js). The items sit tight, as on Web (mail-list-style.js). A bound list is not drawn here: it
// shows its field's words as a paragraph.
import { listLines, listOf } from '../model/list-items.js';
import { listItemStyle } from './mail-list-style.js';
import { escape } from './mail-markup.js';

// Em spaces are not collapsed by HTML whitespace rules, so every client keeps the indent.
const LEVEL = '\u2003\u2003';

/**
 * The list's paragraphs, or undefined when the content is a bound list (the caller draws its words instead). An
 * unbound list with no items draws one empty paragraph so its row keeps its place.
 * @param {Record<string, unknown>} content the mail node's content, the block without its id and type
 * @returns {string | undefined}
 */
export function mailList(content) {
  const list = listOf({ ...content, type: 'list' });
  if (!list) return;
  const lines = listLines(list).map(({ indent, marker, text }, index, { length }) =>
    `<p${listItemStyle(index, length)}>${LEVEL.repeat(indent)}${escape(text ? `${marker} ${text}` : marker)}</p>`);
  return lines.join('') || '<p></p>';
}
