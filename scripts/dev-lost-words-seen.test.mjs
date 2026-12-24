// In Chrome, with a real mouse: the author writes in "Edit paragraph", then in the panel's field for the same
// paragraph, and clicks another text. While the form is open the panel is away (panel-away.js), and Tab goes on to it;
// in a window of 1660 px or more it stands beside the page. The form's words go in, and the field can't take them. The
// bar says which words stayed out, inside the window, also when the click has opened a text and when a third one is
// clicked. Undo then puts the words back in the field. The words of a form whose paragraph is deleted are read whole,
// and what is wrong in a field, a Reset that failed and a letter that was not written stand beside lost words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort } from '../test-support/chrome-env.mjs';
import { DETAILS, field } from '../test-support/details.mjs';
import { EDITOR } from '../test-support/dev-editor-tab.mjs';
import { author, ONE, soon, TITLE, TWO } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const FIELD = '[data-slot=agility-block-inspector] [data-block-type]:not([hidden]) textarea[name=text]';
const MINE = 'panel words';
const blocks = () => [{ id: 'h1', type: 'heading', level: 1, heading: TITLE },
  { id: 'p1', type: 'paragraph', text: ONE }, { id: 'p2', type: 'paragraph', text: TWO }];
/** What an eye meets in the bar's place for words, and whether the lost words are whole and inside the window. */
const LOOK = `(() => {
  const parts = [...document.querySelectorAll('[data-slot=agility-said-line] > div')]
    .filter((at) => at.checkVisibility());
  const line = parts.map((at) => at.querySelector('[data-words]')).find((at) => at?.textContent.includes('${MINE}'));
  const r = line?.getBoundingClientRect(), top = r && document.elementFromPoint(r.left + 4, r.top + r.height / 2);
  return { seen: parts.map((at) => at.textContent.trim()).filter(Boolean),
    whole: !!r && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
      && line.scrollWidth <= line.clientWidth, over: !!line && !!top && (line.contains(top) || top.contains(line)),
    drawn: line?.dataset.said ?? line?.textContent ?? '', at: r && [r.left, r.top, r.right, r.bottom].map(Math.round),
    open: document.activeElement.closest('[data-slot=agility-text]')?.closest('[data-block-id]')?.dataset.blockId };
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

for (const width of [1700, 1440, 390]) for (const [first, second] of [['h1', 'p2'], ['p2', 'h1']]) {
  test(`${width} px, a click on ${first}, then on ${second}: the lost words are seen, and Undo brings them back`,
    { skip: !findChrome(), timeout: 120000 }, async (t) => {
      const port = await freePort();
      assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
      const a = await author(port, 'page', { width, blocks: blocks() });
      const click = async (/** @type {string} */ id) => {
        const spot = await a.evaluate(`(() => { const at = document.querySelector('[data-block-id=${id}] :is(h1, p)');
          at.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = at.getBoundingClientRect();
          return { x: r.left + Math.min(r.width / 2, 30), y: r.top + Math.min(r.height / 2, 14) }; })()`);
        for (const [type, buttons] of /** @type {const} */ ([['mouseMoved', 0], ['mousePressed', 1],
          ['mouseReleased', 0]])) {
          await a.send('Input.dispatchMouseEvent', { type, ...spot, buttons, button: buttons || type !== 'mouseMoved'
            ? 'left' : 'none', clickCount: type === 'mouseMoved' ? 0 : 1 });
          await sleep(90);
        }
        assert.ok(await soon(async () => (await a.evaluate(LOOK)).open === id), `the text in ${id} opens`);
        await sleep(600); // the page has settled, and what covers the words would have come
      };
      const look = async (/** @type {string} */ when) => {
        const now = await a.evaluate(LOOK);
        t.diagnostic(`${width} ${when}: ${JSON.stringify(now)}`);
        assert.ok(now.whole && now.over, `${when}: ${JSON.stringify(now)}`);
        assert.ok(!now.seen.some((/** @type {string} */ each) => /saves/.test(each)), 'the hint waits');
      };
      try {
        await a.openForm('p1');
        await a.type(' form words');
        if (width < 1660) t.diagnostic(`${width}: ${await toPanel(a)}`);
        await field(a, FIELD);
        await a.type(` ${MINE}`);
        await click(first);
        await look('after the click');
        const shot = process.env.AGILITY_EVIDENCE_DIR;
        if (shot) {
          const { writeFile } = await import('node:fs/promises');
          const { data } = await a.send('Page.captureScreenshot', { format: 'png' });
          await writeFile(`${shot}/lost-words-${first}-${width}.png`, Buffer.from(data, 'base64'));
        }
        await click(second);
        await look('after the next click');
        await a.evaluate(`document.querySelector('ui-button[aria-label="Undo"] [data-slot=button]').click()`);
        await a.react(400);
        await a.evaluate(`${EDITOR}.focusBlock('p1')`);
        assert.ok(await soon(async () => (await a.evaluate(`document.querySelector('${FIELD}')?.value ?? ''`))
          .includes(MINE)), 'the words are in the field again');
        await a.rest();
      } finally { await a.close(); }
    });
}

/** Every sentence an eye meets in the bar: what is drawn, its box, and whether it is inside the window with nothing
 * over it, at its first and its last line. */
const READ = `[...document.querySelectorAll('[data-slot=agility-said-line] > div')].filter((at) => at.checkVisibility())
  .flatMap((at) => [...at.children].map((each) => each.querySelector('[data-slot=button]') ?? each))
  .filter((at) => at.checkVisibility() && at.textContent.trim()).map((at) => {
    const r = at.getBoundingClientRect(), hits = [r.top + 6, r.bottom - 6].map((y) => {
      const top = document.elementFromPoint(r.left + 6, y);
      return !!top && (at.contains(top) || top.contains(at)); });
    return { drawn: at.dataset.said ?? at.textContent.trim(), box: [r.left, r.top, r.right, r.bottom].map(Math.round),
      inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
        && at.scrollWidth <= at.clientWidth + 1, over: hits.every(Boolean) }; })`;
/** @param {any} a @param {string} name */
async function picture(a, name) {
  const dir = process.env.AGILITY_EVIDENCE_DIR;
  if (!dir) return;
  const { writeFile } = await import('node:fs/promises');
  const { data } = await a.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${dir}/${name}.png`, Buffer.from(data, 'base64'));
}
const LONG = 'It was bought in Bergen by my grandmother in the spring of the year she moved, and it has stood in this '
  + 'window ever since, lit every evening at six, “also in the summer, she said, when nobody needs it”.';

