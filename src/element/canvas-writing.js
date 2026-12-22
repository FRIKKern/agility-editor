// Enter opens a draft below the current words. Only written paragraphs enter the document and history.
import { canFocusCanvas, canvasLabel, deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { paperState, pressedAt } from '../canvas/paper-editor.js';
import { editRich } from '../canvas/rich-text.js';
import { boundNote, cleanText, editText, textField, textHost } from '../canvas/text-edit.js';
import { NARROW, openLinkField } from '../chrome/link-field.js';
import { blockEditLabel, fieldSource, patchSet } from '../core/block-content.js';
import { starterWords } from '../core/starter-words.js';
import { figureCaption, isRichParagraph } from '../model/block-words.js';
import { articleColumn } from '../model/article.js';
import { sameRuns, storedRuns } from '../model/editor-runs.js';
import { sayWhile, showEditHint } from './edit-hint.js';
import { bodiesOf, insertParagraphs } from './paragraph-insert.js';

/** @import { EditorOp } from './proof.js' */
/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */
/** @typedef {import('./paragraph-insert.js').Words} Words */

const UNKNOWN = 'This paragraph holds formatting that cannot be edited here. Nothing was changed.';
const NARROW_LINK = 'On a narrow window, add or change a link with Edit paragraph, below the page.';
const TWO_TEXTS = 'This paragraph also holds a second stored text, so only plain words can be written here.';
const LOADING = 'The editor for formatted text is still loading. Try again in a moment.';

/** @param {HTMLElement} canvas @param {Controller} ctrl @param {(text: string) => string} say
 * @param {(run: () => void) => boolean} wait */
export function canvasWriter(canvas, ctrl, say, wait) {
  const doc = canvas.ownerDocument;
  /** @param {HTMLElement} node @param {string} [key] @param {'edit'|'draft'|'start'|'quote'|'end'} [mode]
   * @param {MouseEvent} [press] the double-click that opens it */
  function open(node, key = '', mode = 'edit', undoable = mode === 'quote', press = undefined) {
    const continuation = mode === 'draft';
    const id = node.dataset.blockId ?? '', context = ctrl.pointerContext(id);
    if (context?.ids.length !== 1) return false;
    if (!continuation && node.querySelector('[data-slot="agility-text"]')) return false;
    const block = context.section.blocks.find((b) => b.id === id), field = textField(block);
    if (!block) return false;
    // The shared editor opens a paragraph it can hold in full. Everything else keeps the plain box (decision 0011).
    const prose = continuation || (block.type === 'paragraph' && block.binding == null);
    const state = prose && context.local ? paperState(doc) : 'none';
    const runs = state !== 'ready' ? undefined : continuation ? [] : storedRuns(block);
    if (!runs && prose && isRichParagraph(block) && (state === 'ready' || state === 'loading')) {
      sayWhile(canvas, null, state === 'ready' ? UNKNOWN : LOADING);
      return true;
    }
    if (!runs && mode === 'end' && (!['heading', 'quote', 'text'].includes(field)
      || (field === 'text' && block.text == null && block.content != null))) return false;
    const inlineField = field === 'caption' || field === 'label' ? field : undefined;
    if (inlineField && !canFocusCanvas(canvas)) return false;
    // Keep F2 for the full inspector, including image details and the link destination.
    if (!runs && (!field || block.binding != null || !textHost(node) || (inlineField && key === 'F2'))) {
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
    const epoch = ctrl.epoch, multiline = continuation || field === 'text' || field === 'quote';
    // Free-grid headings keep Enter-to-save. Only the article's first H1 leads into the body.
    const title = field === 'heading' && block.level === 1 && articleColumn(context.section)
      && context.section.blocks.find(b => b.type === 'heading' && b.level === 1)?.id === id;
    const label = field === 'caption' ? 'Image caption' : field === 'label' ? 'Action label'
      : continuation ? 'New paragraph' : field === 'quote' ? 'Quote' : canvasLabel(block);
    const paragraph = continuation || block.type === 'paragraph';
    // A legacy content placeholder can have words even when the text box opens blank.
    const removable = !continuation && (runs || (field === 'text' && block.content == null))
      && context.section.blocks.length > 1 && block.slots == null && block.title == null
      && (runs || block.text != null || !canvasLabel(block, ''));
    const empty = removable ? (articleColumn(context.section) ? 'commit' : 'backspace') : undefined;
    const words = continuation ? '' : field === 'caption' ? figureCaption(block) ?? ''
      : field === 'quote' || field === 'label' ? fieldSource(block, field)
      : typeof block[field] === 'string' ? block[field] : '';
    const current = (target = id) => epoch === ctrl.epoch ? selectionFocusTarget(canvas, target, null) : null;
    const resume = (target = id, undo = undoable) => {
      const previous = current(target);
      if (previous && deepActiveElement(canvas) === previous) open(previous, '', 'end', undo);
    };
    /** @param {Words} value @param {boolean} [advance] @param {string | Words[]} [tail] the paragraphs after it
     * @param {number} [caret] counts to the one the caret is in, the last when unset
     * @returns {string | Promise<string>} */
    const commit = (value, advance = false, tail = '', caret = 0) => {
      const remove = !value && removable;
      if (!value && !remove && field !== 'caption') return '';
      const more = typeof tail !== 'string' ? tail : tail ? [tail] : [];
      const changed = typeof value === 'string' ? value !== cleanText(words, multiline) : !sameRuns(value, runs);
      if (!changed && !advance && !remove && !more.length) return '';
      if (epoch !== ctrl.epoch) return 'the document was replaced';
      const section = ctrl.rawSection;
      if (!section || !ctrl.hasBlock(id)) return 'the block was removed';
      if (ctrl.isReadOnly() && ctrl.writing) {
        return ctrl.writing.then(ok => ok && section === ctrl.rawSection
          ? commit(value, advance, tail, caret) : 'the previous save did not complete');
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
            if (!error && advance && follow && previous) resume(previous.id, true);
          },
        });
      }
      /** @type {EditorOp[]} */ const ops = [];
      // Plain words over plain words are the same op as ever. Anything else replaces the paragraph's whole field.
      const [body, ...tails] = bodiesOf(continuation ? null : block, [value, ...more]);
      const plain = typeof body.text === 'string' && (!runs || typeof block.text === 'string');
      const set = plain ? patchSet(block, field ?? 'text', body.text) : body;
      if (!continuation && changed) {
        ops.push(/** @type {EditorOp} */ ({ op: plain ? 'patch-block' : 'paragraph-content', id, set }));
      }
      const paragraphs = continuation ? [body, ...tails] : tails;
      const first = title && advance ? section.blocks.slice(section.blocks.findIndex(b => b.id === id) + 1)
        .find(b => b.type === 'paragraph') : null;
      const added = paragraphs.length ? insertParagraphs(section, id, paragraphs, ops) : [];
      const next = (caret ? added[caret - (continuation ? 0 : 1)] : added.at(-1)) ?? first?.id ?? id;
      const step = more.length ? 'Split paragraph' : continuation ? 'Added paragraph'
        : plain ? blockEditLabel(block, set) : 'Edited paragraph';
      if (!advance && (!continuation || !ctrl.selected.includes(id))) {
        // The next block goes after the last pasted paragraph, unless the author has chosen another block meanwhile.
        const last = more.length > 0 && ctrl.selected.length === 1 && ctrl.selected[0] === id;
        return ctrl.applyText(ops, step, last ? { after: [next], focus: false, report() {} } : null);
      }

      // The plain box splits with one tail and leaves the caret in it. The shared editor counts to it.
      const inside = caret || (typeof tail === 'string' && tail);
      // Place the caret before the standalone host hears the ops and locks the canvas.
      const enter = (/** @type {HTMLElement} */ target) => {
        if (open(target, '', first || inside ? 'start' : 'draft', ops.length > 0)) {
          if (more.length) say('Paragraph split.');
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
    if (runs) {
      const host = press && textHost(node), at = host ? pressedAt(host, press.clientX, press.clientY) : null;
      const rich = editRich(node, {
        runs, continuation, starter, label, say, commit, wait, current, empty, resume,
        at: mode === 'start' ? 0 : at ?? undefined, undo: undoable ? ctrl.undo : undefined,
        hint: (box, text) => text ? sayWhile(canvas, box, text) : showEditHint(canvas, box, true, true),
        link(ask) {
          if ((doc.defaultView?.innerWidth ?? 0) >= NARROW) return openLinkField(ask);
          sayWhile(canvas, deepActiveElement(canvas), NARROW_LINK);
          return null;
        },
      });
      if (rich || isRichParagraph(block)) {
        if (!rich) sayWhile(canvas, null, UNKNOWN);
        return true;
      }
    }
    return !!editText(node, {
      field: inlineField, multiline, paragraph, title, continuation, label, words, starter, say, commit, wait, current,
      empty, resume, atStart: mode === 'start', undo: undoable ? ctrl.undo : undefined,
      hint: (box) => prose && state === 'ready' && block.content != null ? sayWhile(canvas, box, TWO_TEXTS)
        : showEditHint(canvas, box, multiline, paragraph, title, mode === 'quote', !!inlineField),
    });
  }
  return open;
}
