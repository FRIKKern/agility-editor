// Compare the controls Chrome exposes with the ones actually operated. A keyboard click on a link is
// observed before navigation, so no newsletter destination is opened and the next Tab stays on the page.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { axProperty } from '../../judge/browser/ax-said.mjs';
import { settle } from '../../judge/browser/canvas-walk.mjs';
import { keyboard, SHIFT, until } from '../../test-support/dev-editor-tab.mjs';
import { SHOW_RESULT } from '../../test-support/show-result.mjs';
import { children, current, exercise, painted, popup, visit } from './m3-actions.mjs';
import { preview } from './m3-previews.mjs';
import { ring } from './m3-focus.mjs';
import { indexOf, named, operated, register } from './m3-inventory.mjs';
export { conflict } from './m3-conflict.mjs';
export { inlineHeading } from './m3-actions.mjs';
export { widthSlider } from './m3-slider.mjs';
export { inventory, named } from './m3-inventory.mjs';

async function activateLink(tab, row, node) {
  equal(node.role.value, 'link');
  await tab.evaluate(`window.followed = false;
    document.activeElement.addEventListener('click', (e) => {
      window.followed = e.isTrusted && !e.defaultPrevented;
      e.preventDefault();
    }, { once: true })`);
  await keyboard(tab).press('Enter');
  equal(await tab.evaluate('window.followed'), true, node.name.value);
  operated(row, node);
}

// Exercise every member of each roving group and restore the initial choice before continuing.
async function radios(tab, row, first) {
  const count = await tab.evaluate("document.activeElement.parentElement.querySelectorAll('[role=radio]').length");
  ok(count > 1);
  for (let i = 0; i < count; i++) {
    await keyboard(tab).press('ArrowRight');
    // On a phone the surfaces stand in More with Web, and go back there.
    if (await tab.evaluate("document.activeElement.matches('#more ui-popover-trigger button')")) {
      await keyboard(tab).press('Enter');
      await until(() => tab.evaluate("document.activeElement.matches('[role=radio]')"), 'More opened again');
    }
    const node = await visit(tab, row);
    equal(node.role.value, 'radio');
    equal(axProperty(node, 'checked'), 'true', node.name.value);
    operated(row, node);
    if (['Email', 'Terminal'].includes(node.name.value)) await preview(tab, row, node);
  }
  equal((await current(tab)).name.value, first);
}

export async function enterCanvas(tab, row) {
  const { press } = keyboard(tab);
  for (let i = 0; i < row.controls.length; i++) {
    await press('Tab');
    if (await tab.evaluate('document.activeElement.dataset.blockId')) return;
    const node = await visit(tab, row);
    const name = node.name.value;
    // One that waits is a stop where its reason is read. It is operated once it can be, or stays listed as disabled.
    if (axProperty(node, 'disabled')) {
      ok(row.disabled.includes(indexOf(row, node)), name + ' was enabled before');
      ok(node.description?.value, name + ' is disabled and does not say why');
      continue;
    }
    if (node.role.value === 'link') {
      await activateLink(tab, row, node);
    } else if (node.role.value === 'radio') {
      await radios(tab, row, name);
    } else if (name === 'View') {
      const attribute = 'ariaExpanded';
      const state = 'document.activeElement.' + attribute;
      const before = await tab.evaluate(state);
      await press('Enter');
      if (name === 'View' && before === 'false') {
        await until(() => tab.evaluate("document.activeElement.matches('[role=radio]')"), 'View opened');
        // The narrow toolbar starts collapsed. Include all the controls it reveals in the same tour.
        const { nodes } = await tab.send('Accessibility.getFullAXTree');
        const extra = named(nodes).filter((n) => n.role.value !== 'link' && indexOf(row, n) === undefined);
        ok(extra.length, 'no width tools');
        register(row, extra);
        await painted(tab, row);
        operated(row, node);
        const chosen = await visit(tab, row);
        await radios(tab, row, chosen.name.value);
        continue;
      }
      equal(await tab.evaluate(state), String(before !== 'true'), name);
      await press('Enter');
      await settle(tab.evaluate);
      equal((await current(tab)).name.value, name);
      equal(await tab.evaluate(state), before);
      operated(row, node);
    } else if (name !== 'Check page') {
      await popup(tab, row, node, radios);
      operated(row, node);
    }
  }
  throw new Error('Tab did not reach the canvas');
}

const tree = async (tab) => (await tab.send('Accessibility.getFullAXTree')).nodes;

