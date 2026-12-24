// What the row at the top says and what is under it, on Agility's own page in headless Chrome: at 390, 768 and 1024 px,
// and at 200 % text. No message is ever cut, or lies on the page's title; ordinary words move nothing. View, opened
// from More, has room of its own and is gone when it is shut. A real Tab into the row never moves a page that is
// scrolled. The check's result stands until it is seen. At 320 px, also with 200 % text, a refused save is read whole.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { devLooks, EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { skip: !findChrome(), timeout: 120000 };
/** @type {typeof import('../test-support/dev-looks.mjs').LOOKS} */
const NARROW = [[390, 'compact', 'light', 16], [768, 'wide', 'light', 16], [768, 'compact', 'light', 32],
  [390, 'compact', 'light', 32]];
const FACTS = `(() => {
  const box = (at) => { const node = document.querySelector(at); if (!node?.checkVisibility()) return null;
    const { left, top, right, bottom } = node.getBoundingClientRect(); return { left, top, right, bottom }; };
  const line = document.querySelector('[data-slot=agility-said-line]'), said = line.parentElement;
  const words = [...line.querySelectorAll('p')].filter((node) => node.textContent && node.checkVisibility());
  const button = (name) => '.top ui-button[aria-label="' + name + '"] [data-slot=button]';
  const range = new Range();
  range.selectNodeContents(document.querySelector('[data-slot=agility-canvas] h1'));
  return { y: scrollY, at: document.activeElement.closest('ui-button')?.getAttribute('aria-label')
      ?? document.activeElement.textContent.trim().slice(0, 20),
    focus: document.activeElement.getBoundingClientRect().top,
    words: words.map((node) => node.dataset.said ?? node.textContent),
    cut: [...words, ...document.querySelectorAll('.top [data-slot=button]')].filter((node) => node.checkVisibility()
      && node.scrollWidth > node.clientWidth + (node.localName === 'p')).map((node) => node.textContent.trim()).join(),
    ends: line.innerText.trim() ? line.getBoundingClientRect().bottom : 0,
    ground: getComputedStyle(said).backgroundColor,
    ink: words[0] && getComputedStyle(words[0]).color, title: range.getBoundingClientRect().top,
    name: box('.top h1'), undo: box(button('Undo')), check: box('#check button'),
    publish: box(button('Publish request')),
    email: box('.top nav > [data-slot=agility-surface-bar] [value=email]'), more: box('#more button'),
    bar: getComputedStyle(document.querySelector('[data-slot=agility-view]')).opacity > 0
      ? box('bp-agility > [data-slot=agility-bar]') : null }; })()`;
const say = (/** @type {string} */ words) => `import('/src/element/key-note.js').then(({ sayKey }) =>
  sayKey(document.querySelector('[data-slot=agility-canvas]'), ${JSON.stringify(words)}))`;
const REFUSE = `(() => { const real = fetch; window.fetch = async (to, init) => init?.method === 'PUT'
  ? Response.json({ error: 'The disk is full.' }, { status: 500 }) : real(to, init); })();
  ${EDITOR}.apply({ op: 'patch-block', id: 'p1-1', set: { text: 'New.' } })`;
const PASS = `(() => { const real = fetch; window.fetch = async (to, init) => String(to) !== '/api/proof'
  ? real(to, init) : Response.json({ bundle: { rev: ${EDITOR}.rev, laws: [], status: 'pass',
    diffs: [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 })) } }); })()`;
const REST = `new Promise((done) => setTimeout(done, 450))`;

