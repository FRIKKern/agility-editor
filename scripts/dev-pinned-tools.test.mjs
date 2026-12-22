// + Block, Undo, Redo and Check page stay at the window's top in a long article, in headless Chrome. An author adds a
// heading, a list or a quote after the paragraph they chose without scrolling away and back; the strip covers neither
// the new block, the words being written, the panel, nor anything reached by Tab; at 200 % text it takes at most a
// fifth of the window. With AGILITY_EVIDENCE_DIR set it saves pinned-<what>-<look>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { devLooks, lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { findChrome } from './lib/chrome.mjs';
import { keyboard } from './lib/keyboard-journey.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const ADD = '[data-slot=agility-block-popover] ui-popover-trigger button';
const TOOLS = { add: ADD, history: '[data-slot=agility-bar] > ui-toolbar', check: '#check button' };
const EDITOR = "document.querySelector('bp-agility')";
const skip = !findChrome();
const block = (/** @type {string} */ id) => `document.querySelector('[data-block-id="${id}"]')`;

/** Where the strip ends (0 without one), where the sheet starts, and what each control's box is. */
const SEEN = `(() => {
  const box = (el) => { const { left, right, top, bottom } = el.getBoundingClientRect();
    return { left, right, top, bottom }; };
  const strip = document.querySelector('[data-slot=agility-pinned-bar]'), aside = document.querySelector('.inspector');
  const shown = !!strip?.checkVisibility(), sheet = getComputedStyle(aside);
  const tools = {};
  for (const [name, at] of Object.entries(${JSON.stringify(TOOLS)})) {
    const el = document.querySelector(at), r = box(el);
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    tools[name] = { ...r, reach: r.top >= 0 && r.bottom <= innerHeight && el.contains(hit) };
  }
  return { strip: shown ? box(strip) : null, over: shown ? box(strip).bottom : 0, tools, inspector: box(aside),
    end: sheet.position === 'sticky' && sheet.bottom !== 'auto' ? box(aside).top : innerHeight, high: innerHeight,
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth };
})()`;

