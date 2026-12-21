// Each row owns one tab. Chrome's backend DOM ids distinguish repeated labels and survive AX refreshes.
// The recording uses their discovery indices, so no browser-specific ids have to be committed.
import { match, ok } from 'node:assert/strict';
import { axProperty } from '../../judge/browser/ax-said.mjs';

const CONTROL = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'slider', 'textbox', 'searchbox',
  'combobox', 'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'DisclosureTriangle']);

export function named(nodes) {
  const controls = nodes.filter((n) => !n.ignored && (CONTROL.has(n.role.value)
    || (n.role.value === 'region' && axProperty(n, 'focusable'))));
  ok(controls.length > 0, 'no controls');
  for (const node of controls) match(node.name?.value ?? '', /\S/, 'unnamed ' + node.role.value);
  return controls;
}

const ids = new WeakMap();

export function inventory(controls) {
  const row = { controls: [], disabled: [], operated: [], focus: Infinity };
  ids.set(row.controls, new Map());
  register(row, controls);
  return row;
}

export function indexOf(row, node) {
  const id = node.backendDOMNodeId;
  ok(id, 'control missing DOM identity');
  return ids.get(row.controls).get(id);
}

export function register(row, nodes) {
  const pending = new Set();
  for (const node of nodes) {
    const name = node.name?.value;
    match(name ?? '', /\S/, 'unnamed ' + node.role.value);
    let index = indexOf(row, node);
    if (index === undefined) {
      index = row.controls.length;
      ids.get(row.controls).set(node.backendDOMNodeId, index);
      row.controls.push(node.role.value === 'option' ? 'Option: ' + name : name);
      if (axProperty(node, 'disabled')) row.disabled.push(index);
    }
    if (axProperty(node, 'disabled') || row.operated.includes(index)) continue;
    row.disabled = row.disabled.filter((i) => i !== index);
    pending.add(index);
  }
  return pending;
}

export function operated(row, node) {
  const index = indexOf(row, node);
  ok(index !== undefined && !row.disabled.includes(index), 'unregistered or disabled ' + node.name.value);
  if (!row.operated.includes(index)) row.operated.push(index);
}
