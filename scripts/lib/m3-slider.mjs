import { equal, match, ok } from 'node:assert/strict';
import { settle } from '../../judge/browser/canvas-walk.mjs';
import { EDITOR, keyboard, SHIFT, until } from '../../test-support/dev-editor-tab.mjs';
import { current, exercise, painted, visit } from './m3-actions.mjs';
import { operated, register } from './m3-inventory.mjs';
import { ring } from './m3-focus.mjs';

// A resize makes Undo available. Its inverse enables Redo. Check the buttons as well as the shortcut.
async function historyButton(tab, row, name) {
  const { press } = keyboard(tab);
  const toolbar = "!!document.activeElement.closest('[role=toolbar]')";
  for (let i = 0; i < 12 && !await tab.evaluate(toolbar); i++) await press('Tab', SHIFT);
  ok(await tab.evaluate(toolbar), name + ' toolbar unreachable');
  if ((await current(tab)).name.value !== name) await press('ArrowRight');
  const button = await current(tab);
  equal(button.name.value, name);
  register(row, [button]);
  await visit(tab, row);
  // The contrast sample is on one edge. Also require the full 2 px ring and its 2 px gap on both edges.
  const room = await tab.evaluate(`(() => {
    const box = document.activeElement.getBoundingClientRect();
    const sheet = document.querySelector('.inspector'), style = getComputedStyle(sheet);
    const end = style.position === 'sticky' && style.bottom !== 'auto'
      ? Math.min(innerHeight, sheet.getBoundingClientRect().top) : innerHeight;
    return [box.top, end - box.bottom];
  })()`);
  ok(room[0] >= 4 && room[1] >= 4, name + ' ring clearance above and below ' + room);
  await painted(tab, row);
  await exercise(tab, row, button);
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
  for (const [key, expected] of /** @type {[string, number][]} */ ([
    [start > 1 ? 'ArrowLeft' : 'ArrowRight', start > 1 ? start - 1 : 2],
    ...(!row.sliders ? [['Home', 1], ['End', max]] : []),
  ])) {
    if (steps.at(-1) === expected) continue;
    await change(key, expected);
    steps.push(expected);
  }
  await painted(tab, row);
  operated(row, slider);
  row.sliders = (row.sliders ?? 0) + 1;
  await press('Escape');
  equal(await evaluate('document.activeElement.dataset.blockId'), id, 'Escape returns from resize');
  if (row.sliders === 1) await historyButton(tab, row, 'Undo');
  while (steps.length > 1) {
    steps.pop();
    await change('z', steps.at(-1), 2);
  }
  if (row.sliders === 1) await historyButton(tab, row, 'Redo');
  equal(JSON.stringify(await area()), layout, id + ' layout restored');
}
