// Keyboard actions shared by the inspection panels, proof results and popovers.
import { deepEqual, equal, ok, rejects } from 'node:assert/strict';
import { axProperty } from '../../judge/browser/ax-said.mjs';
import { settle } from '../../judge/browser/canvas-walk.mjs';
import { keyboard, SHIFT, until } from '../../test-support/dev-editor-tab.mjs';
import { HINT, keyboard as editingKeys, MOD, SEEN } from './keyboard-journey.mjs';
import { indexOf, named, operated, register } from './m3-inventory.mjs';
import { plantInk, readPaint, ring } from './m3-paint.mjs';

export async function current({ send }) {
  const { result } = await send('Runtime.evaluate', { expression: 'document.activeElement' });
  const { objectId } = result;
  const { nodes } = await send('Accessibility.getPartialAXTree', { objectId, fetchRelatives: false });
  return nodes[0];
}

export async function visit(tab, row, reading = undefined) {
  await settle(tab.evaluate);
  const node = await current(tab);
  const name = node.name?.value;
  ok(indexOf(row, node) !== undefined, 'unexpected control ' + name);
  deepEqual(await tab.evaluate(SEEN), [true, true, true], name + ' visible focus');
  const focus = await ring(tab, name);
  if (reading) reading.focus = focus;
  row.focus = Math.min(row.focus, focus);
  return node;
}

export async function painted(tab, row) {
  await settle(tab.evaluate);
  const state = await readPaint(tab, 'body');
  row.samples += state.samples;
  row.text = Math.min(row.text, state.text);
  row.boundary = Math.min(row.boundary, state.boundary);
  for (const key of ['preheader', 'inbox', 'terminal']) {
    if (state[key]) row[key] = Math.min(row[key] ?? Infinity, state[key]);
  }
  return state;
}

export function children(nodes, ...roots) {
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  for (const n of roots) for (const id of n.childIds ?? []) roots.push(byId.get(id));
  return named(roots);
}

// Select reports the requested value before committing it. Refuse the write, then require Enter
// to close the list and return to its own trigger. Reopen to reach each remaining choice.
async function choices(tab, row, trigger, pending) {
  const { press } = keyboard(tab);
  for (let i = 0; pending.size; i++) {
    if (i) {
      await press('Enter');
      await until(() => tab.evaluate("document.activeElement.matches('[role=option]')"), 'reopen listbox');
    }
    await press('Home');
    for (let j = 0; j < i; j++) await press('ArrowDown');
    const node = await visit(tab, row);
    equal(node.role.value, 'option');
    // Measure the option under keyboard focus, including the highlighted fill after moving off the selection.
    if (i < 2) {
      const { option } = await painted(tab, row);
      ok(option, 'no focused option text');
      if (!row.option) {
        await plantInk(tab, 'document.activeElement', /option: .+ below 7:1/, 'var(--ui-background)');
      }
      row.option = Math.min(row.option ?? Infinity, option);
    }
    ok(pending.delete(indexOf(row, node)), trigger.name.value + ' repeated or unreachable option');
    const already = await tab.evaluate(`(() => {
      const option = document.activeElement;
      window.changed = false;
      window.refuse = (e) => {
        window.changed = e.detail.reason === 'item-press';
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      window.picker.addEventListener('valuechange', window.refuse, true);
      return option.getAttribute('aria-selected') === 'true';
    })()`);
    await press('Enter');
    await until(async () => (await current(tab)).backendDOMNodeId === trigger.backendDOMNodeId, 'choose option');
    const changed = await tab.evaluate(`window.picker.removeEventListener('valuechange', window.refuse, true);
      window.changed`);
    ok(changed || already, node.name.value + ' not selected by Enter');
    operated(row, node);
  }
}

