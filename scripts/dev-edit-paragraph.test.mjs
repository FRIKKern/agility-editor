// "Edit paragraph" by keyboard alone, on a phone and a large screen, light and dark: the words an author writes there
// are in the page before another view comes, and what can't be applied stays in sight with its reason.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { pressWhenStill } from '../test-support/chrome-env.mjs';
import { openEditor, until } from '../test-support/dev-editor-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, keyboard, MOD, PAINT } from './lib/keyboard-journey.mjs';

const FORM = 'bp-agility [role=group][aria-label="Edit paragraph"]', WAS = 'Notes from the harbour.';
const SIZE = '[data-slot=agility-bar] ui-segmented-control[aria-label="Screen size"]';
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const skip = !findChrome();

for (const width of [390, 1440]) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`the words are applied or stay, ${width} ${scheme}`, { skip, timeout: 60000 }, async (t) => {
      const { evaluate, send, shot } = await openEditor(t, width, scheme, (section) => {
        const block = section.blocks.find((/** @type {any} */ each) => each.id === 'p1');
        delete block.text;
        block.content = portableParagraph([{ text: 'Notes', italic: true }, { text: WAS.slice(5) }]);
      }, process.env.AGILITY_EVIDENCE_DIR);
      const { press, type } = keyboard(send);
      const frame = () => evaluate(`${EDITOR}.frame`), form = () => evaluate(`${q(`${FORM} textarea`)}?.value ?? null`);
      const words = () => evaluate(`${q('bp-agility [data-block-id=p1] p')}.textContent`);
      const inForm = () => evaluate(`document.activeElement === ${q(`${FORM} textarea`)}`);
      const open = async () => {
        await evaluate(`${EDITOR}.focusBlock('p1')`);
        await press('Enter');
        await until(inForm, 'the form');
      };
      const other = async () => {
        const [from, key] = await frame() === 'wide' ? ['wide', 'ArrowRight'] : ['compact', 'ArrowLeft'];
        await evaluate(`${q(`${SIZE} ui-segmented-control-item[value=${from}]`)}.focus()`);
        await press(key);
        await evaluate(PAINT);
      };
      const old = await frame();
      await open();
      await press('a', MOD);
      await press('Delete');
      assert.equal(await form(), '');
      await other();
      assert.deepEqual([await frame(), await form(), await inForm()], [old, '', true]);
      assert.equal(await evaluate(`${q(SIZE)}.value`), old, 'the switch says what is shown');
      const seen = () => evaluate(`(() => {
        const inside = (node) => { const r = node.getBoundingClientRect();
          return r.height > 0 && r.left >= 0 && r.right <= innerWidth; };
        const said = [...document.querySelectorAll('[data-slot=agility-said-line] [role=status]')]
          .find((node) => /Not applied|isn’t applied/.test(node.textContent));
        return [${q(FORM)}.lastElementChild.textContent, inside(${q(FORM)}.lastElementChild), !!said && inside(said),
          document.documentElement.scrollWidth <= innerWidth];
      })()`);
      assert.deepEqual(await seen(), ['Enter paragraph text.', true, true, true]);
      await shot('stays');
      await type('Boats');
      await other();
      const next = await frame();
      assert.notEqual(next, old);
      assert.deepEqual([await form(), await words()], [null, 'Boats']);
      await shot('applied');
      await press('z', MOD);
      await until(async () => await words() === WAS, 'Undo of the words');
      assert.equal(await frame(), next, 'the view is no step');
      await open();
      await press('a', MOD);
      await type('Kept');
      await press('Escape');
      assert.deepEqual([await form(), await words()], [null, 'Kept']);
      assert.equal(await evaluate('document.activeElement.dataset.blockId'), 'p1', 'the author is on the block');
      await open();
      await type('Dropped');
      await evaluate(`${q(`${FORM} ui-button[aria-label="Cancel paragraph"] [data-slot=button]`)}.click()`);
      assert.deepEqual([await form(), await words()], [null, 'Kept']);
      await until(() => evaluate(`/You pressed Cancel.*Dropped/.test(${
        q('[data-slot=agility-said-line]')}.textContent)`), 'the bar names what Cancel dropped');
    });
  }
}

test('the window gets narrow: the form comes into view, and Apply can be reached', { skip, timeout: 60000 },
  async (t) => {
    const { evaluate, send, shot } = await openEditor(t, 1440, 'light', undefined,
      process.env.AGILITY_EVIDENCE_DIR);
    const { type } = keyboard(send), text = q(`${FORM} textarea`), button = 'ui-button[aria-label="Edit paragraph"] '
      + '[data-slot=button]';
    await evaluate(`${EDITOR}.focusBlock('p1')`);
    await until(() => evaluate(`${q(button)}?.getClientRects().length > 0`), 'the button');
    await evaluate(`${q(button)}.click()`);
    await until(() => evaluate(`document.activeElement === ${text}`), 'the form');
    await type('Boats ');
    // The page hears of its new size a moment after the browser has taken it. What is looked at before that is the
    // wide page, and a press there lands outside the window.
    await evaluate(`addEventListener('resize', () => { window.heardOf = innerWidth; })`);
    await send('Emulation.setDeviceMetricsOverride', { width: 700, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(() => evaluate('window.heardOf === 700'), 'the page to hear of the narrow window');
    await evaluate(PAINT);
    const inside = (/** @type {string} */ node) => evaluate(`(() => { const r = ${node}.getBoundingClientRect();
      const x = Math.max(r.left, 0) + 20, y = r.top + r.height / 2;
      return x < Math.min(r.right, innerWidth) && ${node}.contains(document.elementFromPoint(x, y)); })()`);
    await until(() => inside(text), 'the words in the window');
    assert.equal(await evaluate(`${EDITOR}.frame`), 'wide', 'the layout waits');
    await shot('narrow');
    const apply = `${FORM} ui-button[aria-label="Apply paragraph"] [data-slot=button]`;
    await evaluate(`${q(apply)}.scrollIntoView({ block: 'center', inline: 'center' })`);
    await pressWhenStill({ evaluate, send }, apply, { name: 'Apply' });
    await until(() => evaluate(`!${q(FORM)} && ${EDITOR}.frame === 'compact'`), 'the words applied, then the layout');
    assert.match(await evaluate(`JSON.stringify(${EDITOR}.section)`), /Boats /);
  });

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
