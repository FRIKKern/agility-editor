import { deepEqual, equal, match, notDeepEqual, ok, throws } from 'node:assert/strict';
import { settle } from '../../judge/browser/canvas-walk.mjs';
import { EDITOR, keyboard, SHIFT, until } from '../../test-support/dev-editor-tab.mjs';
import { current, painted, visit } from './m3-actions.mjs';
import { operated, register } from './m3-inventory.mjs';
import { ring } from './m3-focus.mjs';
import { plantInk } from './m3-paint.mjs';
import { law } from './m3-accessibility.mjs';

// Each stop must pass independently, including both sides of the 2 px gap + 2 px ring.
export function historyReading(name, reading) {
  for (const [key, floor] of Object.entries({
    text: law.threshold.text, boundary: law.threshold.nonText, focus: law.threshold.nonText, above: 4, below: 4,
  })) {
    const value = reading?.[key];
    ok(Number.isFinite(value) && value >= floor, name + ' ' + key + ' below ' + floor + ': ' + value);
  }
}

// Compare independent CDP snapshots of the entire section. A click, a new revision or a changed
// selection alone cannot stand in for restoring the exact state on the other side of the resize.
export function historyChange(name, before, after, expected) {
  ok(before?.blocks?.length && expected?.blocks?.length, name + ' empty history');
  notDeepEqual(before, expected, name + ' identical history targets');
  notDeepEqual(after, before, name + ' unchanged document');
  deepEqual(after, expected, name + ' wrong document');
}

async function activate(tab, name, expected) {
  const { press } = keyboard(tab);
  const section = () => tab.evaluate(EDITOR + '.section');
  const before = await section(), rev = await tab.evaluate(EDITOR + '.rev');
  // Disable Enter for one keydown only. The negative control must trip the document check.
  await tab.evaluate(`window.blockedHistory = false;
    window.addEventListener('keydown', e => {
      window.blockedHistory = e.isTrusted && e.key === 'Enter' && e.target === document.activeElement;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, { capture: true, once: true })`);
  await press('Enter');
  await settle(tab.evaluate);
  equal(await tab.evaluate('window.blockedHistory'), true, name + ' plant missed Enter');
  const blocked = await section();
  throws(() => historyChange(name, before, blocked, expected), /unchanged document/);

  await press('Enter');
  await until(() => tab.evaluate(`!${EDITOR}.readOnly && ${EDITOR}.rev !== ${JSON.stringify(rev)}`),
    name + ' keyboard save', 3000);
  historyChange(name, before, await section(), expected);
}

// A resize makes Undo available. Its inverse enables Redo. Check the buttons as well as the shortcut.
async function historyButton(tab, row, name, expected) {
  const { press } = keyboard(tab);
  const toolbar = "!!document.activeElement.closest('[role=toolbar]')";
  for (let i = 0; i < 12 && !await tab.evaluate(toolbar); i++) await press('Tab', SHIFT);
  ok(await tab.evaluate(toolbar), name + ' toolbar unreachable');
  if ((await current(tab)).name.value !== name) await press('ArrowRight');
  const button = await current(tab);
  equal(button.name.value, name);
  register(row, [button]);
  const reading = {};
  const focused = await visit(tab, row, reading);
  equal(focused.backendDOMNodeId, button.backendDOMNodeId, name + ' focus moved');
  // The contrast sample is on one edge. Also require the full 2 px ring and its 2 px gap on both edges.
  const room = await tab.evaluate(`(() => {
    const box = document.activeElement.getBoundingClientRect();
    const sheet = document.querySelector('.inspector'), style = getComputedStyle(sheet);
    const end = style.position === 'sticky' && style.bottom !== 'auto'
      ? Math.min(innerHeight, sheet.getBoundingClientRect().top) : innerHeight;
    return [box.top, end - box.bottom];
  })()`);
  const paint = await painted(tab, row);
  Object.assign(reading, paint.historyPaint, { above: room[0], below: room[1] });
  historyReading(name, reading);
  // Mid-grey cannot reach 7:1 on either ground. Demand the failure for this exact button.
  await plantInk(tab, 'document.activeElement', new RegExp(name + ': [0-9.]+ below 7:1'), 'rgb(119, 119, 119)');
  equal((await current(tab)).backendDOMNodeId, button.backendDOMNodeId, name + ' lost focus before Enter');
  await activate(tab, name, expected);
  (row.history ??= {})[name] = reading;
  operated(row, button);
  for (let i = 0; i < 12; i++) {
    await press('Tab');
    if (await tab.evaluate('document.activeElement.dataset.blockId')) return;
  }
  throw Error(name + ' did not return to canvas');
}

// Each key commits a real resize. Undo the steps so the next block and Check page use the original layout.
export async function widthSlider(tab, row, id) {
  const { press } = keyboard(tab);
  const { evaluate } = tab;
  const value = () => evaluate('Number(document.activeElement.ariaValueNow)');
  const area = () => evaluate(EDITOR + '.section.layout');
  const layout = JSON.stringify(await area());
  await press('F2', SHIFT);
  await settle(evaluate);
  const slider = await current(tab);
  equal(slider.role.value, 'slider');
  match(slider.name.value, /width/i);
  register(row, [slider]);
  row.focus = Math.min(row.focus, await ring(tab, id + ' width'));
  const start = await value();
  const max = await evaluate('Number(document.activeElement.ariaValueMax)');
  ok(start >= 1 && start <= max && max > 1, id + ' slider bounds');
  async function change(key, expected, modifiers = 0) {
    const rev = await evaluate(EDITOR + '.rev');
    await press(key, modifiers);
    await until(() => evaluate(`!${EDITOR}.readOnly && ${EDITOR}.rev !== ${JSON.stringify(rev)}`), id + key, 3000);
    if (key === 'z') {
      equal(await evaluate('document.activeElement.dataset.blockId'), id, 'Undo focus');
      equal(await evaluate("Number(document.activeElement.querySelector('[role=slider]').ariaValueNow)"),
        expected, id + ' Undo width');
    } else equal(await value(), expected, id + ' ' + key + ' focused width');
  }
  const steps = [start];
  let prior;
  for (const [key, expected] of /** @type {[string, number][]} */ ([
    [start > 1 ? 'ArrowLeft' : 'ArrowRight', start > 1 ? start - 1 : 2],
    ...(!row.sliders ? [['Home', 1], ['End', max]] : []),
  ])) {
    if (steps.at(-1) === expected) continue;
    if (!row.sliders) prior = await evaluate(EDITOR + '.section');
    await change(key, expected);
    steps.push(expected);
  }
  await painted(tab, row);
  operated(row, slider);
  row.sliders = (row.sliders ?? 0) + 1;
  await press('Escape');
  equal(await evaluate('document.activeElement.dataset.blockId'), id, 'Escape returns from resize');
  if (row.sliders === 1) {
    const resized = await evaluate(EDITOR + '.section');
    await historyButton(tab, row, 'Undo', prior);
    await historyButton(tab, row, 'Redo', resized);
  }
  while (steps.length > 1) {
    steps.pop();
    await change('z', steps.at(-1), 2);
  }
  equal(JSON.stringify(await area()), layout, id + ' layout restored');
}
