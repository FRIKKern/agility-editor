// Where the link field stands and how it looks, in a real Chrome while a paragraph is being written: under the words or
// over them, never on them, inside the window, following a scroll, with its focus ring, and readable when empty.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { CTRL, writing } from '../test-support/rich-writing.mjs';
import { findChrome } from './lib/chrome.mjs';

const LONG = 'https://example.org/lamps/desk/long-arm-with-a-deep-shade-and-a-dimmer';
const WORDS = 'A lamp should light the page and not the room, so we made the shade deep and the arm long. The base is '
  + 'heavy, the cord is long, and the switch sits where your hand already is.';
// The paragraph under the picture instead of over it, so it can stand low in the window.
const LOW = (section) => {
  const { img, p1, a1 } = section.layout.frames.wide.places;
  [img.area, p1.area, a1.area] = [[4, 5, 7, 21], [7, 5, 9, 21], [9, 5, 10, 21]];
  const at = section.blocks.findIndex((block) => block.id === 'p1');
  section.blocks.splice(section.blocks.findIndex((block) => block.id === 'img'), 0, ...section.blocks.splice(at, 1));
};
const FIELD = `document.querySelector('[role=dialog]')`;
/** The panel's own link button, when it can be seen: its name and its middle. */
const BUTTON = `(() => { const slot = document.querySelector('[data-link-opener] [data-slot=button]');
  const r = slot?.getBoundingClientRect(), x = r && r.left + r.width / 2, y = r && r.top + r.height / 2;
  return r?.width && slot.contains(document.elementFromPoint(x, y)) ? { name: slot.textContent, x, y } : null; })()`;
const RGB = `(css) => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  c.fillStyle = css; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); }`;
const light = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => v <= 0.04045 ? v / 12.92
  : ((v + 0.055) / 1.055) ** 2.4).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const PLACES = `(() => {
  const box = (r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  const marks = [...document.querySelectorAll('bp-agility > div > div')]
    .filter((n) => n.style.backdropFilter).map((n) => box(n.getBoundingClientRect()));
  const sheet = document.querySelector('.inspector'), look = getComputedStyle(sheet);
  return { field: box(${FIELD}.getBoundingClientRect()), marks,
    text: box(document.querySelector('[data-block-id=p1] p').getBoundingClientRect()),
    floor: look.position === 'sticky' && look.bottom !== 'auto' ? sheet.getBoundingClientRect().top : innerHeight,
    width: document.documentElement.clientWidth };
})()`;

function stands({ field, marks, text, floor, width }) {
  assert.ok(marks.length, 'the words are marked');
  for (const mark of marks) assert.ok(field.top >= mark.bottom || field.bottom <= mark.top, 'never on the words');
  assert.ok(field.left >= 0 && field.right <= width && field.top >= 0 && field.bottom <= floor, 'inside the room');
  assert.ok(Math.abs(field.right - field.left - 420) < 1, 'as wide as it should be');
  assert.ok(field.right <= text.right + 1, 'ends inside the text line');
}

