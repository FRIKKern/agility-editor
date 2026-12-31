// In Chrome with a mouse: one click in a text puts the caret where the button went down, and the keys that come right
// after it, without waiting, go there. Tried where a page draws letters in its own way
// (test-support/one-click-page.mjs), zoomed in.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { editor, node, openPage, OPTIONS } from '../test-support/one-click-page.mjs';
import { until } from '../test-support/look-tab.mjs';

/** The text and the letters a press aims at, by how far into the words. */
const AIMS = { title: [0, 0.97], long: [0.35, 0.98], spaces: [0.2, 0.6], poem: [0.4, 0.9], rtl: [0.3, 0.9],
  emoji: [0.8, 0.95], quote: [0.1, 0.9], left: [0.2, 0.9], right: [0.3, 0.8] };

const LOOKS = [['zoomed in', 1440, { scale: 1.5 }]];
for (const [name, width, how] of /** @type {[string, number, any][]} */ (LOOKS)) {
  test(`the caret is where the button went down, and so is the next letter: ${name}`, OPTIONS, async (t) => {
    const { click, aim, state, key, evaluate } = await openPage(t, width, how);
    /** @type {string[]} */ const wrong = [];
    for (const [id, parts] of Object.entries(AIMS)) for (const part of parts) for (const right of [false, true]) {
      const { at, words, place } = await aim(id, part, right);
      await click(at, 'X');
      const now = await state(), want = `${words.slice(0, place)}X${words.slice(place)}`;
      if (now.id !== id || !now.open || now.value !== want) {
        wrong.push(`${id} ${part} ${right ? 'right' : 'left'}: wanted ${place} of ${words.length}, got ${now.from - 1}`
          + ` in ${now.id} ${JSON.stringify(now.value ?? '').slice(0, 60)}`);
      }
      // Back to the words as they were, for the next one.
      await key('Escape');
      await until(() => evaluate(`!document.querySelector('[data-slot=agility-text]')`), Boolean);
      await evaluate(`${editor}.undo(); true`);
      await evaluate(`document.activeElement.blur(); ${editor}.select([]); true`);
      await until(() => evaluate(`${editor}.readOnly === false && !document.querySelector('[data-slot=agility-text]')`),
        Boolean);
    }
    deepEqual(wrong, []);
  });
}

test('a press in a block that is partly outside the window moves nothing', OPTIONS, async (t) => {
  const { click, evaluate, mouse, paint, send, state, key } = await openPage(t, 1700, { font: 32 });
  // From 1660 px the panel is beside the page, so it moves nothing either.
  await send('Emulation.setDeviceMetricsOverride', { width: 1700, height: 330, deviceScaleFactor: 1, mobile: false });
  const top = () => evaluate(`Math.round(${node('long')}.getBoundingClientRect().top)`);
  const first = (dy = 0) => evaluate(`(() => { const range = document.createRange();
    range.selectNodeContents(${node('long')}.firstElementChild);
    const r = range.getClientRects()[0]; return { x: r.left + 60, y: (r.top + r.bottom) / 2 + ${dy} }; })()`);
  // Its top above the window, and then its end below.
  for (const [from, dy] of [[-60, 120], [150, 0]]) {
    await evaluate(`scrollBy({ top: ${await top()} - ${from}, behavior: 'instant' }); true`);
    await paint();
    const was = await top();
    ok(Math.abs(was - from) < 3, `it stands at ${was}`);
    await click(await first(dy));
    await paint();
    deepEqual([(await state()).id, await top()], ['long', was], 'in the words');
    await key('Escape');
    await paint();
    deepEqual([await evaluate('document.activeElement.dataset.blockId'), await top()], ['long', was], 'by Escape');
    await evaluate(`document.activeElement.blur(); ${editor}.select([]); true`);
    if (dy) continue;
    const at = await first();
    await mouse('mouseMoved', { ...at, x: at.x + 2 });
    await mouse('mouseMoved', at);
    await click(await evaluate(`(() => { const r = ${node('long')}.querySelector('[data-grip]').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`));
    await paint();
    deepEqual([await evaluate(`${editor}.selected.join()`), await top()], ['long', was], 'on the handle');
  }
});

