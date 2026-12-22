// What the cases in somebody else's page (text-owner-embed.mjs) refuse (scripts/text-owner-proof.mjs).
import { each, line } from './text-owner-breaks.mjs';

const AT = 'in somebody else’s page, ';
/** @param {string} file @param {string} find @param {string} put @param {RegExp} wrong @param {string[]} names */
const broken = (file, find, put, wrong, ...names) =>
  each(line(file, find, put), wrong, ...names.map((name) => `${AT}${name}, app`));

/** @type {[string, string, string]} */
const NOT_PUT_BACK = ['text-edit.js', 'if (edit.busy() && seat.put(', 'if (!box && seat.put('];
/** The case, what is broken, and what the case must then say. @type {[string, object, RegExp][]} */
export const EMBED_BREAKS = [
  ...broken('text-edit.js', 'way.send(was ||', 'box.readOnly = true; way.send(was ||', /letters are lost/,
    'four paragraphs are written before the host has answered the first',
    'the host refuses the step, and the author writes on'),
  // Either line alone keeps the text open.
  [`${AT}another block is opened before the host has answered, app`, { files: [
    ['host-local.js', 'late && host.onAnswer', 'late && !host.onAnswer'], NOT_PUT_BACK] }, /the text is closed/],
  ...broken('text-edit.js', 'edit.go(own, rest, place?.count ?? 1, place?.blank ?? true);', '', /the text is closed/,
    'the host answers in the middle of a word'),
  ...broken('text-wait.js', 'if (composing) {', 'if (!canvas) {', /the page/,
    'a letter is being composed when the host answers'),
  ...broken(...NOT_PUT_BACK, /the text is closed/,
    'the host changes the layout before it has answered'),
  ...broken('text-edit.js', 'several ||= was || (advance && Boolean(value));', 'several = false;', /the page/,
    'a heading that is written anew is refused first'),
  ...broken('text-edit.js', '      wish = null;\n      answered = false;', "      wish = { how: 'enter' };",
    /sent again/, 'a host with contract 0.1 refuses the step'),
  ...broken('text-edit.js', "(!box.value.trim()) wish = { how: 'remove' };", '(!box.value.trim()) wish = null;',
    /the page/, 'an emptied paragraph is deleted before the host has answered'),
  ...broken('text-box.js', '!box.value.trim() && empty', 'empty', /the page says: .+Backspace/,
    'the host refuses to delete a paragraph, and the author writes on'),
  ...broken('text-edit.js', 'start: box.selectionStart, end: box.selectionEnd', 'start: 0, end: 0', /the page/,
    'words go in below the title with another text open'),
  ...broken('canvas-writing.js', 'undo: undoable ? ctrl.undo : undefined', 'undo: undefined', /the page/,
    'Undo in the empty text after an answer'),
  ...broken('canvas-writing.js', 'const paragraphs = continuation',
    'if (tail.length) tail.pop(); const paragraphs = continuation', /letters are lost/,
    'one Undo takes back all that was written before the answer'),
];
