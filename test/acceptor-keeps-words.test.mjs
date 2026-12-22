// A host with contract 0.2 answers each step (docs/SEAMS.md, seam 4). The author writes on while the answer takes its
// time: nothing is lost, and what comes out is what a host that answers at once gives.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('<main tabindex="0"></main>', { pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, KeyboardEvent } = window;
const CSS = { escape: (/** @type {string} */ id) => id };
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, CSS });
document.hasFocus = () => true; // as in a window that is in front
await import('../src/element/bp-agility.js');
const BOX = '[data-slot="agility-text"]';
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((done) => setTimeout(done, 0)); };

/** An editor on a page, and what an author does in it. `slow`: each step waits for `answer`.
 * `locks`: the host saves by itself and is read-only meanwhile.
 * @param {import('node:test').TestContext} t @param {{ slow?: boolean, contract?: string, locks?: boolean }} [how] */
function writer(t, { slow = true, contract = '0.2', locks = false } = {}) {
  const el = /** @type {any} */ (document.createElement('bp-agility'));
  /** @type {((refuse?: boolean) => void)[]} */ const waiting = [];
  let rev = 0;
  if (slow) el.contract = contract;
  document.body.append(el);
  t.after(() => el.remove());
  const page = startPage();
  page.blocks.find((/** @type {any} */ { id }) => id === 'p1').text = 'One';
  el.section = page;
  if (slow) el.accept = () => new Promise((done, fail) => {
    waiting.push((refuse) => refuse ? fail(new Error('Too long')) : done({ rev: `r${++rev}`, field_revs: {} }));
  });
  let again = false;
  const save = () => {
    if (el.readOnly) { again = true; return; }
    el.readOnly = true;
    waiting.push(() => {
      el.readOnly = false;
      if (again) { again = false; save(); }
    });
  };
  if (locks) el.addEventListener('bp-agility:ops', save);
  const box = () => /** @type {HTMLTextAreaElement} */ (document.activeElement?.closest(BOX));
  /** One key, as a browser has it: what nobody takes is written in the box. */
  const key = (/** @type {string} */ name, more = {}) => {
    const at = /** @type {HTMLTextAreaElement} */ (document.activeElement);
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more });
    const free = at.dispatchEvent(event);
    const words = name === 'Enter' ? '\n' : name.length === 1 ? name : '';
    if (!free || !at.matches(BOX) || (!words && name !== 'Backspace')) return;
    const { selectionStart: from, selectionEnd: to, value } = at;
    const start = words || from !== to ? from : Math.max(0, from - 1);
    at.value = value.slice(0, start) + words + value.slice(to);
    at.setSelectionRange(start + words.length, start + words.length);
    at.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const type = async (/** @type {string} */ words) => {
    for (const c of words) { key(c === '\n' ? 'Enter' : c); await null; }
  };
  const open = async (/** @type {string} */ id, at = Infinity) => {
    el.focusBlock(id);
    await flush();
    key('Enter');
    const area = box();
    assert.ok(area, `${id} opens`);
    // As End does: a box that waits can hold the next paragraph too.
    const end = Math.min(at, area.value.split('\n')[0].length);
    area.setSelectionRange(end, end);
  };
  const answer = async (refuse = false) => {
    assert.ok(waiting.length, 'a step waits for its answer');
    waiting.shift()?.(refuse);
    await flush();
  };
  const settle = async () => {
    for (let i = 0; i < 60; i++) { await flush(); if (!waiting.length) return; await answer(); }
    assert.fail('it never comes to rest');
  };
  const words = () => el.section.blocks.filter((/** @type {any} */ { type: kind }) => /heading|paragraph/.test(kind))
    .map((/** @type {any} */ block) => block.heading ?? block.text);
  const seen = () => [...el.querySelectorAll('[data-block-id] :is(h1, h2, p)')].map((at) =>
    at.querySelector('textarea')?.value ?? at.textContent).join('\n');
  return { el, box, key, type, open, answer, settle, words, seen, waiting,
    said: () => el.querySelector('[data-slot="agility-status"]')?.textContent ?? '' };
}
const TITLE = startPage().blocks[0].heading;

