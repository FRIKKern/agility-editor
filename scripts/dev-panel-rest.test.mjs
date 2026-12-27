// With no block chosen the panel at the foot is away, and the bar says how to begin until the first change, on a wide
// window and on a phone. Tab reaches the panel all the same. With AGILITY_EVIDENCE_DIR set it saves
// <what>-<width>-light.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { open, OPTIONS } from '../test-support/panel-away-tab.mjs';

for (const width of [1440, 390]) {
  test(`at ${width} px it is away until a block is chosen, and the bar says how to begin`, OPTIONS, async (t) => {
    const { evaluate, press, look, shot } = await open(t, width);
    const bar = () => evaluate(`document.querySelector('[data-slot=agility-said-line]').innerText.trim()`);
    const how = await evaluate("matchMedia('(hover: none)').matches") ? 'Tap the text twice to write.'
      : 'Click the text to write.';
    await evaluate(`${EDITOR}.select([])`);
    await until(async () => (await bar()).includes(how) || (await bar()).startsWith('Page not'), 'the hint');
    const rest = await look();
    equal(rest.seen, false);
    ok(rest.under.includes('Proof'), rest.under.join(', '));
    // What the page says of the check has its place there too, and is never covered. Under 1000 px Check page alone
    // says that the page isn't checked.
    equal(await bar(), width === 390 ? how : `Page not checked yet. ${how}`);
    await shot('rest');
    await evaluate(`${EDITOR}.select(['p1'])`);
    const chosen = await look();
    equal(chosen.seen, true);
    // Fill from a field, under the panel, has more to show for a block. Nothing above that moves.
    const above = (/** @type {number[]} */ [y, , ...places]) => [y, ...places];
    deepEqual(above(chosen.still), above(rest.still), 'nothing moves');
    await shot('chosen');
    await evaluate(`${EDITOR}.select([]), document.querySelector('[data-slot=agility-canvas]').focus()`);
    equal((await look()).seen, false);
    for (let tabs = 0; tabs < 12; tabs++) {
      await press('Tab');
      if (await evaluate("Boolean(document.activeElement.closest('.inspector'))")) break;
    }
    equal(await evaluate('document.activeElement.textContent.trim()'), 'Go to Check page');
    equal((await look()).seen, true);
    ok(await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Mine' } })`));
    await until(async () => !(await bar()).includes(how), 'the hint is over');
  });
}
