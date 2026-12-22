// Saving never moves a button, whatever the page says of it: "Saving…", a refusal with its reason, the next try,
// "Saved." and somebody else's version. "Saving…" and "Saved." move nothing else either. All of it stands in the bar's
// own place for words, whole in the window and clear of the buttons (../src/chrome/said-place.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LONG, open, options, REASON } from '../test-support/save-words.mjs';

const CONTROL = ':is(a, button, [data-slot=button], [role=radio])', BAR = 'bp-agility > [data-slot=agility-bar]';
/** Where every control in the header and the bar stands in the page, by name, and the canvas. What a message offers,
 * as Retry save, comes and goes with it, and isn't one of them. */
const PLACES = `(() => {
  const at = (node) => { const r = node.getBoundingClientRect(); return [r.left, r.top + scrollY].map(Math.round); };
  const controls = document.querySelectorAll('.top ${CONTROL}, ${BAR} ${CONTROL}');
  return { controls: Object.fromEntries([...controls].filter((node) => node.getClientRects().length
      && !node.closest('[data-slot=agility-said]'))
    .map((node) => [node.textContent.trim(), at(node)])),
  canvas: at(document.querySelector('[data-slot=agility-canvas]')) };
})()`;
/** Whether what is said is whole in the window's width, and clear of the bar's controls and the page's words. Where it
 * takes more than half the window it scrolls inside its place, and only what is in sight there counts. */
const CLEAR = `(() => {
  const place = document.querySelector('[data-slot=agility-said]').getBoundingClientRect();
  const box = (node) => { const range = document.createRange(); range.selectNodeContents(node);
    return range.getBoundingClientRect(); };
  const { left, right, width, top, bottom } = box(document.querySelector('#draft-error'));
  const said = { left, right, width, top: Math.max(top, place.top), bottom: Math.min(bottom, place.bottom) };
  const meets = (r) => r.left < said.right && said.left < r.right && r.top < said.bottom && said.top < r.bottom;
  return said.width > 20 && said.left >= 0 && said.right <= innerWidth
    && ![...document.querySelectorAll('${BAR} ${CONTROL}, #retry-save button, [data-block-id] :is(h1, p)')]
      .some((node) => meets(box(node)) || meets(node.getBoundingClientRect()));
})()`;

/** @type {[number, 'light' | 'dark', number][]} */
const RUNS = [[1440, 'light', 16], [1440, 'dark', 16], [768, 'light', 16], [390, 'light', 16], [390, 'dark', 16],
  [1440, 'light', 32], [768, 'light', 32], [390, 'light', 32]];
for (const [width, scheme, px] of RUNS) {
  const at = `at ${width} in ${scheme}, ${px} px text`;
  test(`nothing in the header or the bar moves while the page saves, ${at}`, options, async (t) => {
    const a = await open(t, width, px, scheme), clear = () => a.evaluate(CLEAR);
    // The bar stays in the window while the page scrolls, so its place in the page is measured from the page's top.
    const places = async () => {
      await a.evaluate('scrollTo(0, 0)');
      await a.react(100);
      return a.evaluate(PLACES);
    };
    const before = await places();
    const names = Object.keys(before.controls);
    for (const name of ['Undo', 'Wide', '+ Block', 'Check page']) assert.ok(names.includes(name), names.join(', '));
    a.hold({ how: 422, body: { error: REASON } });
    await a.write(' More');
    await a.sent();
    await a.during(async () => {
      assert.equal(await a.said(), 'Saving…');
      assert.deepEqual(await places(), before, 'neither a button nor the page moves for “Saving…”');
      assert.equal(await clear(), true, '“Saving…” is in sight, clear of the buttons and the words');
      await a.shot('saving');
    });
    await a.answered();
    assert.ok((await a.said()).endsWith(REASON), await a.said());
    assert.deepEqual((await places()).controls, before.controls, 'no button moves for a refusal');
    assert.equal(await clear(), true, 'the refusal is whole, clear of the buttons and the words');
    await a.shot('refused');
    a.server.answer({ how: 422, body: { error: LONG } });
    await a.write(' and more');
    await a.rest();
    assert.ok((await a.said()).endsWith(LONG), await a.said());
    assert.deepEqual((await places()).controls, before.controls, 'nor for one that needs many lines');
    assert.equal(await clear(), true, 'it stands clear too');
    await a.shot('refused-at-length');

    a.hold();
    await a.pressOn(`document.querySelector('#retry-save button')`);
    await a.sent();
    await a.during(async () => {
      assert.equal(await a.said(), 'Saving…');
      assert.deepEqual((await places()).controls, before.controls, 'nor for the next try');
      assert.equal(await clear(), true, '“Saving…” stands beside Retry save');
      await a.shot('trying-again');
    });
    await a.answered();
    assert.equal(await a.said(), 'Saved.');
    assert.deepEqual(await places(), before, 'all is where it was');
    assert.equal(await clear(), true);
    await a.shot('saved');

    await a.server.elsewhere((section) => { section.blocks[0].heading = 'Somebody’s title'; });
    a.server.answer();
    await a.write(' again');
    await a.rest();
    assert.match(await a.said(), /changed somewhere else/);
    assert.deepEqual((await places()).controls, before.controls, 'no button moves for somebody else’s version');
    await a.shot('conflict');
  });
}
