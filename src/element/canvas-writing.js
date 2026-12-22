// Enter opens a draft below the current words. Only written paragraphs enter the document and history.
import { canFocusCanvas, canvasLabel, deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { boundNote, cleanText, editText, putBacks, textField, textHost } from '../canvas/text-edit.js';
import { blockEditLabel, fieldSource, patchSet } from '../core/block-content.js';
import { starterWords } from '../core/starter-words.js';
import { figureCaption } from '../model/block-words.js';
import { articleColumn, writesOn } from '../model/article.js';
import { draftSpots } from './draft-spots.js';
import { showEditHint } from './edit-hint.js';
import { sayKey } from './key-note.js';
import { insertParagraphs } from './paragraph-insert.js';
import { pressedText } from './pressed-text.js';

/** @import { Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */
/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */
/** @typedef {import('../canvas/text-wait.js').Kept} Kept */
/** Where a step led: the blocks its paragraphs are in, `waiting`: an empty paragraph that stands below already, and
 * `enter` opens the next box when nothing was written meanwhile.
 * @typedef {{ ids: string[], undo?: boolean, waiting?: string, enter?: () => void }} Led */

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
  const doc = canvas.ownerDocument, press = pressedText(canvas, ctrl, (node, key) => open(node, key));
  const spots = draftSpots(ctrl.hasBlock);
  /** @param {HTMLElement} node @param {string} [key] @param {'edit'|'draft'|'start'|'quote'|'end'} [mode]
   * @param {Kept} [kept] what the author wrote in the box before this one
   * @param {boolean} [writes] the author was writing already, so nothing has to wait */
  function open(node, key = '', mode = 'edit', undoable = mode === 'quote', kept = undefined, writes = !!kept) {
    const continuation = mode === 'draft';
    const id = node.dataset.blockId ?? '';
    for (const put of putBacks) put();
    // Its text can be open already, unlike the new paragraph below it: a step waits, or was refused.
    const there = /** @type {HTMLElement | null | undefined} */ (
      textHost(node)?.querySelector('[data-slot="agility-text"]'));
    if (!continuation && there) {
      if (kept || (!key && mode !== 'start')) return false;
      there.focus();
      return true;
    }
    if (!writes && mode === 'edit' && press.waits(id, key)) return true;
    const context = writes ? { section: ctrl.rawSection, ids: [id], fields: undefined } : ctrl.pointerContext(id);
    if (!context?.section || context.ids.length !== 1) return false;
    const block = context.section.blocks.find((b) => b.id === id), field = textField(block);
    if (!block) return false;
    if (mode === 'end' && (!['heading', 'quote', 'text'].includes(field)
      || (field === 'text' && block.text == null && block.content != null))) return false;
    const inlineField = field === 'caption' || field === 'label' ? field : undefined;
    if (inlineField && !kept && !canFocusCanvas(canvas)) return false;
    // Keep F2 for the full inspector, including image details and the link destination.
    if (!field || block.binding != null || !textHost(node) || (inlineField && key === 'F2')) {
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
    // The article's first H1 leads into the body as it is. Any other heading goes on in a new or empty paragraph.
    // Where other boxes cross its column, a heading keeps Enter-to-save.
    const heading = !continuation && field === 'heading';
    const title = heading && block.level === 1 && articleColumn(context.section)
      && context.section.blocks.find(b => b.type === 'heading' && b.level === 1)?.id === id;
    const leads = title || (heading && writesOn(context.section, id));
    const label = field === 'caption' ? 'Image caption' : field === 'label' ? 'Action label'
      : continuation ? 'New paragraph' : field === 'quote' ? 'Quote' : canvasLabel(block);
    const paragraph = continuation || block.type === 'paragraph';
    // A legacy content placeholder can have words even when the text box opens blank.
    const removable = !continuation && field === 'text' && context.section.blocks.length > 1
      && block.content == null && block.slots == null && block.title == null
      && (block.text != null || !canvasLabel(block, ''));
    const empty = removable ? (articleColumn(context.section) ? 'commit' : 'backspace') : undefined;
    const words = continuation ? '' : field === 'caption' ? figureCaption(block) ?? ''
      : field === 'quote' || field === 'label' ? fieldSource(block, field)
      : typeof block[field] === 'string' ? block[field] : '';
    const spot = continuation ? spots.hang(id) : [id], here = () => spots.below(spot);
    const current = (target = here()) => epoch === ctrl.epoch ? selectionFocusTarget(canvas, target, null) : null;
    const resume = (target = here(), undo = undoable) => {
      const previous = current(target);
      if (previous && deepActiveElement(canvas) === previous) open(previous, '', 'end', undo);
    };
    /** @type {Led} */ let led = { ids: [id] };
    /** A step that waited for the host's lock is sent. */ let landed = false;
    /** @param {string} value @param {boolean} [advance] @param {string[]} [tail] @param {boolean} [split]
     * @param {boolean} [late] whether the box opens the next one itself, with what was written meanwhile
     * @returns {string | Promise<string>} */
    const commit = (value, advance = false, tail = [], split = false, late = false) => {
      const remove = !value && removable;
      if (!value && !remove && field !== 'caption') return '';
      const changed = value !== cleanText(words, multiline);
      if (!changed && !advance && !remove && !tail.length) return '';
      if (epoch !== ctrl.epoch) return 'the document was replaced';
      const section = ctrl.rawSection;
      if (!section || !ctrl.hasBlock(here())) return 'the block was removed';
      if (ctrl.isReadOnly() && ctrl.writing) {
        return ctrl.writing.then(ok => {
          landed = true;
          return ok && section === ctrl.rawSection ? commit(value, advance, tail, split, true)
            : 'the previous save did not complete';
        });
      }
      if (ctrl.isReadOnly()) return 'the editor is read-only';
      if (ctrl.busy()) return 'a save is still in progress';
      if (remove) {
        const { blocks } = section, index = blocks.findIndex(b => b.id === id);
        if (section !== context.section || blocks.length === 1) return 'the paragraph changed';
        const previous = blocks[index - 1], selected = ctrl.selected;
        const follow = selected.length === 1 && selected[0] === id;
        const after = follow ? [(previous ?? blocks[index + 1]).id] : selected.filter(other => other !== id);
        const back = () => { if (advance && follow && previous) resume(previous.id, true); };
        led = { ids: [after[0]], enter: back, undo: true };
        const gone = ctrl.applyText({ op: 'remove-block', id }, 'Deleted paragraph', {
          after, focus: false,
          report(error) { if (!error && !late) back(); },
        });
        late = typeof gone !== 'string';
        return gone;
      }
      /** @type {EditorOp[]} */ const ops = [];
      const set = patchSet(block, field, value);
      if (!continuation && changed) ops.push({ op: 'patch-block', id, set });
      const paragraphs = continuation ? [value, ...tail] : tail;
      const first = !leads || !advance || tail.length ? null : !title ? waiting(section, id)
        : section.blocks.slice(section.blocks.findIndex(b => b.id === id) + 1).find(b => b.type === 'paragraph');
      const added = paragraphs.length ? insertParagraphs(section, here(), paragraphs, ops) : [];
      const next = added.at(-1) ?? first?.id ?? id;
      const step = tail.length ? 'Split paragraph' : continuation ? 'Added paragraph' : blockEditLabel(block, set);

      // Place the caret before the standalone host hears the ops and locks the canvas.
      const enter = (/** @type {HTMLElement} */ target) => {
        if (open(target, '', first || split ? 'start' : 'draft', ops.length > 0, undefined, late)) {
          if (split) say('Paragraph split.');
        } else if (first) say(boundNote(first, context.fields) || 'This paragraph cannot be edited here.');
      };
      led = { ids: continuation ? added : [id, ...added], undo: ops.length > 0, waiting: title ? undefined : first?.id,
        enter() {
          if (!ops.length && first) ctrl.focusBlock(next);
          const target = current(next);
          if (target && ((!ops.length && !first) || deepActiveElement(canvas) === target)) enter(target);
        } };
      const send = (/** @type {any} */ plan) =>
        spots.pushDown(spot, here(), added.at(-1), () => ctrl.applyText(ops, step, plan));
      if (!advance && (!continuation || !ctrl.selected.includes(here()))) return send(null);
      if (!ops.length) {
        if (!ctrl.selected.includes(id)) return 'the block is no longer selected';
        if (!late) led.enter?.();
        return '';
      }
      const result = send({
        after: [next], focus: false,
        report(error) { if (advance && !error && !late) led.enter?.(); },
      });
      late ||= typeof result !== 'string';
      return result;
    };
    /** @param {Kept} rest */
    const go = (rest) => {
      const { ids, undo = false, waiting: below, enter } = led;
      if (!rest.value.trim()) return void ((!rest.wish || rest.wish === 'enter') && enter?.());
      const at = (/** @type {string} */ block, /** @type {'start' | 'draft'} */ how) => {
        const target = current(block);
        return target !== null && open(target, '', how, undo, rest);
      };
      if (!(below && at(below, 'start')) && !at(ids.at(-1) ?? id, 'draft')) say(`Not saved. Dropped: ${rest.value}`);
    };
    const starter = mode !== 'end' && starterWords(block).has(words.trim());
    return !!editText(node, {
      go, tell: (text) => sayKey(canvas, text),
      blocked: () => ctrl.busy() || ctrl.isReadOnly(),
      stays: (asked) => Boolean(asked ? ctrl.busy() || (!landed && ctrl.writing) : ctrl.accept),
      reopen() {
        const target = current(led.ids[0]);
        if (target && deepActiveElement(canvas) === target) open(target);
      },
      field: inlineField, multiline, paragraph, title: leads, continuation, label, words, starter, say, wait,
      commit(...how) { landed = false; return commit(...how); },
      current, empty, resume, atStart: mode === 'start', undo: undoable ? ctrl.undo : undefined,
      hint: (box) => showEditHint(canvas, box, multiline, paragraph, title || (leads ? 'heading' : false),
        mode === 'quote', !!inlineField),
    }, kept);
  }
  open.answer = press.answer;
  return open;
}
