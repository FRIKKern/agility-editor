// While the author writes on the page the panel at the foot is away, on a wide window and on a phone, and nothing on
// the page moves as it goes and comes. A press where it stood lands on the page. With AGILITY_EVIDENCE_DIR set it
// saves <what>-<width>-light.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { DETAILS } from '../test-support/details.mjs';
import { EDITOR, keyboard, openEditor, SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { skip: !findChrome(), timeout: 120000 };
const TEXT = '[data-slot=agility-text]', PANEL = "document.querySelector('.inspector')";
const PAINT = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))';
const block = (/** @type {string} */ id) => `document.querySelector('bp-agility [data-block-id="${id}"]')`;
/** Whether the panel is seen, what is seen under it (Proof, Fill from a field, History), and where all else stands. */
const LOOK = `(() => ({ seen: ${PANEL}.checkVisibility({ visibilityProperty: true }),
  under: [...document.querySelectorAll('main .panel, [data-slot=agility-history-panel]')].filter((part) =>
    part.checkVisibility({ visibilityProperty: true })).map((part) => part.querySelector('h2, h3')?.textContent),
  still: [scrollY, document.documentElement.scrollHeight, ${block('p1')}.getBoundingClientRect().top,
    ${block('a1')}.getBoundingClientRect().top, ${PANEL}.getBoundingClientRect().top].map(Math.round) }))()`;

/** @param {import('node:test').TestContext} t @param {number} width */
async function open(t, width) {
  const tab = await openEditor(t, width, 'light', ({ blocks, layout: { frames } }) => {
    blocks.push({ id: 'last', type: 'paragraph', text: 'The last words of the page.' });
    for (const { places } of [frames.compact, frames.wide]) {
      const rows = Math.max(...Object.values(places).map((/** @type {any} */ { area }) => area[2]));
      const [, left, , right] = places.p1.area;
      places.last = { area: [rows, left, rows + 1, right] };
    }
  }, process.env.AGILITY_EVIDENCE_DIR), { evaluate, send } = tab;
  const at = (/** @type {string} */ id) => evaluate(`(() => {
    const r = (${block(id)}.querySelector('p, h1, h2') ?? ${block(id)}).getBoundingClientRect();
    return { x: r.left + Math.min(40, r.width / 2), y: r.top + 12 }; })()`);
  return { ...tab, ...keyboard(tab),
    look: async () => { await evaluate(PAINT); return evaluate(LOOK); },
    /** Double-click in a block's words, with the mouse. @param {string} id */
    async write(id) {
      const { x, y } = await at(id);
      for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
      }
      await until(() => evaluate(`!!document.querySelector('${TEXT}')`), `the text of ${id}`);
    } };
}

for (const width of [1440, 390]) {
  test(`at ${width} px it is away while the author writes, and nothing moves`, OPTIONS, async (t) => {
    const { evaluate, press, send, look, shot } = await open(t, width);
    await evaluate(`${EDITOR}.select(['p1'])`);
    for (const form of [false, true]) {
      if (form) await evaluate(`document.querySelector('${DETAILS}').click()`);
      // At the page's end too, where a panel that left its room would make the page jump.
      for (const end of [false, true]) {
        await evaluate(`scrollTo(0, ${end ? 'document.documentElement.scrollHeight' : 0})`);
        const id = await evaluate(`(() => { const r = ${block('p1')}.getBoundingClientRect();
          return r.top > 60 && r.top < ${PANEL}.getBoundingClientRect().top - 30 ? 'p1' : 'last'; })()`);
        await evaluate(`${EDITOR}.focusBlock('${id}')`);
        const before = await look(), where = `${form ? 'open' : 'closed'}, ${end ? 'at the end' : 'at the top'}`;
        equal(before.seen, true, where);
        ok(before.under.includes('Proof') && before.under.includes('History'), before.under.join(', '));
        await press('Enter');
        await until(() => evaluate(`!!document.querySelector('${TEXT}')`), 'the text');
        const writing = await look();
        deepEqual(writing, { seen: false, under: [], still: before.still }, where);
        await send('Input.insertText', { text: ' More.' });
        if (!end) await shot(form ? 'writing-form' : 'writing');
        const typed = await look();
        equal(typed.seen, false);
        await press('Escape');
        await until(() => evaluate(`!document.querySelector('${TEXT}') && !${EDITOR}.readOnly`), 'the closed text');
        // History, under the panel, has a line more after the edit. Nothing above that moves.
        const after = await look(), [y, , ...places] = typed.still;
        equal(after.seen, true, `${where}, back`);
        deepEqual(after.under, before.under, `${where}, back`);
        deepEqual([after.still[0], ...after.still.slice(2)], [y, ...places], `${where}, back`);
        equal(await evaluate(`${PANEL}.hasAttribute('data-open')`), form);
      }
    }
  });

  test(`at ${width} px a press where it stood lands on the page, and it does not come up under it`, OPTIONS,
    async (t) => {
      const { evaluate, send, look, write } = await open(t, width);
      await write('p1');
      equal((await look()).seen, false);
      // The middle of the line's own place: canvas or page, and never a button of the panel.
      const spot = await evaluate(`(() => { const r = ${PANEL}.getBoundingClientRect();
        window.hits = [];
        for (const type of ['pointerdown', 'pointerup', 'click']) addEventListener(type, ({ target }) =>
          hits.push([type, Boolean(target.closest('.inspector'))].join(' ')), true);
        return { x: r.left + r.width - 60, y: r.top + r.height / 2 }; })()`);
      const mouse = (/** @type {string} */ type) => send('Input.dispatchMouseEvent',
        { type, ...spot, button: 'left', clickCount: 1 });
      await mouse('mousePressed');
      await evaluate(PAINT);
      await mouse('mouseReleased');
      const hits = await evaluate('hits');
      ok(hits.length >= 2 && hits.every((/** @type {string} */ hit) => hit.endsWith('false')), hits.join(', '));
      await until(() => evaluate(`!document.querySelector('${TEXT}')`), 'the closed text');
      equal((await look()).seen, await evaluate(`${EDITOR}.selected.length > 0`), 'back if a block is still chosen');
    });
}

