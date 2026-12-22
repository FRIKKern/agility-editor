// 1,000 authors at a host that answers each step late, twice in a row, with no, or after the layout has changed
// (docs/SEAMS.md, seam 4). What is asked after everything that happens: an answer or a drawing changes nothing the
// author sees, no step is sent without the author, and a letter that isn't taken is refused with a sentence.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatchFrom, flush, mount } from './text-edit-harness.mjs';

// No letter of the page's own words is among those that are typed.
const BOX = '[data-slot="agility-text"]', LETTERS = 'abdfghijkpqrsuvxyz0123456789ABCDEFGHIJKLMNPQRSUVXYZ';
const SAVING = /being saved/;

/** Three texts, one below the other; `loose`: the last one has no place, so it can be deleted. */
function page(/** @type {boolean} */ loose) {
  const places = /** @type {any} */ ({ h1: { area: [1, 5, 3, 21] }, p1: { area: [3, 5, 5, 21] } });
  if (!loose) places.p2 = { area: [5, 5, 7, 21] };
  return /** @type {any} */ ({ type: 'section', id: 's1', blocks: [{ id: 'h1', type: 'heading', level: 1,
    heading: 'Welcome' }, { id: 'p1', type: 'paragraph', text: 'One' }, { id: 'p2', type: 'paragraph', text: 'Two' }],
  layout: { mode: 'place', article: true, compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    relations: [], frames: { wide: { cols: 24, ref: true, places } } } });
}

/** An editor at such a host, and an author. `empties`: they may take the last letter of a text away too.
 * @param {string} contract @param {boolean} loose @param {boolean} empties */
function author(contract, loose, empties) {
  const { el, doc } = /** @type {any} */ (mount({}, page(loose)));
  doc.hasFocus = () => true;
  el.contract = contract;
  el.rev = 'r0';
  if (contract === '0.2') el.fieldRevs = {};
  /** @type {((refuse: boolean) => void)[]} */ const waiting = [];
  let rev = 0, calls = 0;
  el.accept = () => new Promise((done, fail) => {
    calls += 1;
    waiting.push((refuse) => refuse ? fail(new Error('Too long')) : done({ rev: `r${rev += 1}`, field_revs: {} }));
  });
  const box = () => doc.activeElement?.dataset?.slot === 'agility-text' ? doc.activeElement : null;
  const boxes = () => el.querySelectorAll(BOX);
  /** What stands there, block after block: the words, or the open text. */
  const seen = () => el.section.blocks.map((/** @type {any} */ { id }) => {
    const lines = el.querySelector(`[data-block-id="${id}"]`).childNodes
      .filter((/** @type {any} */ each) => /^(h\d|p)$/.test(each.localName));
    return lines.map((/** @type {any} */ line) => line.querySelector(BOX)?.value ?? line.textContent).join('');
  }).join('').replace(/\s/g, '');
  /** One change that a browser makes, if the page lets it. @param {string} inputType @param {number} from
   * @param {number} to @param {string} put */
  const change = (inputType, from, to, put) => {
    const area = box();
    // An emptied text is closed by Escape without a change, as with any host: that is not asked about here.
    if (!empties && !(area.value.slice(0, from) + put + area.value.slice(to)).trim()) return false;
    const event = Object.assign(new Event('beforeinput', { bubbles: true, cancelable: true }), { inputType });
    if (!area.dispatchEvent(event)) return false;
    area.value = area.value.slice(0, from) + put + area.value.slice(to);
    area.setSelectionRange(from + put.length, from + put.length);
    area.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  };
  /** @param {string} name @returns {boolean} whether a text has changed by it */
  const key = (name, more = {}) => {
    const at = doc.activeElement, event = at && dispatchFrom(at, 'keydown', { key: name, ...more });
    if (!box() || box() !== at || event.defaultPrevented) return false;
    const { selectionStart: from, selectionEnd: to, value } = at;
    if (name === 'Enter') return change('insertLineBreak', from, to, '\n');
    if (name.length === 1) return change('insertText', from, to, name);
    if (name !== 'Backspace' || !to) return false;
    const word = /** @type {any} */ (more).altKey ? /\S*\s*$/.exec(value.slice(0, from))?.[0].length ?? 1 : 1;
    return change(word > 1 ? 'deleteWordBackward' : 'deleteContentBackward', from === to ? from - word : from, to, '');
  };
  /** The browser's own Undo, which takes the last letters away. */
  const nativeUndo = () => {
    const { value } = box();
    return change('historyUndo', Math.max(0, value.length - 2), value.length, '');
  };
  const open = async (/** @type {string} */ id) => {
    if (!el.section.blocks.some((/** @type {any} */ block) => block.id === id)) return;
    el.focusBlock(id);
    await flush();
    key('Enter');
  };
  const answer = async (refuse = false) => { waiting.shift()?.(refuse); await flush(); await flush(); };
  const settle = async () => {
    for (let i = 0; i < 60; i += 1) { await flush(); if (!waiting.length) return; await answer(); }
    assert.fail('it never comes to rest');
  };
  return { el, doc, box, boxes, seen, key, nativeUndo, open, answer, settle, waiting, get calls() { return calls; },
    words: () => el.section.blocks.map((/** @type {any} */ { heading, text }) => heading ?? text),
    told: () => el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '' };
}