for (const look of NARROW) {
  const [width, , , text] = look, phone = width < 600, high = 36 * text / 16;
  test(`at ${lookName(look)} what the row says is whole, and off the title`, OPTIONS, async (t) => {
    const page = await devLooks(t), { evaluate, shot } = page;
    await page.open(look, longArticle(3));
    await evaluate(REST);
    const rest = await evaluate(FACTS);
    await shot('under-1-rest');
    ok(!rest.words.some((/** @type {string} */ said) => /not checked/i.test(said)), `${rest.words}`);
    equal(rest.publish, null, 'one next step');
    if (phone) ok(Math.abs(rest.name.left - (rest.undo.left + 10)) < 11, `${rest.name.left} ${rest.undo.left}`);
    for (const said of ['Saving…', 'Moved to row 3 of 9.', 'Wait for saving to finish.',
      'That would cover Heading “Before you go to the river in the morning”.']) {
      await evaluate(say(said));
      await evaluate(REST);
      const now = await evaluate(FACTS);
      deepEqual([now.words.length, now.cut, now.title, now.undo, now.check],
        [1, '', rest.title, rest.undo, rest.check], said);
      ok(now.ends <= now.title, `${said} ends at ${now.ends}, the title begins at ${now.title}`);
    }
    await shot('under-2-said');
    await evaluate(say(''));
    await evaluate(REFUSE);
    await page.wait(`!document.querySelector('#retry-save').hidden`);
    await evaluate(REST);
    const failed = await evaluate(FACTS);
    await shot('under-3-not-saved');
    ok(failed.ends + (phone ? 8 : 0) <= failed.title,
      `the refused save ends at ${failed.ends}, the title begins at ${failed.title}`);
    deepEqual([failed.undo, failed.check, failed.cut], [rest.undo, rest.check, '']);
    ok(!/, 0\)$/.test(failed.ground), `it has a ground of its own ${failed.ground}`);
    const ends = await evaluate(`(() => { const range = new Range();
      range.selectNodeContents(document.querySelector('#retry-save button'));
      return range.getBoundingClientRect().right; })()`);
    if (phone && text === 16) ok(Math.abs(width - 12 - ends) < 1, `Retry save ends at the page's edge, ${ends}`);
    await evaluate('scrollTo(0, 600)');
    await evaluate(REST);
    const scrolled = await evaluate(FACTS);
    ok(scrolled.undo.top >= 0 && scrolled.undo.top < 20 * text / 16, `scrolled, Undo is ${scrolled.undo.top} px down`);
    await shot('under-4-not-saved-scrolled');
  });

  test(`at ${lookName(look)} View from More has its own room, and goes when it is shut`, OPTIONS, async (t) => {
    const page = await devLooks(t), { evaluate, shot, click } = page;
    await page.open(look, longArticle(3));
    await evaluate(REST);
    const rest = await evaluate(FACTS);
    await click('#more button');
    await click('#more ui-button[aria-label=View] [data-slot=button]');
    await evaluate(REST);
    const open = await evaluate(FACTS);
    await shot('under-5-view');
    ok(open.bar && open.bar.bottom <= open.title, `the bar ${JSON.stringify(open.bar)}, the title ${open.title}`);
    await page.key('Escape');
    await evaluate(REST);
    const shut = await evaluate(FACTS);
    await shot('under-6-view-shut');
    const why = await evaluate(`[...document.querySelectorAll('[data-slot=agility-bar] *')]
      .filter((node) => node.matches('[data-open], [data-on]')).map((node) => node.cloneNode().outerHTML).join()`);
    deepEqual([phone && !!shut.bar, shut.title, shut.undo], [false, rest.title, rest.undo], `${shut.at} ${why}`);
    // Nor does it lie under what the page says.
    await evaluate(REFUSE);
    await page.wait(`!document.querySelector('#retry-save').hidden`);
    await click('#more button');
    await click('#more ui-button[aria-label=View] [data-slot=button]');
    await evaluate(REST);
    const said = await evaluate(FACTS);
    await shot('under-5-view-not-saved');
    ok(said.bar.top >= said.ends && said.bar.bottom <= said.title, `the words end at ${said.ends}, the bar is ${
      JSON.stringify(said.bar)}, the title ${said.title}`);
  });
}

for (const look of [...NARROW, /** @type {any} */ ([1440, 'wide', 'light', 16])]) {
  test(`at ${lookName(look)} Tab through the row leaves a scrolled page where it is`, OPTIONS, async (t) => {
    const page = await devLooks(t), { evaluate } = page, jumps = [];
    await page.open(look, longArticle(3));
    await evaluate(`document.querySelector('[data-slot=agility-block-popover] button').focus()`);
    await evaluate(`scrollTo(0, 700)`);
    await evaluate(REST);
    for (let i = 0; i < 14; i++) {
      await page.key('Tab');
      await page.still();
      await page.still();
      const { at, y, focus } = await evaluate(FACTS);
      if (await evaluate(`!document.activeElement.closest('.top, [data-slot=agility-bar]')`)) break;
      jumps.push([at, y, focus >= 0 && focus < innerHeightOf(look)]);
    }
    t.diagnostic(JSON.stringify(jumps));
    ok(jumps.length > 3);
    deepEqual(jumps.filter(([, y, sight]) => Math.abs(y - 700) > 1 || !sight), []);
  });
}
const innerHeightOf = (/** @type {any} */ [width]) => (width === 390 ? 844 : 900);

