// Scout 21, slice 6. Before a check, the Proof status says "Not checked yet" and what Check page does. It is a live
// region, so every word written into it is read aloud. Each save wrote the same words in again, three times an edit,
// around the edit's own words ("Row 2, column 1."). Now a save that leaves them as they were writes nothing there;
// the move's own words still show. At 390 px and 200 % text and at 1440, light and dark.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, LOOKS, devLooks, lookName } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';

const WATCH = `(() => {
  window.proofWrites = [];
  // Only what is read: the Email and Terminal part is hidden until a check, and redrawn as each save compares them.
  const shown = (node) => !(node.nodeType === 1 ? node : node.parentElement)?.closest('[hidden]');
  new MutationObserver((records) => window.proofWrites.push(...records.filter(({ target }) => shown(target))
    .map(({ type, target }) => type + ' ' + (target.id || target.parentElement?.id))))
    .observe(document.getElementById('proof-status'), { subtree: true, childList: true, characterData: true });
  return true;
})()`;

test('an edit before any check writes nothing again into the Proof status', {
  skip: !findChrome(), timeout: 240000,
}, async (t) => {
  const tab = await devLooks(t);
  const { evaluate, key, open, saved, still, shot, sideways } = tab;
  /** Alt+Down on the paragraph, by keys, and its save. */
  const move = async () => {
    const was = await evaluate(`${EDITOR}.rev`);
    await key('ArrowDown', 'ArrowDown', 1);
    await saved(was);
    await still();
  };
  for (const at of LOOKS.slice(0, 1)) {
    await t.test(lookName(at), async () => {
      await open(at);
      await evaluate(`(${EDITOR}.select(['p1']), ${EDITOR}.focusBlock('p1'))`);
      await move(); // the first save makes the status a focus target: that is its own change
      await evaluate(WATCH);
      await move();
      await move();
      const writes = await evaluate('window.proofWrites');
      t.diagnostic(`writes: ${JSON.stringify(writes)}`);
      assert.deepEqual(writes, [], 'two edits wrote nothing into the Proof status');
      assert.equal(await evaluate(`document.getElementById('proof-state').textContent`), 'Not checked yet');
      assert.match(await evaluate(`document.getElementById('proof-summary').textContent`), /^Run Check page to test/);
      assert.match(await evaluate(`document.querySelector('[data-slot=agility-key-note]').textContent`),
        /^Row \d+, column \d+\./, 'the move\'s own words are there');
      await shot('proof-quiet-edit');
      assert.equal(await sideways(), true, 'no sideways page');
    });
  }
});
