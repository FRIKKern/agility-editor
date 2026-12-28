// "Edit paragraph": a form in the paragraph's block, for words with italics and links. They are the author's until they
// are in the page (docs/TEXT-OWNER.md): Escape and choosing something else apply them. What can't be applied stays,
// and the page says why. Only Cancel drops them, and the bar names them.
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { afterPress, hasForm, holdForm, textIn } from '../canvas/open-form.js';
import { displayBlock } from '../model/bound-display.js';
import { formatRuns } from '../ops/paragraph-edit.js';
import { createChromeButton } from './button.js';
import { replacing, sayForm } from './fields-said.js';
import { formsGone, formSteps } from './form-steps-held.js';
import {
  applies, composing, formKeys, formParts, keepCaret, KEPT, leadButton, PASSED, sayNotApplied, storedIn,
} from './paragraph-form.js';
import { escapes, keepPlace, marks, newerFirst } from './paragraph-mark.js';
import { nodeIn, showWords } from './paragraph-shown.js';
import { sinceFilled, whenLeft } from './paragraph-since.js';
import { locked, LOCKED } from './save-lock.js';

/** @param {import('./binding-mount.js').Editor} editor @param {HTMLElement} panel
 * @param {ReturnType<typeof import('./field-flow.js').fieldFlow>} flow
 * @param {import('../model/doc-fields.js').DocField[]} fields */