export async function popup(tab, row, trigger) {
  const { press } = keyboard(tab);
  const select = trigger.role.value === 'combobox';
  if (select) ok(await tab.evaluate("!!(window.picker = document.activeElement.closest('ui-select'))"));
  await press('Enter');
  const role = select ? 'listbox' : 'dialog';
  await until(() => tab.evaluate(`!!document.activeElement.closest('[role=${role}]')`), trigger.name.value);
  await painted(tab, row);
  const { nodes } = await tab.send('Accessibility.getFullAXTree');
  const panel = nodes.find((n) => !n.ignored && n.role.value === role);
  ok(panel?.name?.value?.trim(), 'unnamed ' + role + ' from ' + trigger.name.value);
  const controls = children(nodes, panel);
  const pending = register(row, controls);
  if (select) return choices(tab, row, trigger, pending);
  for (let i = 0; i < controls.length && pending.size; i++) {
    if (i) await press('Tab');
    const node = await visit(tab, row);
    if (!pending.delete(indexOf(row, node))) continue;
    if (node.role.value === 'radio') {
      // A switch in a menu, as Page layout: the arrow key chooses each and comes back to the first.
      for (let n = await tab.evaluate('document.activeElement.parentElement.childElementCount'); n > 1; n--) {
        await press('ArrowRight');
        const next = await visit(tab, row);
        equal(axProperty(next, 'checked'), 'true', next.name.value);
        pending.delete(indexOf(row, next));
        operated(row, next);
      }
      continue;
    }
    if (node.name.value === 'Reset') {
      // Reset closes the menu. What follows it there, as Live page in a narrow window, is tried first.
      const after = pending.size;
      for (let n = 0; n < after; n++) {
        await press('Tab');
        const next = await visit(tab, row);
        ok(pending.delete(indexOf(row, next)), next.name.value + ' after Reset');
        await exercise(tab, row, next);
        operated(row, next);
      }
      for (let n = 0; n < after; n++) await press('Tab', SHIFT);
      await resetDialog(tab, row);
      operated(row, node);
      deepEqual([...pending], [], 'More menu');
      await until(async () => (await current(tab)).backendDOMNodeId === trigger.backendDOMNodeId, 'return to More');
      return;
    }
    await exercise(tab, row, node);
    operated(row, node);
  }
  deepEqual([...pending], [], trigger.name.value + ' unreachable choices');
  await press('Escape');
  await until(async () => (await current(tab)).backendDOMNodeId === trigger.backendDOMNodeId, 'return from ' + role);
}

// Delete the real selection. Cancelling beforeinput here would leave the required-field error hidden.
async function validateHeading(tab, row, level) {
  const { press, type } = editingKeys(tab.send);
  const input = 'document.activeElement';
  const error = input + ".closest('ui-field').querySelector('[data-slot=field-error]')";
  await press('a', MOD);
  await press('Delete');
  equal(await tab.evaluate(input + '.value'), '');
  equal(await tab.evaluate(input + ".hasAttribute('data-invalid')"), true);
  const message = level ? 'Level must be 1 to 6.' : 'Heading cannot be empty.';
  equal(await tab.evaluate(error + '.innerText.trim()'), message);
  const state = await painted(tab, row);
  deepEqual(await tab.evaluate(HINT), [true, true], message + ' visible above the foot');
  ok(state.validation, 'missing ' + message);
  row.focus = Math.min(row.focus, await ring(tab, message));
  if (level) row.levelError = state.validation;
  else row.validation = state.validation;
  await plantInk(tab, error, level ? /Level must be 1 to 6\.: [0-9.]+ below 7:1/
    : /Heading cannot be empty\.: [0-9.]+ below 7:1/);
  const original = level ? '1' : 'Welcome';
  await type(original);
  equal(await tab.evaluate(input + '.value'), original);
  equal(await tab.evaluate(error + '.hidden'), true);
}

