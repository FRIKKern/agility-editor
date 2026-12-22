// The controls pinned at the window's top in a long article, in headless Chrome: no message moves one (a save, a failed
// one, a check, a state longer than the window), Tab keeps its order and stops on nothing under the strip, and neither
// does the caret. With AGILITY_EVIDENCE_DIR set it saves pinned-<what>-<look>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookName } from '../test-support/dev-looks.mjs';
import { block, EDITOR, TOOLS, writer } from '../test-support/pinned-tools.mjs';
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
  test(`at ${lookName(look)} the caret is never written up under the strip`, { skip, timeout: 120000 }, async (t) => {
    const me = await writer(t, look), { evaluate, press } = me;
    await me.choose('p5-3');
    await press('Escape');
    // The paragraph's first lines stand above the window's top as its words open.
    await evaluate(`scrollBy({ top: ${block('p5-3')}.getBoundingClientRect().bottom - 110, behavior: 'instant' })`);
    await me.settle();
    const [x, y] = await evaluate(`(() => { const r = ${block('p5-3')}.getBoundingClientRect();
      return [(r.left + r.right) / 2, r.bottom - 24]; })()`);
    await me.mouse(x, y, 2);
    await me.wait(`document.activeElement?.isContentEditable || document.activeElement?.localName === 'textarea'`);
    await me.settle();
    const caret = `(() => { const s = getSelection(), r = s.rangeCount && s.getRangeAt(0).getClientRects()[0];
      return r ? r.top : null; })()`;
    for (let i = 0; i < 12; i++) {
      await press('ArrowUp');
      await me.settle();
      const top = await evaluate(caret), { over } = await me.see();
      if (top !== null) ok(top >= over, `line ${i}: the caret is at ${top}, under a strip to ${over}`);
      if (i === 11) console.log(`CARET ${lookName(look)} ${top}, strip to ${over}`);
    }
    await me.shot('pinned-writing');
  });
}
