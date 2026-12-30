// A picture copied in Finder brings its file's name along as words. They go in the open text, as any words do, and one
// step takes them out and puts the picture in (picture-new.js). Until that is taken, and when it isn't, they stay.
import { cleanText } from '../canvas/clean-text.js';
import { textField } from '../canvas/text-host.js';
import { patchSet, storedWords } from '../core/block-content.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { mayBeEmpty } from '../model/new-page.js';

/** `at`: its block. `close` ends its text, unless the author wrote on. `step`: a picture's step that takes it out too.
 * @typedef {{ at: () => string | undefined, close: () => Promise<void>, step: (ops: any[]) => any[] }} Name */
const flat = (/** @type {string} */ words, by = ' ') => words.replace(/\s/g, by); // as a title has them
const wordsOf = (/** @type {any} */ block) => storedWords(block, textField(block) ?? '').words ?? '';

/** @param {Document} doc @param {import('./bp-agility.js').BpAgility} editor
 * @param {(id: string, file: File, name: Name) => Promise<void>} bring */
export const pastedNames = (doc, editor, bring) => doc.addEventListener('paste', (event) => {
  const data = event.clipboardData, words = data?.getData('text/plain') ?? '', [file, more] = data?.files ?? [];
  const box = /** @type {HTMLTextAreaElement} */ (event.target), name = words.trim();
  const own = file?.name.trim().normalize(), short = own !== 'image.png' && own?.replace(/\.[^.]+$/, ''); // pixels
  if (!name || ![own, short].includes(name.normalize()) || more
    || !file.type.startsWith('image/') || data?.types.some((type) => type !== 'Files' && type !== 'text/plain')
    || event.defaultPrevented || !editor.contains(box) || !box.matches('[data-slot=agility-text]')
    || doc.querySelector('bp-agility') !== editor) return; // picture-page.js knows no other
  const { value, selectionStart: from, selectionEnd: to } = box, start = from + words.indexOf(name);
  const pasted = value.slice(0, from) + words + value.slice(to), draft = 'draft' in box.dataset;
  const history = () => /** @type {any} */ (editor)[STANDALONE_HISTORY](), steps = history().steps().length;
  const id = box.closest('[data-block-id]')?.getAttribute('data-block-id') ?? '', before = editor.section?.blocks ?? [];
  const was = draft ? '' : wordsOf(before.find((block) => block.id === id)), one = flat(name), were = flat(pasted);
  const count = (/** @type {string} */ words) => words.split(one).length, nth = count(were.slice(0, start));
  let made = '', joins = false, gone = false, seen = pasted; // its text as it was last, or '' once the name is changed
  /** Where it is in `now`, or -1: one like it is gone, or came before it, or there are new letters on it. */
  const find = (/** @type {string} */ now) => {
    const all = flat(now), n = count(all) - count(were), at = all.split(one, nth).join(one).length;
    const on = [-1, one.length].some((i) => /\p{L}|\p{N}/u.test(all[at + i] ?? '') && all[at + i] !== were[start + i]);
    return on || n < 0 || (n && !all.trimStart().startsWith(were.slice(0, start + one.length).trimStart())) ? -1 : at;
  };
  const mine = () => editor.section?.blocks.find((block) => block.binding == null && find(wordsOf(block)) >= 0
    && flat(seen, '').includes(flat(wordsOf(block), '')) // not when a form or a panel changed it meanwhile
    && (block.id === id ? !draft : before.every((each) => each.id !== block.id)));
  /** Undo of the picture doesn't bring the name. With no other words, the step that put it in is one with this. */
  const taken = (/** @type {any} */ { detail }) => {
    if (!detail.ops.some((/** @type {any} */ { block }) => block?.id === made)) return;
    const { undo, redo } = history().snapshot(Infinity), last = undo.pop();
    const typed = joins && undo.length === steps + 1 ? undo.pop() : { before: last.before, ops: [] };
    const ops = [...typed.ops, ...last.ops.slice(typed.ops.length || gone ? 0 : 1)];
    history().restoreSnapshot({ redo, undo: [...undo, { ...last, before: typed.before, ops }] });
  };
  box.addEventListener('input', () => {
    if (box.value !== pasted) return;
    const over = new /** @type {any} */ (doc.defaultView).AbortController(), { signal } = over;
    editor.addEventListener('bp-agility:ops', taken, { capture: true, signal });
    editor.addEventListener('input', (/** @type {any} */ { inputType, target: at }) => {
      if (!seen || (at !== box && !at.matches(`[data-block-id="${mine()?.id}"] [data-slot=agility-text]`))) return;
      seen = find(at.value) < 0 ? '' : at.value; // for good: what is written there after that is the author's
      if (!seen && inputType === 'historyUndo') editor.undo(); // gives up the picture (../chrome/picture-undo.js)
    }, { capture: true, signal });
    void bring(id, file, { at: () => mine()?.id, async close() {
      if (box.value === pasted && doc.hasFocus()) box.blur();
      await new Promise((done) => { setTimeout(done); });
      if (!box.isConnected) editor.focusBlock(editor.selected[0]);
    }, step(ops) {
      const { section } = editor, block = mine(), field = textField(block), now = wordsOf(block), at = find(now);
      if (!section || !block || !field) return ops;
      const without = now.slice(0, at) + value.slice(from, to) + now.slice(at + name.length);
      const left = cleanText(without, field === 'text' || field === 'quote');
      // What can't be empty has the words it had, as when the author empties it. A new paragraph goes.
      const rest = left || field === 'caption' || mayBeEmpty(section, block.id) ? left : was;
      [made, joins, gone] = [ops.find((op) => op.block).block.id, rest === was, draft && !left];
      return gone ? [...ops, { op: 'remove-block', id: block.id }]
        : [{ op: 'patch-block', id: block.id, set: patchSet(block, field, rest) }, ...ops];
    } }).finally(() => over.abort());
  }, { once: true });
});
