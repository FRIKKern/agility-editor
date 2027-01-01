// The keys of an open text (text-edit.js): Escape keeps the words, Enter goes on below or splits a paragraph, and
// Backspace takes an emptied one away. Undo is the page's until something is written.
import { cleanText, splitsLine } from './clean-text.js';

/** @param {HTMLTextAreaElement} box @param {import('./text-edit-types.js').TextEdit} edit
 * @param {{ late: () => { key: (ev: KeyboardEvent) => void } | undefined, open: () => boolean, typed: () => boolean,
 *   finish: (refocus: boolean, advance?: boolean | 'under', sent?: string[]) => void,
 *   cancelDraft: () => void, sayEmpty: () => void }} text */
export function textKeys(box, edit, { late, open, typed, finish, cancelDraft, sayEmpty }) {
  const { multiline } = edit;
  box.addEventListener('keydown', (ev) => {
    const asked = late();
    if (asked) { asked.key(ev); return; }
    if (ev.isComposing || ev.keyCode === 229 || !open()) return; // 229: still composing (Safari)
    // The fresh box has no native undo yet. After typing, the browser has.
    const letter = ev.key.toLowerCase(), again = letter === 'y' && ev.ctrlKey && !ev.shiftKey;
    if (!typed() && box.value === edit.words && (ev.metaKey || ev.ctrlKey) && !ev.altKey
      && (letter === 'z' || again)) {
      if (ev.repeat || edit.step(ev.shiftKey || again ? 'redo' : 'undo')) ev.preventDefault();
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      finish(true);
      return;
    }
    if (ev.key === 'Backspace' && (edit.continuation || edit.empty || edit.back) && !ev.repeat && !ev.altKey
      && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !box.selectionStart && !box.selectionEnd && !box.value.trim()) {
      ev.preventDefault();
      if (edit.continuation) cancelDraft();
      else if (edit.back) { finish(false); edit.back(); }
      else finish(true, true);
      return;
    }
    if (ev.key !== 'Enter' || ev.altKey) return;
    if (ev.repeat) { ev.preventDefault(); return; }
    const advance = !ev.metaKey && !ev.ctrlKey && !ev.shiftKey;
    if (advance && splitsLine(edit.lines, box)) return;
    const { selectionStart: at, selectionEnd, value } = box;
    let split = 0;
    if (multiline && !ev.metaKey && !ev.ctrlKey) {
      if (!edit.paragraph || ev.shiftKey || at !== selectionEnd) return;
      if (at < value.length && (edit.empty !== 'commit' || value.trim())) {
        if (!value.slice(0, at).trim() || !value.slice(at).trim()) return;
        split = at;
      }
    }
    ev.preventDefault();
    // An empty first text has nothing to split. An empty title goes on to it.
    if (edit.sample && multiline && advance && !value.trim()) return;
    if (edit.field === 'caption' || edit.sample || cleanText(value, multiline)) {
      const pieces = split ? [value.slice(0, split), value.slice(split)] : undefined;
      const on = !!value.slice(selectionEnd).trim() || 'under';
      finish(true, advance && (multiline || !!edit.title) ? on : false, pieces);
      return;
    }
    // Enter changes the paragraphs. Ctrl/Cmd+Enter validates the field in place.
    if (advance && edit.empty === 'commit') { finish(true, true); return; }
    if (edit.continuation && !advance) { cancelDraft(); return; }
    sayEmpty();
  });
}
