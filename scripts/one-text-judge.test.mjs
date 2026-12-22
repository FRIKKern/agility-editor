// The judge behind scripts/one-text.mjs passes the right result of every case and refuses wrong ones: a lost word, two
// words that changed places, a deleted neighbour, two paragraphs run together, lost formatting, a save that differs
// from the page, a half pasted text and a wrong undo step. Handed over as if read from a page; no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { around, compare, judge, PLACES, pasted, readCases, runsOf, saysWhy, tells,
  textOf } from '../test-support/one-text-judge.mjs';
import { gatesOf } from '../test-support/one-text-gates.mjs';
import { judgeColumn, judgeSteps } from '../test-support/one-text-steps.mjs';

/** @typedef {import('../test-support/one-text-judge.mjs').Unit} Unit */
const read = (/** @type {Unit[]} */ units) => units.map((unit, i) => ({ text: textOf(unit), runs: runsOf(unit),
  ...(unit.kind && { kind: unit.kind }), box: [0, i * 40, 100, i * 40 + 30] }));
const all = (/** @type {Unit[]} */ units) => ({ page: read(units), saved: read(units), again: read(units) });
const plain = (/** @type {Unit} */ unit, /** @type {string} */ text) => ({ ...unit, runs: undefined, text });
const cases = readCases();

test('the texts are all here, each once', () => {
  assert.deepEqual(cases.map((each) => each.name), Array.from({ length: 11 }, (_, i) => `L${i + 1}`));
  assert.ok(cases.every((each) => each.counts !== false), 'every one of them counts');
  assert.equal(cases[10].units.length, 200);
  for (const each of cases) assert.ok(!JSON.stringify(each).includes('X'), `${each.name} leaves X to the caret`);
});

for (const each of cases) for (const place of /** @type {(keyof typeof PLACES)[]} */ (Object.keys(PLACES))) {
  test(`${each.name}, ${place}: right passes, wrong does not`, () => {
    const want = pasted(each, place), rule = { signs: each.signs };
    const right = judge(want, all(want), rule);
    assert.deepEqual([right.passed, right.why, right.lost, right.moved, right.extra], [true, [], 0, 0, 0]);
    const wrong = (/** @type {Unit[]} */ units) => judge(want, all(units), rule);
    // The words of the case, not of its neighbours.
    const at = want.findIndex((unit, i) => i > 1 && textOf(unit).split(' ').length > 1), unit = want[at];
    assert.ok(at > 1 || each.name === 'L3', 'a paragraph with two words to change');
    if (at > 1 && at < want.length - 1) {
      const [first, second, ...others] = textOf(unit).split(' ');
      const lost = wrong(want.with(at, plain(unit, [second, ...others].join(' '))));
      assert.deepEqual([lost.passed, lost.lost, lost.moved], [false, 1, 0], 'a lost word');
      const moved = wrong(want.with(at, plain(unit, [second, first, ...others].join(' '))));
      assert.deepEqual([moved.passed, moved.lost, moved.moved], [false, 0, 1], 'two words that changed places');
    }
    for (const gone of [1, want.length - 1]) {
      const alone = wrong(want.toSpliced(gone, 1));
      assert.deepEqual([alone.passed, alone.lost > 0], [false, true], 'a deleted neighbour');
    }
    assert.equal(wrong([...want.slice(0, -2), plain({}, `${textOf(want.at(-2))} ${textOf(want.at(-1))}`)]).split, false,
      'two paragraphs run together');
    const turned = runsOf(want.at(-2)).map((run) => ({ ...run, italic: !run.italic }));
    const slanted = want.with(-2, { ...want.at(-2), runs: turned });
    assert.deepEqual([wrong(slanted).passed, wrong(slanted).why], [false, ['format']], 'other formatting');
    const unsaved = judge(want, { ...all(want), saved: read(want.toSpliced(-2, 1)) }, rule);
    assert.deepEqual([unsaved.passed, unsaved.saved], [false, false], 'a save that is not what is seen');
    const later = judge(want, { ...all(want), again: read(want.toSpliced(-2, 1)) }, rule);
    assert.deepEqual([later.passed, later.saved], [false, false], 'other words after a reload');
    assert.equal(judge(want, { ...all(want), ran: true }).safe, false, 'a script that ran');
    assert.equal(judge(want, { ...all(want), unsafe: true }).passed, false, 'an unsafe link that is saved');
    const over = all(want);
    over.page[2].box = [0, 60, 100, 90];
    assert.deepEqual(judge(want, over, rule).why, ['apart'], 'one paragraph over another');
  });
}

