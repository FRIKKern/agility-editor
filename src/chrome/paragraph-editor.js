// "Edit paragraph": a form in the paragraph's own block, for words with italics and links. Its words are the author's
// until they are in the page (docs/TEXT-OWNER.md): only Escape and Cancel throw them away. Choosing something else
// applies them, and what can't be applied stays in the form, and the page says why.
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { COMPOSING, markComposing } from '../canvas/composing.js';
import { afterPress, hasForm, holdForm } from '../canvas/open-form.js';
import { buildProse } from '../canvas/prose.js';
import { stepName } from '../model/block-said.js';
import { displayBlock } from '../model/bound-display.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';
import { formatRuns, revise } from '../ops/paragraph-edit.js';
import { completeAddressBox } from './address-box.js';
import { createChromeButton } from './button.js';
import { replacing, sayForm, sayGone } from './form-said.js';
import { locked } from './save-lock.js';

const composing = (/** @type {Element} */ form) => form.querySelector(`[${COMPOSING}]`);
const KEPT = 'The words are still here.';

/** @param {import('./binding-mount.js').Editor} editor @param {HTMLElement} panel
 * @param {ReturnType<typeof import('./field-flow.js').fieldFlow>} flow
 * @param {import('../model/doc-fields.js').DocField[]} fields */
