// Two people have changed the same paragraph, and their changes are put together (src/canvas/three-texts.js). Every
// letter is counted: it stands in the text, one of the two deleted it, or it is in what a clash gives back.
import assert from 'node:assert/strict';
import test from 'node:test';
import { threeTexts } from '../src/canvas/three-texts.js';

/** `SEEDS=1 FROM=<seed>` runs one seed again. */
const SEEDS = Number(process.env.SEEDS ?? 20_000), FROM = Number(process.env.FROM ?? 1);
/** The same numbers for the same seed. @param {number} seed */
function dice(seed) {
  let x = seed * 7919 + 13;
  return (/** @type {number} */ n) => { x = (x * 48271) % 2147483647; return x % n; };
}
const SIGNS = new Intl.Segmenter('und', { granularity: 'grapheme' });
const signsOf = (/** @type {string} */ text) => [...SIGNS.segment(text)].map(({ segment }) => segment);

/** Put together on both screens, and what must be so each time. @param {string} base @param {string} mine
 * @param {string} theirs @param {string} [at] which seed it was @returns {string | null} null: a clash */
function both(base, mine, theirs, at = '') {
  const here = threeTexts(base, mine, theirs), there = threeTexts(base, theirs, mine);
  const all = `${at} ${JSON.stringify({ base, mine, theirs, here, there })}`;
  if (here.clash || there.clash) {
    assert.deepEqual(here, { clash: true, base, mine, theirs }, `a clash gives back both versions whole: ${all}`);
    assert.deepEqual(there, { clash: true, base, mine: theirs, theirs: mine }, `on both screens: ${all}`);
    return null;
  }
  assert.equal(here.text, there.text, `the two screens differ: ${all}`);
  const known = new Set([mine, theirs].flatMap(signsOf));
  const made = signsOf(here.text).filter((sign) => !known.has(sign));
  assert.deepEqual(made, [], `a sign that nobody wrote: ${all}`);
  return here.text;
}

// ---------- changes that touch, and changes that don't ----------

test('two changes that don’t touch are both done', () => {
  const base = 'Move 1,700 units from the February batch to the United Kingdom.';
  assert.equal(both(base, base.replace('Move', 'We move'), base.replace('United Kingdom', 'UK')),
    'We move 1,700 units from the February batch to the UK.');
  assert.equal(both(base, `${base} Today.`, base.replace('February ', '')),
    'Move 1,700 units from the batch to the United Kingdom. Today.');
  assert.equal(both('one two', 'one two', 'one three two'), 'one three two', 'only one of them wrote');
  assert.equal(both('one two', 'one two', 'one two'), 'one two', 'nobody did');
  assert.equal(both('First line\nSecond line', 'First line!\nSecond line', 'First line\nA second line'),
    'First line!\nA second line');
  assert.equal(both('東京で会議があります。', '京都で会議があります。', '東京で会議がありました。'), '京都で会議がありました。',
    'words without spaces between them are words too');
});

test('changes that touch are a clash, and both versions come back whole', () => {
  assert.equal(both('the factory', 'the factories', 'the old factory hall'), null);
  assert.equal(both('one two', 'one 2', 'one two, three'), null, 'side by side');
});

test('different words at the same place are a clash', () => {
  assert.equal(both('one two', 'one two three', 'one two four'), null, 'both went on at the end');
  assert.equal(both('I like tea.', 'I like green tea.', 'I like black tea.'), null);
});

test('the same word put in by both at the same place stands once: they did the same thing, and it is done', () => {
  assert.equal(both('I like tea.', 'I like green tea.', 'I like green tea.'), 'I like green tea.');
  assert.equal(both('I like tea.', 'I like green tea.', 'I like green tea. Thanks.'), 'I like green tea. Thanks.');
  assert.equal(both('teh cat sat', 'the cat sat', 'the cat sat down'), 'the cat sat down', 'the same mistake put right');
});

