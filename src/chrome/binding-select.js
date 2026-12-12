// The binding panel's selects (Document field, Field type) follow its state: their options, value and lock.

/** @typedef {{ value: string, label: string }} Option */
/**
 * @typedef {HTMLElement & {
 *   items: Option[], value: string | null, close?: () => void, api?: { close: () => void }
 * }} SelectPart
 */

/**
 * @param {SelectPart} select
 * @param {Option[]} options
 * @param {string | null} value
 * @param {boolean} locked
 * @param {boolean} changedBlock
 */
export function syncSelect(select, options, value, locked, changedBlock) {
  const disabled = locked || options.length === 0;
  if (disabled || changedBlock) {
    if (select.close) select.close();
    else select.api?.close();
  }
  const previous = select.items;
  const changed = previous?.length !== options.length || options.some(({ value, label }, i) =>
    value !== previous[i].value || label !== previous[i].label);
  if (changed) select.items = options;
  if (select.value !== value) {
    // BarkUI's select ignores value changes while disabled.
    select.removeAttribute('disabled');
    select.value = value;
  }
  select.toggleAttribute('disabled', disabled);
}
