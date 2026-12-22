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
  const save = saveTurns((signal) => new Promise((done, fail) => {
    const sent = words;
    signal?.addEventListener('abort', () => fail(signal.reason), { once: true });
    sends.push({ sent, answer(error) { if (error) return fail(error); stored = sent; done({ words: sent }); } });
  }), () => stored === words ? { words: stored } : null);
  return { save, sends, type(/** @type {string} */ more) { words += more; }, back() { words = stored; },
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

test('one caller who gives up takes nothing from the others', async () => {
  const a = page(), waits = new AbortController(), starts = new AbortController();
  const stays = new AbortController().signal;
  a.type('a');
  const first = a.save();
  a.type('b');
  const starter = a.save(starts.signal), waiter = a.save(waits.signal), other = a.save(stays);
  waits.abort(new Error('left'));
  await assert.rejects(waiter, /left/);
  a.sends[0].answer();
  await first;
  await soon();
  starts.abort(new Error('gone'));
  await assert.rejects(starter, /gone/);
  await soon();
  assert.equal(a.sends.length, 3);
  a.sends[2].answer();
  assert.deepEqual(await other, { words: 'ab' });
});
