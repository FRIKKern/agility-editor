// A dropped picture where a host stores the page, and answers late, with a no, or not at all: nothing is said, shown or
// let go of before the answer, and every way it can end is an end.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { host, landed, open, SRC } from '../../test-support/picture-new-page.mjs';
import { refusedWords } from './picture-new-words.js';

const soon = { timeout: 5000 };

test('nothing is said, shown or let go of before the host has answered; a no has its reason', soon, async (t) => {
  for (const yes of [true, false]) {
    const i = open(t), before = i.ids();
    /** @type {{ resolve: (rev: any) => void, reject: (error: Error) => void }} */ let host;
    i.el.accept = () => new Promise((resolve, reject) => { host = { resolve, reject }; });
    const done = i.drop('p1');
    i.files[0].done({ src: SRC, from: 9e6, to: 4e5 });
    await sleep(20);
    deepEqual([i.ids(), i.shown, i.said, i.leave()], [before, [], [], true]);
    match(i.bar(), /^Getting/);
    if (yes) host.resolve({ rev: '9' });
    else host.reject(new Error('The page is closed.'));
    await done;
    equal(i.leave(), false);
    if (yes) {
      deepEqual([i.ids().length, i.shown], [before.length + 1, [i.ids()[2]]]);
      match(i.said[0], /^Added to the page as a smaller copy/);
    } else deepEqual([i.ids(), i.shown, i.said], [before, [], [refusedWords('a.jpg', 'The page is closed.')]]);
  }
});

test('an error that belongs to something else is no answer to the picture', soon, async (t) => {
  const i = open(t), at = host(i), one = i.drop('p1', '1.jpg'), two = i.drop('p1', '2.jpg');
  i.files[0].done({ src: SRC + '1' });
  i.files[1].done({ src: SRC + '2' });
  await sleep(20);
  i.editor.dispatchEvent(Object.assign(new i.window.Event('bp-agility:error'),
    { detail: { code: 'stale-rev', message: 'Something else.' } }));
  await sleep(20);
  deepEqual([i.said, i.leave()], [[], true]);
  at.yes?.({ rev: '9' });
  await one;
  await sleep(450);
  at.yes?.({ rev: '10' });
  await two;
  deepEqual([landed(i), i.said], ['12', []]);
});

test('every way a step can end is an end: read-only, cleared by the host, and refused at once', soon, async (t) => {
  const i = open(t), at = host(i), done = i.drop('p1');
  i.files[0].done({ src: SRC });
  await sleep(20);
  at.no?.({ code: 'readonly', message: 'The page is read-only.' });
  await done;
  deepEqual([i.ids().length, i.said, i.leave()], [4, [refusedWords('a.jpg', 'The page is read-only.')], false]);

  const j = open(t, undefined, { contract: '0.2' }), other = host(j), gone = j.drop('p1');
  j.files[0].done({ src: SRC });
  await sleep(20);
  equal(other.asked, 1);
  j.el.fieldRevs = {};
  await gone;
  deepEqual([j.ids().length, j.said.length, j.leave()], [4, 1, false]);

  const k = open(t), before = k.page();
  let asked = 0;
  k.el.accept = () => { asked++; throw new Error('Closed.'); };
  const no = k.drop('p1');
  k.files[0].done({ src: SRC });
  await no;
  deepEqual([k.page(), asked, k.said], [before, 1, [refusedWords('a.jpg', 'Closed.')]]);
});

test('a host that says yes and puts in the page it stored has the picture: nobody is told it was not added', soon,
  async (t) => {
    const i = open(t), at = host(i), done = i.drop('p1');
    i.files[0].done({ src: SRC });
    await sleep(20);
    at.yes?.({ rev: '9' });
    await sleep(0);
    i.replace();
    await done;
    await sleep(5);
    deepEqual([i.shown.length, i.doc.getElementById('reset-status')?.textContent], [1, '']);
  });

test('a host that takes long over one picture keeps the next one waiting, and doesn’t refuse it', soon, async (t) => {
  const i = open(t, undefined, {}, 40), at = host(i), one = i.drop('h1', '1.jpg'), two = i.drop('p1', '2.jpg');
  i.files[0].done({ src: SRC + '1' });
  i.files[1].done({ src: SRC + '2' });
  await sleep(400); // 16 s by its clock
  deepEqual([i.said, at.asked], [[], 1]);
  at.yes?.({ rev: '9' });
  await one;
  await sleep(40);
  at.yes?.({ rev: '10' });
  await two;
  deepEqual([landed(i), i.said], ['12', []]);
});
