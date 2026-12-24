// The last step of the keyboard journey, at every width, light and dark: after a clean Check page, Publish request
// is at most 2 key presses from the result, where Show result goes: it carries one of its own, which presses the bar's.
// The bar's stays beside Check page, so the header keeps its height and the canvas stays. A check that blocks
// keeps focus on the result and hides the result's. On Web, Email and Terminal alike, the result's is one Tab from the
// result and the bar's two from the top. At 1680, Tab from Layout, the block inspector's last control after Delete
// block, onto Field name scrolls only as far as needed.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { SHOW_RESULT } from '../test-support/show-result.mjs';
import { PAINT, SEEN, is } from './lib/keyboard-journey.mjs';

const CAPTURES = process.env.AGILITY_EVIDENCE_DIR;
const EDITOR = query('bp-agility');
const CHECK = '#check [data-slot=button]';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const HERE = '[data-slot=agility-publish-here]';
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const DELETE = '[data-slot=agility-block-inspector] ui-button[aria-label="Delete block"] [data-slot=button]';
const LAYOUT = '[data-slot=agility-block-inspector] ui-button[aria-label=Layout] [data-slot=button]';
const FIELD_NAME = 'input[aria-label="Field name"]';
const HEAD = {
  id: 'main', type: 'heading', heading: 'Trail guide', level: 1, wide: [1, 1, 3, 12], compact: [1, 1, 3, 9],
};
const NOTES = { ...HEAD, id: 'notes', heading: 'Trail notes', level: 2, wide: [3, 1, 5, 12], compact: [3, 1, 5, 9] };
const BODY = {
  id: 'body', type: 'paragraph', text: 'Start at the gate and keep left at the fork.',
  wide: [5, 1, 7, 12], compact: [5, 1, 8, 9],
};
// The stub proof blocks a heading that skips a level, and passes anything else.
function proofFor(_origin, { section, rev }) {
  const skip = section.blocks.find((block) => block.id === 'notes' && block.level === 3);
  const findings = skip ? [{ law: 'skipped-heading-level', blockId: 'notes', level: 3, previous: 1 }] : [];
  const laws = findings.map(({ law }) => ({ id: law, status: 'fail', measured: 1 }));
  const diffs = [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 }));
  return { bundle: { rev, laws, status: laws.length ? 'fail' : 'pass', diffs }, findings };
}
const STEADY = `[document.querySelector('.top').getBoundingClientRect().height,
  ${EDITOR}.getBoundingClientRect().top + scrollY]`;

for (const width of [390, 768, 1440, 1680]) {
  for (const theme of ['light', 'dark']) {
    const at = `${width}-${theme}`;
    test(`Check page, then Publish request in at most 2 key presses at ${at}`, { timeout: 60000 }, async (t) => {
      const look = await lookTab(t, [HEAD, NOTES, BODY], CAPTURES, { prove: proofFor });
      const { evaluate, send } = look;
      const { press } = keyboard(look);
      const shot = async (name) => {
        const where = await evaluate(`JSON.stringify([document.activeElement.getBoundingClientRect(), innerHeight,
          scrollY, document.documentElement.scrollHeight])`);
        deepEqual(await evaluate(SEEN), [true, true, true], `${name}: focus shows, whole and on top ${where}`);
        if (!CAPTURES) return;
        await evaluate(PAINT);
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(CAPTURES, `${name}-${at}.png`), Buffer.from(data, 'base64'));
      };
      const tabTo = async (selector) => {
        for (let i = 0; i < 40 && !(await evaluate(is(selector))); i++) await press('Tab');
        ok(await evaluate(is(selector)), `Tab reached ${selector}`);
      };
      const check = async (state) => {
        await tabTo(CHECK);
        await press('Enter');
        await until(() => evaluate(`${query('#proof-state')}.textContent`), (text) => state.test(text ?? ''));
        ok(await evaluate(SHOW_RESULT), 'Show result goes to it');
      };
      await look.view(width, theme, 844);
      await look.open('/', `${EDITOR}?.readOnly === false`, theme);
      await evaluate('document.fonts.ready.then(() => true)');
      if (process.env.CI_FONT === '1') ok(await evaluate(`getComputedStyle(${EDITOR}).fontFamily.includes('Verdana')`));

      const before = await evaluate(STEADY);
      await check(/^Clean/);
      let presses = 0;
      for (; presses < 2 && !(await evaluate(is(PUBLISH))); presses++) await press('Tab');
      const reached = await evaluate(is(PUBLISH));
      t.diagnostic(`${at}: result → Publish request ${reached ? `in ${presses} key presses` : 'not in 2 Tabs'}`);
      ok(reached, 'Publish request is within 2 key presses of the result');
      ok(await evaluate(is(`${HERE} [data-slot=button]`)), 'the result\'s own Publish request');
      equal(await evaluate(`${query('#proof-status')}.nextElementSibling.dataset.slot`), 'agility-publish-here');
      const beside = `${query('#check')}.nextElementSibling.dataset.slot`;
      equal(await evaluate(beside), 'agility-publish', 'the bar keeps its own');
      deepEqual(await evaluate(STEADY), before, 'the header keeps its height and the canvas stays');
      await shot('9-publish-focus');
      await press('Enter');
      await until(() => evaluate(`${query('#proof-next')}.textContent`), (text) => /ready to publish/.test(text));
      equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'no sideways scroll');

      // A heading that skips a level blocks the check: the result keeps focus, and Publish request its place.
      await look.seed([HEAD, { ...NOTES, level: 3 }, BODY]);
      await look.open('/', `${EDITOR}?.readOnly === false`, theme);
      const blocked = await evaluate(STEADY);
      await check(/^Blocked$/);
      equal(await evaluate(`${query('#check')}.nextElementSibling.dataset.slot`), 'agility-publish');
      equal(await evaluate(`${query(HERE)}?.hidden ?? true`), true, 'a blocked result carries no Publish request');
      deepEqual(await evaluate(STEADY), blocked, 'a blocked result moves nothing either');
      await shot('9-blocked-result');
    });
  }
}

