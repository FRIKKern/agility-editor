// Shared by the keyboard journeys: real key presses through the DevTools protocol, counted, and what to read where
// focus lands.
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { FOOT } from '../../test-support/details.mjs';

export const EDITOR = 'document.querySelector("bp-agility")';
export const NOTE = 'bp-agility [data-slot=agility-key-note]';
export const PALETTE = '[data-slot=agility-block-popover] [data-slot=popover-trigger]';
export const FILTER = '[data-slot=agility-block-palette] input';
export const PANEL = '[data-slot=agility-block-inspector]';
export const APPLY = `${PANEL} ui-button[aria-label=Apply] [data-slot=button]`;
export const MORE = '#more ui-popover-trigger button';
export const CHECK = '#check [data-slot=button]';
export const SKIP = '#check-skip [data-slot=button]';
export const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
export const DELETE = `${PANEL} ui-button[aria-label="Delete block"] [data-slot=button]`;
export const KINDS = [['hea', 'heading'], ['par', 'paragraph'], ['quo', 'quote'], ['act', 'action'], ['lis', 'list']];
export const blockOf = (/** @type {string} */ type) => `${EDITOR}.section.blocks.findLast((b) => b.type === '${type}')`;
export const MOD = process.platform === 'darwin' ? 4 : 2;
const CODES = {
  Home: 36, Tab: 9, Enter: 13, F2: 113, Escape: 27, ' ': 32, ArrowUp: 38, ArrowDown: 40, Delete: 46, '.': 190,
};

export const is = (/** @type {string} */ selector) => `!!document.activeElement?.matches(${JSON.stringify(selector)})`;
// Where focus is: [ring drawn by keyboard, whole height in the window, nothing painted over its centre].
export const SEEN = `(() => {
  const el = document.activeElement, r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 12));
  return [el.matches(':focus-visible'), r.top >= 0 && r.bottom <= innerHeight && r.height > 0,
    !!hit && (el.contains(hit) || hit.contains(el))];
})()`;
// The focused field's last line, its hint or its error: [it ends above the panel's foot, and it is on top].
export const HINT = `(() => {
  const field = document.activeElement.closest('ui-field');
  const last = [...field.querySelectorAll('ui-field-description, ui-field-error')].filter((n) => !n.hidden).at(-1);
  const range = document.createRange();
  range.selectNodeContents(last);
  const line = [...range.getClientRects()].at(-1);
  const row = document.querySelector('${FOOT}').getBoundingClientRect();
  const hit = document.elementFromPoint(line.left + 4, (line.top + line.bottom) / 2);
  return [line.bottom <= row.top, !!hit && last.contains(hit)];
})()`;
export const TOP = 'document.activeElement.getBoundingClientRect().top';
export const PAINT = 'new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))';

/** Presses keys as a person does, one keyDown and keyUp each, and counts them.
 * @param {(method: string, params?: object) => Promise<any>} send */
export function keyboard(send) {
  let count = 0;
  const press = async (/** @type {string} */ key, modifiers = 0) => {
    count++;
    const letter = /^[a-z]$/i.test(key);
    const code = letter ? `Key${key.toUpperCase()}` : key === ' ' ? 'Space' : key === '.' ? 'Period' : key;
    const windowsVirtualKeyCode = letter ? key.toUpperCase().charCodeAt(0) : CODES[/** @type {keyof CODES} */ (key)];
    const text = modifiers & ~8 ? undefined : key.length === 1 ? key : key === 'Enter' ? '\r' : undefined;
    const event = { key, code, windowsVirtualKeyCode, modifiers };
    const commands = key === 'a' && modifiers === MOD ? ['SelectAll'] : undefined;
    await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...event, text, commands });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  };
  const type = async (/** @type {string} */ words) => {
    for (const ch of words) await press(ch, /[A-Z]/.test(ch) ? 8 : 0);
  };
  return { press, type, presses: () => count };
}

// The painted words reserve the same space before, during and after typing. Compare positions within the
// canvas so scrolling to focus the editor does not count as a layout change.
export async function checkInlineBox({ evaluate, press, shot }, id, selector) {
  const measure = () => evaluate(`(() => {
    const block = document.querySelector('bp-agility [data-block-id="${id}"]');
    const canvas = block.parentElement.getBoundingClientRect();
    const read = el => {
      const r = el.getBoundingClientRect();
      return [r.x - canvas.x, r.y - canvas.y, r.width, r.height];
    };
    const box = block.querySelector('[data-slot=agility-text]');
    return { layout: [block, block.querySelector('${selector}'), ...block.parentElement.children].map(read),
      edit: box && box === document.activeElement ? read(box) : null };
  })()`);
  const words = `document.querySelector('bp-agility [data-block-id="${id}"] ${selector}').textContent.trim()`;
  await evaluate('document.fonts.ready.then(() => true)');
  const { layout } = await measure(), old = await evaluate(words);
  await press('Enter');
  const opened = await measure();
  assert.deepEqual(opened.layout, layout);
  assert.ok(opened.edit && opened.edit[2] > 0 && opened.edit[3] > 0);
  for (const [i, n] of layout[1].entries()) assert.ok(Math.abs(opened.edit[i] - n) <= 1, 'box on the words');
  await shot('inline-' + id);
  await press('a', MOD);
  for (const ch of 'mist') await press(ch);
  assert.equal(await evaluate('document.activeElement.value'), 'mist');
  assert.deepEqual((await measure()).layout, layout);
  // Escape keeps the words. Nothing moves; only a button gets as wide as its new words. One Undo brings the old ones
  // back, and all is as it was.
  await press('Escape');
  const kept = await measure();
  assert.deepEqual([await evaluate(words), kept.edit], ['mist', null]);
  assert.deepEqual(kept.layout, layout.with(1, layout[1].with(2, kept.layout[1][2])));
  assert.equal(await evaluate('document.activeElement.dataset.blockId'), id);
  const wait = waiter(evaluate), saved = `!${EDITOR}.readOnly && !${EDITOR}.hasAttribute('draft-unsaved')`;
  await wait(saved);
  await press('z', MOD);
  await wait(`${words} === ${JSON.stringify(old)} && ${saved}`);
  assert.deepEqual(await measure(), { layout, edit: null });
  assert.equal(await evaluate('document.activeElement.dataset.blockId'), id);
}

/** Waits up to 15 s for a page condition, and names where focus is if it never holds.
 * @param {(expression: string) => Promise<any>} evaluate */
export const waiter = (evaluate) => async (/** @type {string} */ condition) => {
  for (const deadline = Date.now() + 15000; !(await evaluate(condition).catch(() => false)); await pause(25)) {
    if (Date.now() < deadline) continue;
    const focus = await evaluate('document.activeElement?.outerHTML.slice(0, 160)');
    assert.fail(`${condition} never held; focus on ${focus}`);
  }
};
