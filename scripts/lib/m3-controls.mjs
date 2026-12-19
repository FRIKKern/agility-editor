// Compare the controls Chrome exposes with the ones actually operated. A keyboard click on a link is
// observed before navigation, so no newsletter destination is opened and the next Tab stays on the page.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { axProperty } from '../../judge/browser/ax-said.mjs';
import { settle } from '../../judge/browser/canvas-walk.mjs';
import { keyboard, SHIFT, until } from '../../test-support/dev-editor-tab.mjs';
import { SEEN } from './keyboard-journey.mjs';
import { ring } from './m3-paint.mjs';

const CONTROL = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'slider', 'textbox', 'searchbox',
  'combobox', 'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'listbox']);

export function named(nodes) {
  const controls = nodes.filter((n) => !n.ignored && CONTROL.has(n.role.value));
  ok(controls.length > 0, 'no controls');
  for (const node of controls) match(node.name?.value ?? '', /\S/, 'unnamed ' + node.role.value);
  return controls;
}

export function inventory(controls) {
  const name = (node) => node.name.value;
  return { controls: controls.map(name), disabled: controls.filter((n) => axProperty(n, 'disabled')).map(name),
    operated: [], focus: Infinity };
}

async function current({ send }) {
  const { result } = await send('Runtime.evaluate', { expression: 'document.activeElement' });
  const { objectId } = result;
  const { nodes } = await send('Accessibility.getPartialAXTree', { objectId, fetchRelatives: false });
  return nodes[0];
}

async function visit(tab, row) {
  await settle(tab.evaluate);
  const node = await current(tab);
  const name = node.name?.value;
  ok(row.controls.includes(name), 'unexpected control ' + name);
  deepEqual(await tab.evaluate(SEEN), [true, true, true], name + ' visible focus');
  row.focus = Math.min(row.focus, await ring(tab, name));
  return node;
}

export async function activateLink(tab, row) {
  const node = await visit(tab, row);
  equal(node.role.value, 'link');
  await tab.evaluate(`window.followed = false;
    document.activeElement.addEventListener('click', (e) => {
      window.followed = e.isTrusted && !e.defaultPrevented;
      e.preventDefault();
    }, { once: true })`);
  await keyboard(tab).press('Enter');
  equal(await tab.evaluate('window.followed'), true, node.name.value);
  row.operated.push(node.name.value);
}

// Exercise every member of each roving group and restore the initial choice before continuing.
async function radios(tab, row, first) {
  const count = await tab.evaluate("document.activeElement.parentElement.querySelectorAll('[role=radio]').length");
  ok(count > 1);
  for (let i = 0; i < count; i++) {
    await keyboard(tab).press('ArrowRight');
    const node = await visit(tab, row);
    equal(node.role.value, 'radio');
    equal(axProperty(node, 'checked'), 'true', node.name.value);
    row.operated.push(node.name.value);
  }
  equal(row.operated.at(-1), first);
}

export async function enterCanvas(tab, row) {
  const { press } = keyboard(tab);
  for (let i = 0; i < row.controls.length; i++) {
    await press('Tab');
    if (await tab.evaluate('document.activeElement.dataset.blockId')) return;
    const node = await visit(tab, row);
    const name = node.name.value;
    if (node.role.value === 'link') {
      await activateLink(tab, row);
    } else if (node.role.value === 'radio') {
      await radios(tab, row, name);
    } else if (name === 'Width' || name === 'Grid guides') {
      const attribute = name === 'Width' ? 'ariaExpanded' : 'ariaPressed';
      const state = 'document.activeElement.' + attribute;
      const before = await tab.evaluate(state);
      await press('Enter');
      if (name === 'Width' && before === 'false') {
        await until(() => tab.evaluate("document.activeElement.matches('[role=radio]')"), 'Width opened');
        // The narrow toolbar starts collapsed. Include all the controls it reveals in the same tour.
        const { nodes } = await tab.send('Accessibility.getFullAXTree');
        const extra = named(nodes).filter((n) => n.role.value !== 'link' && !row.controls.includes(n.name.value));
        ok(extra.length, 'no width tools');
        row.controls.push(...extra.map((n) => n.name.value));
        row.operated.push(name);
        const chosen = await visit(tab, row);
        await radios(tab, row, chosen.name.value);
        continue;
      }
      equal(await tab.evaluate(state), String(before !== 'true'), name);
      await press('Enter');
      await settle(tab.evaluate);
      equal((await current(tab)).name.value, name);
      equal(await tab.evaluate(state), before);
      row.operated.push(name);
    } else if (name !== 'Check page') {
      const target = { More: 'Reset', '+ Block': 'Filter blocks', 'Canvas text Your own text': 'Your own text' };
      ok(target[name], 'no keyboard exercise for ' + name);
      await press('Enter');
      await until(async () => (await current(tab)).name?.value === target[name], name + ' opened');
      await press('Escape');
      await until(async () => (await current(tab)).name?.value === name, name + ' closed');
      row.operated.push(name);
    }
  }
  throw new Error('Tab did not reach the canvas');
}

