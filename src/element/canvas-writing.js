// Enter opens a draft below the current words. Only written paragraphs enter the document and history.
import { canFocusCanvas, canvasLabel, deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { boundNote, cleanText, editText, textField, textHost } from '../canvas/text-edit.js';
import { openTexts } from '../canvas/text-wait.js';
import { blockEditLabel, fieldSource, patchSet } from '../core/block-content.js';
import { starterWords } from '../core/starter-words.js';
import { figureCaption } from '../model/block-words.js';
import { articleColumn } from '../model/article.js';
import { showEditHint } from './edit-hint.js';
import { insertParagraphs } from './paragraph-insert.js';

/** @import { EditorOp } from './proof.js' */
/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */
/** @typedef {import('../canvas/text-wait.js').Kept} Kept */

/** @param {HTMLElement} canvas @param {Controller} ctrl @param {(text: string) => string} say
 * @param {(run: () => void) => boolean} wait */
export function canvasWriter(canvas, ctrl, say, wait) {
  const doc = canvas.ownerDocument;
  /** @param {HTMLElement} node @param {string} [key] @param {'edit'|'draft'|'start'|'quote'|'end'} [mode]
   * @param {Kept} [kept] what the author wrote in the box before this one */
  function open(node, key = '', mode = 'edit', undoable = mode === 'quote', kept = undefined) {
    const continuation = mode === 'draft';
    const id = node.dataset.blockId ?? '', context = ctrl.pointerContext(id, kept ? 'again' : 'text');
    if (!context || (!kept && context.ids.length !== 1)) return false;
    // Its text can be open already, unlike the new paragraph below it: a step waits, or was refused.
    const there = /** @type {HTMLElement | null | undefined} */ (
      textHost(node)?.querySelector('[data-slot="agility-text"]'));
    if (!continuation && !kept && there) {
      if (key) there.focus();
      return Boolean(key);
    }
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
    // Free-grid headings keep Enter-to-save. Only the article's first H1 leads into the body.
    const title = field === 'heading' && block.level === 1 && articleColumn(context.section)
      && context.section.blocks.find(b => b.type === 'heading' && b.level === 1)?.id === id;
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
    const current = (target = id) => epoch === ctrl.epoch ? selectionFocusTarget(canvas, target, null) : null;
    const resume = (target = id, undo = undoable) => {
      const previous = current(target);
      if (previous && deepActiveElement(canvas) === previous) open(previous, '', 'end', undo);
    };
    /** Where the step leads, and its own block. What is written meanwhile goes on there: in place of the words there,
     * or before or after them.
     * @type {{ own: string, next?: string, how?: 'draft' | 'start' | 'end', join?: string, enter?: () => void }} */
    let led = { own: id };
    /** `more`: `go` opens the next box, with what was written meanwhile. 'left': the author is somewhere else by now.
     * @param {string} value @param {boolean} [advance] @param {string} [tail] @param {'' | 'more' | 'left'} [more]
     * @returns {string | Promise<string>} */
    const commit = (value, advance = false, tail = '', more = '') => {
      const remove = !value && removable;
      let late = Boolean(more);
      if (!value && !remove && field !== 'caption') return '';
      const changed = value !== cleanText(words, multiline);
      if (!changed && !advance && !remove) return '';
      if (epoch !== ctrl.epoch) return 'the document was replaced';
      const section = ctrl.rawSection;
      if (!section || !ctrl.hasBlock(id)) return 'the block was removed';
      if (ctrl.isReadOnly() && ctrl.writing) {
        return ctrl.writing.then(ok => ok && section === ctrl.rawSection
          ? commit(value, advance, tail, more || 'more') : 'the previous save did not complete');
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
        led = { own: id, next: previous?.id, how: 'end', join: 'after', enter: back };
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
      const paragraphs = continuation ? [value] : [];
      if (tail) paragraphs.push(tail);
      const first = title && advance ? section.blocks.slice(section.blocks.findIndex(b => b.id === id) + 1)
        .find(b => b.type === 'paragraph') : null;
      const ids = paragraphs.length ? insertParagraphs(section, id, paragraphs, ops) : [];
      const next = ids.at(-1) ?? first?.id ?? id;
      const step = tail ? 'Split paragraph' : continuation ? 'Added paragraph' : blockEditLabel(block, set);

      // Place the caret before the standalone host hears the ops and locks the canvas.
      const enter = (/** @type {HTMLElement} */ target) => {
        if (open(target, '', first || tail ? 'start' : 'draft', ops.length > 0)) {
          if (tail) say('Paragraph split.');
        } else if (first) say(boundNote(first, context.fields) || 'This paragraph cannot be edited here.');
      };
      led = {
        own: continuation ? ids[0] : id, next, how: first || tail ? 'start' : 'draft', join: first ? 'before' : '',
        enter() {
          const target = current(next);
          if (target && deepActiveElement(canvas) === target) enter(target);
        },
      };
      if (more && !ops.length) return '';
      const stays = more === 'left' || !ctrl.selected.includes(id);
      if (stays ? !advance || more : !advance && !continuation) return ctrl.applyText(ops, step);
      if (!ops.length) {
        if (!ctrl.selected.includes(id)) return 'the block is no longer selected';
        if (first) ctrl.focusBlock(next);
        const target = current(next);
        if (target && (!first || deepActiveElement(canvas) === target)) enter(target);
        return '';
      }
      const result = ctrl.applyText(ops, step, {
        after: [next], focus: false,
        report(error) {
          if (advance && !error && !late) led.enter();
        },
      });
      late ||= typeof result !== 'string';
      return result;
    };
    const again = (/** @type {Kept} */ was, target = id, how = mode) => {
      const at = current(target);
      return (at && open(at, '', how, undoable, was) && /** @type {HTMLTextAreaElement | null} */ (
        at.querySelector('[data-slot="agility-text"]'))) || null;
    };
    /** @param {Kept | null} own @param {Kept | null} rest */
    const go = (own, rest) => {
      const { next, how, join, enter } = led, block = ctrl.rawSection?.blocks.find((b) => b.id === next);
      if (own && !again(own, led.own, 'edit')) say(`${label} not saved. Dropped: ${own.value}`);
      if (!rest || (rest.done && !rest.value.trim())) return;
      const there = join && openTexts.get(
        textHost(current(next) ?? canvas)?.querySelector('[data-slot="agility-text"]') ?? canvas);
      if (there) return there.join(rest, join === 'after'); // That block is open already.
      const stands = join && typeof block?.text === 'string' ? block.text : '';
      const by = join === 'after' ? stands.length : 0;
      const joined = { ...rest, value: by ? stands + rest.value : rest.value + stands, start: rest.start + by,
        end: rest.end + by, ends: rest.ends.map((at) => at + by) };
      if (again(joined, next, how)) return void (how === 'start' && !join && say('Paragraph split.'));
      if (!rest.value.trim()) enter?.();
      else if (!again(rest, led.own, 'draft')) say(`Not saved. Dropped: ${rest.value}`);
    };
    const starter = mode !== 'end' && starterWords(block).has(words.trim());
    return !!editText(node, {
      busy: () => ctrl.busy() && !ctrl.isReadOnly(), again, go,
      field: inlineField, multiline, paragraph, title, continuation, label, words, starter, say, commit, wait, current,
      empty, resume, atStart: mode === 'start', undo: undoable ? ctrl.undo : undefined,
      hint: (box) => showEditHint(canvas, box, multiline, paragraph, title, mode === 'quote', !!inlineField),
    }, kept);
  }
  return open;
}
