// Scout 21, slice 4. At 390 px and 200 % text the starter image fits above the inspector sheet, but for an edge: the
// bar's line of messages, two lines high at that text, stands over it at the window's top (calm-bar.js).
// Also exercise a taller image in the same grid. ArrowUp and Delete must show its top and ring even when
// it cannot fit. Measure the real room after each action, as the sheet can change height.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page, validateM1Page } from '../src/model/m1-page.js';
import { EDITOR, LOOKS, devLooks, lookName } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';

// Twelve rows plus eleven gaps at the 375 px compact preset exceed even the full 844 px viewport.
function tallPage() {
  const page = createM1Page();
  const places = page.layout.frames.compact.places;
  assert.ok(places);
  places.img.area = [6, 1, 18, 9];
  places.a1.area = [18, 1, 20, 9];
  assert.deepEqual(validateM1Page(page), []);
  return page;
}

// The focused block's top in the window, the room it has (above the pinned sheet, else the window), and its ring.
const SEEN = `(() => {
  const el = document.activeElement, sheet = document.querySelector('main > .inspector');
  const style = getComputedStyle(sheet), pinned = style.position === 'sticky' && style.bottom !== 'auto';
  const { top, bottom } = el.getBoundingClientRect(), ring = getComputedStyle(el);
  return { id: el.dataset.blockId, top, height: bottom - top,
    room: pinned ? sheet.getBoundingClientRect().top : innerHeight,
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
  for (const at of LOOKS.slice(0, 1)) {
    const cases = at[1] === 'compact' ? ['starter', 'tall'] : ['starter'];
    for (const kind of cases) await t.test(`${lookName(at)} ${kind}`, async () => {
      await open(at, kind === 'tall' ? tallPage() : undefined);
      await onLink();
      await still();
      await key('ArrowUp');
      const up = await topShows('ArrowUp from the link');
      await shot(`${kind}-arrowup`);
      await onLink();
      await still();
      const was = await evaluate(`${EDITOR}.rev`);
      await key('Delete');
      await saved(was);
      const gone = await topShows('Delete on the link');
      await shot(`${kind}-delete`);
      for (const { top, height, room } of [up, gone]) {
        if (kind === 'tall') assert.ok(height > room, 'the image is taller than the room');
        else assert.ok(top + height <= room + (at[3] === 32 ? 24 : 0), 'the whole starter image shows');
      }
      assert.equal(await sideways(), true, 'no sideways page');
    });
  }
});
