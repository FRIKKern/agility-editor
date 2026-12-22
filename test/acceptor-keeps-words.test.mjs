// A host with contract 0.2 answers each step (docs/SEAMS.md, seam 4). The author writes on while the answer takes its
// time: nothing is lost, and what comes out is what a host that answers at once gives.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('<main tabindex="0"></main>', { pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, KeyboardEvent, InputEvent } = window;
const CSS = { escape: (/** @type {string} */ id) => id };
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, CSS });
document.hasFocus = () => true; // as in a window that is in front
await import('../src/element/bp-agility.js');
const BOX = '[data-slot="agility-text"]';
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((done) => setTimeout(done, 0)); };

/** An editor on a page, and what an author does in it. `slow`: each step waits for `answer`.
 * `locks`: the host saves by itself and is read-only meanwhile.
 * @param {import('node:test').TestContext} t @param {{ slow?: boolean, contract?: string, locks?: boolean, loose?: boolean }} [how]
 * `loose`: the paragraph has no place of its own, so it can be deleted */
function writer(t, { slow = true, contract = '0.2', locks = false, loose = false } = {}) {
  const el = /** @type {any} */ (document.createElement('bp-agility'));
  /** @type {((refuse?: boolean) => void)[]} */ const waiting = [];
  let rev = 0;
  if (slow) el.contract = contract;
  document.body.append(el);
  t.after(() => el.remove());
  const page = startPage();
  page.blocks.find((/** @type {any} */ { id }) => id === 'p1').text = 'One';
  if (loose) for (const frame of Object.values(page.layout.frames)) delete /** @type {any} */ (frame).places?.p1;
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
    if (!free || !at.matches(BOX) || (!words && name !== 'Backspace')) return false;
    const inputType = name === 'Backspace' ? 'deleteContentBackward' : 'insertText';
    if (!at.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }))) return false;
    const { selectionStart: from, selectionEnd: to, value } = at;
    const start = words || from !== to ? from : Math.max(0, from - 1);
    at.value = value.slice(0, start) + words + value.slice(to);
    at.setSelectionRange(start + words.length, start + words.length);
    at.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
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

test('four paragraphs written before the first answer all arrive, and one Undo takes back what was written meanwhile', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\ndef\nghi\njkl');
  assert.equal(a.waiting.length, 1, 'only one step is on its way');
  for (const letters of ['abc', 'def', 'ghi', 'jkl']) assert.ok(a.seen().includes(letters), `${letters} is seen`);
  assert.ok(a.box(), 'the caret is still in a text');
  assert.deepEqual(a.words(), [TITLE, 'One'], 'the page waits for the host');
  a.key('Escape');
  await a.answer();
  assert.equal(a.waiting.length, 1, 'the rest is one step');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'def', 'ghi', 'jkl']);
  for (const left of [['One abc'], ['One']]) {
    assert.ok(a.el.undo());
    await a.settle();
    assert.deepEqual(a.words(), [TITLE, ...left]);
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
  assert.equal(a.waiting.length, 0, 'nobody asked to finish it');
  await a.type('f');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'defg']);
});

test('Enter meanwhile finishes the whole box once, and the author writes on in its last paragraph', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\ndef\ngh');
  await a.answer();
  assert.equal(a.waiting.length, 1);
  await a.type('i');
  await a.answer();
  assert.equal(a.box().value, 'ghi');
  assert.equal(a.box().selectionStart, 3);
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'def', 'gh']);
  await a.type('j');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'def', 'ghij']);
});

for (const contract of ['0.2', '0.1']) test(`${contract}: a step that is refused keeps all words, and nothing goes until the author asks`, async (t) => {
  const a = writer(t, { contract });
  await a.open('p1');
  await a.type(' abc\ndef\ngh');
  for (let times = 0; times < 3; times++) {
    await a.answer(true);
    assert.equal(a.waiting.length, 0, 'nothing is sent again by itself');
    assert.match(a.said(), /not saved: .+\. The words stay in the box\. Press Esc to retry/);
    assert.equal(a.box().value, 'One abc\ndef\ngh');
    a.key('Escape');
    assert.equal(a.waiting.length, 1);
  }
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'def', 'gh']);
  assert.ok(a.el.undo());
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One'], 'one step');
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

