// The row at the top of Agility's own page, in headless Chrome at 1440, 1280, 768 and 390 px, and at 200 % text: 20 px
// between two words, 40 between two groups, and the page's edge at both ends. Nothing is filled before the check has
// passed, then Publish request alone, and the check moves nothing but what it changes. Undo stands in one place,
// whatever the page says and wherever it is scrolled to, and a block that is chosen or written in never comes in under
// the row. What has no room in it hangs whole under it (dev-top-row-under.test.mjs has more of that). With
// AGILITY_EVIDENCE_DIR set it saves row-<what>-<look>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { devLooks, EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { skip: !findChrome(), timeout: 120000 };
const button = (/** @type {string} */ name) => `.top ui-button[aria-label="${name}"] [data-slot=button]`;
const tab = (/** @type {string} */ value) => `.top nav > [data-slot=agility-surface-bar] [role=radio][value=${value}]`;
const PLACES = { name: '.top h1', add: '.top [data-slot=agility-block-popover] ui-popover-trigger > button',
  undo: button('Undo'), redo: button('Redo'), web: tab('web'), email: tab('email'), tui: tab('tui'),
  more: '#more ui-popover-trigger > button', check: '#check button', publish: button('Publish request') };
/** Where the letters of each word begin and end, what is filled, and what the row takes of the window. */
const ROW = `(() => {
  const words = Object.fromEntries(Object.entries(${JSON.stringify(PLACES)}).map(([name, at]) => {
    const node = document.querySelector(at), range = new Range();
    if (!node?.checkVisibility()) return [name, null];
    range.selectNodeContents(node);
    const { left, right } = range.getBoundingClientRect();
    return [name, [left, right]]; }));
  const top = document.querySelector('.top').getBoundingClientRect();
  return { words, ends: top.bottom, wide: document.documentElement.clientWidth,
    filled: [...document.querySelectorAll('.top :is([data-slot=button], [data-slot=popover-trigger])')]
      .filter((node) => node.checkVisibility() && !node.closest('ui-popover-content')
        && !/, 0\\)$/.test(getComputedStyle(node).backgroundColor)).map((node) => node.textContent.trim()),
    said: document.querySelector('[data-slot=agility-said-line]').innerText.trim(),
    title: document.querySelector('[data-slot=agility-canvas] h1').getBoundingClientRect().top,
    undo: document.querySelector(${JSON.stringify(PLACES.undo)}).getBoundingClientRect().top }; })()`;
const PASS = `(() => { const real = fetch; window.fetch = async (to, init) => String(to) !== '/api/proof'
  ? real(to, init) : Response.json({ bundle: { rev: ${EDITOR}.rev, laws: [], status: 'pass',
    diffs: [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 })) } }); })()`;

