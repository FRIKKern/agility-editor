import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { keyboard, SHIFT } from '../test-support/dev-editor-tab.mjs';
import {
  block, button, CANVAS, CAPTURES, EDITOR, open, READY, shot, tabTo, visibleFocus,
} from '../test-support/focus-scroll.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { VIEW } from '../test-support/view-tools.mjs';
import { SHOW_RESULT } from '../test-support/show-result.mjs';

const field = (name) => `.inspector [data-slot=agility-block-inspector] input[name=${name}]:not([type=hidden])`;
const CHECK = '#check [data-slot=button]';
const SHOW = (name) => `#proof-issues ${button(`Show ${name} on the Web canvas`)}`;
const BACK = '[data-slot=agility-difference-return] [data-slot=button]';

// Control which issues the server reports so this suite tests focus independently of the layout judge.
function proofFor(_origin, { section, rev }) {
  const blocks = Object.fromEntries(section.blocks.map((block) => [block.id, block]));
  const findings = [];
  if (blocks.notes?.level === 3) {
    findings.push({ law: 'skipped-heading-level', blockId: 'notes', level: 3, previous: 1 });
  }
  if (!blocks.ridge?.alt) findings.push({ law: 'missing-alt', blockId: 'ridge' });
  if (blocks.action?.label === 'Open map') findings.push({ law: 'clipped-text', blockId: 'action', widths: [390] });
  const laws = findings.map(({ law }) => ({ id: law, status: 'fail', measured: 1 }));
  return { bundle: { rev, laws, status: laws.length ? 'fail' : 'pass', diffs: [] }, findings };
}