test('the empty paragraph', () => {
  assert.equal(both('', '', ''), '');
  assert.equal(both('', 'mine', ''), 'mine');
  assert.equal(both('', 'mine', 'theirs'), null, 'both began it');
  assert.equal(both('', 'the same', 'the same'), 'the same');
  assert.equal(both('one two', '', 'one two'), '', 'one emptied it');
  assert.equal(both('one two', '', ''), '');
});

test('what both deleted is deleted once', () => {
  assert.equal(both('one two three four', 'one three four', 'one three four'), 'one three four');
  assert.equal(both('one two three four five', 'one three four five', 'one three four 5'), 'one three four 5');
});

test('one deletes what the other writes in: a clash, so the new words aren’t lost', () => {
  assert.equal(both('one two', '', 'one two three'), null);
  assert.equal(both('Stay. We leave at two. Bye.', 'Stay. Bye.', 'Stay. We leave at two sharp. Bye.'), null);
});

test('a word that stands twice by mistake is never taken twice', () => {
  const base = 'I saw the the cat';
  assert.notEqual(both(base, 'I saw the cat', 'I met the cat'), 'I met cat');
  assert.notEqual(both(base, 'I saw the cat', 'I saw all the cat'), 'I saw all cat');
  assert.equal(both(base, 'I saw the cat', 'Yesterday I saw the the cat'), 'Yesterday I saw the cat');
});

test('a change goes with its own sentence, also when another has the same words', () => {
  const base = 'We should wait for the plan. We should wait for the stock.', rest = 'We should wait for the new stock.';
  assert.equal(both(base, rest, 'We should wait for the plan. We should not wait for the stock.'),
    'We should not wait for the new stock.');
  assert.equal(both(base, rest, 'We should not wait for the plan. We should wait for the stock.'), null,
    'the “not” was for the sentence that is gone');
});

// ---------- signs of several parts ----------

test('a sign of several parts is never cut, and two changes never make another sign', () => {
  const [light, dark, family, flag, other] = ['👋🏻', '👋🏿', '👨‍👩‍👧', '🇳🇴', '🇸🇪'];
  assert.equal(both(`Hi ${light} to you`, `Hi ${dark} to you`, `Hi ${light} to all`), `Hi ${dark} to all`);
  assert.equal(both(`Hi ${light} you`, `Hi ${dark} you`, 'Hi 👋🏽 you'), null, 'another skin tone each');
  assert.equal(both(`Hi ${light}`, `Hi ${dark}`, 'Hi 👋'), null, 'the tone alone is no change of its own');
  assert.equal(both(`We ${family} go home`, 'We 👨‍👩‍👦 go home', `We ${family} went home`), 'We 👨‍👩‍👦 went home');
  assert.equal(both(`We ${family} go`, 'We 👨‍👩 go', 'We 👩‍👧 go'), null, 'each took one out of the family');
  assert.equal(both(`${flag}${other} go`, `${flag} go`, `${flag}${other} went`), `${flag} went`);
  assert.equal(both(`${flag}${other}`, '🇳🇪', `${flag}${other}!`), null, 'two halves of two flags');
  assert.equal(both('e x', 'e\u0301 x', 'e y'), 'e\u0301 y', 'a loose accent goes with its letter');
  assert.equal(both('cafe', 'cafe\u0301', 'cafe\u0300'), null, 'another accent each');
  assert.equal(both('👩 👧', '👩\u200d 👧', '👩👧'), null, 'a joiner from one, and the space taken out by the other');
  assert.equal(both('a b', 'a\u0301 b', 'ab'), null);
  assert.equal(both('🇸🇪🇩🇰', '🇳\u0301🇴🇸🇪🇩🇰', '🇸🇪🇫🇮'), null, 'a word that ends inside a flag');
});

test('a word weighs more than the spaces and marks beside it, so the words that stayed are found', () => {
  assert.equal(both('tea leaves, milk, bread, eggs', 'rice, salt, oil, tea leaves', 'tea green leaves, milk, bread, eggs'),
    'rice, salt, oil, tea green leaves');
});

