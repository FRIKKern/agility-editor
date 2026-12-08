import { blockLabel } from '../canvas/grid.js';
import { fieldPath, isRecord } from '../model/binding.js';
import { BLOCK_CONTRACTS, planTurnInto } from '../model/contracts.js';
import { createChromeButton } from './button.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../ops/move-block.js').MoveBlockOp} MoveBlockOp */
/** @typedef {import('../ops/turn-into.js').TurnIntoOp} TurnIntoOp */
/** @typedef {{ value: string, label: string }} Option */
/** @typedef {HTMLElement & { items: Option[], value: string | null, close?: () => void }} SelectPart */
/** @typedef {{ section: Section | null, selected?: readonly string[], readOnly?: boolean }} LayersState */

const FIELD_LABELS = {
  align: 'Text alignment', alt: 'Alt text', binding: 'Data binding', child: 'Image content',
  cite: 'Citation URL', href: 'Link URL', label: 'Link text', src: 'Image URL', slots: 'Content slots',
};

/** @param {string} text */
const sentenceCase = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** @param {string} path */
function fieldLabel(path) {
  const key = path.split('.').at(-1);
  if (Object.hasOwn(FIELD_LABELS, key)) return FIELD_LABELS[key];
  if (!/^[a-z][a-z\d_-]*$/i.test(key)) return 'Additional field';
  const words = key.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
  return sentenceCase(words.toLowerCase().trim());
}

/** @param {Block} block @param {string} path */
function hasField(block, path) {
  /** @type {unknown} */ let current = block;
  for (const key of path.split('.')) {
    const field = isRecord(current) && Object.getOwnPropertyDescriptor(current, key);
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) return false;
    current = field.value;
  }
  return true;
}

/** @param {Block | undefined} block @param {string | undefined} section */
function conversions(block, section) {
  /** @type {Map<string, TurnIntoOp>} */ const plans = new Map();
  if (!block?.id || !Object.hasOwn(BLOCK_CONTRACTS, block.type)) return plans;
  for (const [type, { fields }] of Object.entries(BLOCK_CONTRACTS)) {
    if (type === block.type) continue;
    /** @type {Record<string, string>} */
    const map = Object.fromEntries(fields.filter((path) => hasField(block, path)).map((path) => [path, path]));
    if (block.type === 'heading' && fields.includes('text') && !map.text && hasField(block, 'heading')) {
      map.heading = 'text';
    }
    const plan = planTurnInto(block, type, map);
    if (Object.keys(map).length || Object.hasOwn(plan.fields, 'binding')) {
      plans.set(type, { op: 'turn-into', section, id: block.id, type, map, drops: plan.drops });
    }
  }
  return plans;
}

/**
 * The caller owns selection and applies edit requests, then syncs the panel with the resulting state.
 * @param {Document} doc
 * @param {{ onSelect: (ids: string[]) => void, onOp: (op: TurnIntoOp | MoveBlockOp) => void }} options
 */