test('four paragraphs written before the first answer all arrive, one step each', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\ndef\nghi\njkl');
  assert.equal(a.waiting.length, 1, 'only one step is on its way');
  for (const letters of ['abc', 'def', 'ghi', 'jkl']) assert.ok(a.seen().includes(letters), `${letters} is seen`);
  assert.ok(a.box(), 'the caret is still in a text');
  assert.deepEqual(a.words(), [TITLE, 'One'], 'the page waits for the host');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'def', 'ghi', 'jkl']);
  for (const left of [['One abc', 'def', 'ghi'], ['One abc', 'def'], ['One abc'], ['One']]) {
    assert.ok(a.el.undo());
    await a.settle();
    assert.deepEqual(a.words(), [TITLE, ...left], 'one Undo for each paragraph');
  }
});

test('an answer in the middle of a word leaves the letters, the caret and the text', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\ndeg');
  a.box().setSelectionRange(a.box().value.length - 1, a.box().value.length - 1);
  await a.answer();
  assert.equal(a.box().value, 'deg', 'the rest goes on in the next paragraph');
  assert.equal(a.box().selectionStart, 2);
  await a.type('f');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'defg']);
});

test('a step that is refused keeps all words, also those written meanwhile, and one retry sends them', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\ndef\ngh');
  await a.answer(true);
  assert.match(a.said(), /not saved: .+\. The words stay in the box/);
  assert.deepEqual(a.box().value.split('\n'), ['One abc', 'def', 'gh']);
  assert.equal(a.waiting.length, 0, 'nothing is sent again by itself');
  await a.type('i');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'def', 'ghi']);
});

test('another block opens while a step waits, keeps its caret through the answer, and its finish waits', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc');
  await a.open('h1');
  await a.type('defh');
  a.box().setSelectionRange(TITLE.length + 3, TITLE.length + 3);
  assert.equal(a.waiting.length, 1);
  await a.answer();
  assert.equal(a.box().value, `${TITLE}defh`, 'the open text stays');
  assert.equal(a.box().selectionStart, TITLE.length + 3);
  await a.type('g');
  assert.deepEqual(a.words(), [TITLE, 'One abc']);
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [`${TITLE}defgh`, 'One abc']);
});

test('a text that is finished while another step waits stays in its box until then', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc');
  await a.open('h1');
  await a.type('def');
  a.key('Escape');
  await flush();
  assert.equal(a.waiting.length, 1, 'one step at a time');
  assert.ok(a.seen().includes(`${TITLE}def`));
  await a.answer(true);
  assert.equal(a.waiting.length, 1, 'the other step goes, also when the first was refused');
  await a.answer();
  assert.deepEqual(a.words(), [`${TITLE}def`, 'One']);
  assert.ok(a.seen().includes('One abc'), 'the refused words are still in their box');
});

test('after Enter in the title the letters go in front of the first paragraph', async (t) => {
  const a = writer(t);
  await a.open('h1');
  await a.type(' x\nabc ');
  await a.answer();
  assert.equal(a.box().value, 'abc One');
  assert.equal(a.box().selectionStart, 4);
  await a.type('d ');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [`${TITLE} x`, 'abc d One']);
});

test('Enter in the middle of a paragraph, and letters in front of the second half', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' two');
  a.box().setSelectionRange(3, 3);
  await a.type('\nand ');
  await a.answer();
  assert.equal(a.box().value, 'and  two', 'the space stood behind the caret');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One', 'and  two']);
});

test('words changed after they were sent go as a step of their own', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\ndef');
  a.box().setSelectionRange(7, 7);
  await a.type('!');
  await a.settle();
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc!', 'def']);
});

test('a letter that is being composed is finished before the answer changes anything', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\nde');
  const area = a.box();
  area.dispatchEvent(new Event('compositionstart'));
  await a.answer();
  assert.equal(a.box(), area, 'the text is the same');
  await a.type('f');
  area.dispatchEvent(new Event('compositionend'));
  await flush();
  assert.equal(a.box().value, 'def');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'def']);
});

test('another page while a step waits takes the words, and says so', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\ndef');
  a.el.section = startPage();
  await flush();
  assert.match(a.said(), /the document was replaced\. Dropped: One abc\s+def/);
  assert.ok(!a.box());
  a.waiting.shift()?.();
  await flush();
  assert.deepEqual(a.el.section.blocks, startPage().blocks);
});

