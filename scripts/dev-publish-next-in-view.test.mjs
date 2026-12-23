// After Publish request, its answer ("…ready to publish… nothing was sent") is in the window. Focus went back to
// the unchanged result and the words showed below the window's edge, so the press seemed to do nothing: 0 % in view at
// 390 with 200 % text, 25 % at 1440. Now they are brought into view, whole, after the result's Publish request and
// after the bar's, with focus still on the result they describe.
import { deepEqual, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { SHOW_RESULT } from '../test-support/show-result.mjs';
import { PAINT, is } from './lib/keyboard-journey.mjs';

const CAPTURES = process.env.AGILITY_EVIDENCE_DIR;
const EDITOR = query('bp-agility');
const CHECK = '#check [data-slot=button]';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const HERE = `[data-slot=agility-publish-here] ${PUBLISH}`;
const BAR = `[data-slot=agility-publish] ${PUBLISH}`;
const HEAD = {
  id: 'main', type: 'heading', heading: 'Trail guide', level: 1, wide: [1, 1, 3, 12], compact: [1, 1, 3, 9],
};
const BODY = {
  id: 'body', type: 'paragraph', text: 'Start at the gate and keep left at the fork.',
  wide: [3, 1, 5, 12], compact: [3, 1, 6, 9],
};
// A page as long as the starting page, so the details end below the window at 1440 too.
const MORE = Array.from({ length: 6 }, (_, i) => ({
  ...BODY, id: `more${i}`, wide: [5 + 2 * i, 1, 7 + 2 * i, 12], compact: [6 + 3 * i, 1, 9 + 3 * i, 9],
}));
// A clean proof at every width.
const proofFor = (_origin, { rev }) => ({
  bundle: { rev, laws: [], status: 'pass', diffs: [320, 768, 1440].map((width) => ({ width, changed_px: 0 })) },
  findings: [],
});
// The answer's share in the window, whether its middle is uncovered, and where focus is.
const NEXT = `(() => {
  const next = document.getElementById('proof-next'), r = next.getBoundingClientRect();
  const seen = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
  const hit = document.elementFromPoint(r.left + r.width / 2, Math.min(Math.max(r.top + r.height / 2, 0), innerHeight));
  return { share: r.height ? Math.round(100 * seen / r.height) : 0, uncovered: next.contains(hit),
    words: /ready to publish/.test(next.textContent), focus: document.activeElement.id };
})()`;

for (const [width, height, text, theme] of /** @type {const} */ ([
  [390, 844, 32, 'light'], [1440, 900, 16, 'dark'],
])) {
  const at = `${width}-${text * 100 / 16}-${theme}`;
  test(`at ${at}, the answer to Publish request is whole in the window`, { timeout: 90000 }, async (t) => {
    const look = await lookTab(t, [HEAD, BODY, ...MORE], CAPTURES, { prove: proofFor });
    const { evaluate, send } = look;
    const { press } = keyboard(look);
    await look.view(width, theme, height);
    await send('Page.setFontSizes', { fontSizes: { standard: text, fixed: text * 13 / 16 } });
    await look.open('/', `${EDITOR}?.readOnly === false`, theme);
    await evaluate('document.fonts.ready.then(() => true)');
    const answer = async (name) => {
      await evaluate(PAINT);
      await evaluate(PAINT);
      const now = await evaluate(NEXT);
      t.diagnostic(`${at}, ${name}: ${JSON.stringify(now)}`);
      if (CAPTURES) {
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(CAPTURES, `${name}-${at}.png`), Buffer.from(data, 'base64'));
      }
      return now;
    };

    await evaluate(`${query(CHECK)}.focus()`);
    await press('Enter');
    await until(() => evaluate(`${query('#proof-state')}.textContent`), (state) => /^Clean/.test(state ?? ''));
    ok(await evaluate(SHOW_RESULT), 'Show result goes to it');
    await press('Tab');
    ok(await evaluate(is(HERE)), 'one Tab on, the result\'s Publish request');
    await press('Enter');
    await until(() => evaluate(`${query('#proof-next')}.textContent`), (words) => /ready to publish/.test(words));
    const here = await answer('next-here');
    deepEqual(here, { share: 100, uncovered: true, words: true, focus: 'proof-status' },
      'after the result\'s Publish request, the answer is whole in the window and focus is on the result');

    // The bar's, from the top of the page: the answer is already written, so only its place can change.
    await evaluate(`${query('#more ui-popover-trigger button')}.focus(); scrollTo(0, 0)`);
    for (let i = 0; i < 4 && !(await evaluate(is(BAR))); i++) await press('Tab');
    ok(await evaluate(is(BAR)), 'Tab reached the bar\'s Publish request');
    await press('Enter');
    await until(() => evaluate('document.activeElement.id'), (id) => id === 'proof-status');
    const bar = await answer('next-bar');
    deepEqual(bar, { share: 100, uncovered: true, words: true, focus: 'proof-status' },
      'after the bar\'s Publish request, the same');
  });
}