export function createLayersPanel(doc, { onSelect, onOp }) {
  const panel = doc.createElement('section');
  panel.dataset.slot = 'agility-layers-panel';
  panel.setAttribute('aria-label', 'Layers');
  const list = doc.createElement('ol');
  list.dataset.slot = 'agility-layers-list';
  const empty = doc.createElement('p');
  empty.dataset.slot = 'agility-layers-empty';
  empty.textContent = 'No blocks in this section.';

  /** @type {{ id: string, index: number } | undefined} */ let moveTarget;
  /** @param {number} offset */
  function move(offset) {
    if (moveTarget) onOp({ op: 'move-block', id: moveTarget.id, to: moveTarget.index + offset });
  }
  const earlier = createChromeButton(doc, 'Move earlier', () => move(-1));
  const later = createChromeButton(doc, 'Move later', () => move(1));

  const conversion = doc.createElement('div');
  conversion.hidden = true;
  const select = /** @type {SelectPart} */ (doc.createElement('ui-select'));
  select.dataset.slot = 'select';
  select.setAttribute('aria-label', 'Convert block to');
  select.setAttribute('disabled', '');
  const trigger = doc.createElement('ui-select-trigger');
  const triggerSlot = doc.createElement('span');
  triggerSlot.dataset.slot = 'select-trigger';
  triggerSlot.setAttribute('aria-label', 'Convert block to');
  const value = doc.createElement('ui-select-value');
  value.setAttribute('placeholder', 'Choose a block type');
  triggerSlot.append(value);
  trigger.append(triggerSlot);
  select.append(trigger);

  /** @type {Map<string, TurnIntoOp>} */ let plans = new Map();
  let locked = true;
  const chosenPlan = () => plans.get(select.value);
  const turn = createChromeButton(doc, 'Turn into', () => {
    const plan = chosenPlan();
    if (plan && !locked) onOp(structuredClone(plan));
  });
  const losses = doc.createElement('p');
  losses.setAttribute('aria-live', 'polite');
  conversion.append(select, turn.host, losses);
  panel.append(list, empty, earlier.host, later.host, conversion);

  function syncTurn() {
    const plan = chosenPlan();
    const labels = plan?.drops.map(fieldLabel) ?? [];
    let message = '';
    if (labels.length === 1) message = `Converting removes ${labels[0]}.`;
    if (labels.length > 1) message = `Converting removes: ${labels.join(', ')}.`;
    if (losses.textContent !== message) losses.textContent = message;
    turn.setDisabled(locked || !plan);
  }

  // BarkUI dispatches valuechange before it commits the next value.
  select.addEventListener('valuechange', () => queueMicrotask(syncTurn));

  /** @type {Map<string, ReturnType<typeof createRow>>} */ const rows = new Map();
  /** @type {string | undefined} */ let sectionId;
  /** @type {Block | undefined} */ let currentBlock;

  /** @param {string} id */
  function createRow(id) {
    const item = doc.createElement('li');
    const button = createChromeButton(doc, id, () => {
      if (rows.get(id) === row) onSelect([id]);
    });
    button.host.dataset.blockId = id;
    button.setDisabled(false);
    const metadata = doc.createElement('span');
    item.append(button.host, metadata);
    const row = { item, button, metadata };
    return row;
  }

  /** @param {Block[]} blocks @param {readonly string[]} selected */
  function syncRows(blocks, selected) {
    const ids = new Set(blocks.map(({ id }) => id));
    const selection = new Set(selected);
    for (const [id, { item }] of rows) {
      if (ids.has(id)) continue;
      item.remove();
      rows.delete(id);
    }
    // Seam 1 rule 8: section block order is reading order.
    for (const [index, block] of blocks.entries()) {
      const row = rows.get(block.id) ?? createRow(block.id);
      rows.set(block.id, row);
      const { item, button, metadata } = row;
      const label = blockLabel(block);
      if (button.slot.textContent !== label) {
        button.host.setAttribute('aria-label', label);
        button.slot.textContent = label;
      }
      const path = isRecord(block.binding) && fieldPath(block.binding.field);
      const detail = ` · ${block.type}${path ? ` · doc.${path.join('.')}` : ''}`;
      if (metadata.textContent !== detail) metadata.textContent = detail;
      const active = selection.has(block.id);
      if (active) button.slot.dataset.variant = 'solid';
      else delete button.slot.dataset.variant;
      for (const node of [button.host, button.slot]) {
        node.toggleAttribute('data-selected', active);
        if (active) node.setAttribute('aria-current', 'true');
        else node.removeAttribute('aria-current');
      }
      if (list.children[index] !== item) list.insertBefore(item, list.children[index] ?? null);
    }
  }

  /** @param {LayersState} state */
  function sync({ section, selected = [], readOnly = false }) {
    const blocks = section?.blocks ?? [];
    const id = selected[0];
    const index = selected.length === 1 ? blocks.findIndex((block) => block.id === id) : -1;
    const block = index >= 0 && blocks.findLastIndex((block) => block.id === id) === index ? blocks[index] : undefined;
    const changedSection = section?.id !== sectionId;
    const changedBlock = changedSection || block?.id !== currentBlock?.id || block?.type !== currentBlock?.type;
    sectionId = section?.id;
    currentBlock = block;
    if (changedSection) {
      list.replaceChildren();
      rows.clear();
    }
    syncRows(blocks, selected);
    empty.hidden = blocks.length > 0;
    moveTarget = block && !readOnly ? { id, index } : undefined;
    earlier.setDisabled(!moveTarget || index === 0);
    later.setDisabled(!moveTarget || index === blocks.length - 1);

    plans = conversions(block, sectionId);
    conversion.hidden = plans.size === 0;
    locked = readOnly || conversion.hidden;
    if (locked || changedBlock) select.close?.();
    const options = [...plans.keys()].map((type) => ({ value: type, label: sentenceCase(type) }));
    if (select.items?.length !== options.length || options.some(({ value }, i) => value !== select.items[i].value)) {
      select.items = options;
    }
    const next = !changedBlock && chosenPlan() ? select.value : null;
    if (select.value !== next) {
      select.removeAttribute('disabled');
      select.value = next;
    }
    select.toggleAttribute('disabled', locked);
    syncTurn();
  }

  return { panel, sync };
}
