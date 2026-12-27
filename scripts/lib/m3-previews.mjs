// Enter the preview from the surface switch. The two widths, dark-mode switch and terminal widths
// redraw diagnostics, so inventory the resulting controls once the original choices are restored.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { axProperty } from '../../judge/browser/ax-said.mjs';
import { settle } from '../../judge/browser/canvas-walk.mjs';
import { keyboard, SHIFT, until } from '../../test-support/dev-editor-tab.mjs';
import { children, current, exercise, painted, visit } from './m3-actions.mjs';
import { indexOf, operated, register } from './m3-inventory.mjs';
import { ring } from './m3-focus.mjs';
import { mailContent, mailText } from './m3-mail.mjs';

const idle = (tab) => until(() => tab.evaluate(
  "!document.querySelector('[data-slot=agility-surface-parity]').hasAttribute('aria-busy')"), 'preview differences');

async function controls(tab, name, role = 'region') {
  const { nodes } = await tab.send('Accessibility.getFullAXTree');
  const panel = nodes.find((n) => !n.ignored && n.role.value === role && n.name.value === name);
  ok(panel, 'missing ' + name);
  return children(nodes, panel);
}

async function fullSize(tab, row) {
  const { press } = keyboard(tab);
  await press('Enter');
  await until(() => tab.evaluate("!!document.activeElement.closest('ui-dialog-close')"), 'email dialog');
  await painted(tab, row);
  const buttons = await controls(tab, 'Email preview at 100%', 'dialog');
  register(row, buttons);
  const close = await visit(tab, row);
  await press('Tab');
  const region = await visit(tab, row);
  equal(region.name.value, 'Full-size email content');
  await scrollRegion(tab);
  operated(row, region);
  await press('Tab', SHIFT);
  equal((await current(tab)).backendDOMNodeId, close.backendDOMNodeId);
  await press('Enter');
  operated(row, close);
  await until(() => tab.evaluate("document.activeElement.dataset.slot === 'dialog-trigger'"), 'return from dialog');
}

async function scrollRegion(tab) {
  const { press } = keyboard(tab);
  const axis = await tab.evaluate(`(() => {
    const el = document.activeElement;
    return el.scrollHeight > el.clientHeight ? 'Top' : el.scrollWidth > el.clientWidth ? 'Left' : '';
  })()`);
  if (!axis) return;
  const position = () => tab.evaluate('document.activeElement.scroll' + axis);
  const before = await position();
  await press(axis === 'Top' ? 'ArrowDown' : 'ArrowRight');
  await until(async () => await position() > before, 'keyboard preview scroll', 1500);
}

async function toggle(tab, row, attr) {
  const { press } = keyboard(tab);
  for (const expected of [true, false]) {
    await press('Enter');
    const value = await tab.evaluate('document.activeElement.' + attr);
    equal(String(value), String(expected), attr);
    await painted(tab, row);
  }
}

async function widths(tab, row, panel) {
  const { press } = keyboard(tab);
  for (const count of panel === 'Email preview' ? [2, 2] : [3]) {
    if (panel === 'Terminal preview') {
      // Enter puts us in the frame. Its two navigation buttons come between it and the width switch.
      for (let i = 0; i < 3; i++) {
        await press('Tab', SHIFT);
        if (await tab.evaluate("document.activeElement.matches('#tui-preview [role=radio]')")) break;
      }
      equal(await tab.evaluate("document.activeElement.matches('#tui-preview [role=radio]')"), true, panel);
    } else await press('Tab');
    const group = (await controls(tab, panel)).filter((n) => n.role.value === 'radio');
    register(row, group);
    const first = await visit(tab, row);
    for (let i = 0; i < count; i++) {
      await press('ArrowRight');
      const node = await visit(tab, row);
      equal(axProperty(node, 'checked'), 'true', node.name.value);
      operated(row, node);
      await idle(tab);
      await painted(tab, row);
      if (node.name.value === 'On' || node.name.value === 'Off') await mailText(tab, row);
    }
    equal((await current(tab)).backendDOMNodeId, first.backendDOMNodeId);
  }
}

async function nextBlock(tab, row, panel) {
  const { press } = keyboard(tab);
  const id = () => tab.evaluate("document.querySelector('#tui-preview pre').dataset.focusBlock");
  const before = await id();
  await press('Enter');
  await painted(tab, row);
  ok(await id() !== before, 'Next block');
  register(row, await controls(tab, panel));
  await press('Tab', SHIFT);
  const previous = await visit(tab, row);
  equal(previous.name.value, 'Previous block');
  await press('Enter');
  equal(await id(), before, 'Previous block');
  operated(row, previous);
  if (await tab.evaluate("!document.activeElement.closest('#tui-preview')")) await press('Tab');
}

export async function preview(tab, row, trigger) {
  const { press } = keyboard(tab);
  const name = trigger.name.value + ' preview';
  await press('Enter');
  const terminal = name === 'Terminal preview';
  const entry = terminal ? '#tui-preview pre' : '#mail-preview h2';
  await until(() => tab.evaluate(`document.activeElement.matches('${entry}')`), name);
  await idle(tab);
  await painted(tab, row);
  const entryName = terminal ? 'Rendered terminal preview' : name;
  equal((await current(tab)).name.value, entryName);
  row.focus = Math.min(row.focus, await ring(tab, entryName));
  await widths(tab, row, name);
  const pending = register(row, await controls(tab, name));
  const block = 'document.activeElement.dataset.focusBlock';
  for (let i = 0; pending.size && i < 60; i++) {
    await press('Tab');
    await settle(tab.evaluate);
    const node = await current(tab);
    const label = node.name?.value;
    if (await tab.evaluate(block) && !pending.has(indexOf(row, node))) continue;
    if (label === 'Next block' && row.operated.includes(indexOf(row, node))) continue;
    ok(pending.delete(indexOf(row, node)), 'unexpected ' + name + ' stop ' + label);
    await visit(tab, row);
    if (label === 'Open at 100%') await fullSize(tab, row);
    else if (label === 'Load images') await toggle(tab, row, 'ariaPressed');
    else if (label === 'View HTML source') await toggle(tab, row, 'ariaExpanded');
    else if (node.role.value === 'DisclosureTriangle') await toggle(tab, row, 'parentElement.open');
    else if (label === 'Email content preview') {
      await scrollRegion(tab);
      await mailContent(tab, row);
    } else if (label === 'Next block') await nextBlock(tab, row, name);
    else if (label === 'Rendered terminal preview') {
      const first = await tab.evaluate(block);
      await press('ArrowDown');
      ok(await tab.evaluate(block) !== first, 'terminal arrow');
      await press('ArrowUp');
      equal(await tab.evaluate(block), first);
    } else await exercise(tab, row, node);
    operated(row, node);
  }
  deepEqual([...pending].map((i) => row.controls[i]), [], name + ' missing stops');
  for (let i = 0; i < 70; i++) {
    await press('Tab', SHIFT);
    if (await tab.evaluate("!!document.activeElement.closest('[data-slot=agility-surface-bar]')")) break;
  }
  equal((await current(tab)).backendDOMNodeId, trigger.backendDOMNodeId, 'return from ' + name);
}