test('at 390 an open Email leaves the first two rows as they were, and at 768 nothing is cut', OPTIONS, async (t) => {
  const page = await devLooks(t), { evaluate, shot, click } = page;
  for (const look of NARROW) {
    const phone = look[0] < 600;
    await page.open(look, longArticle(2));
    await evaluate(REST);
    const rest = await evaluate(FACTS);
    await click('#more button');
    await click('[data-slot=agility-surface-bar] [value=email]');
    await evaluate(REST);
    const now = await evaluate(FACTS);
    await shot('under-7-email');
    deepEqual([now.undo, now.name, now.cut], [rest.undo, rest.name, ''], lookName(look));
    const [said, mail] = await evaluate(`['[data-hang]', '#mail-preview'].map((at) =>
      document.querySelector(at)?.getBoundingClientRect()).map((r, i) => r && (i ? r.top : r.bottom))`);
    ok(!said || said <= mail, `${lookName(look)}: the words end at ${said}, the email begins at ${mail}`);
    if (!phone) continue;
    deepEqual([now.check, now.more], [rest.check, rest.more], lookName(look));
    ok(now.email.top >= now.undo.bottom, `the surfaces are on the third row ${now.email.top}`);
  }
});

for (const text of [16, 32]) {
  test(`at 320 px and ${text} px text a refused save is read whole, with its button on top`, OPTIONS, async (t) => {
    const page = await devLooks(t), { evaluate, shot } = page;
    await page.open([320, 'compact', 'light', text], longArticle(3));
    for (const down of [0, 600]) {
      await evaluate(REFUSE);
      await page.wait(`!document.querySelector('#retry-save').hidden`);
      await evaluate(`scrollTo({ top: ${down}, behavior: 'instant' })`);
      await evaluate(REST);
      await shot(`under-10-not-saved-${down}`);
      const parts = await evaluate(`['#draft-error', '#retry-save [data-slot=button]'].map((at) => {
        const node = document.querySelector(at), { left, top, right, bottom } = node.getBoundingClientRect();
        const covered = [[left + 2, top + 4], [right - 2, top + 4], [left + 2, bottom - 4], [right - 2, bottom - 4]]
          .filter(([x, y]) => !node.parentElement.contains(document.elementFromPoint(x, y)));
        return [node.innerText.trim(), node.scrollWidth <= node.clientWidth, left >= 0 && right <= innerWidth, covered];
      })`);
      deepEqual(parts, [['Draft not saved. Your edits are still here. The disk is full.', true, true, []],
        ['Retry save', true, true, []]], `${down} px down`);
    }
  });
}

test('the result of a check stands until it is seen, whatever else is to be said', OPTIONS, async (t) => {
  const page = await devLooks(t), { evaluate, shot, click } = page;
  for (const look of [...NARROW, /** @type {any} */ ([1440, 'wide', 'light', 16])]) {
    // The page the server is given while this one is open makes "Undo starts over" stand.
    await page.open(look, longArticle(3));
    await evaluate(PASS);
    await click('#check [data-slot=button]');
    await page.wait(`document.querySelector('#check button').textContent === 'Show result'`);
    await evaluate(REST);
    const { words, publish, cut } = await evaluate(FACTS), at = lookName(look);
    await shot('under-8-passed');
    ok(/clean/i.test(words.join()), `${at}: ${words}`);
    equal(cut, '', `${at}: whole`);
    if (look[0] < 1000) equal(publish, null, `${at}: Show result is the next step`);
    await click('#check [data-slot=button]');
    await evaluate(`scrollTo(0, 0)`);
    await evaluate(REST);
    const seen = await evaluate(FACTS);
    ok(seen.publish, `${at}: then Publish request`);
    await shot('under-9-seen');
  }
});
