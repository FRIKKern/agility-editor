// Check page pressed straight from a text, in the browser. The press itself starts the save, so the button goes off
// under it, and no check begins. It says so, and what to do once the page is saved: by mouse and by key, and by touch
// on a phone with large text. (What else it says while it is off: test/off-says-why.test.mjs.)
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { is } from './lib/keyboard-journey.mjs';

const EDITOR = query('bp-agility');
const CHECK = '#check [data-slot=button]';
const WHY = '[data-slot=agility-publish-why]';
const PAGE = [
  { id: 'main', type: 'heading', heading: 'Trail guide', level: 1, wide: [1, 1, 3, 12], compact: [1, 1, 3, 9] },
  { id: 'notes', type: 'heading', heading: 'Trail notes', level: 3, wide: [3, 1, 5, 12], compact: [3, 1, 5, 9] },
  { id: 'body', type: 'paragraph', text: 'Start at the gate and keep left at the fork.', wide: [5, 1, 7, 12],
    compact: [5, 1, 8, 9] },
];
const SAID = `(() => { const node = ${query(WHY)}, bar = ${query('.top')};
  return { text: node.textContent, seen: node.checkVisibility() && node.getBoundingClientRect().height > 0,
    inside: node.getBoundingClientRect().right <= innerWidth && bar.contains(node),
    page: document.documentElement.scrollWidth <= innerWidth }; })()`;

for (const by of ['mouse', 'touch', 'Enter']) test(`Check page pressed from an open text, by ${by}, says it waits`, {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const touch = by === 'touch';
  const { view, open, evaluate, send, click, key } = await lookTab(t, PAGE, undefined, { mouse: !touch });
  await send('Page.setFontSizes', { fontSizes: touch ? { standard: 32, fixed: 26 } : { standard: 16, fixed: 13 } });
  await view(touch ? 390 : 1440, 'light', 844);
  await open('/', `${EDITOR}?.readOnly === false && !${query('#check')}.hasAttribute('disabled')`, 'light');
  await evaluate(`{ const real = fetch, go = new Promise((done) => { window.letSave = done; });
    window.checks = 0;
    window.fetch = async (path, init) => {
      if (path === '/api/proof') {
        window.checks += 1;
        return Response.json({ error: 'Not in this test' }, { status: 500 });
      }
      const answer = await real(path, init);
      if (init?.method === 'PUT') await go;
      return answer; }; }`);
  await evaluate(`${EDITOR}.focusBlock('body')`);
  await key('Enter');
  await until(() => evaluate("document.activeElement?.localName === 'textarea'"), Boolean);
  await send('Input.insertText', { text: ' Then right.' });
  await evaluate('scrollTo(0, 0)');
  const press = async () => {
    if (by === 'mouse') return click(CHECK);
    if (by === 'Enter') {
      await evaluate(`${query(CHECK)}.focus()`);
      return key('Enter');
    }
    const at = await evaluate(`(() => { const r = ${query(CHECK)}.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    return send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const said = (/** @type {string} */ words) => until(() => evaluate(SAID),
    ({ text, seen }) => text === words && seen);
  await press();
  deepEqual(await said('Wait for the save to finish.'),
    { text: 'Wait for the save to finish.', seen: true, inside: true, page: true });
  await evaluate('letSave()');
  const saved = 'The page is saved. Press Check page again.';
  deepEqual(await said(saved), { text: saved, seen: true, inside: true, page: true });
  deepEqual([await evaluate('checks'), await evaluate(is(CHECK))], [0, true], 'no check began, and the focus stays');
  await press();
  await until(() => evaluate('checks'), (n) => n === 1);
  equal(await evaluate(`${query(WHY)}.textContent`), '', 'it is over once the check begins');
});
