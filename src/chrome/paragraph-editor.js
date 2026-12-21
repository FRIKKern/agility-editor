import { buildProse } from '../canvas/prose.js';
import { displayBlock } from '../model/bound-display.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';
import { safeActionUrl } from '../model/page-url.js';
import { createChromeButton } from './button.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
/** Preserve marks on either side of an input edit and inherit marks from the insertion point.
 * @param {Run[]} runs @param {number} start @param {number} end */
function slice(runs, start, end) {
  let offset = 0;
  return runs.flatMap(run => {
    const at = offset;
    offset += run.text.length;
    const text = run.text.slice(Math.max(0, start - at), Math.max(0, end - at));
    return text ? [{ ...run, text }] : [];
  });
}

function revise(runs, before, after) {
  let first = 0, back = 0;
  while (first < before.length && before[first] === after[first]) first++;
  while (back < Math.min(before.length, after.length) - first && before.at(-back - 1) === after.at(-back - 1)) back++;
  const left = slice(runs, 0, first), right = slice(runs, before.length - back, before.length);
  const text = after.slice(first, after.length - back);
  const style = slice(runs, first, first + 1)[0] ?? left.at(-1);
  return [...left, ...(text ? [{ ...style, text }] : []), ...right];
}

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
    if (!block || editor.readOnly) return;
    const tone = block.tone === 'lead' ? 'body' : 'lead';
    editor.apply({ op: 'paragraph-content', id: block.id, tone: true, set: { tone } }, 'Changed paragraph style');
  }, true);
  const hint = doc.createElement('span');
  hint.setAttribute('role', 'status');
  control.append(edit.host, look.host, hint);
  panel.append(control);
  const nodeFor = id => [...editor.querySelectorAll('[data-block-id]')]
    .find(n => n.getAttribute('data-block-id') === id);
  let editing;
  function open() {
    const block = current();
    if (!block || editor.readOnly || !flow.prose(block) || editing) return false;
    const name = block.binding?.field, field = fields.find(f => f.name === name);
    if (name && !field) return false;
    const source = name ? flow.valueOf(name) ?? block.binding.fallback ?? '' : block.text ?? block.content ?? '';
    let runs = typeof source === 'string' ? [{ text: source }] : paragraphRuns(source);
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
    input.value = runs.map(run => run.text).join('');
    let words = input.value;
    link.type = 'url';
    link.placeholder = 'https://…';
    link.setAttribute('aria-label', 'Link URL');
    link.style.minWidth = '0';
    const note = doc.createElement('span');
    note.setAttribute('role', 'status');
    const value = () => rich ? portableParagraph(runs) : words;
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
      const { selectionStart: a, selectionEnd: b } = input;
      if (a === b) return void (note.textContent = 'Select words to format first.');
      if (kind === 'link' && link.value && !safeActionUrl(link.value))
        return void (note.textContent = 'Enter a valid link.');
      const part = slice(runs, a, b);
      const italic = !part.every(run => run.italic);
      for (const run of part) {
        if (kind === 'italic') run.italic = italic;
        else run.href = link.value;
      }
      runs = [...slice(runs, 0, a), ...part, ...slice(runs, b, words.length)];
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
      look.slot.setAttribute('aria-pressed', String(block?.tone === 'lead'));
      look.setDisabled(editor.readOnly || control.hidden);
      edit.setDisabled(editor.readOnly || control.hidden || (Boolean(block?.binding) &&
        !fields.some(f => f.name === block.binding.field)));
      if (editing && !editor.contains(editing.form)) editing = null;
      if (editing && editing.id !== block?.id) editing.finish();
    },
    destroy() { editing?.finish(); editor.removeEventListener('bp-agility:edit-block', request, true); },
  };
}
