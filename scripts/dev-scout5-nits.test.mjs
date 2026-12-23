import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from './lib/chrome.mjs';
import { startImage } from './lib/start-page.mjs';
import { DETAILS, FOOT, openEditor } from '../test-support/details.mjs';
import { EDITOR, keyboard, until } from '../test-support/dev-editor-tab.mjs';
import { ONLY_BLOCK } from '../src/ops/remove-block.js';
import { VIEW } from '../test-support/view-tools.mjs';

const PANEL = '[data-slot=agility-block-inspector]';
const FIELD_BINDING = '#field-binding';
const CREATION = '#field-binding [data-slot=agility-field-creation]';
const SUMMARY = '#field-binding [data-slot=agility-current-binding]';
const HEADING = PANEL + ' [name=heading]';
const LEVEL = PANEL + ' [name=level]';
const IMAGE_URL = PANEL + ' [name=src]';
const STRESS = '[data-slot=agility-viewport-bar]';
const TERMINAL = '#tui-preview pre';
const SURFACE = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]';
const BUTTON = (scope, name) => `${scope} ui-button[aria-label="${name}"] [data-slot=button]`;
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const active = (selector) => `document.activeElement.matches(${JSON.stringify(selector)})`;

for (const width of [390, 1280]) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`standalone controls at ${width} px in ${scheme}`, { timeout: 90000, skip: !findChrome() }, async (t) => {
      const { type, body } = startImage();
      const dataUrl = `data:${type};base64,${body.toString('base64')}`;
      const tab = await openEditor(t, width, scheme, (section) => {
        section.blocks.find(({ id }) => id === 'img').src = dataUrl;
      }, process.env.AGILITY_SCOUT_EVIDENCE);
      const { evaluate, send, shot, ax } = tab;
      const { press } = keyboard(tab);
      const focus = async (selector) => {
        await evaluate(`${query(selector)}.focus()`);
        ok(await evaluate(active(selector)), selector);
      };
      const enter = async (selector) => { await focus(selector); await press('Enter'); };
      const select = (id) => evaluate(`${EDITOR}.select([${JSON.stringify(id)}])`);
      const reveal = (selector) => evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
      const visible = (selector) => evaluate(`Boolean(${query(selector)}?.checkVisibility())`);
      const insert = (text) => send('Input.insertText', { text });
      const save = (condition) => until(() => evaluate(`!${EDITOR}.readOnly && (${condition})`), condition);
      const style = (selector) => evaluate(`(() => {
        const button = ${query(selector)};
        const style = getComputedStyle(button);
        // On Agility's own page a button is its words, without a frame (writing-page.css). What shows is the ring.
        const ring = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
        return [style.borderTopStyle, ring || style.boxShadow !== 'none', button.matches(':focus-visible')];
      })()`);
      await send('Emulation.setFocusEmulationEnabled', { enabled: true });
      equal(await evaluate(`matchMedia('(prefers-color-scheme: ${scheme})').matches`), true);

      await t.test('no lone Apply and a plain label for the text preview', async () => {
        // With no block chosen the panel is away.
        equal(await evaluate(`${query(PANEL)}.checkVisibility({ visibilityProperty: true })`), false);
        match(await evaluate(`${query('[data-slot=agility-said-line]')}.textContent`), /to write\./);
        equal(await visible(BUTTON(PANEL, 'Apply')), false);
        await reveal(PANEL);
        await shot('02-no-selection');
        const trigger = `${STRESS} [data-slot=select-trigger]`;
        await enter(VIEW);
        equal(await visible(trigger), true);
        equal(await evaluate(`${query(STRESS + ' [data-slot=field-label]')}.textContent`), 'Test text');
        await reveal(trigger);
        await shot('08-test-page-text');
      });

      await t.test('binding controls show and preserve keyboard focus', async () => {
        await select('h1');
        const name = `${CREATION} [aria-label="Field name"]`;
        const title = `${CREATION} [aria-label="Field title"]`;
        for (const [field, text] of [[name, 'title'], [title, 'Title']]) {
          await focus(field);
          await insert(text);
        }
        await enter(BUTTON(FIELD_BINDING, 'Add field and fill this block'));
        const unbind = BUTTON(FIELD_BINDING, 'Stop filling this block');
        await save(`${query(HEADING)}.readOnly && ${query(unbind)}.getAttribute('aria-disabled') !== 'true'`);
        equal(await visible(CREATION), false);
        ok(await evaluate(`${active(SUMMARY)} || ${active(unbind)}`), 'focus stays in the binding panel');
        await focus(HEADING);
        await press('Tab');
        const show = BUTTON(PANEL, 'Show document field');
        ok(await evaluate(active(show)));
        deepEqual(await style(show), ['solid', true, true]);
        await shot('03-show-field-binding');
        await press('Enter');
        ok(await evaluate(active(`${FIELD_BINDING} [aria-label="Document field"][data-slot=select-trigger]`)));
        await press('Tab');
        ok(await evaluate(active(unbind)));
        await shot('04-bound-compact');
        await press('Enter');
        await save(`!${query(HEADING)}.readOnly`);
        equal(await visible(CREATION), true);
        ok(await evaluate(active(SUMMARY)));
        await press('Tab');
        await press('Tab');
        ok(await evaluate(active(name)), 'the creation fields are reachable after unbinding');
        await reveal(CREATION);
        await shot('04-unbound-form');
      });

      await t.test('block fields fill the phone sheet and both editors use the same undo label', async () => {
        await select('h1');
        await focus(HEADING);
        if (width === 390) {
          // They share the panel's whole width, with one gap between them.
          const [left, right] = await evaluate(`(() => { const panel = ${query(PANEL)}.getBoundingClientRect();
            return [${query(HEADING)}.getBoundingClientRect().left - panel.left,
              panel.right - ${query(LEVEL)}.getBoundingClientRect().right]; })()`);
          ok(Math.abs(left) <= 1 && Math.abs(right) <= 1, `the fields leave ${left} and ${right} px`);
        }
        await shot('09-inspector-width');
        await press('a', 2);
        await insert('Welcome to the trail');
        await press('Enter');
        const title = `${query(BUTTON('bp-agility', 'Undo'))}.title`;
        await save(`${query('[data-block-id=h1] h1')}.textContent === 'Welcome to the trail'`);
        equal(await evaluate(title), 'Undo: edit to Heading “Welcome to the trail”');
        await reveal(BUTTON('bp-agility', 'Undo'));
        await shot('06-history');
        t.diagnostic(await evaluate(title));
        equal(await evaluate(`${EDITOR}.undo()`), true);
        await save(`${query('[data-block-id=h1] h1')}.textContent === 'Welcome'`);
        await focus('[data-block-id=h1]');
        await press('Enter');
        await until(() => evaluate(`document.activeElement.dataset.slot === 'agility-text'`), 'the inline editor');
        await press('a', 2);
        await insert('Welcome to the trail');
        await press('Enter');
        await save(`${query('[data-block-id=h1] h1')}.textContent === 'Welcome to the trail'`);
        equal(await evaluate(title), 'Undo: edit to Heading “Welcome to the trail”');
        // Enter went on to the paragraph. While that is open the panel is away.
        await press('Escape');
        await until(() => evaluate(`!${query('[data-slot=agility-text]')}`), 'the closed text');
      });

      await t.test('Use a web address is a button and SVG paste names the allowed formats', async () => {
        await select('img');
        await focus(IMAGE_URL);
        await press('Tab');
        const replace = BUTTON(PANEL, 'Use a web address');
        ok(await evaluate(active(replace)));
        deepEqual(await style(replace), ['solid', true, true]);
        await shot('03-replace-image');
        await press('Enter');
        ok(await evaluate(active(IMAGE_URL)));
        await press('Escape');
        ok(await evaluate(active(replace)), 'Escape returns focus to Use a web address');
        await press('Enter');
        await insert('data:image/svg+xml;base64,PHN2Zy8+');
        const error = `${PANEL} ui-field:has([name=src]) [data-slot=field-error]`;
        // Like Link URL, the address error waits while the author types or pastes, and shows on Enter.
        equal(await visible(error), false);
        await press('Enter');
        equal(await visible(error), true);
        match(await evaluate(`${query(error)}.textContent`), /PNG, JPEG, GIF, WebP, or AVIF/);
        equal(await evaluate(`${query(BUTTON(PANEL, 'Apply'))}.getAttribute('aria-disabled')`), 'true');
        await shot('10-svg-paste-error');
        await press('Escape');
      });

      await t.test('Terminal names the image at 80 columns', async () => {
        await reveal(SURFACE);
        await tab.click(SURFACE);
        await until(() => visible(TERMINAL), 'the terminal frame');
        match(await evaluate(`${query(TERMINAL)}.textContent`), /\[image: A triangle/);
        await evaluate(`${query(TERMINAL)}.scrollIntoView({ block: 'start' })`);
        await shot('07-terminal-image');
        await evaluate(`${query(SURFACE.replace('=tui', '=web'))}.scrollIntoView({ block: 'center' })`);
        await tab.click(SURFACE.replace('=tui', '=web'));
      });

      await t.test('the only block has a visibly disabled Delete button with its reason', async () => {
        for (const id of ['p1', 'img', 'a1']) {
          await select(id);
          equal(await evaluate(`${EDITOR}.deleteBlock()`), true);
          await save(`!${EDITOR}.section.blocks.some(({ id }) => id === '${id}')`);
        }
        await select('h1');
        await focus(LEVEL);
        // A heading's Link target and its suggestion come between Level and Apply, which keeps its stop, dimmed. Then
        // the order drawn: on a phone Layout and Delete block are in the form, over the line.
        const line = width === 390 ? [] : [`${PANEL} [data-slot=agility-panel-add] button`,
          BUTTON(PANEL, 'Move up'), BUTTON(PANEL, 'Move down'), DETAILS];
        for (const stop of [`${PANEL} [name=anchor]`, `${PANEL} ui-button[aria-label^="Use #"] [data-slot=button]`,
          BUTTON(PANEL, 'Apply'), ...line, BUTTON(PANEL, 'Layout')]) {
          await press('Tab');
          ok(await evaluate(active(stop)), stop);
        }
        await press('Tab');
        const del = BUTTON(PANEL, 'Delete block');
        ok(await evaluate(active(del)));
        deepEqual(await ax(), { role: 'button', name: 'Delete block', description: ONLY_BLOCK });
        equal(await evaluate(`${query(del)}.getAttribute('aria-disabled')`), 'true');
        const inView = await evaluate(`(() => {
          const button = ${query(del)}, note = document.getElementById(button.getAttribute('aria-describedby'));
          note.scrollIntoView({ block: 'nearest' });
          const r = note.getBoundingClientRect(), foot = document.querySelector('${FOOT}').getBoundingClientRect();
          return r.top >= button.closest('.inspector').getBoundingClientRect().top && r.bottom <= foot.top;
        })()`);
        equal(inView, true, 'the reason shows above the line without attempting to delete');
        await shot('05-only-block');
        await press('Enter');
        await press(' ');
        equal((await tab.draft()).section.blocks.length, 1);
      });

      await t.test('the live page title uses the new main heading', async () => {
        const url = await evaluate("new URL('/live', location.href).href");
        equal((await send('Page.navigate', { url })).errorText, undefined);
        await until(() => evaluate("document.readyState === 'complete' && location.pathname === '/live'")
          .catch(() => false), 'the live page');
        const title = await evaluate('document.title');
        equal(title, 'Welcome to the trail');
        t.diagnostic(`document.title = ${JSON.stringify(title)}`);
        await shot('01-live-heading');
      });
    });
  }
}
