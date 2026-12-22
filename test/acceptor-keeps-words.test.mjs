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
  /** Presses a block, as an author who wants to write there. */
  const press = async (/** @type {string} */ id) => {
    el.focusBlock(id);
    await flush();
    key('Enter');
  };
  const open = async (/** @type {string} */ id) => {
    await press(id);
    const area = box();
    assert.ok(area, `${id} opens`);
    area.setSelectionRange(area.value.length, area.value.length);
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
  return { el, box, key, type, press, open, answer, settle, words, seen, waiting,
    said: () => ['agility-status', 'agility-key-note'].map((slot) =>
      el.querySelector(`[data-slot="${slot}"]`)?.textContent ?? '').join('\n') };
}
const TITLE = startPage().blocks[0].heading;
const SAVING = /These words are being saved\. Change them in a moment\./;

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

test('Enter meanwhile finishes what stands before, and the paragraph being written stays the author’s', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\ndef\ngh');
  await a.answer();
  assert.equal(a.waiting.length, 1);
  assert.equal(a.box().value, 'def\n\ngh');
  await a.type('i');
  await a.answer();
  assert.equal(a.box().value, 'ghi');
  assert.equal(a.box().selectionStart, 3);
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'def']);
  assert.equal(a.waiting.length, 0);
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
    assert.equal(a.box().value, 'One abc\n\ndef\n\ngh');
    a.key('Escape');
    assert.equal(a.waiting.length, 1);
  }
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'def', 'gh']);
  assert.ok(a.el.undo());
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One'], 'one step');
});

test('another text that is pressed while a step waits opens after the answer', async (t) => {
  for (const refuse of [false, true]) {
    const a = writer(t);
    await a.open('p1');
    await a.type(' abc\nde');
    await a.press('h1');
    assert.ok(!a.box(), 'one open text');
    assert.match(a.said(), /Your last words are being saved\. This opens in a moment\./);
    assert.equal(a.key('x'), false);
    assert.match(a.said(), /Write here in a moment/, 'a letter is never lost in silence');
    await a.answer(refuse);
    if (!refuse) await a.answer();
    assert.equal(a.box().value, TITLE);
    await a.type(' x');
    assert.ok(a.seen().includes('de'), 'a refused text stays beside it');
    a.key('Escape');
    await a.settle();
    assert.deepEqual(a.words(), refuse ? [`${TITLE} x`, 'One'] : [`${TITLE} x`, 'One abc', 'de']);
    a.el.remove();
  }
});

test('a press is forgotten when something else is chosen before the answer', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc');
  a.key('Escape');
  await a.press('h1');
  a.el.focusBlock('p1');
  await a.settle();
  assert.ok(!a.box());
  assert.deepEqual(a.el.selected, ['p1']);
});

test('the author goes elsewhere: what was written after the sent words is sent too, before anything opens', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\nde');
  await a.press('h1');
  await a.answer();
  assert.equal(a.waiting.length, 1);
  assert.ok(!a.box());
  await a.answer();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'de']);
  assert.equal(a.box().value, TITLE);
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

test('Enter in the middle of a paragraph: both halves are sent, and letters wait for the answer', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' two');
  a.box().setSelectionRange(3, 3);
  a.key('Enter');
  assert.equal(a.key('x'), false);
  assert.match(a.said(), SAVING);
  await a.answer();
  assert.equal(a.box().value, 'two');
  assert.equal(a.box().selectionStart, 0);
  await a.type('and ');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One', 'and two']);
});

test('sent words stay as they were sent, whatever would change them', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\nde');
  const area = a.box(), all = 'One abc\n\nde', sent = 'One abc\n\n'.length;
  const asks = (/** @type {string} */ inputType) =>
    area.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));
  for (const [from, to, type] of /** @type {[number, number, string][]} */ ([[7, 7, 'insertText'], [0, all.length,
    'insertText'], [sent, sent, 'deleteContentBackward'], [sent, sent, 'deleteWordBackward'], [3, sent + 1,
    'deleteByCut'], [all.length, all.length, 'historyUndo'], [2, 2, 'insertFromPaste']])) {
    area.setSelectionRange(from, to);
    assert.equal(asks(type), false, `${type} at ${from} to ${to}`);
    assert.match(a.said(), SAVING);
  }
  for (const [from, type] of /** @type {[number, string][]} */ ([[sent, 'insertText'], [all.length, 'insertText'],
    [all.length, 'deleteContentBackward'], [all.length, 'deleteWordBackward']])) {
    area.setSelectionRange(from, from);
    assert.equal(asks(type), true, `${type} at ${from}`);
  }
  // An input method can't be stopped: what it did there is taken back.
  area.value = `One xabc\n\nde`;
  area.dispatchEvent(new Event('input', { bubbles: true }));
  assert.equal(area.value, all);
  a.key('z', { ctrlKey: true });
  assert.equal(area.value, all);
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'de']);
});

test('a text finished by Escape opens again after the answer, if the author has gone back to it', async (t) => {
  const a = writer(t), out = document.body.appendChild(document.createElement('button'));
  t.after(() => out.remove());
  await a.open('p1');
  await a.type(' abc');
  const area = a.box();
  out.focus();
  await flush();
  area.focus();
  assert.equal(a.key('x'), false);
  assert.match(a.said(), SAVING);
  await a.answer();
  assert.equal(a.box()?.value, 'One abc');
  await a.type('d');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abcd']);
});

