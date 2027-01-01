import assert from 'node:assert/strict';
import { DETAILS } from './details.mjs';
import {
  APPLY, CHECK, DELETE, EDITOR, MOD, MORE, NOTE, PAINT, PANEL, PUBLISH, TOP, blockOf, is,
} from '../scripts/lib/keyboard-journey.mjs';

// Layout opens the block's Row, Column and span fields.
const LAYOUT = `${PANEL} ui-button[aria-label=Layout] [data-slot=button]`;
const ADD = `${PANEL} [data-slot=agility-panel-add] button`;
const MOVES = ['Move up', 'Move down'].map((name) => `${PANEL} ui-button[aria-label="${name}"] [data-slot=button]`);
/** A column has no line, and a phone's line has less in it. */
const stops = (/** @type {number} */ width) => (width >= 1660 ? [...MOVES, LAYOUT, APPLY, DELETE] : width >= 700
  ? [APPLY, ADD, ...MOVES, DETAILS, LAYOUT, DELETE] : [LAYOUT, APPLY, DELETE, ...MOVES, ADD, DETAILS]);

/** Continue the keyboard edit through reorder, the inspector, undo, reset, check and publish.
 * @param {{ width: number, heading: string, evaluate: (code: string) => Promise<any>,
 *   wait: (condition: string) => Promise<void>, settled: () => Promise<void>,
 *   press: (key: string, modifiers?: number) => Promise<void>, type: (words: string) => Promise<void>,
 *   tabTo: (selector: string, modifiers?: number) => Promise<void>, arrowTo: (id: string) => Promise<void>,
 *   step: (name: string) => void, shot: (name: string) => Promise<void>, counts: Record<string, number> }} journey
 */