test('from text to text during a slow save: every letter is where it was typed, and is stored', OPTIONS, async (t) => {
  const { click, aim, evaluate, key } = await openPage(t);
  await evaluate(`(() => { const was = window.fetch; window.fetch = async (path, init) => {
    if (init?.method === 'PUT') await new Promise((done) => setTimeout(done, 700));
    return was(path, init); }; return true; })()`);
  /** @type {Record<string, string>} */ const want = {};
  for (const [id, part, text] of /** @type {[string, number, string][]} */ ([['title', 0.4, 'Q1'], ['long', 0.3, 'Q2'],
    ['left', 0.5, 'Q3'], ['last', 0.5, 'Q4'], ['title', 0.8, 'Q5']])) {
    const { at, words, place } = await aim(id, part);
    await click(at, text);
    want[id] = `${words.slice(0, place)}${text}${words.slice(place)}`;
  }
  await key('Escape');
  const words = () => evaluate(`fetch('/api/draft', { cache: 'no-store' }).then((r) => r.json()).then((d) =>
    Object.fromEntries(d.section.blocks.map((b) => [b.id, b.heading ?? b.text])))`);
  const now = await until(words, (all) => all.title === want.title);
  for (const [id, text] of Object.entries(want)) equal(now[id], text, id);
});