test('much text with hardly a space in it is put in without a wait', () => {
  const much = '漢字'.repeat(600), put = `${much} ${much}。`, from = performance.now();
  assert.equal(both('One. Two.', `One. ${put} Two.`, 'One. Two. Three.'), `One. ${put} Two. Three.`);
  assert.ok(performance.now() - from < 1000, `${Math.round(performance.now() - from)} ms`);
});

// ---------- the same words in two different places (the rule is `inTwoPlaces`) ----------

const [S, T, U, V] = ['We should wait for the plan.', 'The stock is low.', 'Nora knows more.', 'Ask the factory.'];
const text = (/** @type {string[]} */ ...all) => all.join(' ');

test('two places, why both stand: one too many is seen and can be deleted, one that is missing may never be noticed', () => {
  const now = both(text(T, U), text(S, T, U), text(T, U, S));
  assert.equal(now, text(S, T, U, S));
  assert.equal(now?.split(S).length, 3, 'neither of the two is taken away without a word');
});

test('two places: one moved a sentence, the other copied it, and both get what they did', () => {
  assert.equal(both(text(S, T, U, V), text(T, S, U, V), text(S, T, U, V, S)), text(T, S, U, V, S));
});

test('two places: a refrain that each put in after another verse stands after both', () => {
  const [one, two, refrain] = ['Snow on the road.', 'Ice on the sea.', 'And we go on, and on.'];
  assert.equal(both(`${one}\n${two}`, `${one}\n${refrain}\n${two}`, `${one}\n${two}\n${refrain}`),
    `${one}\n${refrain}\n${two}\n${refrain}`);
});

test('two places: the same list line, which each put in under another heading, stands under both', () => {
  assert.equal(both('Monday\n- bread\nFriday\n- fish\n', 'Monday\n- bread\n- two litres of milk\nFriday\n- fish\n',
    'Monday\n- bread\nFriday\n- fish\n- two litres of milk\n'),
  'Monday\n- bread\n- two litres of milk\nFriday\n- fish\n- two litres of milk\n');
});

test('two places: the same words pasted by both stand twice', () => {
  assert.equal(both(text(T, U), text(T, S, U), text(T, U, S)), text(T, S, U, S));
});

test('two places: a sentence that both moved, each to another place, stands twice', () => {
  assert.equal(both(text(S, T, U, V), text(T, U, S, V), text(T, U, V, S)), text(T, U, S, V, S));
});

// ---------- by chance, many times ----------

/** Letters that only one has: each is used once in a run, so a lost one can be named. */
const WHOSE = /** @type {const} */ ({ both: 0x13000, Ann: 0x1401, Bo: 0xa000 });
const ownerOf = (/** @type {string} */ letter) => {
  const code = letter.codePointAt(0) ?? 0;
  return code >= WHOSE.both ? 'the first text' : code >= WHOSE.Bo ? 'Bo' : 'Ann';
};
const lettersOf = (/** @type {string} */ words) => words.match(/\p{L}/gu) ?? [];
const count = (/** @type {string[]} */ all) => {
  /** @type {Map<string, number>} */ const found = new Map();
  for (const each of all) found.set(each, (found.get(each) ?? 0) + 1);
  return found;
};

/** Every letter, after two texts are put together. Undo can put the same one in twice.
 * @param {string} base @param {string} mine @param {string} theirs @param {string} now @param {string} at */
