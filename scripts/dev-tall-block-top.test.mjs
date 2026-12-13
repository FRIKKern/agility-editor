// Scout 21, slice 4. At 390 px and 200 % text the starting image is taller than the room above the inspector sheet.
// ArrowUp from the link onto it, and Delete on the link, put focus on it; the page then showed only its empty bottom
// and its handles, its top 213 and 469–616 px above the window. A focused block taller than the room now shows its
// top, with its ring; a block that fits still comes in whole. Also at 1440, light and dark.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, LOOKS, devLooks, lookName } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';

// The focused block's top in the window, the room it has (above the pinned sheet, else the window), and its ring.
const SEEN = `(() => {
  const el = document.activeElement, sheet = document.querySelector('main > .inspector');
  const style = getComputedStyle(sheet), pinned = style.position === 'sticky' && style.bottom !== 'auto';
  const { top, bottom } = el.getBoundingClientRect(), ring = getComputedStyle(el);
  return { id: el.dataset.blockId, top: Math.round(top), height: Math.round(bottom - top),
    room: Math.round(pinned ? sheet.getBoundingClientRect().top : innerHeight),
    ring: el.matches(':focus-visible') && (ring.outlineStyle !== 'none' || ring.boxShadow !== 'none') };
})()`;

test('focus on a block taller than the room shows its top, with its ring', {
  skip: !findChrome(), timeout: 240000,
}, async (t) => {
  const tab = await devLooks(t);
  const { evaluate, key, open, saved, still, shot, sideways } = tab;
  /** Focus on the image: its top and its first 100 px (or all of it) in the room, with its ring. */
  const topShows = async (/** @type {string} */ what) => {
    await still();
    const seen = await evaluate(SEEN);
    t.diagnostic(`${what}: ${JSON.stringify(seen)}`);
    assert.equal(seen.id, 'img', `${what}: focus is on the image`);
    assert.ok(seen.top >= 0, `${what}: its top is in the window (${seen.top})`);
    assert.ok(seen.top + Math.min(seen.height, 100) <= seen.room, `${what}: its first 100 px show (${seen.room})`);
    assert.equal(seen.ring, true, `${what}: with its ring`);
    return seen;
  };
  const onLink = () => evaluate(`(${EDITOR}.select(['a1']), ${EDITOR}.focusBlock('a1'))`);
  for (const at of LOOKS) {
    await t.test(lookName(at), async () => {
      await open(at);
      await onLink();
      await still();
      await key('ArrowUp');
      const up = await topShows('ArrowUp from the link');
      await shot('tall-arrowup');
      await onLink();
      await still();
      const was = await evaluate(`${EDITOR}.rev`);
      await key('Delete');
      await saved(was);
      const gone = await topShows('Delete on the link');
      await shot('tall-delete');
      if (at[3] === 32) assert.ok(gone.height > gone.room && up.height > up.room, 'the image is taller than the room');
      assert.equal(await sideways(), true, 'no sideways page');
    });
  }
});
