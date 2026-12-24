import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { SHOW_RESULT } from '../test-support/show-result.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_PROOF_MEASUREMENT_CAPTURES;
const PANEL = '[aria-labelledby=proof-label]';
const CHECK = '#check [data-slot=button]';
const STATUS = '#proof-status';
const SHOW = '#proof-issues [data-slot=button]';
const NOTHING = 'Nothing to check yet: use Start again on the canvas for a page to write on.';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const HEADING = { id: 'welcome', type: 'heading', heading: 'Welcome', level: 1,
  wide: [1, 1, 2, 16], compact: [1, 1, 2, 9] };

test('Check page explains a text mismatch, leads to the result, and never calls an empty page clean',
  { timeout: 180000, skip: !findChrome() }, async (t) => {
    let mismatch = false;
    /** @type {import('../src/core/proof-findings.js').ProofFinding[]} */ let findings = [];
    const look = await lookTab(t, [HEADING], CAPTURES, {
      prove: async (origin, draft, frames, port) => {
        const canvas = structuredClone(draft);
        if (mismatch) canvas.section.blocks[0].heading = 'Welcome back';
        const result = await prove(origin, canvas, frames, port);
        findings = result.findings;
        return result;
      },
    });
    const { capture, evaluate, open, seed, view } = look;
    const { press } = keyboard(look);
    const words = (selector) => evaluate(`${query(selector)}?.innerText`);
    const focused = (selector) => evaluate(`document.activeElement === ${query(selector)}
      && document.activeElement.matches(':focus-visible')`);
    const check = async () => {
      await evaluate(`${query(CHECK)}.focus()`);
      await press('Enter');
      const state = await until(() => words('#proof-state'),
        (now) => /^(Blocked$|Clean on Web\b|Nothing to check)/.test(now));
      await evaluate(SHOW_RESULT);
      return state;
    };
    for (const theme of ['light', 'dark']) {
      await view(390, theme);
      const ready = `${query('bp-agility')}?.readOnly === false && !${query('#check')}.hasAttribute('disabled')`;

      await seed([HEADING]);
      await open('/', ready, theme);
      mismatch = true;
      equal(await check(), 'Blocked', theme);
      deepEqual(findings.filter(({ law }) => law === 'incomplete'), [
        { law: 'incomplete', reason: 'text-mismatch', blockId: HEADING.id, widths: [320, 480, 768, 1280, 1440] },
      ]);
      match(await words('#proof-summary'), /^Layout measured at only 0 of 5 widths\. 1 issue needs a fix\b/, theme);
      equal(await evaluate(`${query('#proof-issues li')}?.firstChild.textContent`),
        'Heading “Welcome” shows different words in the editor and on the live page, '
          + 'so its layout couldn’t be compared.', theme);
      equal(await evaluate("document.querySelectorAll('#proof-issues li').length"), 1, theme);
      doesNotMatch(await words('#proof-findings'), /check the page again/i, theme);
      equal(await evaluate('document.documentElement.scrollWidth'), 390, theme);
      ok(await focused(STATUS), `${theme}: the result has visible focus`);
      await capture(`mismatch-390-${theme}`, PANEL);
      for (let step = 0; step < 6 && !(await focused(SHOW)); step++) await press('Tab');
      ok(await focused(SHOW), `${theme}: Tab reaches Show with visible focus`);
      await press('Enter');
      await until(() => evaluate("document.activeElement?.closest('[data-block-id]')?.dataset.blockId"),
        (id) => id === HEADING.id);

      mismatch = false;
      await seed([]);
      await open('/', ready, theme);
      equal(await words('#proof-state'), 'Not checked yet', theme);
      // Nothing is measured on a page with no blocks: never clean, and Publish request is held with the same words.
      equal(await check(), NOTHING, theme);
      equal(await evaluate(`${query('#proof-empty')}.hidden`), true, theme);
      deepEqual(await evaluate(`[${query(PUBLISH)}.getAttribute('aria-disabled'), ${query(PUBLISH)}.title]`),
        ['true', NOTHING], theme);
      ok(await focused(STATUS), `${theme}: the line has visible focus`);
      equal(await evaluate("document.querySelectorAll('#proof-issues li').length"), 0, theme);
      equal(await evaluate('document.documentElement.scrollWidth'), 390, theme);
      await capture(`empty-390-${theme}`, PANEL);
    }
  });