export function mountParagraphEditor(editor, panel, flow, fields) {
  const doc = editor.ownerDocument;
  const current = () => editor.selected.length === 1 ? flow.target(editor.selected[0]) : null;
  const control = doc.createElement('div');
  const edit = createChromeButton(doc, 'Edit paragraph', () => open(), true);
  const look = createChromeButton(doc, 'Lead paragraph', () => {
    const block = current();
    if (!block || locked(editor)) return;
    const tone = block.tone === 'lead' ? 'body' : 'lead';
    editor.apply({ op: 'paragraph-content', id: block.id, tone: true, set: { tone } }, 'Changed paragraph style');
  }, true);
  const hint = doc.createElement('span');
  hint.setAttribute('role', 'status');
  control.append(edit.host, look.host, hint);
  panel.append(control);
  const nodeFor = id => [...editor.querySelectorAll('[data-block-id]')]
    .find(n => n.getAttribute('data-block-id') === id);
  const canvas = editor.querySelector('[data-slot="agility-canvas"]') ?? editor;
  /** What the form opens on: the runs, and the paragraph as it is stored. Without runs it can't be edited here. */
  const read = (block = {}) => {
    const name = block.binding?.field;
    const source = name ? flow.valueOf(name) ?? block.binding.fallback ?? '' : block.text ?? block.content ?? '';
    return { runs: typeof source === 'string' ? [{ text: source }] : paragraphRuns(source),
      stored: JSON.stringify([name, source]) };
  };
  let editing, applying = false;
  /** Another page took the form away. One that only waits for the next drawing is still the author's. */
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
    const anchor = nodeFor(block.id)?.querySelector('p');
    if (!anchor || !runs) {
      hint.textContent = 'Only single paragraphs with italic and link formatting can be edited here.';
      return false;
    }
    const rich = !name || field.type === 'portableDoc';
    const form = doc.createElement('div');
    form.setAttribute('role', 'group');
    form.setAttribute('aria-label', 'Edit paragraph');
    form.style.cssText = 'display:grid;gap:.35rem;min-width:0;position:relative;z-index:1';
    const markup = '<ui-textarea aria-label="Paragraph text"><textarea data-slot="textarea"></textarea></ui-textarea>'
      + '<ui-input aria-label="Link URL"><input data-slot="input" type="url"></ui-input>';
    const parts = doc.importNode(new DOMParser().parseFromString(markup, 'text/html').body, true);
    const input = parts.querySelector('textarea'), link = parts.querySelector('input');
    input.setAttribute('aria-label', name ? `Edit ${field.title}` : 'Paragraph text');
    input.style.cssText = 'font:inherit;width:100%;box-sizing:border-box;min-height:5em';
    link.type = 'url';
    link.placeholder = 'https://…';
    link.setAttribute('aria-label', 'Link URL');
    link.style.minWidth = '0';
    for (const box of [input, link]) markComposing(box);
    const note = doc.createElement('span');
    note.setAttribute('role', 'status');
    /** `used`: the address that Apply link last took. */ let words, opened, base, used = '';
    const value = () => rich ? portableParagraph(runs) : words;
    const changed = () => JSON.stringify(value()) !== opened;
    const fill = () => {
      input.value = words = runs.map(run => run.text).join('');
      opened = JSON.stringify(value());
      base = stored;
    };
    fill();
    /** Shows the paragraph, and each other block with the same value, as `look` gives it. */
    const show = (look) => {
      for (const b of editor.section?.blocks ?? []) {
        if (!flow.prose(b) || (b.id !== block.id && !(name && b.binding?.field === name))) continue;
        nodeFor(b.id)?.querySelector('p')?.replaceChildren(...buildProse(doc, look(b), '').childNodes);
      }
    };
    const preview = () => show(b => ({ ...b, text: undefined, content: value() }));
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
    /** Puts the words in the page as one step. @returns {string} why it can't be done; the form then stays */
    const finish = () => {
      let why = '';
      if (composing(form)) why = 'Finish the letter you are writing first.';
      else if (link.value.trim() && link.value !== used) why = 'Press Apply link to use the address, or empty its box.';
      else if (!changed()) close();
      else if (!words.trim()) why = 'Enter paragraph text.';
      else if (locked(editor)) why = `This page can’t be edited now. ${KEPT}`;
      else {
        const had = inside(), told = replacing(editor, () => read(flow.target(block.id)), base, runs);
        applying = true;
        try { if (!flow.edit(block.id, value())) why = `The editor refused the change. ${KEPT}`; }
        catch (error) { why = error.message; }
        applying = false;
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
    /** The canvas was drawn again. The form goes on, with its words and the caret. */
    const put = () => {
      if (applying || form.isConnected) return;
      const now = flow.target(block.id), at = flow.prose(now) && nodeFor(block.id)?.querySelector('p');
      if (!at) {
        const lost = changed();
        gone();
        if (lost) sayGone(editor, words);
        return;
      }
      const { selectionStart, selectionEnd } = input, next = read(now);
      at.after(form);
      // A block that is carried hides what stands in it (../canvas/held-blocks.js), and the drop draws it anew.
      form.style.visibility = '';
      if (next.stored !== stored) {
        stored = next.stored;
        if (changed()) note.textContent = 'The paragraph has changed. Applying this puts these words in its place.';
        else if (next.runs) { runs = next.runs; fill(); }
      }
      input.setSelectionRange(selectionStart, selectionEnd);
      if (changed()) preview();
    };
    editing = { id: block.id, form, close, finish, focus: () => input.focus(), left: null };
    holdForm(canvas, { form, put, end: () => applying || leave(true),
      into: node => node.contains(form) && (input.focus(), true) });
    const mark = (kind) => {
      if (kind === 'link') completeAddressBox(link);
      const { selectionStart: a, selectionEnd: b } = input;
      if (a === b) return void (note.textContent = 'Select words to format first.');
      try { runs = formatRuns(runs, a, b, kind, link.value); }
      catch (error) { note.textContent = error.message; return; }
      if (kind === 'link') used = link.value;
      note.textContent = '';
      preview();
      input.focus();
      input.setSelectionRange(a, b);
    };
    input.addEventListener('input', () => {
      runs = revise(runs, words, input.value);
      words = input.value;
      preview();
    });
    form.addEventListener('input', () => { note.textContent = ''; sayForm(editor); });
    form.addEventListener('pointerdown', event => event.stopPropagation());
    form.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.isComposing || event.keyCode === 229) return; // the key is the letter's
      if (event.key === 'Escape') close();
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') finish();
    });
    function button(label, action) {
      const item = createChromeButton(doc, label, action, true);
      item.setDisabled(false);
      return item.host;
    }
    form.append(input.parentElement);
    if (rich) form.append(button('Italic', () => mark('italic')), link.parentElement,
      button('Apply link', () => mark('link')));
    form.append(button('Apply paragraph', finish), button('Cancel paragraph', close), note);
    anchor.after(form);
    input.focus();
    return true;
  }

  /** The author turns to something else: the form is applied first. `stay`: it can't go on without, so the caret goes
   * to the words that are in the way. @returns {boolean} whether nothing is in the way */
  function leave(stay) {
    const { id, form, focus, finish } = editing, box = composing(form);
    // Focus soon leaves the letter, and that finishes it.
    if (box && !stay) {
      box.addEventListener('compositionend', () => setTimeout(() => {
        if (editing) editing.left = null;
        follow();
      }), { once: true });
      return false;
    }
    const block = displayBlock(flow.target(id) ?? { id, type: 'paragraph' }, editor.values, fields), why = finish();
    if (!why) return true;
    sayForm(editor, `${stepName(block)} isn’t applied: ${why}`, `Not applied: ${why}`);
    if (stay) focus();
    return false;
  }

  /** Another block, or none, is chosen. One that is refused isn't tried again until the author chooses anew. */
  function follow() {
    settle();
    if (!editing || applying) return;
    const now = editor.selected.join();
    if (now === editing.id) editing.left = null;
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
    sync() {
      const block = current();
      hint.textContent = '';
      control.hidden = !flow.prose(block);
      look.slot.setAttribute('aria-pressed', String(block?.tone === 'lead'));
      look.setDisabled(locked(editor) || control.hidden);
      edit.setDisabled(locked(editor) || control.hidden || (Boolean(block?.binding) &&
        !fields.some(f => f.name === block.binding.field)));
      follow();
    },
    destroy() { editing?.close(); editor.removeEventListener('bp-agility:edit-block', request, true); },
  };
}