test('cells may share a paragraph with their neighbours, never a word', () => {
  const cells = ['Tea', '4,50', 'Cake'].map((text) => ({ text, cell: true })), want = around(cells);
  const as = (/** @type {string[]} */ texts) => compare(want, read(around(texts.map((text) => ({ text })))));
  for (const texts of [['Tea', '4,50', 'Cake'], ['Tea 4,50', 'Cake'], ['Tea\n4,50', 'Cake'], ['Tea\t4,50\tCake']])
    assert.deepEqual([as(texts).lost, as(texts).split], [0, true], texts.join('|'));
  assert.deepEqual([as(['Tea4,50', 'Cake']).lost, as(['Tea4,50', 'Cake']).split], [2, false]);
  assert.equal(as(['4,50', 'Tea', 'Cake']).moved, 1);
});

test('words around a pasted table may stand alone or join it, never what is outside', () => {
  const want = pasted(cases.find(({ name }) => name === 'L7'), 'middle'), all = want.slice(2, -1).map(textOf);
  const split = (/** @type {string[]} */ ...texts) =>
    compare(want, read(around(texts.map((text) => ({ text }))))).split;
  const [before, first, ...rest] = all, last = rest.pop(), end = rest.pop();
  assert.deepEqual([before, first, end, last], ['Before', 'Ferries run all summer.', 'Bikes travel free.', 'after']);
  assert.ok(split(...all));
  assert.ok(split(`${before} ${first}`, ...rest, `${end} ${last}`));
  assert.equal(split(before, `${first} ${rest[0]}`, ...rest.slice(1), end, last), false, 'a paragraph and a cell');
});

test('list signs may stay or go', () => {
  const each = cases.find(({ name }) => name === 'L5'), want = pasted(each, 'empty');
  const signed = want.map((unit) => ['Coat', 'Boots'].includes(unit.text) ? { text: `· ${unit.text}` } : unit);
  assert.ok(judge(want, all(signed), { signs: each.signs }).passed);
  assert.equal(judge(want, all(signed)).passed, false);
});

test('a long text comes in whole, or is turned away whole with a note', () => {
  const each = cases.at(-1), want = pasted(each, 'middle'), start = around([{ text: PLACES.middle.words }]);
  const rule = { refusable: true, start }, said = ['Only 100 paragraphs fit at once.'];
  assert.ok(judge(want, all(want), rule).passed);
  assert.ok(judge(want, { ...all(start), said }, rule).passed);
  assert.equal(judge(want, all(start), rule).passed, false, 'turned away without a word');
  assert.equal(judge(want, { ...all(start), said: ['Sorry', 'Saved'] }, rule).passed, false, 'told nothing');
  assert.ok(!tells(['Too long']) && tells(['Limit of 100 paragraphs reached.']));
  for (const part of ['page', 'saved', 'again'])
    assert.equal(judge(want, { ...all(start), said, [part]: read(want) }, rule).passed, false, `${part} has changed`);
  const empty = around([{ text: '' }]), blank = { page: read(around([])), saved: read(empty), again: read(around([])) };
  const opened = { refusable: true, blank: true, start: around([]) };
  assert.ok(judge(pasted(each, 'empty'), { ...blank, said }, opened).passed);
  assert.equal(judge(want, { ...all([...want.slice(0, 90), want.at(-1)]), said }, rule).passed, false, 'half of it');
});

test('where paragraphs are joined letters are counted, and a misplaced caret is no lost letter', () => {
  const units = (/** @type {string[]} */ ...texts) => texts.map((text) => ({ text }));
  const want = units('A lamp.XThe door.', 'End');
  const why = (/** @type {string[]} */ ...texts) => judge(want, all(units(...texts)), { letters: true });
  assert.ok(why('A lamp.XThe door.', 'End').passed);
  assert.deepEqual(why('A lamp.', 'XThe door.', 'End').why, ['split']);
  assert.deepEqual([why('A lamp.The door.X', 'End').why, why('A lamp.The door.X', 'End').lost], [['caret'], 0]);
  assert.deepEqual([why('A lamp.Xhe door.', 'End').lost, why('A lamp.XThe odor.', 'End').moved], [1, 1]);
  assert.deepEqual(why('A lamp.XThe door.').lost, 3, 'a deleted neighbour');
});