function counted(base, mine, theirs, now, at) {
  const [was, a, b, all] = [base, mine, theirs, now].map((words) => count(lettersOf(words)));
  const where = `${at} ${JSON.stringify({ base, mine, theirs, now })}`;
  for (const letter of new Set([...was.keys(), ...a.keys(), ...b.keys(), ...all.keys()])) {
    const [n, x, y, z] = [was, a, b, all].map((each) => each.get(letter) ?? 0), more = [x - n, y - n];
    const sum = n + more[0] + more[1], agreed = more[0] * more[1] > 0;
    const least = agreed && more[0] > 0 ? n + Math.max(...more) : Math.max(0, sum);
    const most = agreed && more[0] < 0 ? n + Math.min(...more) : Math.max(0, sum);
    assert.ok(z >= least, `“${letter}” from ${ownerOf(letter)} is lost: ${where}`);
    assert.ok(z <= most, `“${letter}” from ${ownerOf(letter)} is made up, or came back: ${where}`);
  }
  for (const words of [mine, theirs]) {
    const [own, here] = [lettersOf(words), lettersOf(now)];
    if (new Set(own).size < own.length || new Set(here).size < here.length) continue;
    const [there, stands] = [new Set(own), new Set(here)];
    assert.equal(here.filter((each) => there.has(each)).join(''), own.filter((each) => stands.has(each)).join(''),
      `in another order: ${where}`);
  }
}

test('two people write, delete, undo and save in any order, and no letter goes without a word', (t) => {
  const tally = { joined: 0, clashes: 0, undone: 0, sameInBothOrders: 0, lastOneHasIt: 0 };
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const roll = dice(seed), at = `seed ${seed}:`;
    /** @type {Record<string, number>} */ const next = { ...WHOSE };
    const word = (/** @type {string} */ who, letters = 1 + roll(4)) =>
      Array.from({ length: letters }, () => String.fromCodePoint(next[who]++)).join('');
    const some = (/** @type {string} */ who, /** @type {number} */ words) =>
      Array.from({ length: words }, () => word(who) + ['', '', '', '.', ','][roll(5)]).join(' ');
    let page = some('both', roll(14));
    const people = ['Ann', 'Bo'].map((name) =>
      ({ name, base: page, text: page, steps: /** @type {[string, string][]} */ ([]) }));

    /** @param {string} base @param {string} mine @param {string} theirs */
    const join = (base, mine, theirs) => {
      const now = both(base, mine, theirs, at);
      if (now === null) tally.clashes++;
      else counted(base, mine, theirs, now, at);
      if (now !== null && mine !== base && theirs !== base) tally.joined++;
      return now;
    };
    /** What the page has comes in. On a clash they choose one of the two. @param {typeof people[number]} me */
    const hears = (me) => {
      me.text = join(me.base, me.text, page) ?? [me.text, page][roll(2)];
      me.base = page;
    };
    const saves = (/** @type {typeof people[number]} */ me) => { hears(me); page = me.base = me.text; };
    const undoes = (/** @type {typeof people[number]} */ me) => {
      const [before, after] = me.steps.pop() ?? [me.text, me.text];
      const now = join(after, before, me.text); // with the other's letters in it since
      if (now !== null && now !== me.text) tally.undone++;
      me.text = now ?? me.text;
    };
    const writes = (/** @type {typeof people[number]} */ me) => {
      const all = [...me.text], from = roll(all.length + 1), before = me.text, what = roll(8);
      if (what < 3) all.splice(from, 0, word(me.name));
      else if (what < 5) all.splice(from, 0, ` ${some(me.name, 1 + roll(3))} `);
      else all.splice(from, 1 + roll(what < 7 ? 3 : 12), ...(roll(4) ? [] : [word(me.name)]));
      me.text = all.join('');
      me.steps.push([before, me.text]);
    };
    for (let steps = 4 + roll(9); steps--;) {
      const me = people[roll(2)], what = roll(10);
      if (what < 6) writes(me); else if (what < 7) undoes(me); else if (what < 8) hears(me); else saves(me);
    }
    // Both have unsaved words. When both have seen the page as it is, it is the same whoever saves first. When one hasn't,
    // Undo can have put back what the other deletes once more, and then the last of them has it: that is only counted.
    const ends = [people, [...people].reverse()].map((order) => order.reduce((/** @type {string | null} */ now, me) =>
      now === null ? null : both(me.base, me.text, now, at), page));
    const seen = people.every((me) => me.base === page);
    if (seen) assert.equal(ends[0], ends[1], `${at} it matters who saves first: ${JSON.stringify({ page, people })}`);
    if (seen && ends[0] !== null) tally.sameInBothOrders++;
    if (!ends.includes(null) && ends[0] !== ends[1]) tally.lastOneHasIt++;
    saves(people[0]);
    saves(people[1]);
    hears(people[0]);
    assert.equal(people[0].text, people[1].text, `${at} the two screens end with two texts`);
    assert.equal(people[0].text, page, `${at} and the page with another`);
  }
  t.diagnostic(`seeds ${FROM} to ${FROM + SEEDS - 1}: ${JSON.stringify(tally)}`);
  if (SEEDS < 1000) return;
  const { joined, clashes, undone, sameInBothOrders } = tally;
  for (const [what, times] of Object.entries({ joined, clashes, undone, sameInBothOrders }))
    assert.ok(times > SEEDS / 50, `${what}: only ${times}, so this says little`);
});

