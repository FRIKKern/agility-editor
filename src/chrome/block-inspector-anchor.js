// The heading's Link target field, with a name suggested from its words, and the Action's list of headings to link
// to. Picking a heading writes its `#name` into Link URL and applies it, as leaving the field does.
import { headingWords } from '../model/block-words.js';
import { anchorIssue, headingTargets, suggestAnchor, uniqueAnchors } from '../model/heading-anchor.js';
import { ownList, ownRecord } from '../model/own-data.js';
import { headingWords as readerHeadingWords, liveReaderBlock } from '../model/reader-words.js';
import { createChromeButton } from './button.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ sectionId?: string, blocks: readonly Block[] }} LinkPage */
/** @typedef {import('./binding-select.js').SelectPart} SelectPart */

export const PICKER_LABEL = 'Link to a heading';
const NONE = 'No heading has a link target yet. Choose a heading and give it one to list it here.';
const UNSEEN = 'To appear here, a heading needs a link target and words readers can see.';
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
  use.slot.dataset.variant = 'outline';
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
  let items = /** @type {{ value: string, label: string }[]} */ ([]);
  const trigger = /** @type {HTMLElement} */ (select.querySelector('button[data-slot="select-trigger"]'));
  // After a temporary lock, restore lost focus to the picker or, if it emptied, to Link URL.
  let held = false;
  const syncPicker = (emptied = false) => {
    const value = linked(), disabled = href.readOnly || !items.length;
    const active = select.ownerDocument?.activeElement;
    const focused = disabled && active && (active === trigger || select.contains(active));
    const move = focused && emptied && !href.readOnly;
    if (focused) held = href.readOnly;
    // The last heading can stay gone. Close the list before its focused option disappears.
    if (move && trigger.getAttribute('aria-expanded') === 'true') {
      if (select.close) select.close();
      else select.api?.close();
    }
    syncSelect(select, items, items.some((item) => item.value === value) ? value : null, disabled);
    const now = doc.activeElement;
    if (move && (!now || now === doc.body || select.contains(now))) href.focus();
    if (!href.readOnly && held) {
      held = false;
      if ((!active || active === doc.body) && (!now || now === doc.body)) (items.length ? trigger : href).focus();
    }
  };
  href.addEventListener('input', () => syncPicker());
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
    /** @param {Block | null} next @param {boolean} locked
     * @param {import('../model/bound-display.js').FieldTitles} [fields] @param {object} [values] */
    sync(next, locked, fields, values) {
      const same = next?.id === block?.id, hadTargets = same && items.length > 0;
      if (!same) held = false;
      block = next;
      const { sectionId, blocks } = page();
      const words = block?.type === 'heading' ? String(headingWords(block) ?? '') : '';
      suggestion = words ? suggestAnchor(words, blocks, sectionId, block.id) : '';
      offerLocked = locked;
      offer();
      // A heading readers miss still reserves its name in the editor.
      const names = block?.type === 'action' ? uniqueAnchors(blocks, sectionId) : null;
      items = [];
      if (names?.size) {
        const shown = ownList(blocks).items.map(ownRecord).filter((b) => b.type === 'heading')
          .map((b) => liveReaderBlock(b, fields, values)).filter(Boolean);
        items = headingTargets(shown.map((b) => ({ ...b, heading: readerHeadingWords(b) })))
          .filter(({ slug }) => names.has(slug))
          .map(({ slug, words }) => ({ value: slug, label: `${words} (#${slug})` }));
      }
      const hint = items.length ? SOME : names?.size ? UNSEEN : NONE;
      if (note.textContent !== hint) note.textContent = hint;
      syncPicker(hadTargets && !items.length);
    },
  };
}
