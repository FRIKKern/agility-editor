// One inline edit commits as a single history gesture, including the reading order, places and next selection.
import { canvasLabel, deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { boundNote, cleanText, editText, textField } from '../canvas/text-edit.js';
import { clickedOffset, writingHost } from '../canvas/writing-field.js';
import { blockEditLabel, fieldSource, patchSet } from '../core/block-content.js';
import { mint, reservedNames } from '../core/block-template-ids.js';
import { starterWords } from '../core/starter-words.js';
import { figureCaption } from '../model/block-words.js';
import { showEditHint } from './edit-hint.js';

/** @import { Block, Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */
/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */

/** Open a row at the paragraph's own column and width. Derived frames stay derived, and unplaced prose still
 * flows in reading order. In a free row we needn't disturb a neighbouring column or any block below it.
 * @param {Section} section @param {string} afterId @param {EditorOp[]} ops */
function insertParagraph(section, afterId, ops) {
  const id = mint(reservedNames({ section, doc: {}, schema: { type: 'page', fields: [] } }), 'paragraph');
  ops.push({ op: 'insert-after', afterId, block: { type: 'paragraph', id, text: '' } });
  for (const [frame, { places }] of Object.entries(section.layout.frames)) {
    if (!places || !Object.hasOwn(places, afterId)) continue;
    const [, left, end, right] = places[afterId].area;
    const entries = Object.entries(places);
    // A box already crossing the break in this column must remain intact.
    let row = end;
    for (const [, { area: [top, x, bottom, y] }] of entries.sort((a, b) => a[1].area[0] - b[1].area[0])) {
      if (top < row && row < bottom && x < right && left < y) row = bottom;
    }
    if (entries.some(([, { area: [top, x, , y] }]) => top === row && x < right && left < y)) {
      for (const [other, { area: [top, x, bottom, y] }] of entries) {
        if (top >= row) ops.push({ op: 'place', frame, id: other, area: [top + 1, x, bottom + 1, y] });
      }
    }
    ops.push({ op: 'place', frame, id, area: [row, left, row + 1, right] });
  }
  return id;
}

/** @param {Section} section @param {string} id */
function predecessor(section, id) {
  const previous = section.blocks[section.blocks.findIndex((b) => b.id === id) - 1];
  return previous && previous.binding == null && textField(previous) ? previous.id : '';
}

/** @param {Block} block @param {string} field */
function readWords(block, field) {
  if (field === 'caption') return figureCaption(block) ?? '';
  if (field === 'body' || field === 'heading' || block.type === 'paragraph') return fieldSource(block, field);
  const value = block[field];
  return typeof value === 'string' ? value : '';
}

/** @param {HTMLElement} canvas @param {Controller} ctrl @param {(text: string) => string} say
 * @param {(run: (resume?: () => void) => void) => boolean} wait */
export function canvasWriter(canvas, ctrl, say, wait) {
  const doc = canvas.ownerDocument;
  /** @param {HTMLElement} node @param {string} [key] @param {MouseEvent} [click] */
  function open(node, key = '', click, resume = false) {
    const id = node.dataset.blockId ?? '', context = ctrl.pointerContext(id);
    if (context?.ids.length !== 1 || node.querySelector('[data-slot="agility-text"]')) return false;
    const block = context.section.blocks.find((b) => b.id === id), field = textField(block);
    if (!block) return false;
    const host = writingHost(node);
    // F2 still reaches the inspector's attribution, callout title and other fields.
    if (!field || block.binding != null || !host || (key === 'F2' && (field === 'body' || field === 'caption'))) {
      if (!key) return false;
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
    const epoch = ctrl.epoch, multiline = field !== 'heading';
    const label = field === 'caption' ? 'Caption'
      : block.type === 'quote' || block.type === 'pullquote' ? 'Quote' : canvasLabel(block);
    const paragraph = block.type === 'paragraph', words = readWords(block, field);
    const current = (target = id) => epoch === ctrl.epoch ? selectionFocusTarget(canvas, target, null) : null;
    /** @param {string} value @param {() => void} [resume] */
    const commit = (value, action = '', resume) => {
      const changed = (value || field === 'caption') && value !== cleanText(words, multiline);
      if (!changed && !action) { resume?.(); return ''; }
      if (epoch !== ctrl.epoch) return 'the document was replaced';
      const section = ctrl.rawSection;
      if (!section || !ctrl.hasBlock(id)) return 'the block was removed';
      if (ctrl.isReadOnly()) return 'the editor is read-only';
      if (ctrl.busy()) return 'a save is still in progress';
      /** @type {EditorOp[]} */ const ops = [];
      const set = patchSet(block, field, value);
      if (changed) ops.push({ op: 'patch-block', id, set });
      // A standalone host locks the canvas as soon as it hears the ops. Place the caret before that event.
      if (!action) return ctrl.applyText(ops, blockEditLabel(block, set), resume && {
        after: ctrl.selected, focus: false, report(error) { if (!error) resume(); },
      });
      const remove = action === 'remove';
      const next = remove ? predecessor(section, id) : insertParagraph(section, id, ops);
      if (!next) return 'the previous block cannot be edited';
      if (remove) ops.push({ op: 'remove-block', id });
      return ctrl.applyText(ops, remove ? 'Removed empty paragraph' : 'Added paragraph', {
        after: [next], focus: false,
        report(error) {
          const target = current(next);
          if (error || !target || deepActiveElement(canvas) !== target) return;
          open(target, '', undefined, true);
          target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        },
      });
    };
    const starter = !resume && starterWords(block).has(words.trim());
    return !!editText(node, {
      multiline, paragraph, label, words, starter, say, commit, wait, current, optional: field === 'caption',
      previous: paragraph && !!predecessor(context.section, id),
      offset: click && !starter ? clickedOffset(host, click) : undefined,
      hint: (box) => showEditHint(canvas, box, multiline, paragraph),
    });
  }
  return open;
}
