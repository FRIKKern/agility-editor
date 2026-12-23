// Scout 7's wording and finish, in headless Chrome against the dev server at 390 and 1280, light and dark: Undo and
// Redo say what they would do with the block's words as they are now, in the tooltip and the accessible description;
// Check page and a publish request speak plainly; the Live page link opens a new tab, says so, and draws the 2px
// focus edge; the Proof status is a Tab stop only once it has a result; and the starter button reports its fallback.
// Set AGILITY_SCOUT7_EVIDENCE to a folder to save each look there.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { findChrome } from './lib/chrome.mjs';
import { openEditor } from '../test-support/details.mjs';
import { EDITOR, keyboard, until } from '../test-support/dev-editor-tab.mjs';

const EVIDENCE = process.env.AGILITY_SCOUT7_EVIDENCE;
const HEADING = '[data-slot=agility-block-inspector] [name=heading]';
const BAR = (name) => `bp-agility ui-toolbar ui-button[aria-label="${name}"] [data-slot=button]`;
const LIVE = '.top a[href="/live"]';
const CHECK = '#check [data-slot=button]';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const STATUS = '#proof-status';
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
/** Waits up to `ms` for `read` to give a value and returns it. @param {() => Promise<any>} read @param {string} what */
async function waitFor(read, what, ms = 90000) {
  const deadline = performance.now() + ms;
  for (;;) {
    const value = await read().catch(() => undefined);
    if (value) return value;
    ok(performance.now() < deadline, `Timed out waiting for ${what}`);
    await setTimeout(100);
  }
}
const PLAIN_NOTE = 'This version of the page passed Check page and is ready to publish. Your site publishes it; '
  + 'this local copy of the editor doesn’t, so nothing was sent.';

