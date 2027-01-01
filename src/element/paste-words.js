import { COMPOSING } from '../canvas/composing.js';
import { editOf } from '../canvas/kept-text.js';

/** Words copied with a picture are words. A blank text entry lets the picture through. Without a file even
 * spaces and line breaks can be what the author copied. @param {ClipboardEvent} event */
export function pasteWords({ clipboardData: data }) {
  const words = data?.getData('text/plain') ?? '';
  return data?.files?.length && !words.trim() ? '' : words;
}

/** The lines that are pasted, without the blank ones. @param {string} words */
export const paragraphsOf = (words) => words.split(/\r\n?|\n/).filter((line) => line.trim());

/** Puts several lines in the open paragraph `box` stands for: each is a paragraph of its own, all in one step. Blank
 * lines make none. One line goes in as the browser does it, and so do all in any other text, and while an app is asked.
 * @param {HTMLTextAreaElement} box @param {string} words @returns {boolean} whether they were taken */
export function pasteLines(box, words) {
  const edit = editOf(box), lines = paragraphsOf(words);
  if (lines.length < 2 || !edit?.paragraph || 'asks' in box.dataset || box.hasAttribute(COMPOSING)) return false;
  const { value, selectionStart: from, selectionEnd: to } = box, after = value.slice(to);
  let last = (lines.pop() ?? '').trimStart();
  if (!after.trim()) last = last.trimEnd();
  edit.pasted = { words, raw: value, from, to, at: last.length };
  edit.send?.(true, 'pasted', [value.slice(0, from) + lines[0], ...lines.slice(1), last + after], last.length);
  return true;
}