/** @param {import('node:test').TestContext} t @param {Look} look */
async function writer(t, look) {
  const tab = await devLooks(t), { evaluate, send, still, wait } = tab;
  const { press } = keyboard(send);
  await tab.open(look, longArticle());
  const settle = async () => { await still(); await still(); };
  const mouse = async (/** @type {number} */ x, /** @type {number} */ y, times = 1) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (let clickCount = 1; clickCount <= times; clickCount++) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
      }
    }
    await settle();
  };
  const click = async (/** @type {string} */ selector) => {
    const [x, y] = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)})
      .getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; })()`);
    await mouse(x, y);
  };
  /** Finds a block as a reader would, and chooses it. Not part of any count. */
  const choose = async (/** @type {string} */ id) => {
    await evaluate(`${block(id)}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await settle();
    const [x, y] = await evaluate(`(() => { const r = ${block(id)}.getBoundingClientRect();
      return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; })()`);
    await mouse(x, y);
    await wait(`${EDITOR}.selected.join() === '${id}'`);
    await settle();
  };
  return { ...tab, press, settle, mouse, click, choose, see: () => evaluate(SEEN) };
}

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]])) {
  test(`at ${lookName(look)} five blocks through a long article cost no trip to the top`, {
    skip, timeout: 180000,
  }, async (t) => {
    const me = await writer(t, look), { evaluate, press } = me;
    await evaluate(`(() => { let at = scrollY; window.__moved = 0; addEventListener('scroll', () => {
      window.__moved += Math.abs(scrollY - at); at = scrollY; }); })()`);
    /** @type {string[]} */ const wrong = [];
    let total = 0;
    for (const [after, kind, type] of [['p2-3', 'hea', 'heading'], ['p4-2', 'lis', 'list'], ['p6-3', 'quo', 'quote'],
      ['p8-2', 'hea', 'heading'], ['p9-3', 'lis', 'list']]) {
      await me.choose(after);
      const before = await me.draft();
      await evaluate('window.__moved = 0');
      // The least an author can scroll to reach + Block; nothing where it is in view.
      if (!(await me.see()).tools.add.reach) await evaluate(`document.querySelector(${JSON.stringify(ADD)})
        .scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
      await me.settle();
      await me.click(ADD);
      await me.wait(`!!document.activeElement?.closest('[data-slot=agility-block-palette]')`);
      for (const letter of kind) await press(letter);
      if (type === 'quote') await me.shot('pinned-palette');
      const { rev } = before;
      await press('Enter');
      await me.wait(`${EDITOR}.rev !== ${JSON.stringify(rev)} && !${EDITOR}.readOnly`);
      await me.settle();
      const now = (await me.draft()).section.blocks, at = now.findIndex((/** @type {any} */ b) => b.id === after);
      const { id } = now[at + 1], seen = await me.see();
      const { top, bottom } = await evaluate(`JSON.parse(JSON.stringify(${block(id)}.getBoundingClientRect()))`);
      const moved = Math.round(await evaluate('window.__moved'));
      total += moved;
      await me.shot(`pinned-added-${type}-${after}`);
      console.log(`COST ${lookName(look)} ${type} after ${after}: 2 clicks, 4 keys, ${moved} px; new block ${
        Math.round(top)}-${Math.round(bottom)}, strip to ${seen.over}, sheet from ${Math.round(seen.end)}`);
      if (now[at + 1].type !== type || now.length !== before.section.blocks.length + 1) wrong.push(`${after}: order`);
      if (top < seen.over || bottom > seen.end) wrong.push(`${after}: the new ${type} is not in view`);
      if (moved > seen.high) wrong.push(`${after}: ${moved} px of scrolling`);
      await press('Escape');
      await me.settle();
    }
    console.log(`COST ${lookName(look)} in all: 10 clicks, 20 keys, ${total} px`);
    equal(wrong.join('\n'), '');
  });
}

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [1440, 'wide', 'dark', 16],
  [390, 'compact', 'light', 16], [390, 'compact', 'dark', 16], [320, 'compact', 'light', 16],
  [1440, 'compact', 'light', 32], [390, 'compact', 'light', 32], [1800, 'wide', 'light', 16]])) {
  test(`at ${lookName(look)} the strip is low, whole and clear of the panel`, { skip, timeout: 120000 }, async (t) => {
    const me = await writer(t, look);
    await me.shot('pinned-top');
    const start = await me.see();
    equal(start.strip, null, 'the header is still there: no strip');
    const tall = await me.evaluate('document.documentElement.scrollHeight');
    await me.choose('p5-3');
    const far = await me.see();
    await me.shot('pinned-far');
    console.log(`STRIP ${lookName(look)} ${JSON.stringify(far)}`);
    ok(far.strip, 'the strip shows');
    ok(far.strip.bottom <= far.high / 5, `it takes ${far.strip.bottom} of ${far.high} px`);
    ok(far.sideways <= 0, 'nothing scrolls sideways');
    equal(await me.evaluate('document.documentElement.scrollHeight'), tall, 'the page keeps its height');
    const held = Object.values(far.tools).filter(({ reach }) => reach);
    ok(far.tools.add.reach, '+ Block is in reach');
    if (look[0] >= 390) ok(far.tools.history.reach, 'Undo and Redo are in reach');
    if (look[3] === 16 && look[0] >= 390) ok(far.tools.check.reach, 'Check page is in reach');
    for (const { left, right, top, bottom } of held) {
      ok(left >= far.strip.left + 8 && right <= far.strip.right - 8 && top >= 6 && bottom <= far.strip.bottom - 6);
    }
    held.sort((a, b) => a.left - b.left);
    for (let i = 1; i < held.length; i++) ok(held[i].left >= held[i - 1].right + 8, 'two controls stand apart');
    if (far.inspector.top < far.strip.bottom) ok(far.strip.right <= far.inspector.left + 1, 'clear of the column');
    // Back at the top the header has its own controls again, where they were.
    await me.evaluate("scrollTo({ top: 0, behavior: 'instant' })");
    await me.settle();
    const back = await me.see();
    deepEqual([back.strip, back.tools], [null, start.tools]);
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
