// Enter opens a draft below the current words. Only written paragraphs enter the document and history.
import { canvasLabel, deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { boundNote, cleanText, editText, textField, textHost } from '../canvas/text-edit.js';
import { blockEditLabel, fieldSource, patchSet } from '../core/block-content.js';
import { mint, reservedNames } from '../core/block-template-ids.js';
import { starterWords } from '../core/starter-words.js';
import { showEditHint } from './edit-hint.js';

/** @import { Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */
/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */

/** Open a row at the paragraph's own column and width. Derived frames stay derived, and unplaced prose still
 * flows in reading order. In a free row we needn't disturb a neighbouring column or any block below it.
 * @param {Section} section @param {string} afterId @param {string} text @param {EditorOp[]} ops */
function insertParagraph(section, afterId, text, ops) {
  const id = mint(reservedNames({ section, doc: {}, schema: { type: 'page', fields: [] } }), 'paragraph');
  ops.push({ op: 'insert-after', afterId, block: { type: 'paragraph', id, text } });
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

/** @param {HTMLElement} canvas @param {Controller} ctrl @param {(text: string) => string} say
 * @param {(run: () => void) => boolean} wait */
export function canvasWriter(canvas, ctrl, say, wait) {
  const doc = canvas.ownerDocument;
  /** @param {HTMLElement} node @param {string} [key] */
  function open(node, key = '', continuation = false) {
    const id = node.dataset.blockId ?? '', context = ctrl.pointerContext(id);
    if (context?.ids.length !== 1) return false;
    if (!continuation && node.querySelector('[data-slot="agility-text"]')) return false;
    const block = context.section.blocks.find((b) => b.id === id), field = textField(block);
    if (!block) return false;
    if (!field || block.binding != null || !textHost(node)) {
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
    const label = continuation ? 'New paragraph' : field === 'quote' ? 'Quote' : canvasLabel(block);
    const paragraph = block.type === 'paragraph';
    const words = continuation ? '' : field === 'quote' ? fieldSource(block, field)
      : typeof block[field] === 'string' ? block[field] : '';
    const current = (target = id) => epoch === ctrl.epoch ? selectionFocusTarget(canvas, target, null) : null;
    /** @param {string} value @returns {string | Promise<string>} */
    const commit = (value, insert = false) => {
      if (!value) return '';
      const changed = value !== cleanText(words, multiline);
      if (!changed && !insert) return '';
      if (epoch !== ctrl.epoch) return 'the document was replaced';
      const section = ctrl.rawSection;
      if (!section || !ctrl.hasBlock(id)) return 'the block was removed';
      if (ctrl.isReadOnly() && ctrl.writing) {
        return ctrl.writing.then(ok => ok && section === ctrl.rawSection
          ? commit(value, insert) : 'the previous save did not complete');
      }
      if (ctrl.isReadOnly()) return 'the editor is read-only';
      if (ctrl.busy()) return 'a save is still in progress';
      /** @type {EditorOp[]} */ const ops = [];
      const set = field === 'quote' ? patchSet(block, field, value) : { [field]: value };
      const next = continuation ? insertParagraph(section, id, value, ops) : id;
      if (!continuation && changed) ops.push({ op: 'patch-block', id, set });
      const title = continuation ? 'Added paragraph' : blockEditLabel(block, set);
      if (!insert && (!continuation || !ctrl.selected.includes(id))) return ctrl.applyText(ops, title);

      // A standalone host locks the canvas as soon as it hears the ops. Place the caret before that event.
      if (!ops.length) {
        return open(node, '', true) ? '' : 'the paragraph is no longer selected';
      }
      return ctrl.applyText(ops, title, {
        after: [next], focus: false,
        report(error) {
          const target = current(next);
          if (insert && !error && target && deepActiveElement(canvas) === target) open(target, '', true);
        },
      });
    };
    const starter = starterWords(block).has(words.trim());
    return !!editText(node, {
      multiline, paragraph, continuation, label, words, starter, say, commit, wait, current,
      hint: (box) => showEditHint(canvas, box, multiline, paragraph),
    });
  }
  return open;
}