test('a heading that is replaced, Enter and more: the rest is a paragraph below, once, also after a refusal', async (t) => {
  for (const refuse of [false, true]) {
    const a = writer(t);
    await a.open('h1');
    a.box().setSelectionRange(0, a.box().value.length);
    await a.type('New title\nSecond');
    if (refuse) await a.answer(true);
    a.key('Escape');
    await a.settle();
    assert.deepEqual(a.words(), ['New title', 'Second', 'One']);
    a.el.remove();
  }
});

test('a paragraph that is replaced, Enter and more, while another step waits, is one step', async (t) => {
  const a = writer(t);
  await a.open('h1');
  await a.type(' x');
  await a.open('p1');
  a.box().setSelectionRange(0, 3);
  await a.type('Alpha\nBeta');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [`${TITLE} x`, 'Alpha', 'Beta']);
  assert.ok(a.el.undo());
  await a.settle();
  assert.deepEqual(a.words(), [`${TITLE} x`, 'One'], 'one Undo for what was written while the page waited');
});

test('an answer leaves the caret of another open text where it is', async (t) => {
  const a = writer(t);
  await a.open('h1');
  await a.type(' x\nabc');
  await a.open('p1');
  await a.type(' def');
  await a.answer();
  await a.type('g');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [`${TITLE} x`, 'abc', 'One defg']);
});

test('Enter in the middle of a paragraph, and letters in front of the second half', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' two');
  a.box().setSelectionRange(3, 3);
  await a.type('\nand');
  await a.answer();
  assert.equal(a.box().value, 'and two');
  assert.equal(a.box().selectionStart, 3);
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One', 'and two']);
});

test('words changed after they were sent stay in the box with the rest, and go once', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\ndef');
  a.box().setSelectionRange(7, 7);
  await a.type('!');
  await a.answer();
  assert.equal(a.box().value, 'One abc!\ndef');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc!', 'def']);
});

test('Enter again after the caret went back writes on in the paragraph that is there, once', async (t) => {
  const a = writer(t);
  await a.open('h1');
  await a.type(' x\n');
  a.box().setSelectionRange(TITLE.length + 2, TITLE.length + 2);
  await a.type('\nhij');
  await a.answer();
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [`${TITLE} x`, 'hij', 'One']);
});

test('a title that is changed after it was sent, and Enter: letters go below, none is refused', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type('ab');
  await a.open('h1');
  await a.type('\n');
  a.box().setSelectionRange(TITLE.length, TITLE.length);
  await a.type('c');
  await a.answer();
  await a.type('d\nef');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [`${TITLE}cd`, 'ef', 'Oneab']);
});

test('Enter in a title without changes, while another step waits, goes on in the paragraph below', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type('a');
  await a.open('h1');
  await a.type('\n');
  await a.settle();
  assert.equal(a.box().value, 'Onea');
  await a.type('b');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'bOnea']);
});

test('line breaks that a paragraph had stay in it, also after a refusal', async (t) => {
  const a = writer(t);
  await a.open('p1');
  a.key('Enter', { shiftKey: true });
  await a.type('two\nthree');
  await a.answer(true);
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One\ntwo', 'three']);
});

for (const after of ['', 'Escape']) test(`Backspace${after && ', Escape'} in an emptied paragraph while another step waits deletes it then`, async (t) => {
  const a = writer(t, { loose: true });
  await a.open('h1');
  await a.type(' x');
  await a.open('p1');
  a.box().setSelectionRange(0, 3);
  a.key('Backspace');
  a.key('Backspace');
  if (after) a.key(after);
  assert.equal(a.waiting.length, 1);
  await a.settle();
  assert.deepEqual(a.words(), [`${TITLE} x`]);
  if (!after) assert.equal(a.box().value, `${TITLE} x`, 'the caret goes to the end of what stands before');
});

test('Backspace and Undo right after the words were sent wait too, or the page says why not', async (t) => {
  const a = writer(t, { loose: true });
  await a.open('p1');
  await a.type(' abc\n');
  a.key('z', { ctrlKey: true });
  assert.match(a.said(), /These words are being saved\. Undo them in a moment\./);
  a.box().setSelectionRange(0, a.box().value.length);
  a.key('Backspace');
  a.key('Backspace');
  assert.equal(a.waiting.length, 1);
  await a.settle();
  assert.deepEqual(a.words(), [TITLE]);
  assert.ok(a.el.undo());
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc']);
});