test('a note says why only when it names what is in the way', () => {
  assert.ok(saysWhy(['The picture above cannot be joined with this paragraph.'], 'picture'));
  assert.ok(saysWhy(['This text is filled from a field.'], 'field'));
  assert.ok(saysWhy(['A list stands above.'], 'list') && saysWhy(['Above is the title.'], 'heading'));
  for (const said of [[], ['Saved'], ['Picture'], ['Block kept. Press Delete to remove it.']])
    assert.equal(saysWhy(said, 'picture'), false, said.join());
});

test('undo and redo stop at the same places, and a paste is one of them', () => {
  const at = (/** @type {string[]} */ ...texts) => texts.map((text, i) => ({ text, top: i * 40 }));
  const start = at('A lamp'), typed = at('A lamp now'), split = at('A', 'lamp now');
  const paste = at('A', 'one', 'two lamp now');
  const made = [start, typed, split, paste], back = [split, typed, start], forth = [typed, split, paste];
  const why = (/** @type {typeof made} */ b, /** @type {typeof made} */ f) => judgeSteps(made, b, f, [3]).why;
  assert.deepEqual(why(back, forth), []);
  assert.deepEqual(why([split, split, typed, start, start], forth), [], 'a key that does nothing is no step');
  const half = at('A', 'one lamp now');
  assert.deepEqual(why([half, ...back], [typed, split, half, paste]), ['a paste is not one step']);
  assert.ok(why([split, typed], forth).includes('undo stops early'));
  assert.ok(why(back, [typed, split]).includes('redo stops early'));
  assert.ok(why([split, start], forth).includes('a step is skipped'));
  assert.ok(why(back, [typed, half, split, paste]).includes('redo passes other places than undo'));
  const lower = split.map((each) => ({ ...each, top: each.top + 30 }));
  assert.ok(why([lower, typed, start], forth).includes('a step is skipped'), 'the same words in another place');
});

test('the caret may move one letter to the side', () => {
  assert.deepEqual(judgeColumn(100, { x: 107.5, letter: 8 }), { px: 7.5, letters: 0.94, passed: true });
  assert.equal(judgeColumn(100, { x: 91, letter: 8 }).passed, false);
});

test('each goal is answered by its own lines', () => {
  const row = { case: 'L1', place: 'middle', passed: true, why: [], lost: 0, moved: 0, saved: true, safe: true };
  const rows = [...['L1', 'L11', 'T4', 'T6', 'T9', 'T10', 'P1'].map((name) => ({ ...row, case: name })),
    { ...row, case: 'P2', place: 'phone layout after a join' }];
  const no = (/** @type {object} */ change, /** @type {string} */ name) => gatesOf(rows.map((each) =>
    each.case === name ? { ...each, ...change } : each), false).filter((line) => line.includes('NO '))
    .map((line) => line.trim().slice(5, 6)).join('');
  assert.equal(no({}, 'L1'), '');
  assert.equal(no({ lost: 1 }, 'L1'), '1');
  assert.equal(no({ passed: false, why: ['split'] }, 'T4'), '', 'a missing join is in the rest');
  assert.equal(no({ passed: false, why: ['split'] }, 'P2'), '');
  assert.equal(no({ passed: false, why: ['split', 'a block nobody touched moved on the phone'] }, 'P2'), '7');
  assert.equal(no({ passed: false, why: ['stopped: x'], lost: undefined, moved: undefined, saved: undefined,
    safe: undefined }, 'L11'), '126', 'a case that never ended meets nothing');
  assert.equal(no({ passed: false, why: ['no note says why'] }, 'T6'), '3');
  assert.equal(no({ passed: false }, 'T9'), '4');
  assert.equal(no({ lost: 2 }, 'T10'), '5');
  assert.deepEqual(gatesOf([row], true).filter((line) => /^ {2}(yes|NO)/.test(line)).length, 3);
});
