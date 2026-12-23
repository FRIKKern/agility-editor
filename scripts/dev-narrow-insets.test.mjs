// Scout 20, owner's call 1. At 320 px and 200 % text the rem insets of .details and the Proof panel doubled with the
// text: the Proof result got 190 of the 320 px, and a clean result stood 1176 px tall. The History panel and the
// inspector sheet had the same insets. Their side insets now stop at 5vw, so at 320 and 390 px with 200 % text the
// words get at least 85 % of each panel's width, before and after Check page; Show result lands on it with its
// ring. At 100 % text (390, 768 and 1440 px) every inset is still 16 px, but on a phone the header and the panel's
// line begin 12 px in, on one edge (writing-page.css). Light and dark.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, devLooks } from '../test-support/dev-looks.mjs';
import { SHOW_RESULT } from '../test-support/show-result.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @type {[number, string, 'light' | 'dark', number][]} */
const NARROW = [[320, 'compact', 'light', 32], [320, 'compact', 'dark', 32], [390, 'compact', 'light', 32],
  [390, 'compact', 'dark', 32]];
/** @type {[number, string, 'light' | 'dark', number][]} */
const USUAL = [[390, 'compact', 'light', 16], [1440, 'wide', 'dark', 16]];

// Each panel: the width its words get, as a share of the panel's own width.
const SHARE = `(() => {
  const width = (el) => el.getBoundingClientRect().width;
  const pairs = { proof: ['#proof-status', '.details > .panel'],
    history: ['.details + .panel > h2', '.details + .panel'],
    inspector: ['main > .inspector > .panel:not([hidden])', 'main > .inspector'] };
  return Object.fromEntries(Object.entries(pairs).map(([name, [inner, outer]]) => {
    const text = document.querySelector(inner), box = document.querySelector(outer);
    return [name, text && box ? Math.round(100 * width(text) / width(box)) : null];
  }));
})()`;
// The side insets, in px: .top, .details, the Proof panel (it has no frame), History's margin and the inspector sheet.
const INSETS = `['.top', '.details', '.details > .panel', '.details + .panel', 'main > .inspector'].map((s, i) => {
  const style = getComputedStyle(document.querySelector(s));
  return parseFloat(i === 3 ? style.marginLeft : style.paddingLeft);
})`;
const STATE = `document.getElementById('proof-state').textContent`;

test('at 200 % text in a phone window the panels give their words the width', {
  skip: !findChrome(), timeout: 480000,
}, async (t) => {
  const tab = await devLooks(t);
  const { evaluate, open, wait, still, shot, sideways, send } = tab;
  const share = async (/** @type {string} */ what, names = ['proof', 'history', 'inspector']) => {
    await still();
    const all = await evaluate(SHARE), got = Object.fromEntries(names.map((name) => [name, all[name]]));
    t.diagnostic(`${what}: ${JSON.stringify(got)}`);
    for (const [name, percent] of Object.entries(got)) {
      assert.ok(percent >= 85, `${what}: ${name}'s words get ${percent} % of its width`);
    }
    assert.equal(await sideways(), true, `${what}: no sideways page`);
  };
  for (const at of NARROW) {
    const [width, , scheme] = at;
    await t.test(`${width}-200-${scheme}`, async () => {
      await open(at);
      await evaluate(`(${EDITOR}.select(['p1']), true)`);
      await wait(`!!document.querySelector('main > .inspector > .panel:not([hidden])')`);
      assert.equal(await evaluate(STATE), 'Not checked yet');
      await evaluate(`document.getElementById('proof-label').scrollIntoView({ block: 'start' })`);
      await share('not checked yet');
      await shot('insets-empty');
      // By keys, as a reader would: Space on Check page.
      await evaluate(`(${EDITOR}.select([]), document.querySelector('#check [data-slot=button]').focus(), true)`);
      await tab.key(' ');
      await wait(`!/^(Not checked yet|Checking)/.test(${STATE})`, 60000);
      await evaluate(SHOW_RESULT);
      const result = await evaluate(`(() => { const el = document.getElementById('proof-status'), style =
        getComputedStyle(el); return { state: ${STATE}, height: Math.round(el.getBoundingClientRect().height),
        ring: el.matches(':focus-visible') && style.outlineStyle !== 'none' }; })()`);
      t.diagnostic(`checked: ${JSON.stringify(result)}`);
      assert.equal(result.ring, true, 'focus is on the result, with its ring');
      await share('checked', ['proof', 'history']);
      await shot('insets-checked');
    });
  }
  for (const at of USUAL) {
    const [width, , scheme] = at;
    await t.test(`${width}-${scheme}, then 768`, async () => {
      await open(at);
      const edge = width < 600 ? 12 : 16;
      assert.deepEqual(await evaluate(INSETS), [edge, 16, 0, 16, edge], `${width}: every inset`);
      if (width !== 1440) return;
      const metrics = { width: 768, height: 900, deviceScaleFactor: 1, mobile: false };
      await send('Emulation.setDeviceMetricsOverride', metrics);
      await still();
      assert.deepEqual(await evaluate(INSETS), [16, 16, 0, 16, 16], '768: every inset is 1rem');
    });
  }
});