test('letters after a refused delete stay, and the page says how to go on with them', async (t) => {
  const a = writer(t, { loose: true });
  await a.open('p1');
  a.box().setSelectionRange(0, 3);
  a.key('Backspace');
  a.key('Backspace');
  assert.equal(a.waiting.length, 1);
  await a.type('hello');
  await a.answer(true);
  assert.equal(a.box().value, 'hello');
  assert.match(a.said(), /Press Esc to retry/);
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'hello']);
});

test('Undo in the fresh box after an answer takes back the step before it', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\n');
  await a.answer();
  assert.equal(a.box().value, '');
  a.key('z', { ctrlKey: true });
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One']);
});

test('Undo in the bar while a step waits takes back what was written meanwhile, and Redo brings it again', async (t) => {
  const a = writer(t), out = document.body.appendChild(document.createElement('button'));
  t.after(() => out.remove());
  await a.open('p1');
  await a.type(' abc\ndef\ngh');
  out.focus();
  a.el.undo();
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc']);
  a.el.redo();
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'def', 'gh']);
});

test('a letter that is being composed is finished before the answer changes anything', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\nde');
  const area = a.box();
  area.dispatchEvent(new Event('compositionstart'));
  await a.answer();
  assert.ok(a.box() === area, 'the text is the same');
  await a.type('f');
  area.dispatchEvent(new Event('compositionend'));
  await flush();
  assert.equal(a.box().value, 'def');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'def']);
});

for (const typed of ['before', 'after']) test(`the other layout is drawn while a step waits: words written ${typed} it are kept`, async (t) => {
  const a = writer(t);
  a.el.frame = 'wide';
  await a.open('p1');
  await a.type(' abc\nde');
  await a.open('h1');
  if (typed === 'before') await a.type(' x');
  a.el.frame = 'compact';
  await flush();
  if (typed === 'after') { await a.open('h1'); await a.type(' x'); a.key('Escape'); }
  await a.settle();
  for (let i = 0; i < 3 && a.el.querySelector(BOX); i++) {
    a.el.querySelector(BOX).focus();
    a.key('Escape');
    await a.settle();
  }
  assert.deepEqual(a.words(), [`${TITLE} x`, 'One abc', 'de']);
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
/** @param {ReturnType<typeof writer>} a @param {string} act @returns {Promise<string>} what a text took */
async function does(a, act) {
  if (act === 'p1' || act === 'h1') await a.open(act);
  else if (act === 'Escape') a.key('Escape');
  else if (act === '\n') return a.key('Enter') ? '\n' : ''; // before the first word it is a line break, as before
  else if (a.key(act)) { await null; return act; }
  return '';
}
const SEEDS = Number(process.env.ACCEPTOR_SEEDS ?? 60);
const told = (/** @type {string[]} */ acts) => acts.join(' ').replaceAll('\n', 'Enter');

test('whenever the answers come, the words are as with a host that answers at once', async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) for (const places of [[], ['h1']]) await t.test(`seed ${seed}${places}`, async (one) => {
    const acts = [...plan(dice(seed), places.length ? places : ['a']).filter((act) => act !== 'Escape'), 'Escape'], roll = dice(seed + 7000);
    const slow = writer(one);
    /** @type {string[]} */ const done = [];
    for (const act of acts) {
      const took = await does(slow, act);
      if (took || !/^[a-z]$/.test(act)) done.push(act);
      else assert.match(slow.said(), /These words are being saved/, 'a letter that isn\'t taken is never lost in silence');
      while (slow.waiting.length && roll() < 0.3) await slow.answer();
    }
    await slow.settle();
    const got = slow.words();
    slow.el.remove();
    const quick = writer(one, { slow: false });
    for (const act of done) await does(quick, act);
    await flush();
    const want = quick.words();
    // What was written after Enter in the title while the page waited is a paragraph of its own.
    if (places.length) assert.equal(got.join(''), want.join(''), told(acts));
    else assert.deepEqual(got, want, told(acts));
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
    const letters = (/** @type {string} */ words) => [...words.replaceAll('\n', '')].sort();
    assert.deepEqual(letters(got), letters(took), `${told(acts)} gave ${JSON.stringify(a.words())}, ${a.said()}`);
    assert.ok(took.includes('\n') || !a.words().some((/** @type {string} */ words) => words.includes('\n')), 'each Enter ends a paragraph');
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