export async function finishChrome(tab, row) {
  const { press } = keyboard(tab);
  for (const name of ['Go to Check page', 'Check page']) {
    equal((await visit(tab, row)).name.value, name);
    await press('Enter');
    row.operated.push(name);
  }
  await until(() => tab.evaluate(`(() => {
    const editor = document.querySelector('bp-agility');
    return editor.proofBundle?.rev === editor.rev;
  })()`), 'Check page produced a proof for the saved revision', 30000);
}

// Inventory the inspector afresh after selection. Its controls are reused across blocks. Walk when a new
// choice appears, including when a previously disabled control becomes available.
export async function inspectBlock(tab, row) {
  const { nodes } = await tab.send('Accessibility.getFullAXTree');
  const panel = nodes.find((n) => n.role.value === 'complementary' && n.name.value === 'Inspector');
  ok(panel, 'Inspector');
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const fields = nodes.find((n) => n.role.value === 'region' && n.name.value === 'Fill from a field');
  ok(fields, 'Fill from a field');
  const subtree = [panel, fields];
  for (const n of subtree) for (const id of n.childIds ?? []) subtree.push(byId.get(id));
  const controls = named(subtree);
  const pending = new Set();
  for (const node of controls) {
    const name = node.name.value;
    if (!row.controls.includes(name)) {
      row.controls.push(name);
      if (axProperty(node, 'disabled')) row.disabled.push(name);
    }
    if (name === 'Go to Check page' || axProperty(node, 'disabled') || row.operated.includes(name)) continue;
    row.disabled = row.disabled.filter((n) => n !== name);
    pending.add(name);
  }
  const { press } = keyboard(tab);
  let steps = 0;
  while (pending.size && steps < controls.length) {
    await press('Tab');
    steps++;
    const node = await visit(tab, row);
    const name = node.name.value;
    if (!pending.delete(name)) continue;
    await exercise(tab, node);
    row.operated.push(name);
  }
  deepEqual([...pending], [], 'inspector controls unreachable from the canvas');
  while (steps-- > 0) await press('Tab', SHIFT);
}

// Observe keyboard activation before the resulting edit reaches the saved page. In particular, never delete
// a block, leave a field changed or open a system file picker while measuring the remaining controls.
async function exercise(tab, node) {
  const { press } = keyboard(tab);
  const role = node.role.value, name = node.name.value;
  if (role === 'combobox') {
    await press('Enter');
    await until(async () => (await current(tab)).role.value === 'option', name + ' options');
    await press('Escape');
    await until(async () => (await current(tab)).name?.value === name, name + ' returned');
  } else if (role === 'checkbox') {
    const before = axProperty(node, 'checked');
    for (const expected of [before === 'true' ? 'false' : 'true', before]) {
      await tab.key(' ', 'Space');
      equal(axProperty(await current(tab), 'checked'), expected, name);
    }
  } else {
    ok(['button', 'textbox', 'spinbutton'].includes(role), role + ' ' + name);
    const event = role === 'button' ? 'click' : 'beforeinput';
    await tab.evaluate(`window.activated = false;
      document.activeElement.addEventListener('${event}', (e) => {
        window.activated = !e.defaultPrevented;
        e.preventDefault();
        e.stopImmediatePropagation();
      }, { capture: true, once: true })`);
    await press(role === 'button' ? 'Enter' : '1');
    equal(await tab.evaluate('window.activated'), true, name + ' keyboard ' + event);
  }
}