for (const contract of ['0.2', '0.1']) for (const away of [false, true]) {
  test(`${contract}: a refused text${away ? ' the author has left' : ''} stays through a new layout, and isn’t sent`,
    async (t) => {
      const a = writer(t, { contract });
      let sends = 0;
      const { accept } = a.el;
      a.el.accept = (/** @type {any[]} */ ...step) => { sends += 1; return accept(...step); };
      a.el.frame = 'wide';
      await a.open('h1');
      await a.type(' b');
      if (away) a.el.focusBlock('p1'); else a.key('Escape');
      await flush();
      await a.answer(true);
      for (const frame of ['compact', 'wide']) {
        a.el.frame = frame;
        await flush();
        assert.equal(sends, 1, 'only the author sends it again');
        assert.ok(a.seen().includes(`${TITLE} b`));
      }
      if (away) await a.open('h1');
      assert.equal(a.box().value, `${TITLE} b`);
      await a.type(' f');
      a.key('Escape');
      await a.answer(true);
      assert.equal(a.el.querySelectorAll(BOX).length, 1);
      assert.equal(a.box().value, `${TITLE} b f`);
      a.key('Escape');
      await a.settle();
      assert.deepEqual(a.words(), [`${TITLE} b f`, 'One']);
    });
}

test('a refused paragraph stays below those that go in at the same place later', async (t) => {
  const a = writer(t);
  await a.open('p1');
  await a.type(' abc\n');
  await a.answer();
  await a.type('late');
  await a.press('h1');
  await a.answer(true);
  await a.open('p1');
  await a.type('\nfirst');
  await a.answer();
  assert.equal(a.seen(), [TITLE, 'One abc', 'first', 'late'].join('\n'));
  a.key('Escape');
  await a.settle();
  assert.equal(a.seen(), [TITLE, 'One abc', 'first', 'late'].join('\n'));
  const area = a.el.querySelector(BOX);
  assert.equal(area.value, 'late');
  area.focus();
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'first', 'late']);
});

test('a line above, written after a refusal, stays above', async (t) => {
  const a = writer(t);
  await a.open('p1');
  a.box().setSelectionRange(0, 0);
  a.key('Enter');
  a.box().setSelectionRange(4, 4);
  await a.type(' x\ntwo');
  await a.answer(true);
  a.box().setSelectionRange(6, 6);
  await a.type('!');
  a.key('Escape');
  a.box().setSelectionRange(0, 0);
  assert.equal(a.key('t'), false, 'not while it is on its way');
  await a.answer(true);
  a.box().setSelectionRange(0, 0);
  await a.type('top\n');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'top', 'One x!', 'two']);
});

test('line breaks that a paragraph had stay in it, also after a refusal', async (t) => {
  const a = writer(t);
  await a.open('p1');
  a.key('Enter', { shiftKey: true });
  await a.type('two\nthree');
  a.key('Enter', { shiftKey: true });
  await a.type('four');
  await a.answer(true);
  a.box().setSelectionRange(7, 7);
  await a.type('!');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One\ntwo!', 'three\nfour']);
});

test('a paragraph that is being deleted takes no letters, and after a refusal it does', async (t) => {
  for (const refuse of [false, true]) {
    const a = writer(t, { loose: true });
    await a.open('p1');
    a.box().setSelectionRange(0, 3);
    a.key('Backspace');
    a.key('Backspace');
    assert.equal(a.waiting.length, 1);
    assert.equal(a.key('x'), false);
    assert.match(a.said(), SAVING);
    await a.answer(refuse);
    if (refuse) {
      assert.match(a.said(), /Press Backspace to retry/);
      await a.type('hello');
      a.key('Escape');
      await a.settle();
    }
    assert.deepEqual(a.words(), refuse ? [TITLE, 'hello'] : [TITLE]);
    a.el.remove();
  }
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

test('the other layout is drawn while a step waits: the text stays, with the caret', async (t) => {
  const a = writer(t);
  a.el.frame = 'wide';
  await a.open('p1');
  await a.type(' abc\ndeg');
  a.box().setSelectionRange(a.box().value.length - 1, a.box().value.length - 1);
  a.el.frame = 'compact';
  await flush();
  await a.type('f');
  assert.equal(a.waiting.length, 1);
  await a.answer();
  assert.equal(a.box().value, 'defg');
  a.key('Escape');
  await a.settle();
  assert.deepEqual(a.words(), [TITLE, 'One abc', 'defg']);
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
const SEEDS = Number(process.env.ACCEPTOR_SEEDS ?? 40);
const told = (/** @type {string[]} */ acts) => acts.join(' ').replaceAll('\n', 'Enter');

test('whenever the answers come, the words are as with a host that answers at once', async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) await t.test(`seed ${seed}`, async (one) => {
    const acts = [...plan(dice(seed), ['a']).filter((act) => act !== 'Escape'), 'Escape'], roll = dice(seed + 7000);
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
    assert.deepEqual(got, want, told(acts));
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