for (const look of /** @type {import('../test-support/dev-looks.mjs').LOOKS} */ ([[1440, 'wide', 'light', 16],
  [1280, 'wide', 'dark', 16], [768, 'wide', 'light', 16], [390, 'compact', 'light', 16], [390, 'compact', 'dark', 16],
  [1440, 'compact', 'light', 32], [390, 'compact', 'light', 32]])) {
  const [width, , , text] = look, phone = width < 600, em = text / 16, tight = width / em < 1000;
  test(`the row at ${lookName(look)}: even words, nothing filled before the check, and Undo in one place`, OPTIONS,
    async (t) => {
      const page = await devLooks(t), { evaluate, still, shot, click, wait } = page;
      await page.open(look, longArticle(3));
      await still();
      const rest = await evaluate(ROW), { words } = rest, one = !words.publish;
      await shot('row-1-rest');
      t.diagnostic(JSON.stringify(rest));
      const pairs = [['name', 'add'], ['undo', 'redo', 20], ...phone ? [] : [['add', 'undo'], ['more', 'check']],
        ...one ? [] : [['check', 'publish']],
        ...tight ? [] : [['web', 'email', 20], ['email', 'tui', 20], ['tui', 'more']]];
      // Large text on a phone has less.
      const less = width / em < 352 ? 0.4 : 1;
      const apart = pairs.map(([a, b, want = 40]) => [a, b, Number(want) * less, words[b][0] - words[a][1]]);
      deepEqual(apart.filter(([, , want, is]) => Math.abs(Number(is) - Number(want)) > 2), []);
      const edge = phone ? 12 : 16, last = words.publish ?? words.check;
      const edges = [words.name[0], width - last[1], ...phone ? [words.undo[0], width - words.more[1]] : []];
      ok(edges.every((side) => Math.abs(side - edge) < 2), `the words end at the page's edge ${edges}`);
      deepEqual([rest.filled, one, words.web === null], [[], tight, tight]);
      ok(rest.said.startsWith(tight ? 'Tap the text' : 'Page not checked yet'), rest.said);
      if (phone) ok(rest.title <= 320, `the title begins ${rest.title} px down`);

      // Whatever the page says, and wherever it is.
      const stays = async (/** @type {string} */ when) => {
        await still();
        const { words: now, undo } = await evaluate(ROW);
        deepEqual(now.undo, words.undo, `${when}: Undo has not moved`);
        ok(undo >= 0 && undo < (phone ? 60 * em : 20), `${when}: Undo is ${undo} px down`);
      };
      for (const said of ['Saving…', 'These words are so long that they need more than a line of their own, whatever '
        + 'else there is to show in the row, and here come some more of them to be quite sure of that.', '']) {
        await evaluate(`import('/src/element/key-note.js').then(({ sayKey }) =>
          sayKey(document.querySelector('[data-slot=agility-canvas]'), ${JSON.stringify(said)}))`);
        await still();
        const now = await evaluate(ROW), what = `“${said.slice(0, 20)}”`;
        deepEqual(now.words.undo, words.undo, what);
        if (said) equal(now.said, said, 'whole');
        if (said.length > 20) await shot('row-5-long');
        if (phone && said.length > 20) continue; // three lines take more than the air over the title
        deepEqual([now.ends, now.title], [rest.ends, rest.title], `${what}: the row is as high, and the page still`);
      }
      await evaluate('scrollTo(0, 500)');
      await stays('scrolled');
      await shot('row-2-scrolled');
      for (const how of ['chosen', 'written in']) {
        await evaluate(`scrollTo(0, 1200); ${EDITOR}.focusBlock('p1-1')`);
        if (how !== 'chosen') await page.key('Enter');
        await still();
        await still();
        const [block, ends] = await evaluate(`['[data-block-id=p1-1]', '.top'].map((at) =>
          document.querySelector(at).getBoundingClientRect()).map((r, i) => i ? r.bottom : r.top)`);
        ok(block >= ends - 0.5, `${how}, the block begins at ${block}, the row ends at ${ends}`);
        await stays(how);
        await shot(`row-3-${how.replace(' ', '-')}`);
      }
      await page.key('Escape');

      // A save that fails is said whole, with its button, and moves nothing either.
      await page.open(look, longArticle(3));
      const before = await evaluate(ROW);
      await evaluate(`(() => { const real = fetch; window.fetch = async (to, init) => init?.method === 'PUT'
        ? Response.json({ error: 'The disk is full.' }, { status: 500 }) : real(to, init); })();
        ${EDITOR}.apply({ op: 'patch-block', id: 'p1-1', set: { text: 'New.' } })`);
      await wait(`!document.querySelector('#retry-save').hidden`);
      await still();
      await still();
      await shot('row-6-not-saved');
      const failed = await evaluate(ROW);
      ok(/The disk is full\.[^]*Retry save/.test(failed.said), failed.said);
      deepEqual(failed.words.undo, before.words.undo);
      if (!phone) deepEqual([failed.ends, failed.title], [before.ends, before.title]);
      deepEqual(await evaluate(`['#draft-error', '#retry-save [data-slot=button]'].map((at) => {
        const node = document.querySelector(at), r = node.getBoundingClientRect();
        const on = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return [node.scrollWidth <= node.clientWidth, r.bottom <= innerHeight, node.contains(on) || on.outerHTML]
          .join();
      })`), ['true,true,true', 'true,true,true'], 'whole, and on top');

      await page.open(look, longArticle(3));
      await evaluate(PASS);
      await click('#check [data-slot=button]');
      await wait(`!document.querySelector('${PLACES.publish}').hasAttribute('data-disabled')`);
      await click('#check [data-slot=button]'); // Show result: until then it is the next step
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 700 });
      await evaluate('new Promise((done) => setTimeout(done, 300))');
      await evaluate(`scrollTo({ top: 0, behavior: 'instant' })`);
      await still();
      const passed = await evaluate(ROW);
      await shot('row-4-passed');
      deepEqual([passed.filled, passed.words.check === null], [['Publish request'], tight]);
      // Where it stands alone it is wider than Check page, and More goes a little to the left for it.
      for (const name of ['name', 'add', 'undo', 'redo', 'web', 'email', 'tui', ...tight && !phone ? [] : ['more']]) {
        deepEqual(passed.words[name], words[name], `${name} stands still`);
      }
      const box = await evaluate(`document.querySelector('${PLACES.publish}').getBoundingClientRect().right`);
      ok(Math.abs(width - box - edge) < 1, `the filled button ends at the page's edge, ${width - box}`);
      equal(await page.sideways(), true);

      // The filling is all that says which step is next. Forced colours take fillings away, but not that one.
      const FILL = `['${PLACES.publish}', '#more button', '.top'].map((at) =>
        getComputedStyle(document.querySelector(at)).backgroundColor)`;
      const theme = { name: 'prefers-color-scheme', value: look[2] };
      await page.send('Emulation.setEmulatedMedia', { features: [theme, { name: 'forced-colors', value: 'active' }] });
      await still();
      await shot('row-7-passed-forced');
      const [next, ...others] = await evaluate(FILL);
      ok(!others.includes(next) && !/, 0\)$/.test(next), `forced colours: ${next} among ${others}`);
    });
}
