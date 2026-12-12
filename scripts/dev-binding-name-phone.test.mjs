// Field name on a phone at 200 % text (32 px), light and dark: from the window's bottom edge, a bad name's error and a
// taken name's words and button come into view with the box as the author types. Tab reaches the button, which picks
// the field in Document field, empties the box so its error and the button go, and moves to Fill this block, its
// ring in view. Set AGILITY_EVIDENCE_DIR for the shots.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, MOD, PAINT, SEEN, is, keyboard, waiter } from './lib/keyboard-journey.mjs';

const FIELD = '#field-binding [data-slot=agility-field-creation] ui-field';
const NAME = `${FIELD} input[aria-label="Field name"]`;
const PICK = `${FIELD} ui-button[aria-label="Pick Intro from Document field"] [data-slot=button]`;
const FILL = '#field-binding ui-button[aria-label="Fill this block"] [data-slot=button]';
const TAKEN = '“intro” already exists. Pick Intro from Document field above to fill this block.';
// [the box, the error and the button that shows] each whole inside the window and every box that clips it, on top.
const WHOLE = `[...document.querySelectorAll(${JSON.stringify(`${NAME}, ${FIELD}[invalid] ui-field-error, ${FIELD}
  ui-button:not([hidden]) [data-slot=button]`)})].map((el) => {
  const r = el.getBoundingClientRect();
  let [top, bottom] = [0, innerHeight];
  for (let up = el.parentElement; up; up = up.parentElement) {
    if (getComputedStyle(up).overflowY === 'visible') continue;
    const box = up.getBoundingClientRect();
    [top, bottom] = [Math.max(top, box.top), Math.min(bottom, box.bottom)];
  }
  const hit = document.elementFromPoint(r.left + 4, r.bottom - 4);
  const seen = r.height > 0 && r.top >= top - 1 && r.bottom <= bottom + 1 && !!hit && el.contains(hit);
  return seen || \`\${el.localName} \${r.top | 0}–\${r.bottom | 0} in \${top | 0}–\${bottom | 0}, on top: \${
    hit?.outerHTML.slice(0, 60)}\`;
})`;
// The box's place, unchanged over three frames: the page has finished laying out at 200 %.
const STILL = `new Promise((done) => { let last = '', same = 0; const box = document.querySelector('${NAME}');
  const tick = () => { const at = String(box.getBoundingClientRect().top) + scrollY;
    same = at === last ? same + 1 : 0; last = at; same >= 3 ? done(true) : requestAnimationFrame(tick); }; tick(); })`;

test('at 390 px and 200 % text, Field name keeps its error and the way to a taken field in view', {
  skip: !findChrome(), timeout: 180000,
}, async (t) => {
  const tab = await journeyTab(t);
  const { evaluate, send, server } = tab;
  const wait = waiter(evaluate);
  const { press, type } = keyboard(send);
  const draftUrl = new URL('/api/draft', server.url);
  // Each look starts from the same page, unbound, and one field; a PUT without a revision replaces the draft.
  const { section } = await (await fetch(draftUrl)).json();
  const body = JSON.stringify({ section, fields: [{ name: 'intro', title: 'Intro', type: 'string' }] });
  for (const scheme of ['light', 'dark']) {
    await t.test(scheme, async () => {
      await send('Page.navigate', { url: 'about:blank' });
      const metrics = { width: 390, height: 844, deviceScaleFactor: 1, mobile: false };
      await send('Emulation.setDeviceMetricsOverride', metrics);
      await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      assert.equal((await fetch(draftUrl, { method: 'PUT', body })).status, 200);
      assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false
        && !!customElements.get('ui-select')`);
      await evaluate(`document.fonts.ready.then(() => { ${EDITOR}.select(['p1']); return true; })`);
      await wait(`document.querySelector('${NAME}')?.disabled === false`);
      // Tab leaves the box at the window's bottom edge; its error is empty and unmarked until the author types.
      await evaluate(STILL);
      await evaluate(`(() => { const box = document.querySelector('${NAME}');
        box.scrollIntoView({ block: 'end' }); box.focus({ preventScroll: true }); })()`);
      await evaluate(STILL);
      assert.deepEqual(await evaluate(WHOLE), [true], 'empty: the box alone, whole');
      await type('my field');
      await wait(`!!document.querySelector('${FIELD}[invalid]')`);
      await evaluate(STILL);
      assert.deepEqual(await evaluate(WHOLE), [true, true], 'a bad name: the box and its error, whole');
      await saveEvidence(tab, `field-name-bad-390-200-${scheme}`);
      await press('a', MOD);
      await press('Delete');
      await evaluate(`document.querySelector('${NAME}').scrollIntoView({ block: 'end' })`);
      await type('intro');
      const error = `document.querySelector('${FIELD}[invalid] ui-field-error')?.textContent`;
      await wait(`${error} === ${JSON.stringify(TAKEN)}`);
      await evaluate(STILL);
      assert.deepEqual(await evaluate(WHOLE), [true, true, true], 'a taken name: the box, its words and Pick Intro');
      await saveEvidence(tab, `field-name-taken-390-200-${scheme}`);
      await press('Tab');
      await wait(is(PICK));
      assert.deepEqual(await evaluate(SEEN), [true, true, true], 'Pick Intro, with its ring');
      await press('Enter');
      await wait(`${is(FILL)} && document.querySelector('#field-binding ui-select').value === 'intro'`);
      await evaluate(PAINT);
      assert.deepEqual(await evaluate(SEEN), [true, true, true], 'Fill this block, with its ring');
      const left = `[document.querySelector('${NAME}').value, !!document.querySelector('${FIELD}[invalid]'),
        !!document.querySelector('${PICK}')?.checkVisibility()]`;
      assert.deepEqual(await evaluate(left), ['', false, false], 'picked: the box empties, and its error and Pick go');
      await saveEvidence(tab, `field-name-picked-390-200-${scheme}`);
      await press('Enter');
      await wait(`/filled from Intro$/.test(document.querySelector('#field-binding [data-slot=agility-current-binding]')
        .textContent)`);
    });
  }
});