for (const width of [1440, 390]) {
  test(`${width} px, a deleted paragraph’s form: every word is read, and it is true after Undo and Redo`,
    { skip: !findChrome(), timeout: 120000 }, async (t) => {
      const port = await freePort();
      assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
      const a = await author(port, 'page', { width, blocks: blocks() });
      try {
        await a.openForm('p1');
        await a.type(` ${LONG}`, 15);
        await a.evaluate(`${EDITOR}.apply({ op: 'remove-block', id: 'p1' }, 'Deleted')`);
        for (const [step, there] of /** @type {const} */ ([['', false], ['undo', true], ['redo', false]])) {
          if (step) await a.evaluate(`${EDITOR}.${step}()`);
          await a.react(400);
          assert.equal(await a.evaluate(`${EDITOR}.section.blocks.some(({ id }) => id === 'p1')`), there);
          const seen = await a.evaluate(READ);
          t.diagnostic(`${width} ${step || 'deleted'}: ${JSON.stringify(seen)}`);
          await picture(a, `lost-form-${step || 'deleted'}-${width}`);
          assert.equal(seen.length, 1);
          assert.ok(seen[0].inside && seen[0].over, step);
          assert.match(seen[0].drawn, /^The paragraph was deleted\b/);
          assert.ok(seen[0].drawn.endsWith(`: ${ONE} ${LONG.replace(/[“”]/g, '"')}`), 'every word, to the last');
        }
      } finally { await a.close(); }
    });

  test(`${width} px, what is wrong in a field, a Reset that failed and lost words are all read together`,
    { skip: !findChrome(), timeout: 120000 }, async (t) => {
      const port = await freePort();
      assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
      const a = await author(port, 'page', { width, blocks: [...blocks(),
        { id: 'h2', type: 'heading', level: 2, heading: 'By the window' }] });
      const anchor = '[data-slot=agility-block-inspector] [data-block-type]:not([hidden]) input[name=anchor]';
      try {
        for (const id of ['h2', 'h1']) {
          await a.choose(id);
          await field(a, anchor);
          await a.type(id === 'h2' ? 'by the pier' : 'two words', 15);
        }
        // The form is closed over the field.
        await a.evaluate(`document.activeElement.blur(), document.querySelector('${DETAILS}').click()`);
        await a.evaluate(`${EDITOR}.apply({ op: 'remove-block', id: 'h2' }, 'Deleted')`);
        await a.react(400);
        await a.evaluate(`Promise.all([import('/src/chrome/said-place.js'), import('/src/element/key-note.js')])
          .then(([{ sayIn }, { sayKey }]) => {
            sayIn(document.querySelector('#reset-status'), 'Could not reset the page. The page is unchanged. '
              + 'The disk is full.', { short: 'Could not reset the page.' });
            sayKey(document.querySelector('[data-slot=agility-canvas]'), '“o” was not written: no text is open. '
              + 'Choose a text and press Enter to write.', { beside: true,
                short: '“o” was not written: no text is open.' });
          })`);
        await a.react(400);
        const seen = await a.evaluate(READ), all = seen.map((/** @type {any} */ { drawn }) => drawn).join(' | ');
        t.diagnostic(`${width}: ${JSON.stringify(seen)}`);
        await picture(a, `lost-beside-${width}`);
        for (const part of [/Link target not saved/, /Go to Link target/, /was deleted.*: by the pier/,
          /Could not reset the page/, /“o” was not written: no text is open/]) assert.match(all, part);
        assert.ok(seen.every((/** @type {any} */ each) => each.inside && each.over), 'each is whole and in the window');
        /** @type {number[][]} */ const tops = seen.filter((/** @type {any} */ { drawn }) => !/^Go to/.test(drawn))
          .map((/** @type {any} */ { box }) => box).sort((/** @type {any} */ x, /** @type {any} */ y) => x[1] - y[1]);
        for (let i = 1; i < tops.length; i++) assert.ok(tops[i][1] >= tops[i - 1][3], 'none lies over another');
      } finally { await a.close(); }
    });
}
