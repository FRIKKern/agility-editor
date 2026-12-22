// The heading's Link target field, with a name suggested from its words, and the Action's list of headings to link
// to. Picking a heading writes its `#name` into Link URL and applies it, as leaving the field does.
import { headingWords } from '../model/block-words.js';
import { anchorIssue, headingTargets, suggestAnchor, uniqueAnchors } from '../model/heading-anchor.js';
import { createChromeButton } from './button.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ sectionId?: string, blocks: readonly Block[] }} LinkPage */
/** @typedef {HTMLElement & { items?: { value: string, label: string }[], value?: string | null }} SelectPart */

export const PICKER_LABEL = 'Link to a heading';
const NONE = 'No heading has a link target yet. Give one a link target in its Block content to list it here.';
const SOME = 'Sets Link URL to the heading’s #name.';

const PICKER = `<ui-field data-slot="field">
  <ui-field-label data-slot="field-label">${PICKER_LABEL}</ui-field-label>
  <ui-select data-slot="select" aria-label="${PICKER_LABEL}" disabled>
    <ui-select-trigger>
      <button data-slot="select-trigger" type="button" aria-label="${PICKER_LABEL}"
        style="min-inline-size:0;block-size:auto;min-block-size:calc(var(--ui-spacing)*9);
        padding-block:var(--ui-spacing)">
        <ui-select-value placeholder="Choose a heading" style="min-inline-size:0;overflow-wrap:anywhere"
        ></ui-select-value>
      </button>
    </ui-select-trigger>
    <template>
      <ui-select-content style="box-sizing:border-box;inline-size:var(--anchor-width);overflow-wrap:anywhere"
      ></ui-select-content>
    </template>
  </ui-select>
  <ui-field-description data-slot="field-description"></ui-field-description>
</ui-field>`;

/** @param {SelectPart} select @param {{ value: string, label: string }[]} items @param {string | null} value
 * @param {boolean} disabled */
function syncSelect(select, items, value, disabled) {
  const previous = select.items;
  if (!previous || previous.length !== items.length || items.some((item, i) =>
    item.value !== previous[i].value || item.label !== previous[i].label)) select.items = items;
  if (select.value !== value) {
    // BarkUI's select ignores value changes while disabled.
    select.toggleAttribute('disabled', false);
    select.value = value;
  }
  select.toggleAttribute('disabled', disabled);
}

/**
 * @param {Document} doc @param {HTMLElement} panel
 * @param {{ page?: () => LinkPage, submit: () => unknown }} options
 */
export function createAnchorTools(doc, panel, { page: linkPage, submit }) {
  const heading = /** @type {HTMLElement} */ (panel.querySelector('div[data-block-type="heading"]'));
  const anchor = /** @type {HTMLInputElement} */ (heading.querySelector('input[name="anchor"]'));
  const action = /** @type {HTMLElement} */ (panel.querySelector('div[data-block-type="action"]'));
  const href = /** @type {HTMLTextAreaElement} */ (action.querySelector('textarea[name="href"]'));
  const Input = doc.defaultView?.Event ?? Event;
  /** @type {Block | null} */ let block = null;
  /** The page the inspector edits; without one, the selected block alone. @returns {LinkPage} */
  const page = () => linkPage?.() ?? { blocks: block ? [block] : [] };
  let suggestion = '';

  const use = createChromeButton(doc, 'Use suggested link target', () => {
    anchor.value = suggestion;
    anchor.dispatchEvent(new Input('input', { bubbles: true }));
    anchor.focus();
  }, true);
  Object.assign(use.slot.dataset, { variant: 'outline', size: 'sm' });
  // In a div, as the field's other button is, the button keeps to its words instead of the field's width.
  const wrap = doc.createElement('div');
  wrap.append(use.host);
  anchor.closest('ui-field')?.append(wrap);
  let offerLocked = true;
  const offer = () => {
    const shown = !offerLocked && !anchor.readOnly && !anchor.value && Boolean(suggestion);
    use.host.hidden = wrap.hidden = !shown;
    use.setDisabled(!shown);
    use.host.setAttribute('aria-label', `Use #${suggestion} as the link target`);
    use.slot.textContent = `Use #${suggestion}`;
  };
  anchor.addEventListener('input', offer);

  const parsed = new DOMParser().parseFromString(PICKER, 'text/html');
  const field = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const select = /** @type {SelectPart} */ (field.querySelector('ui-select'));
  const note = /** @type {HTMLElement} */ (field.querySelector('ui-field-description'));
  action.append(field);

  const linked = () => /^#/.test(href.value) ? href.value.slice(1) : null;
  const targets = () => {
    const { sectionId, blocks } = page();
    const names = uniqueAnchors(blocks, sectionId);
    return headingTargets(blocks).filter(({ slug }) => names.has(slug))
      .map(({ slug, words }) => ({ value: slug, label: `${words} (#${slug})` }));
  };
  let items = /** @type {{ value: string, label: string }[]} */ ([]);
  const trigger = /** @type {HTMLElement} */ (select.querySelector('button[data-slot="select-trigger"]'));
  // A save locks the editor for a moment. A disabled list loses focus, so it takes it back when the lock lifts.
  let held = false;
  const syncPicker = () => {
    const value = linked(), disabled = href.readOnly || !items.length;
    const active = select.ownerDocument?.activeElement;
    if (disabled && active && (active === trigger || select.contains(active))) held = true;
    syncSelect(select, items, items.some((item) => item.value === value) ? value : null, disabled);
    if (!disabled && held) {
      held = false;
      if (!active || active === select.ownerDocument.body) trigger.focus();
    }
  };
  href.addEventListener('input', syncPicker);
  // BarkUI reports a select change before committing its value.
  select.addEventListener('valuechange', () => queueMicrotask(() => {
    const value = select.value;
    if (!value || href.readOnly || linked() === value) return;
    href.value = `#${value}`;
    href.dispatchEvent(new Input('input', { bubbles: true }));
    submit();
  }));

  return {
    /** A link target another heading or the page already uses. @param {string} key @param {string} value */
    issue(key, value) {
      if (key !== 'anchor' || !block) return '';
      const { sectionId, blocks } = page();
      return anchorIssue(value, blocks, sectionId, block.id);
    },
    /** @param {Block | null} next @param {boolean} locked */
    sync(next, locked) {
      if (next?.id !== block?.id) held = false;
      block = next;
      const { sectionId, blocks } = page();
      // The page's blocks have the words the author sees; `next` still holds those from before a field filled it.
      const own = blocks.find(({ id }) => id === block?.id) ?? block;
      const words = own?.type === 'heading' ? String(headingWords(own) ?? '') : '';
      suggestion = words ? suggestAnchor(words, blocks, sectionId, block.id) : '';
      offerLocked = locked;
      offer();
      items = block?.type === 'action' ? targets() : [];
      if (note.textContent !== (items.length ? SOME : NONE)) note.textContent = items.length ? SOME : NONE;
      syncPicker();
    },
  };
}
