// save() while a save is on its way (src/element/save-turns.js): nothing is refused, nothing is lost, and one save is
// enough for all who asked meanwhile.
import assert from 'node:assert/strict';
import test from 'node:test';
import { saveTurns } from '../src/element/save-turns.js';

const soon = () => new Promise((done) => setTimeout(done, 0));
/** A page that is typed in, and a server that answers when it is let. */
function page() {
  let words = '', stored = '';
  /** @type {{ sent: string, answer: (error?: Error) => void }[]} */ const sends = [];
  const turns = saveTurns((signal) => new Promise((done, fail) => {
    const sent = words;
    signal?.addEventListener('abort', () => fail(signal.reason), { once: true });
    sends.push({ sent, answer(error) { if (error) return fail(error); stored = sent; done({ words: sent }); } });
  }), () => stored === words ? { words: stored } : null);
  return { save: turns.save, turns, sends, type(/** @type {string} */ more) { words += more; }, back() { words = stored; },
    get stored() { return stored; } };
}

test('all calls during a save share one, which starts after it and takes what is there then', async () => {
  const a = page();
  a.type('a');
  const first = a.save();
  a.type('b');
  const others = [a.save(), a.save(), a.save()];
  a.type('c');
  await soon();
  assert.equal(a.sends.length, 1, 'one at a time');
  a.sends[0].answer();
  assert.deepEqual(await first, { words: 'a' });
  await soon();
  a.type('d');
  const last = a.save();
  assert.deepEqual(a.sends.map(({ sent }) => sent), ['a', 'abc']);
  a.sends[1].answer();
  assert.deepEqual(await Promise.all(others), Array(3).fill({ words: 'abc' }));
  await soon();
  a.sends[2].answer();
  assert.deepEqual(await last, { words: 'abcd' }, 'words after the shared save started need another');
  assert.equal(a.sends.length, 3);
});

test('a save that fails is heard by its own caller, and the next one still sends everything', async () => {
  const a = page();
  a.type('a');
  const first = a.save();
  a.type('b');
  const second = a.save();
  a.sends[0].answer(new Error('No room'));
  await assert.rejects(first, /No room/);
  await soon();
  a.sends[1].answer();
  assert.deepEqual(await second, { words: 'ab' });
  assert.equal(a.stored, 'ab');
});

test('a shared save that fails is heard by all who share it', async () => {
  const a = page();
  a.type('a');
  const first = a.save();
  a.type('b');
  const others = [a.save(), a.save()].map((each) => each.then(() => 'saved', ({ message }) => message));
  a.sends[0].answer();
  await first;
  await soon();
  a.sends[1].answer(new Error('No room'));
  assert.deepEqual(await Promise.all(others), ['No room', 'No room']);
  assert.equal(a.sends.length, 2, 'nothing is sent again by itself');
});

test('without changes since, nothing more is sent', async () => {
  const a = page();
  a.type('a');
  const calls = [a.save(), a.save()];
  a.sends[0].answer();
  assert.deepEqual(await Promise.all(calls), [{ words: 'a' }, { words: 'a' }]);
  assert.equal(a.sends.length, 1);
});

test('words taken back after a save that failed: the next one asks the server, and says nothing by itself', async () => {
  const a = page();
  a.type('a');
  const first = a.save(), second = a.save();
  a.back();
  a.sends[0].answer(new Error('It changed elsewhere'));
  await assert.rejects(first, /elsewhere/);
  await soon();
  assert.equal(a.sends.length, 2);
  a.sends[1].answer(new Error('It changed elsewhere'));
  await assert.rejects(second, /elsewhere/);
});

