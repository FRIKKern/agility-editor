// A save conflict at phone width and after a refused reset. In two real tabs: this tab's Redo of Reset is refused
// because the other tab saved, and an edit made after that is unsaved as a refused save's is: Copy my edit shows,
// leaving the page warns, and Load's dialog, which names Copy, has it on the page. At 320 and 390 with 200 % text,
// light and dark: every button in the conflict line and in Load's dialog is whole in the window, Reset's and Load's
// dialogs open with the focused button and its ring in view, and Escape puts focus back on a Load that is in view.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openConflictTab as open } from '../test-support/conflict-tab.mjs';
import { MORE, resetPage } from '../test-support/reset.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { findChrome } from './lib/chrome.mjs';

const WRAP = '[data-slot=agility-conflict]';
const LOAD = '#load-newer [data-slot=button]';
const COPY = '#copy-edit [data-slot=button]';
import { REDO } from '../test-support/page-row.mjs';
const OPEN = 'ui-dialog-content[data-open]';
const RING = 8;
/** The focused control and its ring are in the window, and inside its dialog's panel when it has one. */
const FOCUS_SEEN = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return 'nothing is focused';
  const r = el.getBoundingClientRect();
  const panel = el.closest('[data-slot=dialog-content]');
  const p = panel ? panel.getBoundingClientRect() : { top: 0, bottom: innerHeight };
  const edge = panel?.clientTop ?? 0;
  const top = Math.max(0, p.top + edge), bottom = Math.min(innerHeight, p.bottom - edge);
  const seen = r.height > 0 && r.top - ${RING} >= top && r.bottom + ${RING} <= bottom && r.left >= 0
    && r.right <= innerWidth;
  return seen || \`\${el.textContent.trim()} at \${Math.round(r.top)}-\${Math.round(r.bottom)} in \${top}-\${bottom}\`;
})()`;
// In an open dialog BarkUI gives the buttons that close it another slot name.
const BUTTONS = ':is([data-slot=button], [data-slot=dialog-close])';
/** Every button under `scope` shows its whole label inside the window. @param {string} scope */
const cut = (scope) => `[...document.querySelectorAll('${scope} ${BUTTONS}')].filter((b) => {
  const r = b.getBoundingClientRect();
  return r.left < 0 || r.right > innerWidth || b.scrollWidth > b.clientWidth;
}).map((b) => b.textContent)`;
/** What is wrong with the two answers in Load's dialog: they lie on each other, or are underlined as the buttons in the
 * line are, which the dialog lies in. */
const ANSWERS = `(() => {
  const nodes = [...document.querySelectorAll('${OPEN} [data-dialog-actions] ${BUTTONS}')];
  if (nodes.length !== 2) return ['there are ' + nodes.length + ' answers'];
  const [a, b] = nodes.map((node) => node.getBoundingClientRect());
  return [a.right <= b.left || b.right <= a.left || a.bottom <= b.top
    || b.bottom <= a.top || 'they lie on each other: ' + [a, b].map((r) => [r.left, r.right, r.top, r.bottom].join()),
    nodes.every((node) => getComputedStyle(node).textDecorationLine === 'none') || 'they are underlined']
    .filter((one) => one !== true); })()`;

