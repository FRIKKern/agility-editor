// Enter opens a draft below the current words. Only written paragraphs enter the document and history.
import { boundNote } from '../canvas/bound-note.js';
import { canFocusCanvas, canvasLabel, deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { cleanText, editText, textField, textHost } from '../canvas/text-edit.js';
import { blockEditLabel, fieldSource, patchSet } from '../core/block-content.js';
import { mint, reservedNames } from '../core/block-template-ids.js';
import { starterWords } from '../core/starter-words.js';
import { figureCaption } from '../model/block-words.js';
import { articleColumn, writesOn } from '../model/article.js';
import { showEditHint } from './edit-hint.js';
import { sayKey } from './key-note.js';
import { emptyText, inlineOf } from './open-samples.js';

export { backToText } from './back-to-text.js';
export { drawSamples, openSamples } from './open-samples.js';

/** @import { Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */
/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */

/** Why nothing opens, for a phone's line: the panel's form names the field. */
export const FILLED_SHORT = 'Filled from a field. See Details.';

/** Open a row at the paragraph's own column and width. Derived frames stay derived, and unplaced prose still
 * flows in reading order. In a free row we needn't disturb a neighbouring column or any block below it.
 * @param {Section} section @param {string} afterId @param {string[]} texts @param {EditorOp[]} ops */
function insertParagraphs(section, afterId, texts, ops) {
  const used = reservedNames({ section, doc: {}, schema: { type: 'page', fields: [] } });
  const ids = texts.map(() => mint(used, 'paragraph'));
  // A split in the unwritten draft inserts both halves. Chain them in the same history step.
  texts.forEach((text, i) => ops.push({
    op: 'insert-after', afterId: i ? ids[i - 1] : afterId, block: { type: 'paragraph', id: ids[i], text },
  }));
  for (const [frame, { places }] of Object.entries(section.layout.frames)) {
    if (!places || !Object.hasOwn(places, afterId)) continue;
    const [, left, end, right] = places[afterId].area;
    const entries = Object.entries(places);
    // A box already crossing the break in this column must remain intact.
    let row = end;
    for (const [, { area: [top, x, bottom, y] }] of entries.sort((a, b) => a[1].area[0] - b[1].area[0])) {
      if (top < row && row < bottom && x < right && left < y) row = bottom;
    }
    const next = entries.find(([, { area: [top, x, , y] }]) => top >= row && x < right && left < y);
    const shift = next ? row + ids.length - next[1].area[0] : 0;
    if (shift > 0) {
      for (const [other, { area: [top, x, bottom, y] }] of entries) {
        if (top >= row) ops.push({ op: 'place', frame, id: other, area: [top + shift, x, bottom + shift, y] });
      }
    }
    ids.forEach((id, i) => ops.push({ op: 'place', frame, id, area: [row + i, left, row + i + 1, right] }));
  }
  return ids[ids.length - 1];
}

/** The paragraph right below heading `id`, in its own column, if it still waits for the author's words.
 * @param {Section} section @param {string} id */
function waiting({ blocks, layout }, id) {
  const next = blocks[blocks.findIndex((b) => b.id === id) + 1], places = layout.frames.wide?.places;
  const [a, b] = [places?.[id]?.area, places?.[next?.id]?.area];
  if (next?.type !== 'paragraph' || next.binding != null || textField(next) !== 'text' || next.content != null
    || (a && b && (b[0] < a[2] || a[3] <= b[1] || b[3] <= a[1]))) return null;
  return !String(next.text ?? '').trim() || starterWords(next).size ? next : null;
}

/** @param {HTMLElement} canvas @param {Controller} ctrl @param {(text: string) => string} say
 * @param {(run: () => void) => boolean} wait */
export function canvasWriter(canvas, ctrl, say, wait) {
  const doc = canvas.ownerDocument;
  /** @param {HTMLElement} node @param {string} [key] @param {'edit'|'draft'|'start'|'quote'|'end'} [mode]
   * @param {boolean} [undoable] @param {string} [added] what the palette just put in, said before how writing ends */
  function open(node, key = '', mode = 'edit', undoable = mode === 'quote', added = '') {
    const continuation = mode === 'draft';
    const id = node.dataset.blockId ?? '', context = ctrl.pointerContext(id);
    if (context?.ids.length !== 1) return false;
    if (!continuation && node.querySelector('[data-slot="agility-text"]')) return false;
    const block = context.section.blocks.find((b) => b.id === id), field = textField(block);
    if (!block) return false;
    if (mode === 'end' && (!field || (field === 'text' && block.text == null && block.content != null))) return false;
    const inlineField = continuation ? undefined : inlineOf(field);
    if (inlineField && !canFocusCanvas(canvas)) return false;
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
    const epoch = ctrl.epoch, multiline = continuation || field === 'text' || field === 'quote';
    // The article's first H1 leads into the body as it is. Any other heading, a caption or a button goes on in a new or
    // empty paragraph. Where other boxes cross its column, Enter only saves (say-letters.js).
    const heading = !continuation && field === 'heading';
    const title = heading && block.level === 1 && articleColumn(context.section)
      && context.section.blocks.find(b => b.type === 'heading' && b.level === 1)?.id === id;
    const leads = title || ((heading || !!inlineField) && writesOn(context.section, id));
    const { sample, name, above, blank, quiet } = emptyText(doc, continuation ? null : context.section, id, field);
    const label = continuation ? 'New paragraph' : field === 'caption' ? 'Image caption'
      : field === 'label' ? 'Action label' : field === 'quote' ? 'Quote'
      : name || canvasLabel(block);
    const paragraph = continuation || block.type === 'paragraph';
    // A legacy content placeholder can have words even when the text box opens blank.
    const removable = !continuation && !sample && field === 'text' && context.section.blocks.length > 1
      && block.content == null && block.slots == null && block.title == null
      && (block.text != null || !canvasLabel(block, ''));
    const empty = removable ? (articleColumn(context.section) ? 'commit' : 'backspace') : undefined;
    const words = continuation ? '' : field === 'caption' ? figureCaption(block) ?? ''
      : field === 'quote' || field === 'label' ? fieldSource(block, field)
      : typeof block[field] === 'string' ? block[field] : '';
    const current = (target = id) => epoch === ctrl.epoch ? selectionFocusTarget(canvas, target, null) : null;
    const resume = (target = id, undo = undoable) => {
      const previous = current(target);
      if (previous && deepActiveElement(canvas) === previous) open(previous, '', 'end', undo);
    };
    /** @param {string} value @param {boolean} [advance] @param {string} [tail] @returns {string | Promise<string>} */
    const commit = (value, advance = false, tail = '') => {
      const remove = !value && removable;
      if (!value && !remove && !sample && field !== 'caption') return '';
      const changed = value !== cleanText(words, multiline);
      if (!changed && !advance && !remove) return '';
      if (epoch !== ctrl.epoch) return 'the document was replaced';
      const section = ctrl.rawSection;
      if (!section || !ctrl.hasBlock(id)) return 'the block was removed';
      if (ctrl.isReadOnly() && ctrl.writing) {
        return ctrl.writing.then(ok => ok && section === ctrl.rawSection
          ? commit(value, advance, tail) : 'the previous save did not complete');
      }
      if (ctrl.isReadOnly()) return 'the editor is read-only';
      if (ctrl.busy()) return 'a save is still in progress';
      if (remove) {
        const { blocks } = section, index = blocks.findIndex(b => b.id === id);
        if (section !== context.section || blocks.length === 1) return 'the paragraph changed';
        const previous = blocks[index - 1], selected = ctrl.selected;
        const follow = selected.length === 1 && selected[0] === id;
        const after = follow ? [(previous ?? blocks[index + 1]).id] : selected.filter(other => other !== id);
        return ctrl.applyText({ op: 'remove-block', id }, 'Deleted paragraph', {
          after, focus: false,
          report(error) {
            if (!error && advance && follow && previous && !inlineOf(textField(previous))) resume(previous.id, true);
          },
        });
      }
      /** @type {EditorOp[]} */ const ops = [];
      const set = patchSet(block, field, value);
      if (!continuation && changed) ops.push({ op: 'patch-block', id, set });
      const paragraphs = continuation ? [value] : [];
      if (tail) paragraphs.push(tail);
      const first = !leads || !advance ? null : !title ? waiting(section, id)
        : section.blocks.slice(section.blocks.findIndex(b => b.id === id) + 1).find(b => b.type === 'paragraph');
      const next = paragraphs.length ? insertParagraphs(section, id, paragraphs, ops) : first?.id ?? id;
      const step = tail ? 'Split paragraph' : continuation ? 'Added paragraph' : blockEditLabel(block, set);
      if (!advance && (!continuation || !ctrl.selected.includes(id))) return ctrl.applyText(ops, step);

      // Place the caret before the standalone host hears the ops and locks the canvas.
      const enter = (/** @type {HTMLElement} */ target) => {
        if (open(target, '', first || tail ? 'start' : 'draft', ops.length > 0)) {
          if (tail) say('Paragraph split.');
        } else if (first) say(boundNote(first, context.fields) || 'This paragraph cannot be edited here.');
      };
      if (!ops.length) {
        if (!ctrl.selected.includes(id)) return 'the block is no longer selected';
        if (first) ctrl.focusBlock(next);
        const target = current(next);
        if (target && (!first || deepActiveElement(canvas) === target)) enter(target);
        return '';
      }
      return ctrl.applyText(ops, step, {
        after: [next], focus: false,
        report(error) {
          const target = current(next);
          if (advance && !error && target && deepActiveElement(canvas) === target) enter(target);
        },
      });
    };
    const starter = mode !== 'end' && starterWords(block).has(words.trim());
    return !!editText(node, {
      field: inlineField, multiline, paragraph, title: leads, continuation, label, words, starter, say, commit, wait,
      current, empty, resume, atStart: mode === 'start', reveal: undoable,
      step: side => /** @type {any} */ (canvas).step(side),
      sample, back: above ? () => { if (ctrl.focusBlock(above)) resume(above); } : undefined,
      // On a page nobody has written on, one thing is said, and only of the title.
      hint: (box) => quiet ? undefined : showEditHint(canvas, box, multiline, paragraph,
        blank ? 'new' : title || (leads ? 'heading' : false), added),
    });
  }
  return open;
}
