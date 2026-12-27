// Nothing in the editor's bar or in View's menu moves when something in the menu is switched on, in headless Chrome
// against the dev server at 390 and 1440, light and dark: the author's next press lands where they aim. The button
// says what is on, the first alone on a phone. The menu stands under its button, and the page under it stays where it
// was. The row at the top stays when the page scrolls, and so does the bar under it while View is asked for, also over
// a canvas wider than the window.
// With AGILITY_EVIDENCE_DIR set it saves view-<step>-<look>.png there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reach } from '../test-support/chrome-env.mjs';
import { devLooks, lookName } from '../test-support/dev-looks.mjs';
import { openView, VIEW } from '../test-support/view-tools.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @type {[number, string, 'light' | 'dark', number][]} */
const LOOKS = [[390, 'compact', 'light', 16], [390, 'compact', 'dark', 16], [1440, 'wide', 'light', 16],
  [1440, 'wide', 'dark', 16]];
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const MENU = '[data-slot=agility-view] [data-slot=popover-content]';
const item = (/** @type {string} */ name, /** @type {string} */ value) =>
  `[data-slot=agility-view] [aria-label="${name}"] [value="${value}"]`;
// Where each control stands. View's own button may grow at its end, so only its start counts.
const PLACES = `[...document.querySelectorAll('[data-slot=agility-bar] :is([role=radio], [data-slot=select-trigger], '
  + '[data-slot=button]), .top :is(button, [role=radio])')].filter((node) => node.checkVisibility()).map((node) => {
    const { left, top, right } = node.getBoundingClientRect(), view = node.matches(${JSON.stringify(VIEW)});
    return [view ? 'View' : node.textContent.trim() || node.id, left, top, ...view ? [] : [right]].join(' '); })`;

const saying = (/** @type {(code: string) => Promise<any>} */ evaluate) => (/** @type {string} */ text) => evaluate(
  `import('/src/element/key-note.js').then(({ sayKey }) => sayKey(${q('[data-slot=agility-canvas]')},
    ${JSON.stringify(text)}))`);

for (const look of LOOKS) {
  test(`nothing in the bar or in View's menu moves when something is switched on at ${lookName(look)}`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { evaluate, click, wait, still, open, shot } = await devLooks(t);
    const phone = look[0] < 600;
    await open(look);
    const top = await evaluate(`${q('[data-slot=agility-canvas]')}.getBoundingClientRect().top`);
    await openView({ evaluate, click });
    await still();
    const at = await evaluate(`(() => { const menu = ${q(MENU)}.getBoundingClientRect(),
      view = ${q(VIEW)}.getBoundingClientRect(); return [menu.left - view.left, menu.top - view.bottom]; })()`);
    assert.ok(Math.abs(at[0]) < 1 || phone && at[0] < 0, `the menu starts under its button, ${at}`);
    assert.ok(at[1] >= 0 && at[1] <= 12, `and right below it, ${at}`);
    // On a phone the bar has room of its own while it is asked for.
    assert.equal(await evaluate(`${q('[data-slot=agility-canvas]')}.getBoundingClientRect().top
      - (${phone} && ${q('[data-slot=agility-bar]')}.offsetHeight)`), top);
    const before = await evaluate(PLACES);
    // Its ring is drawn 4 px out, and touches nothing.
    assert.ok(await evaluate(`${q(VIEW)}.getBoundingClientRect().left
      - ${q('[data-slot=agility-bar] > [data-slot=segmented-control]')}.getBoundingClientRect().right`) >= 6);
    await shot('view-open');
    // A phone's Compact page keeps its layout: 430 px is one of its widths.
    const width = phone ? '430' : '768';
    for (const [name, value, said] of [['Grid guides', 'on', 'View: guides'],
      ['Preview width', width, `View: ${width} px${phone ? '' : ', guides'}`]]) {
      await click(item(name, value));
      await wait(`${q(VIEW)}.textContent === ${JSON.stringify(said)}`);
      await still();
      assert.deepEqual(await evaluate(PLACES), before, `${name} ${value}`);
      assert.equal(await evaluate(`${q(item(name, value))}.getAttribute('aria-checked')`), 'true');
      await shot(`view-${value}`);
    }
  });
}