const dice = (/** @type {number} */ seed) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const STEPS = /** @type {const} */ ([['letter', 40], ['Enter', 54], ['line', 56], ['Backspace', 62], ['word', 64],
  ['undo', 67], ['caret', 74], ['open', 82], ['Escape', 88], ['frame', 93], ['answer', 100]]);

/** One author. `bar`: they press Undo and Redo in the bar too, so what is seen may change.
 * @param {number} seed @param {string[]} log @param {boolean} bar */
async function writes(seed, log, bar) {
  const roll = dice(seed * 7919), a = author(seed % 5 ? '0.2' : '0.1', seed % 3 === 0, bar);
  let letter = 0;
  /** Nothing the author sees may change by it, and `sends` says whether it may send. */
  const quietly = async (/** @type {string} */ what, /** @type {boolean} */ sends, /** @type {() => any} */ run) => {
    const before = a.seen(), { calls } = a;
    await run();
    log.push(what);
    if (!bar || /^(NO|frame)$/.test(what)) assert.equal(a.seen(), before, `${what} changes what is seen`);
    if (!sends) assert.equal(a.calls, calls, `${what} sends a step`);
  };
  const show = () => process.env.ORDERS_SHOW && console.log(log.at(-1), a.waiting.length, JSON.stringify(a.words()),
    a.boxes().map((/** @type {any} */ box) => JSON.stringify(box.value) + (box === a.box() ? `*${box.selectionStart}`
      : '')).join(' '));
  await a.open('p1');
  for (let step = 0; step < 30; step += 1) {
    const at = roll() * 100, what = STEPS.find(([, upTo]) => at < upTo)?.[0] ?? 'answer', area = a.box();
    if (bar && roll() < 0.1) {
      const side = roll() < 0.65 ? 'undo' : 'redo';
      a.el[side]();
      log.push(`${side} in the bar`);
    } else if (what === 'letter') {
      const each = LETTERS[letter++ % LETTERS.length], before = a.seen(), took = a.key(each);
      log.push(took ? each : `(${each})`);
      if (!took) assert.equal(a.seen(), before);
      if (!took && area) assert.match(a.told(), SAVING, 'a letter that isn’t taken is refused with a sentence');
    } else if (what === 'open') {
      const id = ['h1', 'p1', 'p2'][Math.floor(roll() * 3)];
      await quietly(`open ${id}`, true, () => a.open(id));
    } else if (what === 'frame') {
      await quietly('frame', false, async () => {
        a.el.frame = a.el.frame === 'compact' ? 'wide' : 'compact';
        await flush();
      });
    } else if (what === 'answer') {
      const refuse = roll() < 0.35;
      if (a.waiting.length) await quietly(refuse ? 'NO' : 'YES', !refuse, () => a.answer(refuse));
    } else if (area) {
      if (what !== 'Escape' && what !== 'Enter') log.push(what);
      const { value } = area, caret = Math.floor(roll() * (value.length + 1));
      if (what === 'caret') area.setSelectionRange(caret, caret);
      else if (what === 'undo') a.nativeUndo();
      else if (what === 'Escape') await quietly('Escape', true, () => { a.key('Escape'); });
      else if (what === 'line') a.key('Enter', { shiftKey: true });
      else if (what === 'Enter') await quietly('Enter', true, () => { a.key('Enter'); });
      else a.key('Backspace', { altKey: what === 'word' });
    }
    if (a.waiting.length && roll() < 0.25) {
      const refuse = roll() < 0.3;
      await quietly(refuse ? 'NO' : 'YES', !refuse, () => a.answer(refuse));
    }
    show();
    assert.ok(a.waiting.length <= 1, 'one step at a time');
  }
  await quietly('the last answers', true, async () => {
    await a.settle();
    // What was refused last stands in its box: the author sends it again.
    for (let i = 0; i < 20 && a.boxes().length; i += 1) { a.boxes()[0].focus(); a.key('Escape'); await a.settle(); }
  });
  assert.equal(a.boxes().length, 0, 'no text is left open');
  const words = a.words(), typed = [...words.join('')].filter((each) => LETTERS.includes(each));
  assert.equal(new Set(typed).size, typed.length, 'no letter is there twice');
  assert.equal(words.join('').replace(/\s/g, ''), a.seen(), 'the page is what is seen');
  let steps = 0;
  for (; steps < 60 && a.el.undo(); steps += 1) await a.settle();
  assert.deepEqual(a.words(), ['Welcome', 'One', 'Two'], 'Undo goes all the way back');
  for (let i = 0; i < steps; i += 1) { assert.ok(a.el.redo()); await a.settle(); }
  assert.deepEqual(a.words(), words, 'and Redo brings all of it again');
}

const FROM = Number(process.env.ORDERS_FROM ?? 1), COUNT = Number(process.env.ORDERS ?? 1000);
for (const bar of [false, true]) for (let first = FROM; first < FROM + COUNT / (bar ? 4 : 1); first += 100) {
  const last = Math.min(first + 99, FROM + COUNT - 1);
  test(`authors ${first} to ${last}${bar ? ', with Undo in the bar' : ''}: no letter is lost, doubled or put elsewhere`,
    async () => {
      const wrong = [];
      for (let seed = first; seed <= last; seed += 1) {
        /** @type {string[]} */ const log = [];
        await writes(seed, log, bar).catch(({ message }) => wrong.push(`${seed}: ${log.join(' ')}\n${message}`));
      }
      assert.equal(wrong.length, 0, `${wrong.length} wrong\n${wrong.slice(0, 5).join('\n\n')}`);
    });
}
