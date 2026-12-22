import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { keyboard, SHIFT } from '../test-support/dev-editor-tab.mjs';
import {
  block, button, CANVAS, CAPTURES, EDITOR, open, READY, shot, tabTo, visibleFocus,
} from '../test-support/focus-scroll.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { VIEW } from '../test-support/view-tools.mjs';

// The bar's Undo by keys after a Delete keeps the pressed Undo whole on screen (no jump to the block), and says
// its step with no box over the bar's Undo, Redo or View.
const box = (look, selector) => look.evaluate(`JSON.parse(JSON.stringify(${query(selector)}.getBoundingClientRect()))`);
const meets = (a, b) => a.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const LOOKS = [[320, 'dark', 32], [390, 'light', 32], [768, 'light', 32], [1440, 'light', 16]];
for (const [width, theme, size] of LOOKS) {
  test(`The bar's Undo stays in view at ${width}, ${size} px text, ${theme}`, { timeout: 60000 }, async (t) => {
    const look = await lookTab(t, CANVAS, CAPTURES);
    const { evaluate, send } = look;
    await send('Page.setFontSizes', { fontSizes: { standard: size, fixed: size === 32 ? 26 : 13 } });
    await open(look, width, theme);
    ok(await evaluate(`${EDITOR}.focusBlock('action')`));
    await keyboard(look).press('Delete');
    await until(() => evaluate(`${READY} && !${query(block('action'))}`), Boolean);
    await tabTo(look, button('Undo'), SHIFT);
    await keyboard(look).press('Enter');
    await until(() => evaluate(`${READY} && !!${query(block('action'))}`), Boolean);
    await shot(look, `bar-undo-${width}-${size}-${theme}`);
    await visibleFocus(look, button('Undo'));
    const NOTE = '[data-slot=agility-key-note]', note = await box(look, NOTE);
    equal(await evaluate(`${query(NOTE)}.textContent`), 'Undid: deleted Action “Open map”.');
    for (const part of [button('Undo'), button('Redo'), VIEW]) ok(!meets(note, await box(look, part)), part);
  });
}
