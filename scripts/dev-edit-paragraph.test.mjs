// "Edit paragraph" by keyboard alone, on a phone and a large screen, light and dark: the words an author writes there
// are in the page before another view comes, and what can't be applied stays in sight with its reason.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { pressWhenStill } from '../test-support/chrome-env.mjs';
import { DETAILS } from '../test-support/details.mjs';
import { openEditor, until } from '../test-support/dev-editor-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, keyboard, MOD, PAINT } from './lib/keyboard-journey.mjs';

const FORM = 'bp-agility [role=group][aria-label="Edit paragraph"]', WAS = 'Notes from the harbour.';
const EDIT = 'ui-button[aria-label="Edit paragraph"] [data-slot=button]';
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
        // Enter writes in the words where they stand (decision 0018). The form has a button, under Details on a phone.
        const seen = () => evaluate(`(${q(EDIT)}?.getClientRects().length ?? 0) > 0`);
        const on = async (/** @type {string} */ button) => {
          await evaluate(`${q(button)}.focus()`);
          assert.ok(await evaluate(`document.activeElement === ${q(button)}`), button);
          await press('Enter');
        };
        await evaluate(`${EDITOR}.focusBlock('p1')`);
        await evaluate(PAINT);
        if (!await seen()) await on(DETAILS);
        await until(seen, 'the button');
        await on(EDIT);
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
