import { deepActiveElement } from '../canvas/canvas-focus.js';
import { COMPOSING, markComposing } from '../canvas/composing.js';
import { askFirst } from '../canvas/open-box.js';
import { buildProse } from '../canvas/prose.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { displayBlock } from '../model/bound-display.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';
import { formatRuns, revise } from '../ops/paragraph-edit.js';
import { completeAddressBox } from './address-box.js';
import { createChromeButton } from './button.js';
import { locked } from './save-lock.js';
import { hasAddress } from './words-address.js';

const ADDRESS = 'Press Apply link, or clear the address.';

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
  /** The form that is open: `close` puts its words in the page as one step, and returns whether it could.
   * @type {{ id: string, form: HTMLElement, finish: () => void, close: (asked?: boolean) => boolean } | null} */
  let editing = null;
  /** Which page is open, by its Undo, as picture-page.js knows it. Another one never takes the words. */
  const page = () => /** @type {any} */ (editor)[STANDALONE_HISTORY]?.().prepare;
  // The author turns to something else, or the canvas is drawn anew. As an open text, the form then waits until a press
  // on the canvas is over, so the press's own drag isn't cut short, and never acts in the middle of a drawing.
  let pressed = false;
  const leave = () => {
    const was = editing, run = () => { if (was === editing && !pressed) was.close(); };
    // Leaving ends a letter that was being composed: its last form comes first.
    if (was) was.form.querySelector(`[${COMPOSING}]`) ? setTimeout(run) : queueMicrotask(run);
  };
  const press = event => {
    if (event.button || !event.target.closest?.('[data-slot=agility-canvas]') || !editing
      || editing.form.contains(event.target)) return;
    pressed = true;
    const win = doc.defaultView, heard = new win.AbortController(), { signal } = heard;
    const end = () => { heard.abort(); setTimeout(() => { pressed = false; leave(); }); };
    // The last two: nobody hears of the release.
    for (const type of ['pointerup', 'pointercancel', 'contextmenu']) {
      doc.addEventListener(type, end, { signal, capture: true });
    }
    win.addEventListener('blur', end, { signal });
  };
  editor.addEventListener('pointerdown', press, true);
  const forget = askFirst(editor, () => editing?.close(true) ?? true);
  function open() {
    const block = current();
    if (!block || locked(editor) || !flow.prose(block) || editing) return false;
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
    const opened = JSON.stringify(runs), from = page();
    markComposing(input);
    link.type = 'url';
    link.placeholder = 'https://…';
    link.setAttribute('aria-label', 'Link URL');
    link.style.minWidth = '0';
    const note = doc.createElement('span');
    note.setAttribute('role', 'status');
    const value = () => rich ? portableParagraph(runs) : words;
    const peers = editor.section.blocks.filter(b => flow.prose(b) &&
      (b.id === block.id || (name && b.binding?.field === name)));
    const shownAt = b => nodeFor(b.id)?.querySelector('p');
    const preview = () => peers.forEach(b => {
      const original = shownAt(b);
      if (!original) return;
      const shown = { ...b, text: undefined, content: value() };
      const next = buildProse(doc, shown, '');
      original.replaceChildren(...next.childNodes);
    });
    const finish = () => {
      form.remove();
      editing = null;
      peers.forEach(b => {
        const shown = displayBlock(flow.target(b.id) ?? b, editor.values, fields);
        const next = buildProse(doc, shown, '');
        shownAt(b)?.replaceChildren(...next.childNodes);
      });
    };
    let refused = '', linked = '';
    const say = text => { if (note.textContent !== text) note.textContent = text; };
    /** Whether an address is written that the chosen words don't have. Nobody guesses what it was for, or drops it. */
    const unfinished = () => rich && link.value !== linked
      && !hasAddress(runs, input.selectionStart, input.selectionEnd, link.value);
    /** `asked`: for something that waits when the words can't be put in the page. */
    const close = (asked = false) => {
      // The author is still in it, or only looks at another window.
      const here = form.contains(deepActiveElement(form)) || (form.isConnected && doc.hasFocus?.() === false);
      if (here && !asked && current()?.id === block.id) return false;
      if (page() !== from || !flow.target(block.id)) { finish(); return true; }
      const address = unfinished(), now = JSON.stringify(runs);
      if (!address && now === opened) { finish(); return true; }
      if (address) say(ADDRESS);
      else if (asked || refused !== now) apply();
      if (editing?.form !== form) return true;
      if (!address) refused = now;
      // A drawing took it away: it goes back to its paragraph, and stays until the words can be used.
      if (!form.isConnected) shownAt(block)?.after(form);
      if (asked) (address ? link : input).focus();
      return false;
    };
    editing = { id: block.id, form, finish, close };
    const mark = (kind) => {
      if (kind === 'link') completeAddressBox(link);
      const { selectionStart: a, selectionEnd: b } = input;
      if (a === b) return void (note.textContent = 'Select words to format first.');
      try { runs = formatRuns(runs, a, b, kind, link.value); }
      catch (error) { note.textContent = error.message; return; }
      if (kind === 'link') linked = link.value;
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
    link.addEventListener('input', () => {
      if (note.textContent !== ADDRESS || unfinished()) return;
      say('');
      refused = ''; // What else is wrong is said again.
    });
    /** What the author asks for with the button or Ctrl+Enter. */
    const applyNow = () => {
      if (!unfinished()) return apply();
      say(ADDRESS);
      link.focus();
    };
    const apply = () => {
      if (!words.trim()) return void (note.textContent = 'Enter paragraph text.');
      try {
        if (flow.edit(block.id, value())) { form.remove(); editing = null; }
        else note.textContent = 'The editor refused the change.';
      } catch (error) { note.textContent = error.message; }
    };
    form.addEventListener('pointerdown', event => event.stopPropagation());
    // A press on a button here leaves the caret and the selection in the words, and is no turn to something else.
    form.addEventListener('mousedown', event => {
      if (!(/** @type {Element} */ (event.target).closest('input, textarea'))) event.preventDefault();
    });
    form.addEventListener('focusout', event => {
      if (!form.contains(/** @type {Node} */ (event.relatedTarget))) leave();
    });
    form.addEventListener('keydown', event => {
      event.stopPropagation();
      // Escape and Enter belong to a letter that is being composed (229: Safari).
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') finish();
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') applyNow();
    });
    function button(label, action) {
      const item = createChromeButton(doc, label, action, true);
      item.setDisabled(false);
      return item.host;
    }
    form.append(input.parentElement);
    if (rich) form.append(button('Italic', () => mark('italic')), link.parentElement,
      button('Apply link', () => mark('link')));
    form.append(button('Apply paragraph', applyNow), button('Cancel paragraph', finish), note);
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
      look.setDisabled(locked(editor) || control.hidden);
      edit.setDisabled(locked(editor) || control.hidden || (Boolean(block?.binding) &&
        !fields.some(f => f.name === block.binding.field)));
      if (editing && (editing.id !== block?.id || !editor.contains(editing.form))) leave();
    },
    destroy() {
      editing?.finish();
      forget();
      editor.removeEventListener('pointerdown', press, true);
      editor.removeEventListener('bp-agility:edit-block', request, true);
    },
  };
}
