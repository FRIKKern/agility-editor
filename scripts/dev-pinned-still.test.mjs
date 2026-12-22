// The controls pinned at the window's top in a long article, in headless Chrome: no message moves one (a save, a failed
// one, a check, a state longer than the window), Tab keeps its order and stops on nothing under the strip, and neither
// does the caret. With AGILITY_EVIDENCE_DIR set it saves pinned-<what>-<look>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { block, CARET, EDITOR, TOOLS, writer } from '../test-support/pinned-tools.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();

// The server's answers, slow and then refused with a long reason, and where each control stands in every frame.
const SLOW = `(() => {
  const real = fetch;
  window.__answer = 'ok';
  window.fetch = async (path, init) => {
    if (!init?.method) return real(path, init);
    await new Promise((done) => setTimeout(done, 300));
    if (window.__answer === 'ok' && !String(path).includes('proof')) return real(path, init);
    return new Response(JSON.stringify({ error: 'The answer was a long one. '.repeat(8) }), { status: 500 });
  };
  window.__places = {};
  window.__words = new Set();
  const tools = ${JSON.stringify(TOOLS)};
  const look = () => {
    for (const name in tools) {
      const { left, top, width } = document.querySelector(tools[name]).getBoundingClientRect();
      (window.__places[name] ??= new Set()).add([left, top, width].map(Math.round).join());
    }
    window.__words.add(document.getElementById('draft-error').textContent.slice(0, 20));
    window.__words.add(document.getElementById('proof-state').textContent.slice(0, 20));
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
})()`;

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]])) {
  test(`at ${lookName(look)} no message moves a control in the strip`, { skip, timeout: 120000 }, async (t) => {
    const me = await writer(t, look), { evaluate } = me;
    await evaluate(SLOW);
    const edit = (/** @type {string} */ words) => evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'p9-1',
      set: { text: ${JSON.stringify(words)} } }, 'Changed words')`);
    // A save, a failed one, one that works again, a check that fails, and a state longer than any window.
    const messages = async () => {
      await me.settle();
      await evaluate('window.__places = {}; window.__words.clear()');
      const { rev } = await me.draft();
      ok(await edit('One.'), 'the edit is taken');
      await me.wait(`${EDITOR}.rev !== ${JSON.stringify(rev)} && !${EDITOR}.readOnly`);
      await evaluate("window.__answer = 'refused'");
      await edit('Two.');
      await me.wait(`${EDITOR}.hasAttribute('draft-unsaved') && !${EDITOR}.readOnly`);
      await evaluate("window.__answer = 'ok'");
      await edit('Three.');
      await me.wait(`!${EDITOR}.hasAttribute('draft-unsaved') && !${EDITOR}.readOnly`);
      await me.settle();
      return evaluate(`({ places: Object.fromEntries(Object.entries(window.__places).map(([k, v]) => [k, [...v]])),
        words: [...window.__words], y: scrollY })`);
    };
    const top = await messages();
    console.log(`MESSAGES ${lookName(look)} at the page's top ${JSON.stringify(top)}`);
    // Just where the strip takes over, and far down.
    await evaluate(`(async () => { for (let y = 0; y < 600; y += 2) { scrollTo({ top: y, behavior: 'instant' });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      if (document.querySelector('[data-slot=agility-pinned-bar]')?.checkVisibility()) return; } })()`);
    const edge = await messages();
    console.log(`MESSAGES ${lookName(look)} at the edge ${JSON.stringify(edge)}`);
    await me.choose('p5-3');
    const far = await messages();
    console.log(`MESSAGES ${lookName(look)} far down ${JSON.stringify(far)}`);
    ok(far.words.includes('Saving…') && far.words.some((/** @type {string} */ w) => w.startsWith('Draft not saved')));
    ok((await me.see()).strip, 'the strip shows');
    await evaluate('window.__places = {}; window.__words.clear()');
    await me.click(TOOLS.check);
    await me.wait("document.getElementById('proof-state').textContent.startsWith('Couldn')");
    await me.settle();
    await evaluate("document.getElementById('proof-state').textContent = 'A long state '.repeat(40)");
    await me.settle();
    await me.shot('pinned-long-state');
    const check = await evaluate(`({ places: Object.fromEntries(Object.entries(window.__places)
      .map(([k, v]) => [k, [...v]])), words: [...window.__words] })`);
    console.log(`MESSAGES ${lookName(look)} a check ${JSON.stringify(check)}`);
    for (const [where, { places }] of Object.entries({ edge, far, check })) {
      for (const [name, seen] of Object.entries(places)) equal(seen.length, 1, `${where}: ${name} at ${seen}`);
    }
  });
}