test('the bar stays under the row at the top over a page wider than the window, at the same place', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { evaluate, click, wait, still, open } = await devLooks(t);
  await open([390, 'compact', 'light', 16]);
  const bar = `(() => { const { left, top, right } = ${q('[data-slot=agility-bar]')}.getBoundingClientRect();
    return [left, top, right]; })()`;
  // On a phone it is there while it is asked for, under what the page says.
  await reach(evaluate, VIEW);
  await still();
  const rest = await evaluate(bar);
  await click('[data-slot=agility-bar] > [data-slot=segmented-control] [value=wide]');
  await wait(`${q('bp-agility')}.frame === 'wide'`);
  await still();
  assert.deepEqual(await evaluate(bar), rest, 'the wide page moves nothing in the bar');
  await evaluate('scrollTo(0, 250)');
  await still();
  const row = await evaluate(`Math.max(...[...document.querySelectorAll('.top, [data-hang]')]
    .map((node) => node.getBoundingClientRect().bottom))`);
  assert.ok(row > 36 && row < rest[1], `a phone keeps the row with Undo, ${row} px`);
  const [left, top, right] = await evaluate(bar);
  assert.deepEqual([left, right], [rest[0], rest[2]]);
  assert.ok(Math.abs(top - row) <= 1, `right under it, ${top} after ${row}`);
  await evaluate('scrollTo(0, 0)');
  await still();
  assert.deepEqual(await evaluate(bar), rest);
});

test('at 390 px and 200 % text Undo stays, and what the page says is whole under it, however long it is', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { evaluate, send, wait, still, open, shot } = await devLooks(t);
  await open([390, 'compact', 'light', 32]);
  const SAID = '[data-slot=agility-said]', TOP = '.top', UNDO = '.top ui-button[aria-label=Undo] [data-slot=button]';
  // What stands at the window's top: the row with Undo, and right under it what the page says.
  const place = async () => {
    await evaluate('scrollTo(0, 0)');
    await still();
    // Far enough for the buttons to be out, with the editor still under the line.
    await evaluate(`scrollTo(0, ${q(TOP)}.getBoundingClientRect().bottom + 40)`);
    await still();
    await still();
    return evaluate(`(() => {
      const top = ${q(TOP)}.getBoundingClientRect(), said = ${q(SAID)}.getBoundingClientRect();
      const undo = ${q(UNDO)}.getBoundingClientRect().top;
      const room = Math.round(parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop));
      const says = !!${q('[data-slot=agility-said-line]')}.innerText.trim();
      return { undo: undo >= 0 && undo <= 8, line: !says || Math.abs(said.top - top.bottom) <= 2,
        room: Math.abs(room - 4 - (says ? said : top).bottom) <= 2 }; })()`);
  };
  const ROW = { undo: true, line: true, room: true };
  assert.deepEqual(await place(), ROW, 'Undo and the line');
  await shot('undo-and-line');
  const say = saying(evaluate);
  await say('These words are long, so that they take many more lines in the bar than the ones that were there before.');
  assert.deepEqual(await place(), ROW, 'after a higher message');
  await say('');
  assert.deepEqual(await place(), ROW, 'after a lower one');
  const view = (/** @type {number} */ width, /** @type {number} */ height) => send('Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: 1, mobile: false });
  await view(430, 844);
  assert.deepEqual(await place(), ROW, 'in a wider window');
  await send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } });
  await wait(`${q(TOP)}.getBoundingClientRect().height < 130`);
  assert.deepEqual(await place(), ROW, 'at 100 % text');
  await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  await wait(`${q(TOP)}.getBoundingClientRect().height > 150`);
  assert.deepEqual(await place(), ROW, 'back at 200 %');

  // A button that slid out over the edge comes back whole with the keyboard's focus, with nothing over it.
  for (const button of ['.top [data-slot=agility-block-popover] ui-popover-trigger > button', VIEW]) {
    assert.deepEqual(await place(), ROW);
    await evaluate(`${q(button)}.focus()`);
    for (let i = 0; i < 6; i++) await still();
    assert.deepEqual(await evaluate(`(() => { const node = ${q(button)}, r = node.getBoundingClientRect();
      const over = [[6, 6], [r.width - 6, r.height - 6], [r.width / 2, r.height / 2]].map(([x, y]) =>
        document.elementFromPoint(r.left + x, r.top + y)).filter((hit) => !node.contains(hit));
      return [document.activeElement === node, r.top >= 0 && r.bottom <= innerHeight, over.length]; })()`),
    [true, true, 0], button);
  }
});

