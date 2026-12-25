// In Chrome, with a real mouse and real keys: the author writes in "Edit paragraph", then in the panel's field for the
// same paragraph. The words changed last stand, in one place in the block, and the bar says so inside the window. One
// Undo brings the form's words, the next what was there first. While the form is open the panel is away
// (panel-away.js), and Tab goes on to it; in a window of 1660 px or more it stands beside the page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort } from '../test-support/chrome-env.mjs';
import { field } from '../test-support/details.mjs';
import { EDITOR } from '../test-support/dev-editor-tab.mjs';
import { author, CTRL, ONE, soon, TITLE, TWO } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const FIELD = '[data-slot=agility-block-inspector] [data-block-type]:not([hidden]) textarea[name=text]';
const FORM = '[aria-label="Edit paragraph"][role=group]';
const BLOCK = `${EDITOR}.section.blocks.find(({ id }) => id === 'p1')`;
/** The bar's sentence about it, as an eye meets it. */
const SAID = `(() => {
  const line = [...document.querySelectorAll('[data-slot=agility-said-line] [data-words]')]
    .find((at) => at.checkVisibility() && /replaced a change/.test(at.textContent));
  const r = line?.getBoundingClientRect(), top = r && document.elementFromPoint(r.left + 4, r.top + r.height / 2);
  return !!r && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
    && !!top && (line.contains(top) || top.contains(line));
})()`;

/** Tab, from the form and on, until the focus is in the panel.
 * @param {import('../test-support/text-owner-author.mjs').Author} a
 * @returns {Promise<string>} the way there */
async function toPanel(a) {
  const way = [];
  for (let n = 0; n < 30; n++) {
    const at = await a.evaluate(`(() => { const at = document.activeElement;
      return { there: !!at.closest('.inspector'), name: at.getAttribute('aria-label') ?? at.localName }; })()`);
    way.push(at.name);
    if (at.there) return way.join(' > ');
    await a.press('Tab');
    await a.react(60);
  }
  throw new Error(`Tab never comes to the panel: ${way.join(' > ')}`);
}

/** @param {import('../test-support/text-owner-author.mjs').Author} a @param {string} find */
async function click(a, find) {
  const spot = await a.evaluate(`(() => { const at = document.querySelector('${find}');
    at.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = at.getBoundingClientRect();
    return { x: r.left + Math.min(r.width / 2, 30), y: r.top + Math.min(r.height / 2, 14) }; })()`);
  for (const [type, buttons] of /** @type {const} */ ([['mouseMoved', 0], ['mousePressed', 1], ['mouseReleased', 0]])) {
    await a.send('Input.dispatchMouseEvent', { type, ...spot, buttons,
      button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    await sleep(90);
  }
}

const HOW = ['a click on another text', 'back in the form', 'Apply paragraph, straight from the field'];
for (const width of [1700, 1440, 390]) for (const how of HOW) {
  test(`${width} px, form, then field, ended by ${how}: the field’s words stand`,
    { skip: !findChrome(), timeout: 120000 }, async (t) => {
      const port = await freePort();
      assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
      const a = await author(port, 'page', { width, blocks: [{ id: 'h1', type: 'heading', level: 1, heading: TITLE },
        { id: 'p1', type: 'paragraph', text: ONE }, { id: 'p2', type: 'paragraph', text: TWO }] });
      const block = () => a.evaluate(BLOCK);
      const undo = async () => {
        await a.evaluate(`document.querySelector('ui-button[aria-label="Undo"] [data-slot=button]').click()`);
        await a.react(400);
      };
      try {
        const was = await block();
        await a.openForm('p1');
        await a.type(' form words');
        if (width < 1660) t.diagnostic(`${width}: ${await toPanel(a)}`);
        await field(a, FIELD);
        await a.type(' panel words');
        if (how === 'back in the form') {
          await click(a, `${FORM} textarea`);
          await a.react(200);
          const now = await a.evaluate(`(() => { const at = document.activeElement;
            return [!!at.closest('${FORM}'), at.value]; })()`);
          assert.deepEqual(now, [true, `${ONE} panel words`], 'the caret is in the form, on the newest words');
          await a.press('Enter', CTRL);
          assert.ok(await soon(() => a.evaluate(`!document.querySelector('${FORM}')`)), 'the form closes');
        } else if (how.startsWith('Apply')) {
          await click(a, 'ui-button[aria-label="Apply paragraph"] [data-slot=button]');
          assert.ok(await soon(() => a.evaluate(`!document.querySelector('${FORM}')`)), 'the form closes');
        } else {
          await click(a, '[data-block-id=p2] p');
          assert.ok(await soon(() => a.evaluate(`document.activeElement.closest('[data-slot=agility-text]')
            ?.closest('[data-block-id]')?.dataset.blockId === 'p2'`)), 'the pressed text opens');
        }
        await a.react(200);
        assert.deepEqual(await block(), { ...was, text: `${ONE} panel words` });
        assert.ok(await a.evaluate(SAID), 'the bar says so, inside the window');
        const dir = process.env.AGILITY_EVIDENCE_DIR;
        if (dir) {
          const { writeFile } = await import('node:fs/promises');
          const { data } = await a.send('Page.captureScreenshot', { format: 'png' });
          await writeFile(`${dir}/last-words-${how.split(' ')[0]}-${width}.png`, Buffer.from(data, 'base64'));
        }
        await undo();
        const form = await block();
        assert.ok(!('text' in form), JSON.stringify(form));
        assert.ok(JSON.stringify(form.content).includes(`${ONE} form words`), JSON.stringify(form));
        await undo();
        assert.deepEqual(await block(), was);
        await a.rest();
      } finally { await a.close(); }
    });
}
