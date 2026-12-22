import { paperState } from '../canvas/paper-editor.js';
import { buildProse } from '../canvas/prose.js';
import { fieldIssue } from '../core/block-content.js';
import { displayBlock } from '../model/bound-display.js';
import { keptParagraph } from '../model/kept-runs.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';
import { formatRuns, revise } from '../ops/paragraph-edit.js';
import { completeAddressBox } from './address-box.js';
import { createChromeButton } from './button.js';
import { NARROW } from './link-field.js';
import { locked } from './save-lock.js';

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
  // Links the words selected in the open text (rich-text.js), whose focus and selection a press here leaves alone.
  let openLink = () => {};
  const link = createChromeButton(doc, 'Link', () => openLink(), true);
  link.setDisabled(false);
  link.host.hidden = true;
  link.host.dataset.linkOpener = '';
  link.host.addEventListener('mousedown', event => event.preventDefault());
  const narrow = () => (doc.defaultView?.innerWidth ?? 0) < NARROW;
  const linkable = event => {
    const { words, href, open } = event.detail;
    openLink = open;
    // In the block's own row of buttons, which stays in sight while the text is open. This panel is further down.
    const row = doc.querySelector('[data-slot=agility-block-actions]');
    if (row && link.host.parentElement !== row) row.insertBefore(link.host, row.querySelector(':scope > p'));
    link.host.hidden = narrow() || !(words || href);
    link.slot.textContent = href ? 'Edit link' : 'Link';
    link.host.setAttribute('aria-label', link.slot.textContent);
  };
  editor.addEventListener('agility-link-state', linkable);
  control.append(edit.host, link.host, look.host, hint);
  panel.append(control);
  const nodeFor = id => [...editor.querySelectorAll('[data-block-id]')]
    .find(n => n.getAttribute('data-block-id') === id);
  let editing;
  function open() {
    const block = current();
    if (!block || locked(editor) || !flow.prose(block) || editing) return false;
    const name = block.binding?.field, field = fields.find(f => f.name === name);
    if (name && !field) return false;
    const source = name ? flow.valueOf(name) ?? block.binding.fallback ?? '' : block.text ?? block.content ?? '';
    let runs = typeof source === 'string' ? [{ text: source }] : paragraphRuns(source);
    const anchor = nodeFor(block.id)?.querySelector('p');
    // Two texts at once: a save would keep only one of them.
    if (!anchor || !runs || (!name && block.text != null && block.content != null)) {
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
    input.value = runs.map(run => run.text).join('');
    let words = input.value;
    link.type = 'url';
    link.placeholder = 'https://…';
    link.setAttribute('aria-label', 'Link URL');
    link.style.minWidth = '0';
    const note = doc.createElement('span');
    note.setAttribute('role', 'status');
    const value = () => !rich ? words : typeof source === 'string' ? portableParagraph(runs)
      : keptParagraph(source, runs);
    const peers = editor.section.blocks.filter(b => flow.prose(b) &&
      (b.id === block.id || (name && b.binding?.field === name)));
    const originals = peers.map(b => nodeFor(b.id)?.querySelector('p'));
    const preview = () => peers.forEach((b, i) => {
      const original = originals[i];
      if (!original) return;
      const shown = { ...b, text: undefined, content: value() };
      const next = buildProse(doc, shown, '');
      original.replaceChildren(...next.childNodes);
    });
    const finish = () => {
      form.remove();
      editing = null;
      peers.forEach((b, i) => {
        const shown = displayBlock(b, editor.values, fields);
        const next = buildProse(doc, shown, '');
        originals[i]?.replaceChildren(...next.childNodes);
      });
    };
    editing = { id: block.id, form, finish };
    const mark = (kind) => {
      if (kind === 'link') completeAddressBox(link);
      const { selectionStart: a, selectionEnd: b } = input;
      if (a === b) return void (note.textContent = 'Select words to format first.');
      // The rule of the link field on the page.
      if (kind === 'link' && link.value && fieldIssue('href', link.value)) {
        return void (note.textContent = 'Enter a valid link.');
      }
      try { runs = formatRuns(runs, a, b, kind, link.value); }
      catch (error) { note.textContent = error.message; return; }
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
    const apply = () => {
      if (!words.trim()) return void (note.textContent = 'Enter paragraph text.');
      try {
        if (flow.edit(block.id, value())) { form.remove(); editing = null; }
        else note.textContent = 'The editor refused the change.';
      } catch (error) { note.textContent = error.message; }
    };
    form.addEventListener('pointerdown', event => event.stopPropagation());
    form.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape') finish();
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') apply();
    });
    function button(label, action) {
      const item = createChromeButton(doc, label, action, true);
      item.setDisabled(false);
      return item.host;
    }
    form.append(input.parentElement);
    if (rich) form.append(button('Italic', () => mark('italic')), link.parentElement,
      button('Apply link', () => mark('link')));
    form.append(button('Apply paragraph', apply), button('Cancel paragraph', finish), note);
    anchor.after(form);
    input.focus();
    return true;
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
      // The paragraph is edited in place. This form stays for a field's words, and for links on a narrow window.
      edit.host.hidden = !block?.binding && paperState(doc) === 'ready' && !narrow();
      look.slot.setAttribute('aria-pressed', String(block?.tone === 'lead'));
      look.setDisabled(locked(editor) || control.hidden);
      edit.setDisabled(locked(editor) || control.hidden || (Boolean(block?.binding) &&
        !fields.some(f => f.name === block.binding.field)));
      if (editing && !editor.contains(editing.form)) editing = null;
      if (editing && editing.id !== block?.id) editing.finish();
    },
    destroy() {
      editing?.finish();
      editor.removeEventListener('agility-link-state', linkable);
      editor.removeEventListener('bp-agility:edit-block', request, true);
    },
  };
}