for (const width of [1440, 390]) {
  for (const theme of ['light', 'dark']) {
    const at = `${width}-${theme}`;
    test(`Tab keeps the editor header visible with and without a selection at ${at}`, { timeout: 45000 }, async (t) => {
      const look = await lookTab(t, CANVAS, CAPTURES);
      const { evaluate } = look;
      await open(look, width, theme);
      const view = VIEW;
      await tabTo(look, view);
      deepEqual(await evaluate(`${EDITOR}.selected`), []);
      await visibleFocus(look, view);
      await shot(look, `empty-selection-${at}`);

      // Seed Undo and Redo, then start the keyboard journey on a selected block well below the header.
      for (const label of ['View map', 'See route']) {
        ok(await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'action', set: { label: '${label}' } })`));
        await until(() => evaluate(READY), Boolean);
      }
      ok(await evaluate(`${EDITOR}.undo()`));
      await until(() => evaluate(READY), Boolean);
      ok(await evaluate(`${EDITOR}.focusBlock('action')`));
      await tabTo(look, view, SHIFT);
      await visibleFocus(look, view);
      await shot(look, `view-${at}`);
      const undo = button('Undo');
      await tabTo(look, undo, SHIFT);
      await visibleFocus(look, undo);
      await shot(look, `undo-${at}`);
      const redo = button('Redo');
      await tabTo(look, redo);
      await visibleFocus(look, redo);
      await shot(look, `redo-${at}`);
      deepEqual(await evaluate(`${EDITOR}.selected`), ['action']);
    });

    test(`Proof shows a visible fixing field and drops a stale return at ${at}`, { timeout: 45000 }, async (t) => {
      const look = await lookTab(t, CANVAS, CAPTURES, { prove: proofFor });
      const { evaluate, send } = look;
      const { press } = keyboard(look);
      await open(look, width, theme);
      const check = async (state) => {
        await tabTo(look, CHECK);
        await press('Enter');
        await until(() => evaluate(`${query('#proof-state')}.textContent`),
          (text) => state instanceof RegExp ? state.test(text) : text === state);
        ok(await evaluate(SHOW_RESULT));
      };
      await check('Blocked');
      for (const [label, id, name] of [['Trail notes', 'notes', 'level'], ['Open map', 'action', 'label'],
        ['Image', 'ridge', 'alt']]) {
        await tabTo(look, SHOW(label));
        await visibleFocus(look, SHOW(label));
        await press('Enter');
        await visibleFocus(look, field(name));
        deepEqual(await evaluate(`${EDITOR}.selected`), [id]);
        await shot(look, `show-${id}-${at}`);
        if (id === 'ridge') {
          const picture = await evaluate(`(() => {
            const img = ${query(block(id) + ' img')};
            const { left, right, top, bottom } = img.getBoundingClientRect();
            const { top: sheetTop } = ${query('.inspector')}.getBoundingClientRect();
            return {
              loaded: img.complete && img.naturalWidth > 0,
              visible: top >= 0 && bottom <= Math.min(innerHeight, sheetTop) &&
                img.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2)),
              fitsAboveSheet: img.closest('[data-slot=agility-block]').getBoundingClientRect().height <= sheetTop,
            };
          })()`);
          equal(picture.loaded, true, 'the test decoded the image');
          equal(picture.fitsAboveSheet, width === 1440, 'only the desktop fixture fits above the inspector');
          if (width === 1440) ok(picture.visible, 'the image stays above the inspector');
        } else {
          await tabTo(look, BACK, SHIFT);
          await visibleFocus(look, BACK);
          await press('Enter');
          await visibleFocus(look, SHOW(label));
        }
      }

      await send('Input.insertText', { text: 'A triangle on a plain background' });
      await press('Tab');
      await until(() => evaluate(`${READY} && ${query('#proof-state')}.textContent === 'Not checked yet'`), Boolean);
      equal(await evaluate(`Boolean(${query(BACK)})`), false, 'editing retires the originating Proof row');
      for (const [id, set] of [['notes', { level: 2 }], ['action', { label: 'Map' }]]) {
        ok(await evaluate(`${EDITOR}.apply(${JSON.stringify({ op: 'patch-block', id, set })})`));
        await until(() => evaluate(READY), Boolean);
      }
      await check(/^Clean on Web\b(?!.*, with gaps)/);
      equal(await evaluate("document.querySelectorAll('#proof-issues li').length"), 0);
      await tabTo(look, button('Publish request'));
      // Where it has just taken Check page's place it waits a second (src/chrome/top-row.js).
      await evaluate('new Promise((done) => setTimeout(done, 1000))');
      await press('Enter');
      await visibleFocus(look, '#proof-status');
      equal(await evaluate(`Boolean(${query(BACK)})`), false);
      await shot(look, `publish-${at}`);
    });
  }
}

// On a phone at 200 % text (32 px), ⌘Z after + Block › Hero puts focus back on the block selected before, far above
// the window. It is brought whole into view and on top (not under the header or the sheet), and the note says it.
const PALETTE = '[data-slot=agility-block-popover] ui-popover-trigger:defined button';
const HERO = '[data-template-id=hero] [data-slot=button]';
for (const theme of ['light', 'dark']) {
  test(`Undo of a Hero insert shows its focus at 390, 200 % text, ${theme}`, { timeout: 60000 }, async (t) => {
    const look = await lookTab(t, CANVAS, CAPTURES);
    const { evaluate, send } = look;
    const { press } = keyboard(look);
    await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await open(look, 390, theme);
    ok(await evaluate(`${EDITOR}.focusBlock('main')`));
    const rev = await evaluate(`${EDITOR}.rev`);
    for (const [control, opened] of [[PALETTE, true], [HERO, false]]) {
      await until(() => evaluate(`!!${query(control)}?.checkVisibility()`), Boolean);
      await evaluate(`${query(control)}.focus()`);
      await press('Enter');
      if (opened) await until(() => evaluate(`${query(PALETTE)}.getAttribute('aria-expanded')`), (v) => v === 'true');
    }
    await until(() => evaluate(`${READY} && ${EDITOR}.rev !== '${rev}'`), Boolean);
    await press('z', 2);
    await until(() => evaluate(`${READY} && ${EDITOR}.selected.join()`), (ids) => ids === 'main');
    await visibleFocus(look, block('main'));
    equal(await evaluate(`${query('[data-slot=agility-key-note]')}.textContent`), 'Undid: inserted Hero.');
    await shot(look, `undo-hero-390-200-${theme}`);
  });
}