test('a refusal under contract 0.1, which draws the canvas anew, keeps the words too', async (t) => {
  const a = writer(t, { contract: '0.1' });
  await a.open('p1');
  await a.type(' abc\ndef');
  await a.answer(true);
  assert.deepEqual(a.box().value.split('\n'), ['One abc', 'def']);
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'def']);
});

/** A small generator, so that a failure can be run again. @param {number} seed */
const dice = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
/** What an author does, one thing after another. @param {() => number} roll @param {string[]} places */
function plan(roll, places) {
  let letter = 0;
  return ['p1', ...Array.from({ length: 18 }, () => {
    const at = roll();
    return at < 0.55 ? String.fromCharCode(97 + letter++ % 26) : at < 0.75 ? '\n' : at < 0.83 ? 'Escape'
      : places[Math.floor(roll() * places.length)];
  }), 'Escape'];
}
/** @param {ReturnType<typeof writer>} a @param {string} act @returns {Promise<string>} the letter that a text took */
async function does(a, act) {
  if (act === 'p1' || act === 'h1') await a.open(act);
  else if (act === 'Escape') a.key('Escape');
  else if (a.box()) { await a.type(act); return act.trim(); }
  return '';
}
const SEEDS = Number(process.env.ACCEPTOR_SEEDS ?? 60);
const told = (/** @type {string[]} */ acts) => acts.join(' ').replaceAll('\n', 'Enter');

test('whenever the answers come, the page is as with a host that answers at once', async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) await t.test(`seed ${seed}`, async (one) => {
    // Nobody goes back to a paragraph that is open: there a host that answers at once has none.
    const acts = plan(dice(seed), ['h1']), roll = dice(seed + 7000), quick = writer(one, { slow: false });
    for (const act of acts) await does(quick, act);
    await flush();
    const want = quick.words();
    quick.el.remove();
    const slow = writer(one);
    for (const act of acts) {
      await does(slow, act);
      while (slow.waiting.length && roll() < 0.3) await slow.answer();
    }
    await slow.settle();
    assert.deepEqual(slow.words(), want, told(acts));
  });
});

test('no letter is lost or doubled, also when steps are refused and the author goes back and forth', async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) await t.test(`seed ${seed}`, async (one) => {
    const acts = plan(dice(seed), ['p1', 'h1']), roll = dice(seed + 9000), a = writer(one);
    let took = '';
    for (const act of acts) {
      took += await does(a, act);
      while (a.waiting.length && roll() < 0.3) await a.answer(roll() < 0.25);
    }
    await a.settle();
    // What was refused last stands in its box: the author sends it again.
    for (let i = 0; i < 12 && a.el.querySelector(BOX); i++) {
      a.el.querySelector(BOX).focus();
      a.key('Escape');
      await a.settle();
    }
    const got = a.words().join('').replace(TITLE, '').replace('One', '');
    assert.deepEqual([...got].sort(), [...took].sort(), `${told(acts)} gave ${JSON.stringify(a.words())}, ${a.said()}`);
    assert.ok(!a.words().some((/** @type {string} */ words) => words.includes('\n')), 'each Enter ends a paragraph');
  });
});

test('a host that is read-only while it saves loses nothing either, although docs/SDK.md advises against it', async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) await t.test(`seed ${seed}`, async (one) => {
    const acts = plan(dice(seed), ['h1']).filter((act) => act !== 'h1' && act !== 'Escape'), roll = dice(seed + 11000);
    const quick = writer(one, { slow: false });
    for (const act of [...acts, 'Escape']) await does(quick, act);
    await flush();
    const want = quick.words();
    quick.el.remove();
    const a = writer(one, { slow: false, locks: true });
    for (const act of acts) {
      await does(a, act);
      while (a.waiting.length && roll() < 0.3) await a.answer();
    }
    // Finishing is refused while the page is locked. The words stay, and the author tries again.
    for (let i = 0; i < 12 && a.el.querySelector(BOX); i++) {
      await a.settle();
      a.key('Escape');
    }
    await a.settle();
    assert.deepEqual(a.words(), want, `${told(acts)}, ${a.said()}`);
  });
});