test('one caller who gives up ends their own waiting, and nothing else', async () => {
  const a = page(), quits = new AbortController(), stays = new AbortController().signal;
  a.type('a');
  const first = a.save();
  a.type('b');
  const starter = a.save(quits.signal), others = [a.save(stays), a.save()];
  a.sends[0].answer();
  await first;
  assert.equal(a.sends.length, 2, 'their save is on its way');
  quits.abort(new Error('left'));
  await assert.rejects(starter, /left/);
  await soon();
  assert.equal(a.sends.length, 2, 'it goes on, and nothing is sent again');
  a.sends[1].answer();
  assert.deepEqual(await Promise.all(others), [{ words: 'ab' }, { words: 'ab' }]);
});

test('the save stops once all who wait for it have given up, and one that hasn’t started is never sent', async () => {
  const a = page(), one = new AbortController(), two = new AbortController(), three = new AbortController();
  a.type('a');
  const first = a.save(one.signal), waits = [two, three].map(({ signal }) => a.save(signal));
  for (const each of [two, three]) each.abort(new Error('left'));
  for (const each of waits) await assert.rejects(each, /left/);
  one.abort(new Error('gone'));
  await assert.rejects(first, /gone/, 'as the request itself ended');
  await soon();
  assert.equal(a.sends.length, 1);
  assert.equal(a.turns.pending, false);
});

test('there is no moment between two saves', async () => {
  const a = page();
  a.type('a');
  const first = a.save();
  a.type('b');
  const second = a.save();
  a.sends[0].answer();
  for (let i = 0; i < 30; i += 1) {
    assert.equal(a.turns.pending, true, `after ${i} turns`);
    await null;
  }
  await first;
  a.sends[1].answer();
  await second;
  assert.equal(a.turns.pending, false);
});

test('each caller has a copy of its own', async () => {
  const a = page();
  a.type('a');
  const first = a.save();
  a.type('b');
  const others = [a.save(), a.save(new AbortController().signal), a.save()].map((each) => each.then((answer) => {
    const { words } = answer;
    answer.words = 'changed';
    return words;
  }));
  a.sends[0].answer();
  await first;
  a.sends[1].answer();
  assert.deepEqual(await Promise.all(others), ['ab', 'ab', 'ab']);
});

test('500 random schedules: one at a time, all are told, and “saved” means that their words are stored', async () => {
  for (let seed = 1; seed <= 500; seed += 1) {
    let at = seed, letter = 0;
    const roll = () => { at = (at * 1103515245 + 12345) % 2147483648; return at / 2147483648; };
    let words = '', stored = '', underway = 0;
    /** @type {((how: number) => void) | undefined} */ let answer;
    const turns = saveTurns((signal) => new Promise((done, fail) => {
      const sent = words;
      assert.equal(underway += 1, 1, `seed ${seed}`);
      let open = true;
      const over = (/** @type {() => void} */ how) => {
        if (!open) return;
        open = false;
        underway -= 1;
        how();
      };
      answer = (how) => over(how < 0.75 ? () => { stored = sent; done({ words: sent }); }
        : () => fail(new Error('No room')));
      signal.addEventListener('abort', () => over(() => fail(signal.reason)), { once: true });
    }), () => stored === words ? { words: stored } : null);
    /** @type {Promise<void>[]} */ const calls = [];
    /** @type {AbortController[]} */ const stops = [];
    for (let step = 0; step < 25; step += 1) {
      const act = roll();
      if (act < 0.35) words += String.fromCharCode(97 + letter++ % 26);
      else if (act < 0.65) {
        const stop = roll() < 0.4 ? new AbortController() : null, asked = words;
        if (stop) stops.push(stop);
        calls.push(turns.save(stop?.signal).then((saved) => {
          assert.ok(saved.words.startsWith(asked), `seed ${seed}: ${asked} is saved, not ${saved.words}`);
        }, ({ message }) => assert.match(message, stop?.signal.aborted ? /left|No room/ : /No room/, `seed ${seed}`)));
      } else if (act < 0.75) stops[Math.floor(roll() * stops.length)]?.abort(new Error('left'));
      else answer?.(roll());
      if (roll() < 0.5) await null;
    }
    while (turns.pending) { answer?.(0); await null; }
    await Promise.all(calls);
  }
});