export async function finishKeyboardEdit({ width, heading, evaluate, wait, settled, press, type, tabTo, arrowTo,
  step, shot, counts }) {
  const count = () => evaluate(`${EDITOR}.section.blocks.length`);

  const note = () => evaluate(`document.querySelector('${NOTE}')?.textContent ?? ''`);

  // 3. Move the heading below the others: lift, arrows until it overlaps nothing, drop.
  await press(' ');
  assert.match(await note(), /^Lifted Heading “Opening hours”/);
  // The overlap is said as it begins and as it ends: the list, drawn last, ends it.
  for (let i = 0; i < 20 && !/List “[^”]*”\.$/.test(await note()); i++) await press('ArrowDown');
  assert.match(await note(), /^Row \d+, column \d+\. No longer overlaps .*List “[^”]*”\.$/);
  await press(' ');
  assert.match(await note(), /^Dropped Heading “Opening hours”/);
  await settled();
  assert.ok(await evaluate(`(() => {
    const top = (id) => document.querySelector('bp-agility [data-block-id="' + id + '"]')
      .getBoundingClientRect().top;
    return top('${heading}') > top(${blockOf('list')}.id);
  })()`), 'the heading now comes after the list');
  step('3 reorder');

  // 4. Enter edits a quote in place. Esc keeps it, then Tab reaches the inspector for attribution.
  const quote = await evaluate(`${blockOf('quote')}.id`);
  await arrowTo(quote);
  await press('Enter');
  assert.equal(await evaluate(is('[data-slot=agility-text]')), true, 'Enter edits the quote in place');
  await press('a', MOD);
  await type('Doors open.');
  await press('Escape');
  await wait(`${blockOf('quote')}.text === 'Doors open.'`);
  await settled();
  assert.equal(await evaluate(is(`[data-block-id="${quote}"]`)), true);
  await tabTo(`${PANEL} textarea[name=quote]`);
  await press('a', MOD);
  await type('Doors open at nine.');
  // Straight on while the text saves: every key is kept, and the Tab out applies once the save ends.
  await press('Tab');
  await type('The caretaker');
  await press('Tab');
  await wait(`${blockOf('quote')}.attribution === 'The caretaker'`);
  await settled();
  assert.equal(await evaluate(`${blockOf('quote')}.text`), 'Doors open at nine.');
  const order = stops(width), apply = order.indexOf(APPLY);
  for (const stop of order.slice(0, apply)) {
    assert.equal(await evaluate(is(stop)), true, `then ${stop}`);
    await press('Tab');
  }
  assert.equal(await evaluate(is(APPLY)), true, 'Tab stops on Apply, not on Delete block');
  assert.equal(await evaluate(`document.activeElement.getAttribute('aria-disabled')`), 'true');
  await shot('4-apply-focus');
  await press('Enter');
  assert.equal(await count(), 9, 'an Enter on the dimmed Apply deletes nothing');
  // Tab goes on in the order drawn. From the sheet's last control it lands below it, where the next panel is drawn,
  // not higher up the window. From 1660 px the inspector is a column beside the details: the next stop shows where
  // the browser puts it.
  const rest = order.slice(apply + 1), last = rest.at(-1) ?? '';
  for (const stop of rest) {
    await press('Tab');
    assert.equal(await evaluate(is(stop)), true, `then ${stop}`);
  }
  await press('Tab');
  await evaluate(PAINT);
  assert.equal(await evaluate(`!document.activeElement.closest('.inspector')`), true, 'Tab leaves the inspector');
  const nextTop = await evaluate(TOP);
  const end = await evaluate(`document.querySelector(${JSON.stringify(last)}).getBoundingClientRect().bottom`);
  assert.ok(width > 1660 || nextTop >= end, `the next stop is below the sheet's last (${nextTop} >= ${end})`);
  await shot('4-tab-after-sheet');
  // Shift+Tab comes back to the sheet's last control, in view and on top.
  await press('Tab', 8);
  assert.equal(await evaluate(is(last)), true, `Shift+Tab comes back to ${last}`);
  await shot('4-back-to-sheet');
  await tabTo(APPLY, 8);
  await press('Escape');
  await wait(is(`[data-block-id="${quote}"]`));
  step('4 inspector and Apply');

  // 5–6. Delete it, then Undo brings it back with focus.
  await press('Delete');
  await wait(`${EDITOR}.section.blocks.length === 8`);
  await settled();
  assert.equal(await evaluate(is('[data-block-id]')), true, 'focus moves to a neighbour');
  step('5 delete');
  await press('z', MOD);
  await wait(`${EDITOR}.section.blocks.length === 9`);
  await settled();
  await wait(is(`[data-block-id="${quote}"]`));
  step('6 undo');

  // 7. Reset from More, then Undo reset: focus comes back to More both times, not to the whole editor.
  await tabTo(MORE, 8);
  await press('Enter');
  await wait(`!!document.activeElement?.closest('#more ui-popover-content')`);
  await tabTo('#reset [data-slot=button]'); // the gravest choice is last
  await press('Enter');
  await wait(`document.activeElement?.textContent === 'Cancel'`);
  await press('Tab');
  await press('Enter');
  await wait(`${EDITOR}.section.blocks.length === 4`);
  await settled();
  await wait(is(MORE));
  await tabTo('#undo-reset [data-slot=button]');
  await press('Enter');
  await wait(`${EDITOR}.section.blocks.length === 9`);
  await settled();
  assert.equal(await evaluate(is(MORE)), true, 'Undo reset hands focus back to More');
  await shot('7-undo-reset-focus');
  step('7 reset and undo reset');

  // 8–9. Check page, then Publish request.
  await tabTo(CHECK, 8);
  await press('Enter');
  await wait(`document.getElementById('proof-state')?.textContent.startsWith('Clean')`);
  if (await evaluate(`document.querySelector('${CHECK}').textContent === 'Show result'`)) await press('Enter');
  step('8 check page');
  await tabTo(PUBLISH);
  await press('Enter');
  // new blocks keep starter words: counted, never "ready"
  await wait(`/Checked: .*starter words.* block publishing/.test(document.body.innerText)`);
  step('9 publish request');
  assert.ok(counts['9 publish request'] <= 3, 'at most 2 presses from the result');
}