test('on one page', OPTIONS, async (t) => {
  const { click, aim, state, key, evaluate, paint, mouse, send } = await openPage(t);
  const leave = () => evaluate(`document.activeElement.blur(); ${editor}.select([]); true`);

  await t.test('beside the words, an empty text, and a double-click on a word', async () => {
    const first = await aim('long', 0.3), line = await evaluate(`(() => {
      const text = ${node('long')}.firstElementChild.firstChild, range = document.createRange();
      range.selectNodeContents(text);
      return [...range.getClientRects()].map((r) =>
        ({ left: r.left, right: r.right, y: (r.top + r.bottom) / 2 })); })()`);
    ok(line.length > 1);
    await click({ x: line[0].left - 60, y: line[0].y });
    deepEqual([(await state()).id, (await state()).from], ['long', 0], 'left of the first line');
    await evaluate(`document.activeElement.blur(); true`);
    await paint();
    await click({ x: line[0].right + 40, y: line[0].y });
    const end = (await state()).from;
    ok(end > 10 && end < first.words.length, `the end of the first line: ${end}`);
    equal(first.words[end], ' ', 'before the space the line breaks at');
    const { at, words, place } = await aim('last', 0.5);
    await mouse('mouseMoved', at);
    for (const clickCount of [1, 2]) {
      await mouse('mousePressed', { ...at, clickCount }, 1);
      await mouse('mouseReleased', { ...at, clickCount });
    }
    const marked = await state(), word = words.slice(marked.from, marked.to).trim();
    ok(marked.id === 'last' && /^\w+$/.test(word) && marked.from <= place && marked.to >= place,
      JSON.stringify(marked));
    await evaluate(`${node('empty')}.scrollIntoView({ block: 'center', behavior: 'instant' }); true`);
    await paint();
    const spot = await evaluate(`(() => { const r = ${node('empty')}.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await click(spot, 'Hi');
    deepEqual([(await state()).id, (await state()).value], ['empty', 'Hi']);
  });

  await key('Escape');
  await until(() => evaluate(`${editor}.readOnly === false && !document.querySelector('[data-slot=agility-text]')`),
    Boolean);
  await leave();
  await t.test('a picture that goes below the window stays where it is when it is pressed, and comes in by key',
    async () => {
      const at = () => evaluate(`(() => { const r = ${node('photo')}.getBoundingClientRect();
        return { left: r.left, top: Math.round(r.top), end: r.bottom, width: r.width,
          room: document.querySelector('.inspector').getBoundingClientRect().top }; })()`);
      await until(() => evaluate(`${node('photo')}.querySelector('img').naturalWidth > 0`), Boolean);
      await evaluate(`scrollBy({ top: ${(await at()).top} - innerHeight + 150, behavior: 'instant' }); true`);
      await paint();
      const was = await at();
      await click({ x: was.left + was.width / 2, y: was.top + 40 });
      await evaluate('new Promise((done) => setTimeout(() => done(true), 700))');
      equal(await evaluate(`${editor}.selected.join()`), 'photo');
      equal((await at()).top, was.top, 'by mouse the page stands still');
      for (const arrow of ['ArrowUp', 'ArrowDown']) await key(arrow);
      await paint();
      const now = await at();
      equal(await evaluate('document.activeElement.dataset.blockId'), 'photo');
      ok(now.end <= now.room + 1, `by key it is clear of the panel: ${JSON.stringify(now)}`);
    });

  await t.test('the handle and Escape bring a block out from under the panel, and no further; a press in it doesn’t',
    async () => {
      const at = () => evaluate(`(() => { const r = ${node('last')}.getBoundingClientRect();
        const [line] = ${node('last')}.firstElementChild.getClientRects();
        return { top: Math.round(r.top), end: r.bottom, x: line.left + 60, y: line.top + 12,
          room: document.querySelector('.inspector').getBoundingClientRect().top }; })()`);
      const clear = (/** @type {any} */ now, /** @type {string} */ why) =>
        ok(now.end <= now.room && now.end > now.room - 8, `${why}: clear of it, and no more: ${JSON.stringify(now)}`);
      /** The block's last 12 px are where the panel comes. */
      const under = async () => {
        await evaluate(`${editor}.focusBlock('last'); true`);
        await paint();
        const { room } = await at();
        await evaluate(`document.activeElement.blur(); ${editor}.select([]); true`);
        await evaluate(`scrollBy({ top: ${(await at()).end} - ${room} - 12, behavior: 'instant' }); true`);
        await paint();
        const now = await at();
        // A block high on the page can't come so low: then this would test nothing.
        ok(now.end > now.room + 6 && now.y < now.room, `it stands under the panel's edge: ${JSON.stringify(now)}`);
        return now;
      };
      const was = await under();
      await click({ x: was.x, y: was.y });
      await paint();
      deepEqual([(await state()).id, (await at()).top], ['last', was.top], 'in the words');
      await key('Escape');
      await paint();
      clear(await at(), 'Escape');
      const { x, y, top } = await under();
      for (const dx of [2, 0]) await mouse('mouseMoved', { x: x + dx, y });
      await click(await evaluate(`(() => {
        const r = ${node('last')}.querySelector('[data-grip]').getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`));
      await paint();
      ok((await at()).top < top);
      clear(await at(), 'the handle');
    });

  await leave();
  await t.test('an app answers while the button is down on a text: the next letter goes there', async () => {
    await evaluate(`(() => { window.answers = []; let rev = 100; ${editor}.accept = () => new Promise((yes) =>
      window.answers.push(() => yes({ rev: String(++rev) }))); return true; })()`);
    await click((await aim('title', 0.4)).at, 'Q1');
    const second = await aim('last', 0.5);
    await click(second.at, 'Q2');
    const { at, words, place } = await aim('left', 0.5);
    await mouse('mouseMoved', at);
    await mouse('mousePressed', at, 1);
    equal(await evaluate(`(async () => { const was = document.elementFromPoint(${at.x}, ${at.y});
      window.answers.shift()(); await new Promise((done) => setTimeout(done, 150)); return was.isConnected; })()`),
    false, 'what was pressed is gone');
    await Promise.all([mouse('mouseReleased', at),
      send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Z', text: 'Z' })]);
    const now = await until(async () => { await evaluate('window.answers.shift()?.(); true'); return state(); },
      ({ id, open, value }) => open && id === 'left' && value.includes('Z'));
    deepEqual([now.value, now.from], [`${words.slice(0, place)}Z${words.slice(place)}`, place + 1]);
    equal(await evaluate(`${editor}.section.blocks.find(({ id }) => id === 'last').text`),
      `${second.words.slice(0, second.place)}Q2${second.words.slice(second.place)}`);
  });
});
