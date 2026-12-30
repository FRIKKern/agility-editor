// Scout 7's finish, in headless Chrome against the dev server at 390 px: the Live page link opens a new tab, says so,
// and draws the 2px focus edge; and the Proof status is a Tab stop only once it has a result.
// Set AGILITY_SCOUT7_EVIDENCE to a folder to save each look there.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { findChrome } from './lib/chrome.mjs';
import { openEditor } from '../test-support/details.mjs';
import { keyboard, until } from '../test-support/dev-editor-tab.mjs';

const EVIDENCE = process.env.AGILITY_SCOUT7_EVIDENCE;
const LIVE = '.top a[href="/live"]';
const CHECK = '#check [data-slot=button]';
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

const width = 390;
const scheme = 'light';
test(`scout 7 wording and finish at ${width} px in ${scheme}`, { timeout: 180000, skip: !findChrome() },
  async (t) => {
    const tab = await openEditor(t, width, scheme, undefined, EVIDENCE);
    const { evaluate, send, shot } = tab;
    const { press } = keyboard(tab);
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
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

    await t.test('the Live page link opens a new tab, says so, and draws the 2px edge', async () => {
      // The link is in More.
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
  });
