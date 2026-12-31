// "Edit paragraph" and the mouse, on a phone and a large screen: a click, a drag, a press let go outside the window and
// a tap on another text take the words in the form with them, and nothing moves under the button. The keyboard, and a
// window that gets narrow, are in dev-edit-paragraph.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openEditor, until } from '../test-support/dev-editor-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, keyboard, MOD, PAINT } from './lib/keyboard-journey.mjs';

const FORM = 'bp-agility [role=group][aria-label="Edit paragraph"]', WAS = 'Notes from the harbour.';
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const skip = !findChrome();

// Real buttons only: Chrome decides itself whether a press becomes a click or a drag.
const START = [['h1', 'heading', { heading: 'Welcome' }], ['p1', 'paragraph', { text: WAS }],
  ['p2', 'paragraph', { text: 'A drawer holds string.' }]];
for (const width of [390, 1440]) {
  test(`a press on another text with words in the form, ${width}`, { skip, timeout: 90000 }, async (t) => {
    const { evaluate, send } = await openEditor(t, width, 'light', (section) => {
      section.blocks = START.map(([id, type, own]) => ({ id, type, .../** @type {object} */ (own) }));
      for (const { places } of Object.values(section.layout.frames)) {
        if (!places) continue;
        for (const id of Object.keys(places)) if (!['h1', 'p1'].includes(id)) delete places[id];
        const [, left, end, right] = places.p1.area;
        places.p2 = { area: [end, left, end + 1, right] };
      }
    });
    const { type, press } = keyboard(send), text = q(`${FORM} textarea`);
    const words = () => evaluate(`${EDITOR}.section.blocks.map((b) => b.heading ?? b.text
      ?? b.content.blocks[0].content.map((run) => run.text).join(''))`);
    const node = (/** @type {string} */ id) => q(`bp-agility [data-block-id=${id}] :is(h1, h2, p)`);
    const mouse = (/** @type {string} */ type, /** @type {{ x: number, y: number }} */ at, buttons = 1) => send(
      'Input.dispatchMouseEvent', { type, ...at, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons,
        clickCount: type === 'mouseMoved' ? 0 : 1 });
    const form = async (/** @type {string} */ id, /** @type {string} */ more) => {
      await evaluate(`${EDITOR}.focusBlock('${id}')`);
      await until(() => evaluate(`!!${q('ui-button[aria-label="Edit paragraph"] [data-slot=button]')}`), 'the button');
      await evaluate(`${q('ui-button[aria-label="Edit paragraph"] [data-slot=button]')}.click()`);
      await until(() => evaluate(`document.activeElement === ${text}`), 'the form');
      await evaluate(`${text}.setSelectionRange(0, 0)`);
      await type(more);
    };
    const spot = (/** @type {string} */ id) => evaluate(`(() => { ${node(id)}.scrollIntoView({ block: 'center' });
      const r = ${node(id)}.getBoundingClientRect(); return { x: r.left + 6, y: r.top + 8 }; })()`);
    const isOpen = () => evaluate(`!!${q(FORM)}`);

    // A click, and letters at once.
    await form('p1', 'One ');
    let at = await spot('p2');
    await mouse('mousePressed', at);
    await evaluate(PAINT);
    assert.equal(await isOpen(), true, 'nothing moves under the button');
    await mouse('mouseReleased', at, 0);
    await type('Two ');
    await press('Escape');
    const all = await words();
    assert.equal(all[1], `One ${WAS}`);
    assert.equal(all[2].replace('Two ', ''), 'A drawer holds string.', all[2]);
    assert.equal(all[2].length, 'Two A drawer holds string.'.length, 'every letter is there');

    // A drag, the first time.
    await form('p1', 'Three ');
    at = await spot('p2');
    const to = await evaluate(`(() => { const r = ${node('h1')}.getBoundingClientRect();
      return { x: r.left + 6, y: Math.max(r.top + 2, 1) }; })()`);
    const shown = () => evaluate(`JSON.stringify(${EDITOR}.section.layout)
      + ${EDITOR}.section.blocks.map((b) => b.id)`);
    const before = await shown();
    await mouse('mousePressed', at);
    for (let i = 1; i <= 8; i++) {
      await mouse('mouseMoved', { x: at.x + (to.x - at.x) * i / 8, y: at.y + (to.y - at.y) * i / 8 });
      await evaluate(PAINT);
    }
    await mouse('mouseReleased', to, 0);
    await until(async () => !await isOpen(), 'the words after the drag');
    assert.notEqual(await shown(), before, 'the block is moved');
    assert.ok((await words()).includes(`Three One ${WAS}`));

    // The paragraph itself is carried back, with its own form open.
    await form('p2', 'Own ');
    at = await spot('p2');
    const low = await evaluate(`${node('p1')}.getBoundingClientRect().bottom + 8`), was = await shown();
    await mouse('mousePressed', at);
    for (let i = 1; i <= 8; i++) {
      await mouse('mouseMoved', { x: at.x, y: at.y + (low - at.y) * i / 8 });
      await evaluate(PAINT);
    }
    await mouse('mouseReleased', { x: at.x, y: low }, 0);
    await until(async () => await shown() !== was, 'the paragraph in its new place');
    await until(() => evaluate(`!document.querySelector('[data-held]')`), 'the landing');
    const seen = await evaluate(`(() => { ${text}.scrollIntoView({ block: 'center' });
      const r = ${text}.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return { x, y, there: ${text}.checkVisibility({ visibilityProperty: true })
        && document.elementFromPoint(x, y) === ${text} }; })()`);
    assert.equal(seen.there, true, 'the form is in sight');
    await mouse('mousePressed', { x: seen.x, y: seen.y });
    await mouse('mouseReleased', { x: seen.x, y: seen.y }, 0);
    await type('!');
    await press('Enter', MOD);
    await until(async () => !await isOpen(), 'the words applied');
    assert.ok((await words()).some((/** @type {string} */ each) => each.startsWith('Own ') && each.includes('!')));

    // Let go outside the page's window, and a finger.
    await form('p1', 'Four ');
    at = await spot('p2');
    await mouse('mousePressed', at);
    await mouse('mouseMoved', { x: at.x, y: -20 });
    await mouse('mouseReleased', { x: at.x, y: -20 }, 0);
    await until(async () => !await isOpen(), 'the words after a press let go outside');
    assert.ok((await words()).some((/** @type {string} */ each) => each.startsWith('Four Three')));
    await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await form('p1', 'Five ');
    at = await spot('h1');
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await until(async () => !await isOpen(), 'the words after a tap');
    assert.ok((await words()).some((/** @type {string} */ each) => each.startsWith('Five Four')));
    assert.deepEqual(await evaluate(`${EDITOR}.selected`), ['h1']);
  });
}
