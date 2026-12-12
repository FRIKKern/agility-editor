import { deepEqual, equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { keyboard, SHIFT } from '../test-support/dev-editor-tab.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { START_IMAGE } from './lib/start-page.mjs';

const CAPTURES = process.env.AGILITY_FOCUS_CAPTURES;
const EDITOR = query('bp-agility');
const READY = `${EDITOR}?.readOnly === false`;
const button = (label) => `ui-button[aria-label="${label}"] [data-slot=button]`;
const block = (id) => `[data-slot=agility-block][data-block-id=${id}]`;
const field = (name) => `.inspector [data-slot=agility-block-inspector] input[name=${name}]:not([type=hidden])`;
const CHECK = '#check [data-slot=button]';
const SHOW = (name) => `#proof-issues ${button(`Show ${name} on the Web canvas`)}`;
const BACK = '[data-slot=agility-difference-return] [data-slot=button]';
const HEAD = {
  id: 'main', type: 'heading', heading: 'Trail guide', level: 1, wide: [1, 1, 3, 12], compact: [1, 1, 3, 9],
};
const NOTES = {
  id: 'notes', type: 'heading', heading: 'Trail notes', level: 3, wide: [3, 1, 5, 12], compact: [3, 1, 5, 9],
};
const IMAGE = {
  id: 'ridge', type: 'figure', src: START_IMAGE, label: 'Image',
  wide: [5, 1, 12, 12], compact: [5, 1, 15, 9],
};
const ACTION = {
  id: 'action', type: 'action', label: 'Open map', href: '#s1',
  wide: [12, 1, 16, 9], compact: [15, 1, 19, 9],
};
const CANVAS = [HEAD, NOTES, IMAGE, ACTION];

async function open(look, width, theme) {
  const { evaluate } = look;
  const height = width === 390 ? 844 : 900;
  await look.view(width, theme, height);
  await look.open('/', READY, theme);
  await evaluate('document.fonts.ready.then(() => true)');
  deepEqual(await evaluate('[innerWidth, innerHeight, document.documentElement.dataset.colorScheme]'),
    [width, height, theme]);
  if (process.env.CI_FONT === '1') ok(await evaluate(`getComputedStyle(${EDITOR}).fontFamily.includes('Verdana')`));
}

async function shot(look, name) {
  await look.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
  if (!CAPTURES) return;
  const { data } = await look.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(data, 'base64'));
}

async function tabTo(look, selector, modifiers = 0) {
  const { press } = keyboard(look);
  for (let step = 0; step < 32; step++) {
    if (await look.evaluate(`document.activeElement === ${query(selector)}`)) return;
    await press('Tab', modifiers);
  }
  equal(await look.evaluate('document.activeElement.outerHTML.slice(0, 160)'), selector, 'Tab reaches the control');
}

async function visibleFocus(look, selector) {
  const state = await look.evaluate(`(() => {
    const node = document.activeElement;
    const { left, right, top, bottom } = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return {
      focused: node.matches(${JSON.stringify(selector)}) && node.matches(':focus-visible'),
      ring: style.boxShadow !== 'none' || (style.outlineStyle !== 'none' && style.outlineColor !== 'rgba(0, 0, 0, 0)'),
      visible: left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight &&
        [top + 2, bottom - 2].every((y) => node.contains(document.elementFromPoint((left + right) / 2, y))),
    };
  })()`);
  deepEqual(state, { focused: true, ring: true, visible: true }, selector);
}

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
      const view = button('Width');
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

// The bar's Undo by keys after a Delete keeps the pressed Undo whole on screen (no jump to the block), and says
// its step with no box over the bar's Undo, Redo or Width.
const box = (look, selector) => look.evaluate(`JSON.parse(JSON.stringify(${query(selector)}.getBoundingClientRect()))`);
const meets = (a, b) => a.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
for (const [width, theme, size] of [[320, 'dark', 32], [390, 'light', 32], [1440, 'light', 16]]) {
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
    for (const label of ['Undo', 'Redo', 'Width']) ok(!meets(note, await box(look, button(label))), label);
  });
}