/** Tabs from the focused node to a Publish request, at most 60: the count, and whether the result's own is reached. */
const TO_PUBLISH = async (evaluate, press) => {
  const on = `document.activeElement?.closest('ui-button')?.getAttribute('aria-label') === 'Publish request'`;
  let tabs = 0;
  for (; tabs < 60 && !(await evaluate(on)); tabs++) await press('Tab');
  const here = await evaluate(`!!document.activeElement.closest('${HERE}')`);
  return { tabs: (await evaluate(on)) ? tabs : Infinity, here };
};

for (const [width, theme] of [[390, 'dark'], [1440, 'light']]) {
  for (const [surface, name] of [['web', 'web'], ['email', 'email'], ['tui', 'terminal']]) {
    const at = `${name}-${width}-${theme}`;
    test(`after a clean check on ${at}, Publish request is 1 Tab from the result, at most 2 from the top`, {
      timeout: 60000,
    }, async (t) => {
      const look = await lookTab(t, [HEAD, NOTES, BODY], CAPTURES, { prove: proofFor });
      const { evaluate, send } = look;
      const { press } = keyboard(look);
      await look.view(width, theme, 844);
      await look.open('/', `${EDITOR}?.readOnly === false`, theme);
      await evaluate('document.fonts.ready.then(() => true)');
      await evaluate(`${query(SURFACE(surface))}.click()`);
      await until(() => evaluate(`${query('[data-slot=agility-surface-bar] ui-segmented-control')}.value`),
        (value) => value === surface);
      await evaluate(`${query(CHECK)}.focus()`);
      await press('Enter');
      await until(() => evaluate(`${query('#proof-state')}.textContent`), (text) => /^Clean/.test(text ?? ''));
      ok(await evaluate(SHOW_RESULT), 'Show result goes to it');
      const result = await TO_PUBLISH(evaluate, press);
      deepEqual(await evaluate(SEEN), [true, true, true], 'the result\'s Publish request shows, whole and on top');
      if (CAPTURES) {
        await evaluate(PAINT);
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(CAPTURES, `9-publish-here-${at}.png`), Buffer.from(data, 'base64'));
      }
      await evaluate(`${query('#more ui-popover-trigger button')}.focus()`);
      const top = await TO_PUBLISH(evaluate, press);
      t.diagnostic(`${at}: result → Publish request ${result.tabs} Tabs; top → Publish request ${top.tabs} Tabs`);
      deepEqual(result, { tabs: 1, here: true }, 'one Tab from the result, the result\'s own');
      // On a phone it stands where Check page was, after More.
      deepEqual(top, { tabs: width === 390 ? 1 : 2, here: false },
        'the header\'s: More, Check page, Publish request');
      // Where it has just taken Check page's place it waits a second (src/chrome/top-row.js).
      await evaluate('new Promise((done) => setTimeout(done, 1000))');
      await press('Enter');
      await until(() => evaluate(`${query('#proof-next')}.textContent`), (text) => /ready to publish/.test(text));
      ok(await evaluate(is('#proof-status')), 'focus goes back to the result');
    });
  }
}

test('at 1680, Tab from Delete block scrolls Field name only as far as needed', { timeout: 60000 }, async (t) => {
  // A page as long as the journey's, so the details start below the window.
  const more = Array.from({ length: 12 }, (_, i) => ({
    ...BODY, id: `more${i}`, wide: [7 + 2 * i, 1, 9 + 2 * i, 12], compact: [8 + 3 * i, 1, 11 + 3 * i, 9],
  }));
  const look = await lookTab(t, [HEAD, NOTES, BODY, ...more], CAPTURES, { prove: proofFor });
  const { evaluate } = look;
  const { press } = keyboard(look);
  await look.view(1680, 'light', 844);
  await look.open('/', `${EDITOR}?.readOnly === false`, 'light');
  equal(await evaluate(`getComputedStyle(${query('main')}).display`), 'grid', 'the inspector is a column');
  await evaluate(`${EDITOR}.focusBlock('body')`);
  await press('Enter');
  for (let i = 0; i < 20 && !(await evaluate(is(LAYOUT))); i++) await press('Tab');
  ok(await evaluate(is(LAYOUT)), 'Tab reached Layout');
  await press('Tab');
  ok(await evaluate(is(DELETE)), 'and then Delete block, the last in its row');
  const from = await evaluate('scrollY');
  ok(await evaluate(`${query('.details')}.getBoundingClientRect().top > innerHeight`), 'the details start below');
  await press('Tab');
  ok(await evaluate(is(FIELD_NAME)), 'Tab goes on to Field name');
  await evaluate(PAINT);
  const [moved, bottom, height] = await evaluate(`[scrollY - ${from},
    document.activeElement.getBoundingClientRect().bottom, innerHeight]`);
  t.diagnostic(`1680: Tab onto Field name scrolled ${moved} px; its bottom at ${bottom} of ${height}`);
  deepEqual(await evaluate(SEEN), [true, true, true], 'Field name shows, whole and on top');
  ok(bottom > height - 48, `Field name sits at the window's lower edge, not centred: bottom ${bottom} of ${height}`);
});
