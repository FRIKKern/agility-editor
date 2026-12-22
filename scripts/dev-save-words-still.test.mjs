// What the page says of saving never moves a button. "Saving…" and "Saved." take no room at all, and a refusal takes
// its room under the bar, so Undo, Wide, + Block and Check page stand where they stood. A press on the canvas isn't
// moved either: what comes meanwhile takes its room when the pointer is let go.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
import { author, ONE } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const CONTROL = ':is(a, button, [data-slot=button], [role=radio])', BAR = 'bp-agility > [data-slot=agility-bar]';
const DIR = process.env.AGILITY_EVIDENCE_DIR;
const REASON = 'The second paragraph is longer than this page allows. Make it shorter, or split it in two, and save '
  + 'the page again.';
/** Where every control in the header and the bar stands in the page, by name, and the canvas. */
const PLACES = `(() => {
  const at = (node) => { const r = node.getBoundingClientRect(); return [r.left, r.top + scrollY].map(Math.round); };
  const controls = document.querySelectorAll('.top ${CONTROL}, ${BAR} ${CONTROL}');
  return { controls: Object.fromEntries([...controls].filter((node) => node.getClientRects().length)
    .map((node) => [node.textContent.trim(), at(node)])),
  canvas: at(document.querySelector('[data-slot=agility-canvas]')) };
})()`;
/** Whether what is said is whole in the window's width, and clear of the bar's controls and the page's words. */
const CLEAR = `(() => {
  const box = (node) => { const range = document.createRange(); range.selectNodeContents(node);
    return range.getBoundingClientRect(); };
  const said = box(document.querySelector('#draft-error')), meets = (r) => r.left < said.right && said.left < r.right
    && r.top < said.bottom && said.top < r.bottom;
  return said.width > 20 && said.left >= 0 && said.right <= innerWidth
    && ![...document.querySelectorAll('${BAR} ${CONTROL}, #retry-save button, [data-block-id] :is(h1, p)')]
      .some((node) => meets(box(node)) || meets(node.getBoundingClientRect()));
})()`;

/** @param {import('node:test').TestContext} t @param {number} width @param {'light' | 'dark'} scheme @param {number} px
 * the browser's text size */
async function open(t, width, scheme, px) {
  const port = await freePort();
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  const a = await author(port, 'page', { width });
  t.after(() => a.close());
  await a.send('Page.setFontSizes', { fontSizes: { standard: px, fixed: Math.round(px * 0.8) } });
  await a.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await a.reload();
  const shot = async (/** @type {string} */ name) => {
    if (!DIR) return;
    await mkdir(DIR, { recursive: true });
    await a.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    const { data } = await a.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(DIR, `${name}-${width}${px > 16 ? '-200' : ''}-${scheme}.png`), Buffer.from(data, 'base64'));
  };
  const places = () => a.evaluate(PLACES), clear = () => a.evaluate(CLEAR);
  /** Writes in the first paragraph, and finishes it. */
  const write = async (/** @type {string} */ words) => {
    await a.open('p1');
    await a.type(words);
    await a.press('Escape');
  };
  return { ...a, shot, places, clear, write };
}

/** @type {[number, 'light' | 'dark', number][]} */
const RUNS = [[1440, 'light', 16], [1440, 'dark', 16], [390, 'light', 16], [390, 'dark', 16], [390, 'light', 32],
  [1440, 'light', 32]];
for (const [width, scheme, px] of RUNS) {
  test(`nothing in the header or the bar moves while the page saves, at ${width} in ${scheme}, ${px} px text`, {
    skip: !findChrome(), timeout: 180000,
  }, async (t) => {
    const a = await open(t, width, scheme, px);
    const before = await a.places();
    const names = Object.keys(before.controls);
    for (const name of ['Undo', 'Wide', '+ Block', 'Check page']) assert.ok(names.includes(name), names.join(', '));
    a.hold({ how: 422, body: { error: REASON } });
    await a.write(' More');
    await a.sent();
    await a.during(async () => {
      assert.equal(await a.said(), 'Saving…');
      assert.deepEqual(await a.places(), before, 'neither a button nor the page moves for “Saving…”');
      assert.equal(await a.clear(), true, '“Saving…” is in sight, clear of the buttons and the words');
      await a.shot('saving');
    });
    await a.answered();
    assert.ok((await a.said()).endsWith(REASON), await a.said());
    assert.deepEqual((await a.places()).controls, before.controls, 'no button moves for a refusal');
    assert.equal(await a.clear(), true, 'the refusal is whole, clear of the buttons and the words');
    await a.shot('refused');

    a.hold();
    await a.pressOn(`document.querySelector('#retry-save button')`);
    await a.sent();
    await a.during(async () => {
      assert.equal(await a.said(), 'Saving…');
      assert.deepEqual((await a.places()).controls, before.controls, 'nor for the next try');
      assert.equal(await a.clear(), true, '“Saving…” stands beside Retry save');
      await a.shot('trying-again');
    });
    await a.answered();
    assert.equal(await a.said(), 'Saved.');
    assert.deepEqual(await a.places(), before, 'all is where it was');
    assert.equal(await a.clear(), true);
    await a.shot('saved');

    await a.server.elsewhere((section) => { section.blocks[0].heading = 'Somebody’s title'; });
    a.server.answer();
    await a.write(' again');
    await a.rest();
    assert.match(await a.said(), /changed somewhere else/);
    assert.deepEqual((await a.places()).controls, before.controls, 'no button moves for somebody else’s version');
    await a.shot('conflict');
  });
}

test('a refusal that comes while a block is pressed moves the page only once the press is over', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const a = await open(t, 1440, 'light', 16);
  const top = () => a.evaluate(`${a.block('p2')}.getBoundingClientRect().top`);
  const mouse = (/** @type {string} */ type, /** @type {{ x: number, y: number }} */ spot) =>
    a.send('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount: 1 });
  a.hold({ how: 422, body: { error: REASON } });
  await a.write(' More');
  await a.sent();
  const was = await top();
  const spot = await a.evaluate(`(() => { const r = ${a.block('p2')}.getBoundingClientRect();
    return { x: r.left + 5, y: r.top + 5 }; })()`);
  await mouse('mousePressed', spot);
  await a.answered();
  assert.ok((await a.said()).endsWith(REASON), 'it is said at once');
  assert.equal(await top(), was, 'the block stays under the pointer');
  await mouse('mouseReleased', spot);
  await a.react();
  assert.deepEqual(await a.evaluate(`document.querySelector('bp-agility').selected`), ['p2'], 'the press took it');
  assert.ok(await top() > was, 'then the message takes its room');
  assert.equal((await a.words())[1], `${ONE} More`);
});