for (const width of [390, 1280]) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`scout 7 wording and finish at ${width} px in ${scheme}`, { timeout: 180000, skip: !findChrome() },
      async (t) => {
        const tab = await openEditor(t, width, scheme, undefined, EVIDENCE);
        const { evaluate, send, shot } = tab;
        const { press } = keyboard(tab);
        await send('Emulation.setFocusEmulationEnabled', { enabled: true });
        const saved = (condition) => until(() => evaluate(`!${EDITOR}.readOnly && (${condition})`), condition);
        const center = (selector) => evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
        /** The accessible name and description, and the tooltip, of the element `selector` names. */
        const ax = async (selector) => {
          const { result: { objectId } } = await send('Runtime.evaluate', { expression: query(selector) });
          const [node] = (await send('Accessibility.getPartialAXTree', { objectId, fetchRelatives: false })).nodes;
          return [node.name?.value, node.description?.value, await evaluate(`${query(selector)}.title`)];
        };
        /** Whether Tab moves onto the Proof status from the stop just before it in document order. */
        const tabsOntoStatus = async () => {
          const before = await evaluate(`(() => {
            const status = ${query(STATUS)};
            const stops = [...document.querySelectorAll('a[href], button, [tabindex], [contenteditable]')]
              .filter((node) => node.tabIndex >= 0 && node.checkVisibility() && !node.matches(':disabled')
                && node.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING);
            const last = stops.at(-1);
            last?.setAttribute('data-scout7-before', '');
            return !!last;
          })()`);
          ok(before, 'a Tab stop comes before the Proof status');
          await evaluate(`${query('[data-scout7-before]')}.focus()`);
          await press('Tab');
          return evaluate(`document.activeElement.id === 'proof-status'`);
        };

        await t.test('plain words on Check page', async () => {
          equal(await evaluate(`${query(CHECK)}.title`), 'Check at 5 widths and in Email and Terminal');
        });

        await t.test('Undo and Redo after an edit name the heading by its new words', async () => {
          await evaluate(`${EDITOR}.select(['h1'])`);
          await evaluate(`${query(HEADING)}.focus()`);
          await press('a', 2);
          await send('Input.insertText', { text: 'Harbour notes' });
          await press('Enter');
          await saved(`${query('[data-block-id=h1] h1')}?.textContent === 'Harbour notes'`);
          const said = 'Undo: edit to Heading “Harbour notes”';
          deepEqual(await ax(BAR('Undo')), ['Undo', said, said]);
          await center(BAR('Undo'));
          await shot('10-undo-after-edit');
          equal(await evaluate(`${EDITOR}.undo()`), true);
          await saved(`${query('[data-block-id=h1] h1')}?.textContent === 'Welcome'`);
          const redo = 'Redo: edit to Heading “Harbour notes”';
          deepEqual(await ax(BAR('Redo')), ['Redo', redo, redo]);
          equal(await evaluate(`${EDITOR}.redo()`), true);
          await saved(`${query('[data-block-id=h1] h1')}?.textContent === 'Harbour notes'`);
        });

        await t.test('Undo and Redo after a delete name the paragraph', async () => {
          await evaluate(`${EDITOR}.select(['p1'])`);
          await evaluate(`${query('[data-block-id=p1]')}.focus()`);
          await press('Delete');
          await saved(`!${query('[data-block-id=p1]')}`);
          const said = 'Undo: delete Paragraph “Start with a shape. See how it fits on a wide…”';
          deepEqual(await ax(BAR('Undo')), ['Undo', said, said]);
          await center(BAR('Undo'));
          await shot('11-undo-after-delete');
          equal(await evaluate(`${EDITOR}.undo()`), true);
          await saved(`!!${query('[data-block-id=p1]')}`);
          const redo = said.replace('Undo', 'Redo');
          deepEqual(await ax(BAR('Redo')), ['Redo', redo, redo]);
          await shot('12-redo-after-undo-delete');
          equal(await evaluate(`${EDITOR}.undo()`), true);
          await saved(`${query('[data-block-id=h1] h1')}?.textContent === 'Welcome'`);
        });

        await t.test('the Live page link opens a new tab, says so, and draws the 2px edge', async () => {
          // On a phone the link is in More.
          if (!(await evaluate(`${query(LIVE)}.checkVisibility()`))) {
            await evaluate(`${query('#more button')}.click()`);
            await until(() => evaluate(`${query(LIVE)}.checkVisibility()`), 'the link in More');
          }
          deepEqual(await evaluate(`[${query(LIVE)}.target, ${query(LIVE)}.rel]`), ['_blank', 'noopener']);
          deepEqual(await ax(LIVE), ['Live page', 'Opens in a new tab', 'Open the live page in a new tab']);
          await evaluate('window.scrollTo(0, 0)');
          await evaluate(`${query(LIVE)}.focus()`);
          ok(await evaluate(`${query(LIVE)}.matches(':focus-visible')`));
          const ring = await evaluate(`(() => {
            const link = ${query(LIVE)}, style = getComputedStyle(link);
            const probe = document.createElement('i');
            probe.style.color = 'var(--ui-ring-border)';
            link.after(probe);
            const edge = getComputedStyle(probe).color;
            probe.remove();
            return [style.outlineStyle, style.outlineWidth, style.outlineOffset, style.outlineColor === edge];
          })()`);
          deepEqual(ring, ['solid', '2px', '2px', true]);
          await shot('20-live-link-focus');
        });

        await t.test('the Proof status is a Tab stop only with a result', async () => {
          equal(await evaluate(`${query('#proof-state')}.textContent`), 'Not checked yet');
          equal(await evaluate(`${query(STATUS)}.getAttribute('role')`), 'status');
          equal(await tabsOntoStatus(), false, 'Not checked yet is not a Tab stop');
          await center(STATUS);
          await shot('30-tab-without-result');
          await evaluate(`${query(CHECK)}.click()`);
          const state = await waitFor(() => evaluate(`(() => {
            const text = ${query('#proof-state')}.textContent;
            return !['Not checked yet', 'Checking'].includes(text) && text;
          })()`), 'the check ends');
          match(state, /^Clean on Web/);
          equal(await evaluate(`${query(STATUS)}.getAttribute('role')`), 'status');
          equal(await tabsOntoStatus(), true, 'a result is a Tab stop');
          await center(STATUS);
          await shot('31-tab-with-result');
        });

        await t.test('a publish request says what happens in plain words', async () => {
          await waitFor(() => evaluate(`${query(PUBLISH)}.getAttribute('data-disabled') === null`), 'Publish request');
          await evaluate(`${query(PUBLISH)}.click()`);
          await until(() => evaluate(`!${query('#proof-next')}.hidden`), 'the next step');
          equal(await evaluate(`${query('#proof-next')}.textContent`), PLAIN_NOTE);
          equal(await evaluate('document.activeElement.id'), 'proof-status');
          await center('#proof-next');
          await shot('32-publish-request-note');
        });

        await t.test('the starter button reports limited support in Gmail and Outlook', async () => {
          await evaluate(`${query('[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]')}.click()`);
          const clients = '[data-slot=agility-mail-clients]';
          const lines = await waitFor(() => evaluate(`(() => {
            const items = [...(${query(clients)}?.children ?? [])].map((li) => li.textContent);
            return items.length && !items.some((line) => line.endsWith('Not checked yet')) && items;
          })()`), 'the client lines');
          deepEqual(lines, ['Apple Mail: No issues', 'Gmail web: Limited support', 'Gmail mobile: Limited support',
            'Outlook desktop: Limited support', 'Fastmail: No issues']);
          await center(clients);
          await shot('40-email-clients');
        });
      });
  }
}