export async function finishChrome(tab, row) {
  const { press } = keyboard(tab);
  const before = named(await tree(tab));
  for (const name of ['Go to Check page', 'Check page']) {
    const node = await visit(tab, row);
    equal(node.name.value, name);
    await press('Enter');
    operated(row, node);
  }
  await until(() => tab.evaluate(`(() => {
    const editor = document.querySelector('bp-agility');
    return editor.proofBundle?.rev === editor.rev;
  })()`), 'Check page produced a proof for the saved revision', 30000);
  ok(await tab.evaluate(SHOW_RESULT), 'Show result goes to the result');
  await painted(tab, row);
  const proof = await current(tab);
  equal(proof.name.value, 'Proof');
  row.proof = await ring(tab, 'Proof status');
  row.focus = Math.min(row.focus, row.proof);
  const fresh = named(await tree(tab)).filter((n) => !before.some((old) =>
    old.backendDOMNodeId === n.backendDOMNodeId && axProperty(old, 'disabled') === axProperty(n, 'disabled')));
  ok(fresh.length, 'no result controls');
  const pending = register(row, fresh);
  for (let i = 0; pending.size && i < row.controls.length; i++) {
    await press('Tab');
    const node = await current(tab);
    if (!node.backendDOMNodeId || !pending.delete(indexOf(row, node))) continue;
    await visit(tab, row);
    await exercise(tab, row, node);
    operated(row, node);
  }
  deepEqual([...pending], [], 'unreachable result controls');
}

async function inspector(tab) {
  const nodes = await tree(tab);
  const panel = nodes.find((n) => n.role.value === 'complementary' && n.name.value === 'Inspector');
  const fields = nodes.find((n) => n.role.value === 'region' && n.name.value === 'Fill from a field');
  ok(panel && fields, 'Inspector and Fill from a field');
  return children(nodes, panel, fields);
}

// The inspector reuses controls between selections. Visit every distinct DOM control, including
// previously disabled ones when they become available and new fields revealed by expanding Layout.
export async function inspectBlock(tab, row) {
  const controls = await inspector(tab);
  const pending = register(row, controls);
  const skip = indexOf(row, controls.find((n) => n.name.value === 'Go to Check page'));
  pending.delete(skip);
  const { press } = keyboard(tab);
  const limit = row.controls.length;
  // Layout pressed by key goes on to its first field, so that one is reached without a Tab.
  let there = false;
  for (let steps = 0; pending.size && steps < limit; steps++) {
    if (!there) await press('Tab');
    there = false;
    const node = await current(tab);
    if (!pending.delete(indexOf(row, node))) continue;
    await visit(tab, row);
    if (node.name.value === 'Layout') {
      await press('Enter');
      equal(await tab.evaluate("document.querySelector('[data-slot=agility-place-toggle] > *').ariaExpanded"), 'true');
      equal((await current(tab)).name.value, 'Row');
      // On a phone Delete block comes between the two: go back, so that no control is passed by.
      there = !await tab.evaluate(`(() => { const row = document.activeElement;
        const toggle = document.querySelector('[data-slot=agility-place-toggle] > *');
        const first = Boolean(toggle.compareDocumentPosition(row) & 4);
        if (first) toggle.focus();
        return first; })()`);
      await painted(tab, row);
      const expanded = await inspector(tab);
      ok(expanded.some((n) => n.name.value === 'Row'), 'Layout has no row input');
      for (const index of register(row, expanded)) if (index !== skip) pending.add(index);
      pending.delete(indexOf(row, node));
    } else await exercise(tab, row, node);
    operated(row, node);
  }
  deepEqual([...pending].map((i) => row.controls[i]), [], 'inspector controls unreachable from canvas');
  const back = () => tab.evaluate('!!document.activeElement.dataset.blockId');
  for (let i = 0; i < limit && !(await back()); i++) await press('Tab', SHIFT);
}

export async function readerStop(tab, row, block) {
  equal(await tab.evaluate("document.activeElement.closest('[data-block]')?.dataset.block"), block.id);
  const node = await visit(tab, row);
  if (block.type === 'action') return activateLink(tab, row, node);
  equal(node.role.value, 'button');
  equal(node.name.value, block.submit.label);
  equal(axProperty(node, 'disabled'), true, 'preview Submit is unavailable');
  ok(node.description?.value.includes('nothing collects'), 'Submit describes the form preview');
}