export function mountParagraphEditor(editor, panel, flow, fields) {
  const doc = editor.ownerDocument;
  const current = () => editor.selected.length === 1 ? flow.target(editor.selected[0]) : null;
  const control = doc.createElement('div');
  const edit = createChromeButton(doc, 'Edit paragraph', () => open(), true);
  const look = leadButton(editor, current);
  const hint = doc.createElement('span');
  hint.setAttribute('role', 'status');
  control.append(edit.host, look.host, hint);
  panel.append(control);
  const nodeFor = nodeIn(editor);
  const canvas = editor.querySelector('[data-slot="agility-canvas"]') ?? editor;
  const read = (/** @type {any} */ block) => storedIn(flow, block);
  const aside = formsGone(editor);
  let editing, applying = false;
  /** Another page took the form. One that waits to be drawn stays. */
  const settle = () => {
    if (editing && !editing.form.isConnected && !hasForm(canvas, editing.form)) editing = null;
  };
  function open() {
    settle();
    if (editing && editing.id === current()?.id) { editing.focus(); return true; }
    if (editing && !leave(true)) return true;
    const block = current();
    if (!block || locked(editor) || !flow.prose(block)) return false;
    const name = block.binding?.field, field = fields.find(f => f.name === name);
    if (name && !field) return false;
    let { runs, stored } = read(block);
    const anchor = nodeFor(block.id)?.querySelector('p'), text = textIn(anchor);
    // Refused: its words come first.
    if (text) { text.focus(); return true; }
    if (!anchor || !runs) {
      hint.textContent = 'Only single paragraphs with italic and link formatting can be edited here.';
      return false;
    }
    const rich = !name || field.type === 'portableDoc';
    const { form, input, link, note, button } = formParts(doc, name ? `Edit ${field.title}` : 'Paragraph text');
    /** `used`: the address Apply link last took. `began`: the words the author began from, `from`: with their marks.
     * `typed`: `runs` without Italic and Apply link. */
    let words, began, from, typed, used = '';
    const here = () => read(flow.target(block.id)), steps = formSteps(editor, block.id);
    const since = sinceFilled(here, rich), value = () => since.value(runs), changed = () => since.changed(runs);
    /** An address Apply link hasn't used. */
    const unused = () => link.value === used ? '' : link.value.trim();
    const fill = () => {
      input.value = words = began = runs.map(run => run.text).join('');
      from = typed = runs;
      since.fill(runs, stored);
    };
    fill();
    const show = look => showWords(editor, flow, nodeFor, block, look);
    const preview = () => {
      since.meet(runs);
      show(b => ({ ...b, text: undefined, content: value() }));
    };
    const inside = () => form.contains(deepActiveElement(editor));
    const gone = () => {
      editing = null;
      holdForm(canvas, null);
      form.remove();
      sayForm(editor);
      editor.dispatchEvent(new doc.defaultView.Event('bp-agility:form-closed'));
    };
    const close = () => {
      const back = inside() && editor.selected.join() === block.id;
      gone();
      show(b => displayBlock(b, editor.values, fields));
      if (back) /** @type {HTMLElement} */ (nodeFor(block.id))?.focus({ preventScroll: true });
    };
    /** @returns {string} why it wasn't taken */
    const send = () => {
      let why = '';
      applying = true;
      try { if (!flow.edit(block.id, value())) why = `The editor refused the change. ${KEPT}`; }
      catch (error) { why = error.message; }
      applying = false;
      return why;
    };
    const edit = () => ({ began, words, from, typed, runs });
    /** Puts the words in the page as one step. @returns {string} why not; the form then stays */
    const finish = () => {
      let why = '';
      if (composing(form)) why = 'Finish the letter you are writing first.';
      else if (unused()) why = 'Press Apply link to use the address, or empty its box.';
      else if (!changed()) close();
      else if (!words.trim()) why = 'Enter paragraph text.';
      else if (locked(editor)) why = LOCKED;
      else {
        const had = inside(), told = replacing(editor, here, since.base(), runs);
        why = send();
        if (why) {
          put();
          if (had) input.focus({ preventScroll: true });
        } else {
          gone();
          told();
        }
      }
      note.textContent = why;
      return why;
    };
    /** Newer words follow (open-form.js, `first`). */
    const first = () => {
      if (!changed()) return;
      const why = words.trim() ? steps.first(edit(), send) : 'Enter paragraph text.';
      if (why) sayWhy(block.id, note.textContent = why);
      else {
        fill(); // they are stored
        sayForm(editor, note.textContent = '');
      }
      held.passed = words.trim() ? why : '';
      put();
    };
    /** `here`: the author is in the form. */
    const apply = (here = true) => (note.textContent = newerFirst(editor, held, here)) || finish();
    /** The bar names what went. */
    const cancel = () => {
      const say = steps.cancel(changed() ? edit() : null, () => here().runs ?? [], unused());
      close();
      say();
    };
    /** As another choice does. Emptied, it gets its words back. */
    const escape = () => {
      const why = escapes(editor, held, me.passed(), !words.trim());
      if (why) sayWhy(block.id, note.textContent = why);
      else if (!words.trim() && !unused()) close();
      else finish();
    };
    /** Takes up the newest words, if none of the author's are here. */
    const newest = () => {
      const next = !applying && form.isConnected && since.newest(runs), place = keepPlace(input);
      if (!next) return;
      ({ runs, stored } = next);
      fill();
      place();
      preview();
      since.tell(note, runs);
    };
    /** After a drawing. */
    const put = () => {
      if (applying || form.isConnected) return;
      const now = flow.target(block.id), at = flow.prose(now) && nodeFor(block.id)?.querySelector('p');
      if (!at) {
        const left = held.holds() && [changed() ? words : '', unused()];
        gone();
        if (left) aside.keep(block.id, now ? null : stored, left, () => {
          editing = me;
          holdForm(canvas, held);
          put();
        });
        return;
      }
      const place = keepPlace(input), next = read(now);
      at.after(form);
      // A carried block hides what stands in it (held-blocks.js).
      form.style.visibility = '';
      if (next.stored !== stored) {
        stored = next.stored;
        newest();
        if (!held.holds()) sayForm(editor, note.textContent = '');
        since.tell(note, runs);
      }
      place();
      if (changed()) preview();
    };
    /** @type {import('../canvas/open-form.js').Form} */
    const held = { form, id: block.id, field: steps.field, made: steps.made, put,
      first: () => keepCaret(form, first), end: () => applying || leave(true),
      holds: () => changed() || !!unused(), words: () => [changed() && words.trim() && value(), unused()],
      into: node => node.contains(form) && (input.focus(), true) };
    const me = editing = { id: block.id, form, close, finish: () => apply(false), left: null,
      focus: () => input.focus(),
      passed: () => held.passed && changed() && (since.newer() ? PASSED : held.passed) };
    holdForm(canvas, held);
    const wrote = () => { held.older = undefined; held.passed = ''; };
    const says = () => since.says(runs, true), why = () => me.passed() || says();
    const mark = marks(editor, canvas, held, { input, link, note }, why, (kind, from, to) => {
      runs = formatRuns(runs, from, to, kind, link.value);
      held.older = undefined; // no newer words, so `passed` stands
      since.forget();
      if (kind === 'link') used = link.value;
      preview();
    });
    input.addEventListener('input', event => {
      [runs, typed] = since.written(event, input, edit());
      words = input.value;
      wrote();
      preview();
    });
    whenLeft(canvas, input, newest);
    form.addEventListener('input', () => { note.textContent = says(); sayForm(editor); });
    formKeys(form, escape, apply);
    if (rich) form.append(button('Italic', () => mark('italic')), link.parentElement,
      button('Apply link', () => mark('link')));
    form.append(button('Apply paragraph', applies(canvas, held, apply)), button('Cancel paragraph', cancel), note);
    anchor.after(form);
    input.focus();
    return true;
  }

  /** @param {string} id @param {string} why */
  function sayWhy(id, why) {
    sayNotApplied(editor, flow.target(id) ?? { id, type: 'paragraph' }, fields, why);
  }

  /** The author turns to something else: the form is applied first. `stay`: it can't go on without, so the caret goes
   * to the words that are in the way. @returns {boolean} whether nothing is in the way */
  function leave(stay) {
    const { id, form, focus, finish, passed } = editing, box = composing(form);
    // Focus soon leaves the letter, and that finishes it.
    if (box && !stay) {
      box.addEventListener('compositionend', () => setTimeout(() => {
        if (editing) editing.left = null;
        follow();
      }), { once: true });
      return false;
    }
    // Newer words are in the page or the panel: only the author replaces them.
    const why = passed() || finish();
    if (!why) return true;
    sayWhy(id, why);
    if (stay) focus();
    return false;
  }

  /** Another block, or none, is chosen. A refused form isn't tried again until the next choice. */
  function follow() {
    settle();
    if (!editing || applying) return;
    const now = editor.selected.join();
    if (now === editing.id) editing.left = null;
    else if (aside.stepping()) editing.left = now;
    else if (now !== editing.left && !afterPress(canvas, follow)) {
      editing.left = now;
      leave(false);
    }
  }

  const request = event => {
    const block = current();
    if (block && (block.binding || block.content) && event.detail.id === block.id && open()) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  editor.addEventListener('bp-agility:edit-block', request, true);
  return {
    lock() { edit.setDisabled(true); look.setDisabled(true); },
    sync() {
      const block = current();
      hint.textContent = '';
      control.hidden = !flow.prose(block);
      look.slot.setAttribute('aria-pressed', String(block?.tone === 'lead'));
      const off = locked(editor) || control.hidden;
      look.setDisabled(off);
      edit.setDisabled(off || (!!block?.binding && !fields.some(f => f.name === block.binding.field)));
      aside.giveBack(id => nodeFor(id) && read(flow.target(id)).stored);
      follow();
    },
    destroy() { editing?.close(); editor.removeEventListener('bp-agility:edit-block', request, true); },
  };
}