export async function inlineHeading(tab, row) {
  const { press } = keyboard(tab);
  await press('Enter');
  await settle(tab.evaluate);
  ok(await tab.evaluate("document.activeElement.matches('[data-block-id=h1] textarea[data-slot=agility-text]')"));
  equal(await tab.evaluate('document.activeElement.value'), 'Welcome');
  const box = await current(tab);
  equal(box.role.value, 'textbox');
  register(row, [box]);
  deepEqual(await tab.evaluate(SEEN), [true, true, true], 'inline Heading visible focus');
  const state = await painted(tab, row);
  ok(state.inlineFocus, 'missing inline focus measurement');
  row.inlineFocus = state.inlineFocus;
  row.focus = Math.min(row.focus, row.inlineFocus);

  // Plant the old inline override while the selected block still has its own shadows.
  await tab.evaluate("document.activeElement.style.boxShadow = 'none'");
  await rejects(readPaint(tab, 'body'), /inline Heading: no visible outline/);
  await press('Escape');
  equal(await tab.evaluate('document.activeElement.dataset.blockId'), 'h1', 'Esc returns to the heading');
  operated(row, box);
}

// Observe activation before destructive actions, external navigation, publishing or a saved edit.
export async function exercise(tab, row, node) {
  const { press } = keyboard(tab);
  const role = node.role.value, name = node.name.value;
  if (role === 'combobox') {
    await popup(tab, row, node);
  } else if (role === 'checkbox') {
    const before = axProperty(node, 'checked');
    for (const expected of [before === 'true' ? 'false' : 'true', before]) {
      await tab.key(' ', 'Space');
      equal(axProperty(await current(tab), 'checked'), expected, name);
    }
  } else if (role === 'textbox' && name === 'Heading'
    && await tab.evaluate("document.activeElement.value === 'Welcome'")) {
    await validateHeading(tab, row, false);
  } else if (role === 'spinbutton' && name === 'Level' && row.validation && !row.levelError) {
    equal(await tab.evaluate('document.activeElement.value'), '1');
    await validateHeading(tab, row, true);
  } else if (axProperty(node, 'readonly')) {
    await press('End');
    await press('Home', SHIFT);
    ok(await tab.evaluate('document.activeElement.selectionEnd > document.activeElement.selectionStart'), name);
  } else {
    const pressed = ['button', 'link'].includes(role);
    ok(pressed || ['searchbox', 'textbox', 'spinbutton'].includes(role), role + ' ' + name);
    const event = pressed ? 'click' : 'beforeinput';
    await tab.evaluate(`window.activated = false;
      document.activeElement.addEventListener('${event}', (e) => {
        window.activated = !e.defaultPrevented;
        e.preventDefault();
        e.stopImmediatePropagation();
      }, { capture: true, once: true })`);
    await press(pressed ? 'Enter' : '1');
    equal(await tab.evaluate('window.activated'), true, name + ' keyboard ' + event);
  }
}

// Reset closes More. On an unchanged starter it announces that there is nothing to reset.
async function resetDialog(tab, row) {
  const { press } = keyboard(tab);
  const rev = "document.querySelector('bp-agility').rev";
  const before = await tab.evaluate(rev);
  await press('Enter');
  await until(() => tab.evaluate(`document.querySelector('#reset-dialog').open ||
    document.querySelector('#reset-status').textContent.startsWith('Nothing to reset')`), 'Reset response');
  if (await tab.evaluate("document.querySelector('#reset-dialog').open")) {
    await until(() => tab.evaluate("!!document.activeElement.closest('ui-dialog-close')"), 'Reset focus');
    await painted(tab, row);
    const { nodes } = await tab.send('Accessibility.getFullAXTree');
    const dialog = nodes.find((n) => !n.ignored && n.role.value === 'dialog' && n.name.value.includes('Reset'));
    ok(dialog?.description?.value?.trim(), 'named Reset dialog with explanation');
    const pending = register(row, children(nodes, dialog));
    const cancel = await visit(tab, row);
    equal(cancel.name.value, 'Cancel');
    await press('Tab');
    const reset = await visit(tab, row);
    equal(reset.name.value, 'Reset');
    await exercise(tab, row, reset);
    operated(row, reset);
    await press('Tab', SHIFT);
    equal((await current(tab)).backendDOMNodeId, cancel.backendDOMNodeId);
    await press('Enter');
    operated(row, cancel);
    await until(() => tab.evaluate("!document.querySelector('#reset-dialog').open"), 'Reset cancelled');
    equal(pending.size, 2);
  }
  await painted(tab, row);
  equal(await tab.evaluate(rev), before);
}
