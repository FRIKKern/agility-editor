// Enter opens a draft below the current words. Only written paragraphs enter the document and history.
import { boundNote, FILLED_SHORT } from '../canvas/bound-note.js';
import { canFocusCanvas, canvasLabel, deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { cleanText, editText, textField, textHost } from '../canvas/text-edit.js';
import { blockEditLabel, patchSet, replacesUnseen, storedWords } from '../core/block-content.js';
import { starterWords } from '../core/starter-words.js';
import { articleColumn, writesOn } from '../model/article.js';
import { showEditHint } from './edit-hint.js';
import { sayKey, sayReplaced } from './key-note.js';
import { emptyText, inlineOf, noText } from './open-samples.js';
import { insertParagraphs, waiting } from './new-paragraphs.js';
import { BUSY, LOCKED, meetOthers, UNSAVED, wordsIn } from './others-words.js';

export { backToText } from './back-to-text.js';
export { drawSamples, openSamples } from './open-samples.js';

/** @import { EditorOp } from './proof.js' */
/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */

/** @param {HTMLElement} canvas @param {Controller} ctrl @param {(text: string) => string} say
 * @param {(run: () => void) => boolean} wait */
export function canvasWriter(canvas, ctrl, say, wait) {
  const doc = canvas.ownerDocument;
  /** @param {string} id */
  const pageOf = (id) => {
    const { fields } = /** @type {import('./bp-agility.js').BpAgility} */ (canvas.parentElement);
    return ctrl.rawSection && { section: ctrl.rawSection, ids: [id], fields };
  };
  /** @param {HTMLElement} node @param {string} [key] @param {'edit'|'draft'|'start'|'quote'|'end'} [mode]
   * @param {boolean} [undoable] @param {string} [added] what the palette just put in, said before how writing ends
   * @param {import('../canvas/late-letters.js').Late} [late] written before the app had answered. It opens at once,
   *   also when the author has gone on to something else */
  function open(node, key = '', mode = 'edit', undoable = mode === 'quote', added = '', late = undefined) {
    const continuation = mode === 'draft';
    let id = node.dataset.blockId ?? '';
    const context = late ? pageOf(id) : ctrl.pointerContext(id);
    if (context?.ids.length !== 1) return false;
    if (!continuation && node.querySelector('[data-slot="agility-text"]')) return false;
    const block = context.section.blocks.find((b) => b.id === id), field = textField(block);
    if (!block) return false;
    if (mode === 'end' && !field) return false;
    const inlineField = continuation ? undefined : inlineOf(field);
    if (inlineField && !late && !canFocusCanvas(canvas)) return false;
    // Keep F2 for the full inspector, including image details and the link destination.
    if (!field || block.binding != null || !textHost(node) || (inlineField && key === 'F2')) {
      if (!key) {
        // The panel's form says it too, but may be closed, and by touch there is no hover to read it in.
        const why = boundNote(block, context.fields);
        if (why) sayKey(canvas, why, { short: FILLED_SHORT });
        return false;
      }
      const EventCtor = doc.defaultView?.CustomEvent ?? CustomEvent;
      const label = node.getAttribute('aria-label') ?? canvasLabel(block);
      const request = new EventCtor('bp-agility:edit-block', {
        bubbles: true, cancelable: true, detail: { id, label },
      });
      if (!node.dispatchEvent(request)) return true;
      if (key === 'F2' && node.querySelector('[data-resize="e"]')) return false;
      say(boundNote(block, context.fields) || 'This block has no content editor here.');
      return true;
    }
    const { page } = ctrl.history(), multiline = continuation || field === 'text' || field === 'quote';
    // A heading, a caption or a button goes on in a new or empty paragraph. From the middle of its words, the article's
    // first H1 leads into the body as it is. Where other boxes cross its column, Enter only saves (say-letters.js).
    const heading = !continuation && field === 'heading';
    const title = heading && block.level === 1 && articleColumn(context.section)
      && context.section.blocks.find(b => b.type === 'heading' && b.level === 1)?.id === id;
    const leads = title || ((heading || !!inlineField) && writesOn(context.section, id));
    const { sample, name, above, blank, quiet } = emptyText(doc, continuation ? null : context.section, id, field);
    const label = continuation ? 'New paragraph' : field === 'caption' ? 'Image caption'
      : field === 'label' ? 'Action label' : field === 'quote' ? 'Quote'
      : name || canvasLabel(block);
    const paragraph = continuation || block.type === 'paragraph';
    // What the block still holds beside its words isn't seen here, and wouldn't be missed until later.
    const { key: from } = storedWords(block, field);
    const removable = !continuation && !sample && field === 'text' && context.section.blocks.length > 1
      && block[from === 'content' ? 'text' : 'content'] == null && block.slots == null && block.title == null
      && (block[from] != null || !canvasLabel(block, ''));
    const empty = removable ? (articleColumn(context.section) ? 'commit' : 'backspace') : undefined;
    const words = continuation ? '' : wordsIn(block, field);
    const current = (target = id) => page === ctrl.history().page ? selectionFocusTarget(canvas, target, null) : null;
    const resume = (target = id, undo = undoable) => {
      const previous = current(target);
      if (previous && deepActiveElement(canvas) === previous) open(previous, '', 'end', undo);
    };
    /** The block the author was to write on in, `to`, couldn't be drawn. The canvas gets the focus, so that each letter
     * is said not to be written (say-letters.js). @param {string} to */
    const notDrawn = (to) => {
      if (page === ctrl.history().page && ctrl.selected[0] === to && !current(to) && canFocusCanvas(canvas)) {
        canvas.focus({ preventScroll: true });
      }
    };
    /** @param {string} value @param {boolean | 'under'} [advance] whether Enter goes on; 'under': from the end of
     *   the words, so to a text right under them @param {string[]} [tail]
     * @returns {string | Promise<string>} */
    const commit = (value, advance = false, tail = []) => {
      goesOn(id, 'end');
      const remove = !value && removable;
      if (!value && !remove && !sample && field !== 'caption') return '';
      const changed = value !== cleanText(edit.words, multiline);
      if (!changed && !advance && !remove && !tail.length) return '';
      if (page !== ctrl.history().page) return 'the document was replaced';
      const section = ctrl.rawSection;
      if (!section || !ctrl.hasBlock(id)) return 'the block was removed';
      if (ctrl.isReadOnly() && ctrl.writing) {
        return ctrl.writing.then(ok => ok && section === ctrl.rawSection
          ? commit(value, advance, tail) : UNSAVED);
      }
      if (ctrl.isReadOnly()) return LOCKED;
      if (ctrl.busy()) return BUSY;
      if (remove) {
        // Letters written meanwhile have no text to go on in, and are named. So is each one after them.
        edit.goOn = () => {
          if (page === ctrl.history().page) noText(canvas);
          return false;
        };
        const { blocks } = section, index = blocks.findIndex(b => b.id === id);
        if (blocks.length === 1) return 'the paragraph changed';
        const previous = blocks[index - 1], selected = ctrl.selected;
        // They were not meant for a picture's caption or a button.
        if (previous && !inlineOf(textField(previous))) goesOn(previous.id, 'end');
        const follow = selected.length === 1 && selected[0] === id;
        const after = follow ? [(previous ?? blocks[index + 1]).id] : selected.filter(other => other !== id);
        return ctrl.applyText({ op: 'remove-block', id }, 'Deleted paragraph', {
          after, focus: false,
          report(error) {
            if (error || !advance || !follow || !previous || edit.late?.()) return;
            if (!inlineOf(textField(previous))) resume(previous.id, true);
          },
        });
      }
      /** @type {EditorOp[]} */ const ops = [];
      // The app may have changed the block since it was opened.
      const now = section.blocks.find(b => b.id === id) ?? block, set = patchSet(now, field, value);
      const unseen = !continuation && changed && replacesUnseen(now, set, edit.words);
      if (!continuation && changed) ops.push({ op: 'patch-block', id, set });
      const paragraphs = continuation ? [value] : [];
      paragraphs.push(...tail.filter(Boolean));
      const first = !leads || !advance || paragraphs.length ? null
        : !title || advance === 'under' ? waiting(section, id)
        : section.blocks.slice(section.blocks.findIndex(b => b.id === id) + 1).find(b => b.type === 'paragraph');
      const next = paragraphs.length ? insertParagraphs(section, id, paragraphs, ops) : first?.id ?? id;
      const made = ops.flatMap((op) => op.op === 'insert-after' ? [op.block.id] : []);
      edit.ids = [continuation ? made.shift() : id, ...tail.map((piece) => piece ? made.shift() : undefined)];
      if (first) edit.ids.push(first.id);
      const step = tail.length ? 'Split paragraph' : continuation ? 'Added paragraph' : blockEditLabel(now, set);
      // After an Enter with nothing written below it yet, a new paragraph is next.
      const how = !advance ? 'end' : first || tail.at(-1) ? 'start' : 'draft';
      if (advance || paragraphs.length) goesOn(next, how);
      const put = (/** @type {import('./commit.js').FocusPlan} */ follow = null) =>
        unseen ? sayReplaced(canvas, () => ctrl.applyText(ops, step, follow)) : ctrl.applyText(ops, step, follow);
      if (!advance && (!continuation || !ctrl.selected.includes(id))) return put();

      // Place the caret before the standalone host hears the ops and locks the canvas.
      const enter = (/** @type {HTMLElement} */ target) => {
        if (open(target, '', how, ops.length > 0)) {
          if (tail.length) say('Paragraph split.');
        } else if (first) say(boundNote(first, context.fields) || 'This paragraph cannot be edited here.');
      };
      if (!ops.length) {
        if (!ctrl.selected.includes(id)) return 'the block is no longer selected';
        if (first) ctrl.focusBlock(next);
        const target = current(next);
        if (target && (!first || deepActiveElement(canvas) === target)) enter(target);
        return '';
      }
      return put({
        after: [next], focus: false,
        report(error) {
          const target = current(next);
          // Late letters are still in the box then: goesOn() has what follows.
          if (!advance || error || edit.late?.()) return;
          if (!target) notDrawn(next);
          else if (deepActiveElement(canvas) === target) enter(target);
        },
      });
    };
    /** Where what is written before the app has answered goes on.
     * @param {string} to @param {'end'|'start'|'draft'} how */
    const goesOn = (to, how) => {
      edit.goOn = (more) => {
        const target = ctrl.hasBlock(to) ? current(to) : null;
        more.left ||= !canFocusCanvas(canvas);
        if (!target) notDrawn(to);
        return !!target && open(target, '', how, true, '', more);
      };
    };
    const starter = mode !== 'end' && starterWords(block).has(words.trim());
    const edit = meetOthers(canvas, ctrl, id, continuation ? null : field, {
      field: inlineField, multiline, paragraph, title: leads, continuation, label, words, starter, say, commit, wait,
      current, empty, resume, atStart: mode === 'start', reveal: undoable,
      step: side => /** @type {any} */ (canvas).step(side),
      sample, back: above ? () => { if (ctrl.focusBlock(above)) resume(above); } : undefined,
      // On a page nobody has written on, one thing is said, and only of the title.
      hint: (box) => quiet ? undefined : showEditHint(canvas, box, multiline, paragraph,
        blank ? 'new' : leads, added),
    }, (to) => { id = to; });
    return !!editText(node, edit, undefined, late);
  }
  return open;
}