test('an edit after a Redo of Reset another tab refused offers Copy my edit and warns on leaving', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { evaluate, send, click, wait, shot, draft, enter, port, url } = await open(t, 1440, 'light', 16);
  assert.equal(await evaluate(`editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Mine' } })`), true);
  await wait(`editor.rev === '2' && !editor.readOnly`);
  await resetPage(evaluate, click);
  await wait(`editor.rev === '3' && !editor.readOnly`);
  await evaluate("document.querySelector('#undo-reset button').focus()");
  await enter();
  await wait(`editor.rev === '4' && !editor.readOnly`);

  // The other tab opens the page and saves an edit.
  const other = await openTab(port, { timeoutMs: 15000 });
  t.after(() => other.close());
  await other.send('Page.bringToFront');
  assert.equal((await other.send('Page.navigate', { url })).errorText, undefined);
  const otherEditor = "document.querySelector('bp-agility')";
  for (let tries = 0; !(await other.evaluate(`${otherEditor}?.rev === '4' && !${otherEditor}.readOnly`)); tries++) {
    assert.ok(tries < 200, 'the other tab loads the page');
    await new Promise((done) => setTimeout(done, 50));
  }
  await other.evaluate(`${otherEditor}.apply({ op: 'patch-block', id: 'h1', set: { heading: 'From the other tab' } })`);
  for (let tries = 0; (await draft()).rev !== '5'; tries++) {
    assert.ok(tries < 200, 'the other tab saves');
    await new Promise((done) => setTimeout(done, 50));
  }
  // Back to this tab: a tab in the background draws no frames.
  await send('Page.bringToFront');
  await evaluate(`document.querySelector('${REDO}').focus()`);
  await enter();
  await wait(`document.activeElement?.id === 'draft-error' && !document.querySelector('${WRAP}').hidden`);
  assert.equal(await evaluate("document.getElementById('copy-edit').hidden"), true, 'nothing is unsaved yet');
  assert.equal(await evaluate("dispatchEvent(new Event('beforeunload', { cancelable: true }))"), true);

  // This tab keeps writing: nothing is saved over the other tab's version, and nothing is lost without a word.
  assert.equal(await evaluate(`editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Written after' } })`),
    true);
  await wait(`!document.getElementById('copy-edit').hidden`);
  assert.equal(await evaluate("dispatchEvent(new Event('beforeunload', { cancelable: true }))"), false,
    'leaving the page warns');
  const kept = await draft();
  assert.deepEqual([kept.rev, kept.section.blocks[0].heading], ['5', 'From the other tab']);
  await shot('01-edit-after-refused-redo');

  await evaluate(`document.querySelector('${LOAD}').focus()`);
  await enter();
  await wait(`!!document.querySelector('${OPEN}')`);
  assert.match(await evaluate(`document.querySelector('${OPEN}').textContent`),
    /Press Copy my edit first to keep its words\./);
  assert.equal(await evaluate(`!!document.querySelector('${COPY}').getClientRects().length`), true,
    'the Copy my edit the dialog names is on the page');
  assert.deepEqual(await evaluate(ANSWERS), []);
  await shot('02-load-dialog-names-copy');
});

/** @type {[number, string][]} */
const PHONES = [[320, 'dark'], [320, 'light'], [390, 'light'], [390, 'dark']];
for (const [width, scheme] of PHONES) {
  test(`Reset's and Load's dialogs keep their buttons whole and focus in view at ${width} in ${scheme}, 200 % text`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { evaluate, send, key, wait, shot, enter, elsewhere } = await open(t, width, scheme, 32);
    await send('Emulation.setDeviceMetricsOverride', { width, height: 640, deviceScaleFactor: 1, mobile: false });
    assert.equal(await evaluate(`editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Mine' } })`), true);
    await wait(`editor.rev === '2' && !editor.readOnly`);

    // Reset by keys: More, then Reset. Its dialog opens with the focused answer in sight.
    await evaluate(`document.querySelector('${MORE}').focus()`);
    await enter();
    await wait("document.querySelector('#reset button').getClientRects().length > 0");
    await evaluate("document.querySelector('#reset button').focus()");
    await enter();
    await wait(`!!document.querySelector('#reset-dialog ${OPEN}')
      && !!document.activeElement?.closest('#reset-dialog')`);
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    assert.equal(await evaluate(FOCUS_SEEN), true);
    assert.deepEqual(await evaluate(cut('#reset-dialog')), []);
    await shot('03-reset-dialog');
    await key('Escape');
    await wait(`!document.querySelector('${OPEN}')`);

    // A save refused for a newer version: the line's buttons are whole.
    await elsewhere();
    assert.equal(await evaluate(`editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Typed here' } })`),
      true);
    await wait(`editor.getAttribute('draft-unsaved') === 'conflict' && !document.querySelector('${WRAP}').hidden`);
    await evaluate(`document.querySelector('${LOAD}').scrollIntoView({ block: 'center' })`);
    assert.deepEqual(await evaluate(cut(WRAP)), []);
    await shot('04-conflict-line');

    // Load by keys: its dialog's buttons are whole, and focus is in sight.
    await evaluate(`document.querySelector('${LOAD}').focus()`);
    await enter();
    await wait(`!!document.querySelector('${OPEN}') && !!document.activeElement?.closest('${OPEN}')`);
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    assert.equal(await evaluate(FOCUS_SEEN), true);
    assert.deepEqual([await evaluate(cut(OPEN)), await evaluate(ANSWERS)], [[], []]);
    await shot('05-load-dialog');
    for (let tab = 0; tab < 2; tab++) {
      await key('Tab');
      assert.equal(await evaluate(FOCUS_SEEN), true, 'each answer comes into view as it takes focus');
      assert.deepEqual(await evaluate(cut(OPEN)), []);
    }
    await shot('06-load-dialog-answer');

    // Escape: nothing loads, and focus is back on Load, in view.
    await key('Escape');
    await wait(`!document.querySelector('${OPEN}') && document.activeElement === document.querySelector('${LOAD}')`);
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    assert.equal(await evaluate(FOCUS_SEEN), true);
    assert.equal(await evaluate('editor.section.blocks[0].heading'), 'Typed here', 'nothing loaded');
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'no sideways scroll');
    await shot('07-after-escape');
  });
}
