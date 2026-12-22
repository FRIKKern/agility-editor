// What the cases in somebody else's page (text-owner-embed.mjs) refuse (scripts/text-owner-proof.mjs).
import { each, line } from './text-owner-breaks.mjs';

const AT = 'in somebody else’s page, ';
/** @param {string} file @param {string} find @param {string} put @param {RegExp} wrong @param {string[]} names */
const broken = (file, find, put, wrong, ...names) =>
  each(line(file, find, put), wrong, ...names.map((name) => `${AT}${name}, app`));

/** The case, what is broken, and what the case must then say. @type {[string, object, RegExp][]} */
export const EMBED_BREAKS = [
  ...broken('text-edit.js', 'way.hold(sent, grows);', 'box.readOnly = true; way.hold(sent, grows);', /letters are lost/,
    'four paragraphs are written before the host has answered the first',
    'the host refuses the step, and the author writes on'),
  ...broken('pressed-text.js', 'if (node && ctrl.selected', 'if (!canvas && node && ctrl.selected', /does not open/,
    'another text is pressed before the host has answered'),
  ...broken('text-edit.js', 'if (late && advance) edit.go(rest);', 'if (late && advance) void rest;',
    /the text is closed/, 'the host answers in the middle of a word'),
  ...broken('text-wait.js', 'if (!composing) return', 'if (canvas) return', /the page/,
    'a letter is being composed when the host answers'),
  ...broken('text-edit.js', 'if ((drawn || !box.isConnected) && putBack()', 'if (!box && putBack()',
    /the text is closed/, 'the host changes the layout before it has answered'),
  ...broken('text-edit.js', 'several = true;\n        sent = box.value;', 'sent = box.value;', /the page/,
    'a heading that is written anew is refused first'),
  ...broken('text-edit.js', 'if (putBack(true)) return sayRefused(box, edit, why);',
    'if (putBack(true)) return void finish(true);', /sent again/, 'a host with contract 0.1 refuses the step'),
  ...broken('text-edit.js', '!split && Boolean(value);', '!split;', /does not say why/,
    'a letter is typed while a paragraph is being deleted'),
  ...broken('text-box.js', '!box.value.trim() && empty', '!empty', /does not say why/,
    'the host refuses to delete a paragraph, and the author writes on'),
  ...broken('text-edit.js', "stays = refused || edit.stays(state === 'asked')", 'stays = false', /sent again/,
    'the host refuses the step, and then changes the layout'),
  // Either line alone keeps the words.
  [`${AT}two paragraphs are on their way, and the author goes back to them, app`, { files: [
    ['text-wait.js', '(grows && from >= sent.length)', 'from >= sent.length'],
    ['text-wait.js', 'if (sent !== null && !(', 'if (!box && !(']] }, /does not say why/],
  ...broken('canvas-writing.js', 'undo: undoable ? ctrl.undo : undefined', 'undo: undefined', /the page/,
    'Undo in the empty text after an answer'),
  ...broken('canvas-writing.js', 'const paragraphs = continuation',
    'if (tail.length) tail.pop(); const paragraphs = continuation', /letters are lost/,
    'one Undo takes back all that was written before the answer'),
];