test('from one text to the next with Enter it never shows', OPTIONS, async (t) => {
  const { evaluate, press, send, write } = await open(t, 1440);
  await write('last');
  await press('End');
  await evaluate(`(() => { window.seen = 0; const look = () => {
    if (${PANEL}.checkVisibility({ visibilityProperty: true })) window.seen++;
    window.raf = requestAnimationFrame(look); }; look(); })()`);
  for (const text of ['One.', 'Two.', 'Three.']) {
    await press('Enter');
    await until(() => evaluate(`document.activeElement?.matches('${TEXT}') && !document.activeElement.value`), 'next');
    await send('Input.insertText', { text });
  }
  equal(await evaluate('window.seen'), 0);
});

test('a wrong field keeps it there, with the way to it', OPTIONS, async (t) => {
  const { evaluate, look, write, shot } = await open(t, 1440);
  await evaluate(`${EDITOR}.select(['h1'])`);
  await evaluate(`(() => { const level = document.querySelector('.inspector [name=level]');
    level.focus(); level.value = '9'; level.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await write('h1');
  equal((await look()).seen, true);
  await shot('waits');
  equal(await evaluate("document.querySelector('.inspector [name=level]').value"), '9');
});

test('a button that leads to a field there gets to it, pressed with the mouse while a text is open', OPTIONS,
  async (t) => {
    const { evaluate, send, look, write } = await open(t, 1440);
    await evaluate(`import('/src/chrome/difference-focus.js').then(({ focusDifference }) => {
      const show = document.createElement('button');
      show.id = 'show';
      show.textContent = 'Show';
      show.style.cssText = 'position:fixed;top:0;left:0;width:60px;height:40px;z-index:9999';
      show.addEventListener('mousedown', (event) => { if (window.keeps) event.preventDefault(); });
      show.addEventListener('click', () => {
        window.wasOpen = Boolean(document.querySelector('${TEXT}'));
        ${EDITOR}.focusBlock('h1');
        focusDifference(${PANEL}, { fix: 'level' }, () => {});
      });
      document.body.append(show);
      return true;
    })`);
    // The press closes the text, and one from a button that keeps the focus where it is doesn't.
    for (const keeps of [false, true]) {
      await evaluate(`window.keeps = ${keeps}`);
      await write('p1');
      equal((await look()).seen, false);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x: 30, y: 20, button: 'left', clickCount: 1 });
        await evaluate(PAINT);
      }
      equal(await evaluate('window.wasOpen'), keeps);
      equal(await evaluate("document.activeElement?.getAttribute('name')"), 'level');
      equal((await look()).seen, true);
    }
  });

for (const width of [1440, 390]) {
  test(`at ${width} px Tab from a text goes to Go to Check page, and Shift+Tab goes back`, OPTIONS, async (t) => {
    const { evaluate, press, look, write } = await open(t, width);
    const at = () => evaluate(`(() => { const now = document.activeElement;
      return { words: now.textContent.trim().slice(0, 30), inside: Boolean(now.closest('.inspector')),
        before: Boolean(${block('a1')}.compareDocumentPosition(now) & 2) && now !== document.body }; })()`);
    await write('p1');
    equal((await look()).seen, false);
    await press('Tab');
    const next = await at();
    deepEqual([next.words, next.inside], ['Go to Check page', true]);
    await until(() => evaluate(`!document.querySelector('${TEXT}')`), 'the closed text');
    const after = await look();
    equal(after.seen, true);
    ok(after.under.includes('Proof'));
    await press('Tab');
    equal((await at()).inside, true, 'and on in the panel');
    await write('p1');
    await press('Tab', SHIFT);
    const back = await at();
    ok(back.before && !back.inside, JSON.stringify(back));
  });
}

for (const width of [1440, 390]) {
  test(`at ${width} px it is away until a block is chosen, and the bar says how to begin`, OPTIONS, async (t) => {
    const { evaluate, press, look, shot } = await open(t, width);
    const bar = () => evaluate(`document.querySelector('[data-slot=agility-said-line]').innerText.trim()`);
    const how = 'Double-click the text to write.';
    await evaluate(`${EDITOR}.select([])`);
    await until(async () => (await bar()).includes(how) || (await bar()).startsWith('Page not'), 'the hint');
    const rest = await look();
    equal(rest.seen, false);
    ok(rest.under.includes('Proof'), rest.under.join(', '));
    // Under 1000 px what the bar says of the check has its place there too, and is never covered.
    if (width === 390) ok((await bar()).startsWith('Page not checked yet'), await bar());
    await shot('rest');
    await evaluate(`${EDITOR}.select(['p1'])`);
    const chosen = await look();
    equal(chosen.seen, true);
    deepEqual(chosen.still, rest.still, 'nothing moves');
    await shot('chosen');
    await evaluate(`${EDITOR}.select([]), document.querySelector('[data-slot=agility-canvas]').focus()`);
    equal((await look()).seen, false);
    for (let tabs = 0; tabs < 12; tabs++) {
      await press('Tab');
      if (await evaluate("Boolean(document.activeElement.closest('.inspector'))")) break;
    }
    equal(await evaluate('document.activeElement.textContent.trim()'), 'Go to Check page');
    equal((await look()).seen, true);
    ok(await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Mine' } })`));
    await until(async () => !(await bar()).includes(how), 'the hint is over');
  });
}