/** The focused control's name, and whether it is whole, ringed and on top. */
const STOP = `(() => {
  const el = document.activeElement, r = el.getBoundingClientRect();
  const at = (y) => { const hit = document.elementFromPoint((r.left + r.right) / 2, y);
    return !!hit && (el.contains(hit) || hit.contains(el)); };
  return { name: (el.dataset.blockId ?? el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 24),
    seen: r.top >= 0 && r.bottom <= innerHeight && el.matches(':focus-visible') && at(r.top + 3) && at(r.bottom - 3),
    box: [r.top, r.bottom].map(Math.round) };
})()`;

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16],
  [390, 'compact', 'light', 32]])) {
  test(`at ${lookName(look)} Tab keeps its order and stops on nothing under the strip`, {
    skip, timeout: 120000,
  }, async (t) => {
    const me = await writer(t, look), { evaluate, press } = me;
    const walk = async (/** @type {number} */ shift, /** @type {string} */ last) => {
      /** @type {{ name: string, seen: boolean, box: number[] }[]} */ const stops = [];
      for (let i = 0; i < 24 && stops.at(-1)?.name !== last; i++) {
        await press('Tab', shift);
        await me.settle();
        stops.push(await evaluate(STOP));
      }
      return stops;
    };
    const down = await walk(0, 'title');
    console.log(`TAB ${lookName(look)} down ${JSON.stringify(down)}`);
    // From a block far down, by keys: up past the editor's bar and the header, each stop in view.
    await me.choose('p5-3');
    await evaluate(`${EDITOR}.focusBlock('p5-3')`);
    const up = await walk(8, 'Live page');
    console.log(`TAB ${lookName(look)} up ${JSON.stringify(up)}`);
    deepEqual([...down, ...up].filter(({ seen }) => !seen), []);
    deepEqual(up.map(({ name }) => name).reverse(), down.slice(0, -1).map(({ name }) => name));
  });
}

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]])) {
  test(`at ${lookName(look)} the caret is never written up under the strip`, { skip, timeout: 240000 }, async (t) => {
    // A paragraph taller than the room between the strip and the sheet, so its first lines have to scroll in.
    const section = longArticle();
    const long = /** @type {{ text: string }} */ (/** @type {unknown} */ (section.blocks.find((b) => b.id === 'p5-3')));
    long.text = `${long.text} `.repeat(8).trim();
    const me = await writer(t, look, section), { evaluate, press } = me;
    await evaluate(`${EDITOR}.focusBlock('p5-3')`);
    await me.settle();
    await press('Enter');
    await me.wait(`${CARET} !== null`);
    /** @type {{ how: string, top: number, sheet: boolean }[]} */ const seen = [];
    /** The writing point, held clear of the strip. Whether the sheet lies over it is only noted: as on main. @param {string} how */
    const read = async (how) => {
      await me.settle();
      const at = await evaluate(CARET), { over, end } = await me.see();
      ok(at, `${how}: the words are open`);
      ok(Math.abs(at.off) <= 2, `${how}: the copy is ${at.off} px off the box`);
      ok(over > 0, `${how}: the strip shows`);
      ok(at.top >= over, `${how}: the line stands at ${at.top}, under a strip to ${over}`);
      seen.push({ how, top: Math.round(at.top), sheet: at.bottom > end + 1 });
      return at;
    };
    const lines = ['we wrote this far down in the article ', 'with the tools in view all the way ',
      'and the words stayed clear of them '];
    const write = async (/** @type {string} */ where) => {
      for (const line of lines) {
        const { before } = await read(where);
        for (const letter of line) await press(letter);
        equal((await read(where)).before, before + line.length, 'every letter went in');
      }
    };
    await write('at the end');
    // Up to the first line, which starts above the window, and as many lines again as an author writes there.
    let last = await read('up');
    for (let i = 0, was = Infinity; i < 80 && last.before < was; i++) {
      was = last.before;
      await press('ArrowUp');
      last = await read('up');
    }
    await press('Home');
    last = await read('up');
    equal(last.before, 0, 'the first line is reached');
    await me.shot('pinned-first-line');
    await write('at the start');
    await me.shot('pinned-writing');
    const { over, end } = await me.see();
    console.log(`CARET ${lookName(look)} strip to ${over}, sheet from ${end}, under the sheet ${
      seen.filter(({ sheet }) => sheet).length} of ${seen.length}: ${seen.map(({ how, top }) => `${how} ${top}`)}`);
    ok(new Set(seen.filter(({ how }) => how === 'up').map(({ top }) => top)).size > 5, 'the point moved up the window');
    ok(await evaluate(`${block('p5-3')}.getBoundingClientRect().height`) > end - over, 'the words are taller');
    const { rev } = await me.draft();
    await press('Escape');
    await me.wait(`${EDITOR}.rev !== ${JSON.stringify(rev)} && !${EDITOR}.readOnly`);
    const { text } = (await me.draft()).section.blocks.find((/** @type {any} */ b) => b.id === 'p5-3');
    ok(text.startsWith(lines.join('')) && text.endsWith(lines.join('').trim()), 'the page has every word');
  });
}