for (const scheme of /** @type {const} */ (['light', 'dark'])) test(`the link field at 1440, ${scheme}`, {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const page = await writing(t, 1440, scheme, WORDS, LOW), { evaluate, press, type, move, open, shot } = page;
  await page.loaded();
  // The last word of the first line, wherever this machine's font breaks it.
  const [end, start] = await evaluate(`(() => {
    const node = document.querySelector('[data-block-id=p1] p').firstChild, range = document.createRange();
    const top = (i) => {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      return range.getBoundingClientRect().top;
    };
    let i = 0;
    while (top(i + 1) - top(0) < 4) i++;
    while (/\\s/.test(node.data[i])) i--;
    return [i + 1, node.data.lastIndexOf(' ', i) + 1]; })()`);
  await open(start);
  assert.equal(await evaluate(BUTTON), null, 'nothing to link yet');
  await move('ArrowRight', end - start, SHIFT);
  // The button in the panel, with the mouse. Further down the same is done with Ctrl+K.
  await until(() => evaluate(BUTTON), 'the Link button, in sight');
  const { name, x, y } = await evaluate(BUTTON);
  assert.equal(name, 'Link');
  await shot('link-button');
  for (const type of ['mousePressed', 'mouseReleased'])
    await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  await until(() => evaluate(`!!${FIELD}`), 'the link field');
  await sleep(100);
  stands(await evaluate(PLACES));
  const look = await evaluate(`(() => {
    const rgb = ${RGB}, input = ${FIELD}.querySelector('input'), css = getComputedStyle(input);
    return { focused: document.activeElement === input, ring: css.boxShadow, value: input.value, type: input.type,
      hint: rgb(getComputedStyle(input, '::placeholder').color), ink: rgb(css.color),
      ground: rgb(css.backgroundColor) };
  })()`);
  assert.deepEqual([look.focused, look.value, look.type], [true, '', 'text']);
  assert.match(look.ring, /px 4px/, 'the focus ring shows');
  assert.ok(contrast(look.hint, look.ground) >= 4.5, `the empty field's hint: ${contrast(look.hint, look.ground)}`);
  assert.ok(contrast(look.hint, look.ground) < contrast(look.ink, look.ground), 'and dimmer than an address');
  await shot('link-field-empty');
  await type(LONG);
  assert.ok(LONG.length >= 60);
  await shot('link-field-line-end');
  const before = await evaluate(PLACES);
  await evaluate('window.scrollBy(0, 40)');
  await sleep(100);
  const after = await evaluate(PLACES);
  stands(after);
  const [moved] = after.marks, [was] = before.marks;
  assert.notEqual(moved.top, was.top, 'the page scrolled');
  assert.ok(Math.abs((after.field.top - moved.bottom) - (before.field.top - was.bottom)) < 1, 'it follows the words');
  await press('Escape');
  assert.equal(await evaluate(`!!${FIELD}`), false);

  // Over two lines, low on the page: the field goes over them.
  await move('ArrowRight', 1);
  await move('ArrowLeft', 12);
  await move('ArrowRight', 24, SHIFT);
  await evaluate(`(() => { const sheet = document.querySelector('.inspector').getBoundingClientRect().top;
    const r = getSelection().getRangeAt(0).getBoundingClientRect();
    window.scrollBy(0, r.bottom - Math.min(sheet, innerHeight) + 30); })()`);
  await sleep(100);
  await press('k', CTRL);
  await until(() => evaluate(`!!${FIELD}`), 'the link field again');
  await type(LONG);
  const low = await evaluate(PLACES);
  assert.ok(new Set(low.marks.map((mark) => Math.round(mark.top))).size >= 2, 'the words run over two lines');
  stands(low);
  await shot('link-field-above');
  assert.ok(low.field.bottom <= Math.min(...low.marks.map((mark) => mark.top)), 'over the words');

  // The saved link again, from the caret inside it: a long address shows from its start.
  await press('Enter');
  await sleep(100);
  await move('ArrowLeft', 3);
  await until(async () => (await evaluate(BUTTON))?.name === 'Edit link', 'the button to say Edit link');
  await press('k', CTRL);
  await until(() => evaluate(`!!${FIELD}`), 'the saved link');
  assert.deepEqual(await evaluate(`(() => { const input = ${FIELD}.querySelector('input');
    return [${FIELD}.getAttribute('aria-label'), input.value, input.scrollLeft]; })()`), ['Edit link', LONG, 0]);
  const [save, cancel, remove, inner] = await evaluate(`(() => {
    const box = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.right]; };
    const all = [...${FIELD}.querySelectorAll('[data-slot=button]')];
    return [...all.map(box), box(${FIELD}.querySelector('input'))]; })()`);
  assert.ok(save[1] < cancel[0] && remove[0] - cancel[1] > 40, 'Remove link stands by itself');
  assert.ok(Math.abs(remove[1] - inner[1]) < 2, 'at the right edge');
  await shot('link-field-saved');
});