test('at 390 px and 200 % text three messages that stand take at most half the window, and scroll inside it', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { evaluate, key, still, open, shot } = await devLooks(t), say = saying(evaluate);
  await open([390, 'compact', 'light', 32]);
  const SAID = '[data-slot=agility-said]';
  await evaluate(`import('/src/chrome/said-place.js').then(({ putSaid }) => {
    const editor = ${q('bp-agility')};
    for (const [words, name] of [['The second paragraph is too long. Fix it before you publish.', 'Go to Paragraph'],
      ['Undo starts over from the page as it was saved, since it changed somewhere else.', ''],
      ['“warm-water-by-the-pier.jpg” was not added, since the page it was chosen for was replaced.', '']]) {
      const line = document.createElement('p');
      line.style.margin = '0';
      line.textContent = words;
      const more = name ? [Object.assign(document.createElement('ui-button'), { id: 'go' })] : [];
      for (const host of more) host.innerHTML = '<button type="button" data-slot="button">' + name + '</button>';
      putSaid(editor, [line, ...more], 'stands');
    }
  })`);
  for (const y of [0, 700]) {
    await evaluate(`${q('#go button')}.blur(); ${q(SAID)}.scrollTop = 0; scrollTo(0, ${y})`);
    await still();
    await still();
    const seen = await evaluate(`(() => { const said = ${q(SAID)}, r = said.getBoundingClientRect();
      const first = [...said.querySelectorAll('p')].find((p) => p.checkVisibility()).getBoundingClientRect();
      return { half: r.height <= innerHeight / 2 + 1, scrolls: said.scrollHeight > said.clientHeight,
        first: first.top >= r.top && first.height > 0,
        wide: document.documentElement.scrollWidth <= innerWidth }; })()`);
    assert.deepEqual(seen, { half: true, scrolls: true, first: true, wide: true }, `scrolled ${y}`);
    await shot(`three-stand-${y}`);
    // By keys, from the button before it: its button comes whole into the place.
    await evaluate(`${q('#check button')}.focus({ preventScroll: true })`);
    for (let i = 0; i < 6 && !(await evaluate(`document.activeElement === ${q('#go button')}`)); i++) await key('Tab');
    await still();
    assert.equal(await evaluate(`(() => { const at = document.activeElement, r = at.getBoundingClientRect();
      return at === ${q('#go button')} && r.top >= 0 && r.bottom <= innerHeight
        && at.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })()`), true,
    'its button is reached by key, whole and on top');
    // An answer over them takes the room they had: nothing under it moves, and the page isn't covered by an empty box.
    await evaluate(`${q('#go button')}.blur()`);
    await still();
    const high = `${q(SAID)}.getBoundingClientRect().height`, stood = await evaluate(high);
    await say('Moved to block 2 of 4.');
    await still();
    assert.ok(await evaluate(`${q(SAID)}.innerText.includes('Moved to block 2 of 4.')
      && !${q('#go')}.checkVisibility()`), 'the answer is shown alone');
    assert.ok(Math.abs(await evaluate(high) - stood) <= 1, `${await evaluate(high)} px after ${stood}`);
    await shot(`three-stand-answer-${y}`);
    await say('');
    await still();
    assert.ok(Math.abs(await evaluate(high) - stood) <= 1, 'and they come back as they were');
  }
});