test('signs of several parts, which two people write and delete parts of: none is cut or made by both', (t) => {
  const KNOWN = ['👋🏽', '👨‍👩‍👧', '🇳🇴', '🇸🇪', '🇳🇴🇸🇪', 'e\u0301', 'क्षि', 'one', 'the', '각', '👩', '!'];
  const PARTS = ['🏿', '\u200d', '\u0301', '🇳', '🇪', '👧', '\ufe0f', 'x', ' ', 'क', '्', '\u200d👦', 'ᆨ', '\u0600'];
  const times = Math.ceil(SEEDS / 2);
  let joined = 0;
  for (let seed = FROM; seed < FROM + times; seed++) {
    const roll = dice(seed);
    const some = () => KNOWN[roll(KNOWN.length)] + ['', ' ', ' '][roll(3)];
    const base = Array.from({ length: 1 + roll(9) }, some).join('');
    const [mine, theirs] = [0, 1].map(() => {
      const all = [...base];
      for (let n = 1 + roll(2); n--;) {
        all.splice(roll(all.length + 1), roll(3), ...(roll(3) ? [PARTS[roll(PARTS.length)]] : []));
      }
      return all.join('');
    });
    const now = both(base, mine, theirs, `seed ${seed}:`);
    if (now !== null && mine !== base && theirs !== base) joined++;
  }
  t.diagnostic(`seeds ${FROM} to ${FROM + times - 1}: ${joined} put together`);
  assert.ok(SEEDS < 1000 || joined > times / 10, `only ${joined} were put together, so this says little`);
});

test('words that stand many times: one that both let stand is never gone', (t) => {
  const FEW = ['the', 'the', 'no', 'very', 'a'], times = Math.ceil(SEEDS / 2);
  let joined = 0;
  for (let seed = FROM; seed < FROM + times; seed++) {
    const roll = dice(seed), base = Array.from({ length: 2 + roll(8) }, () => FEW[roll(FEW.length)]);
    const gone = new Set();
    const [mine, theirs] = ['Ann', 'Bo'].map((who) => {
      const all = base.map((word) => [word]);
      for (let n = 1 + roll(2); n--;) {
        const at = roll(all.length), what = roll(3);
        if (what < 2) gone.add(at);
        all[at] = what === 0 ? [] : what === 1 ? [`${who}${n}`] : [...all[at], `${who}${n}`];
      }
      return all.flat().join(' ');
    });
    const now = both(base.join(' '), mine, theirs, `seed ${seed}:`);
    if (now === null) continue;
    joined++;
    const [kept, stands] = [count(base.filter((_, at) => !gone.has(at))), count(now.split(' '))];
    for (const [word, n] of kept)
      assert.ok((stands.get(word) ?? 0) >= n, `seed ${seed}: “${word}” ${JSON.stringify({ base, mine, theirs, now })}`);
  }
  t.diagnostic(`seeds ${FROM} to ${FROM + times - 1}: ${joined} put together`);
  assert.ok(SEEDS < 1000 || joined > times / 10, `only ${joined} were put together, so this says little`);
});
