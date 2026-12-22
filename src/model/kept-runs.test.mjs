// What the author didn't change is stored exactly as it was. The unknown keys are made here, at every level, with
// names and values nobody listed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanRuns } from './editor-runs.js';
import { keptBodies, keptParagraph } from './kept-runs.js';
import { paragraphRuns, portableParagraph } from './paragraph-runs.js';

const HREF = 'https://example.org/a', OTHER = 'https://example.org/b';

/** The same numbers in every run. @param {number} seed */
function random(seed) {
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 3; i++) next(); // The first ones of a small seed are all near 0.
  const upTo = (/** @type {number} */ n) => Math.floor(next() * n);
  const name = () => Array.from({ length: 6 }, () => 'abcdefghijklmnopqrstuvwxyz'[upTo(26)]).join('');
  const VALUES = [() => null, () => upTo(99), () => name(), () => false, () => ({ [name()]: [name(), null] }),
    () => []];
  const extras = () => ({ ...(upTo(2) && { id: name() }), ...(upTo(3) === 0 && { _key: name() }),
    ...Object.fromEntries(Array.from({ length: upTo(3) }, () => [`x${name()}`, VALUES[upTo(VALUES.length)]()])) });
  return { upTo, name, extras };
}

/** A stored paragraph where every piece has words of its own. @param {ReturnType<typeof random>} made */
function document({ upTo, name, extras }) {
  const content = Array.from({ length: 1 + upTo(6) }, (_, i) => {
    const marks = [...(upTo(3) === 0 ? [{ type: 'italic', ...extras() }] : []),
      ...(upTo(3) === 0 ? [{ ...extras(), type: 'link', href: `https://example.org/${name()}` }] : [])];
    if (upTo(9) === 0) marks.push({ type: 'link', href: `https://example.org/${name()}`, ...extras() });
    return { type: 'text', ...extras(), text: upTo(8) ? `${'αβγδεζ'[i]}${name()} ${name()}` : '',
      ...((marks.length || upTo(2)) && { marks }) };
  });
  return { ...extras(), blocks: [{ type: 'paragraph', ...extras(), content }] };
}
/** A piece that holds nothing but what Agility writes: it may be joined with one like it. */
const own = (piece) => JSON.stringify(strip(piece, 'type', 'text')) === JSON.stringify(piece.marks
  ? { marks: piece.marks.map(({ type, href }) => ({ type, ...(href && { href }) })) } : {});
const list = (body) => (body.text?.blocks ?? body.content.blocks)[0].content;
const words = (runs) => runs.map((run) => run.text).join('');
const strip = (value, ...keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

/** Runs with `fresh` in place of the characters from `from` to `to`; `look` formats what was there instead. */
function edit(runs, from, to, fresh, look) {
  let at = 0;
  const out = [];
  for (const run of runs) {
    const cut = (a, b) => run.text.slice(Math.max(0, a - at), Math.max(0, b - at));
    if (cut(0, from)) out.push({ ...run, text: cut(0, from) });
    if (look && cut(from, to)) out.push({ ...run, ...look, text: cut(from, to) });
    if (fresh && from >= at && from < at + run.text.length) out.push({ ...run, text: fresh });
    if (cut(to, Infinity)) out.push({ ...run, text: cut(to, Infinity) });
    at += run.text.length;
  }
  return out;
}

test('an edit anywhere leaves every other piece, and every unknown key, exactly as stored', () => {
  let whole = 0, keys = 0;
  for (let seed = 1; seed <= 600; seed++) {
    const made = random(seed), doc = document(made), was = structuredClone(doc), runs = paragraphRuns(doc);
    const text = words(runs), from = made.upTo(text.length + 1), to = from + made.upTo(text.length - from + 1);
    if (!text.trim()) continue;
    const kind = made.upTo(4), look = kind === 1 ? { italic: true } : kind === 2 ? { href: OTHER } : undefined;
    const next = cleanRuns(edit(runs, from, to, look ? '' : 'ÆØÅ'.slice(made.upTo(4)), look));
    if (!next.length) continue;
    const field = made.upTo(2) ? 'text' : 'content', block = { id: 'p', type: 'paragraph', [field]: doc };
    const [body] = keptBodies(block, [next]), say = `seed ${seed}`;
    if (typeof body.text === 'string') {
      const { blocks: [inner], ...rest } = doc;
      assert.deepEqual([body, rest, strip(inner, 'type', 'content')], [{ text: words(next) }, {}, {}], say);
      continue;
    }
    const now = body[field].blocks[0];
    assert.deepEqual(doc, was, `${say}: the stored one is not touched`);
    assert.deepEqual(strip(body[field], 'blocks'), strip(doc, 'blocks'), `${say}: the document's keys`);
    assert.deepEqual(strip(now, 'content'), strip(doc.blocks[0], 'content'), `${say}: the paragraph's keys`);
    assert.deepEqual(cleanRuns(paragraphRuns(body[field])), next, `${say}: the words are the author's`);
    let at = 0;
    for (const piece of doc.blocks[0].content) {
      const end = at + piece.text.length, found = now.content.filter((p) => 'id' in piece ? p.id === piece.id
        : JSON.stringify(p) === JSON.stringify(piece));
      const alone = end <= from || at >= to;
      if (alone && !own(piece)) {
        assert.ok(now.content.some((p) => JSON.stringify(p) === JSON.stringify(piece)),
          `${say}: ${JSON.stringify(piece)} in ${JSON.stringify(now.content)}`);
        whole++;
      } else if (!alone && 'id' in piece && found.length) {
        assert.equal(found.length, 1, `${say}: one name, one piece`);
        assert.deepEqual(strip(found[0], 'text', 'marks'), strip(piece, 'text', 'marks'), `${say}: a changed piece`);
        for (const mark of piece.marks ?? []) if (!look?.href || mark.type !== 'link') {
          assert.ok(found[0].marks.some((m) => JSON.stringify(m) === JSON.stringify(mark)), `${say}: its marks`);
        }
        keys++;
      }
      at = end;
    }
  }
  assert.ok(whole > 500 && keys > 100, `${whole} left alone, ${keys} changed`);
});

const TITLED = { type: 'link', href: HREF, title: 'T', rel: 'x', target: '_blank' };
const DOC = { meta: { a: 1 }, blocks: [{ type: 'paragraph', align: 'center', attrs: { b: [2] }, content: [
  { type: 'text', text: 'Read ', id: 'r1' }, { type: 'text', text: 'the guide', marks: [TITLED], attrs: { c: 3 } },
  { type: 'text', text: ' first.', marks: [] }] }] };
const RUNS = paragraphRuns(DOC), block = { id: 'p', type: 'paragraph', content: DOC };

test('a split keeps the document on the first half, and each piece where its words went', () => {
  const [head, tail] = keptBodies(block, [[RUNS[0], { text: 'the', href: HREF }], [{ text: 'guide', href: HREF },
    { text: ' first.' }]]);
  assert.deepEqual(strip(head.content, 'blocks'), { meta: { a: 1 } });
  assert.deepEqual(head.content.blocks[0], { type: 'paragraph', align: 'center', attrs: { b: [2] }, content: [
    DOC.blocks[0].content[0], { type: 'text', text: 'the', marks: [TITLED], attrs: { c: 3 } }] });
  assert.deepEqual(tail, { content: { blocks: [{ type: 'paragraph', content: [
    { type: 'text', text: 'guide', marks: [TITLED], attrs: { c: 3 } }, DOC.blocks[0].content[2]] }] } });
});

test('a new address keeps the link\'s other keys, and words over a link keep the link', () => {
  const at = (runs) => list(keptBodies(block, [runs])[0]);
  assert.deepEqual(at([RUNS[0], { text: 'the guide', href: OTHER }, RUNS[2]])[1].marks, [{ ...TITLED, href: OTHER }]);
  assert.deepEqual(at([RUNS[0], { text: 'QQ', href: HREF }, RUNS[2]])[1], { type: 'text', text: 'QQ', marks: [TITLED],
    attrs: { c: 3 } });
  assert.deepEqual(at([{ text: 'Read the guide first.' }]).map((p) => [p.text, p.id, p.attrs?.c, p.marks]),
    [['Read ', 'r1', undefined, undefined], ['the guide', undefined, 3, []], [' first.', undefined, undefined, []]]);
});

test('words typed beside a piece with a name are a piece of their own, and inside it part of it', () => {
  const at = (runs) => list(keptBodies(block, [runs])[0]).map((p) => [p.text, p.id]);
  assert.deepEqual(at([{ text: 'Now ' }, ...RUNS]).slice(0, 2), [['Now ', undefined], ['Read ', 'r1']]);
  assert.deepEqual(at([{ text: 'Reread ' }, ...RUNS.slice(1)])[0], ['Reread ', 'r1']);
});

test('the same words twice: the one that is left keeps its own keys', () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'no ' },
    { type: 'text', text: 'no', marks: [TITLED] }] }] };
  assert.deepEqual(list(keptBodies({ type: 'paragraph', content: doc }, [[{ text: 'no', href: HREF }]])[0]),
    [{ type: 'text', text: 'no', marks: [TITLED] }]);
});

test('what only Agility wrote is stored as before: joined, and a plain string when nothing is formatted', () => {
  const content = portableParagraph([{ text: 'A ' }, { text: 'lamp', italic: true }, { text: ' here' }]);
  const at = (runs) => keptBodies({ type: 'paragraph', content }, [runs])[0];
  assert.deepEqual(at([{ text: 'A lamp here' }]), { text: 'A lamp here' });
  assert.deepEqual(at([{ text: 'A big ' }, { text: 'lamp', italic: true }, { text: ' here' }]),
    { content: portableParagraph([{ text: 'A big ' }, { text: 'lamp', italic: true }, { text: ' here' }]) });
  assert.deepEqual(at([{ text: 'A lamp ' }, { text: 'here', italic: true }]),
    { content: portableParagraph([{ text: 'A lamp ' }, { text: 'here', italic: true }]) });
  assert.deepEqual(keptBodies(null, [[{ text: 'a', italic: true }], [{ text: 'b' }]]),
    [{ content: portableParagraph([{ text: 'a', italic: true }]) }, { text: 'b' }]);
  assert.deepEqual(keptBodies({ type: 'paragraph', text: null, content }, [[{ text: 'x', italic: true }]])[0],
    { text: null, content: portableParagraph([{ text: 'x', italic: true }]) });
});

test('an old single text, the space around a paragraph, and a very long one', () => {
  const old = { type: 'paragraph', content: { v: 1, blocks: [{ type: 'text', text: ' Old', id: 'i' }] } };
  assert.deepEqual(keptBodies(old, [[{ text: 'Older' }]])[0],
    { content: { v: 1, blocks: [{ type: 'text', text: ' Older', id: 'i' }] } });
  assert.deepEqual(keptBodies(old, [[{ text: 'Old', italic: true }]])[0].content.blocks[0],
    { type: 'paragraph', id: 'i', content: [{ type: 'text', text: ' ' },
      { type: 'text', text: 'Old', marks: [{ type: 'italic' }] }] });
  const spaced = portableParagraph([{ text: ' Old ' }, { text: 'one ', italic: true }]);
  assert.deepEqual(keptParagraph(spaced, [{ text: ' Older ' }, { text: 'one ', italic: true }]),
    portableParagraph([{ text: ' Older ' }, { text: 'one ', italic: true }]), 'the form shows that space itself');
  const long = Array.from({ length: 300 }, (_, i) => ({ type: 'text', text: `${i} word `.repeat(9), id: `r${i}` }));
  const doc = { blocks: [{ type: 'paragraph', content: long }] }, runs = paragraphRuns(doc);
  const next = keptParagraph(doc, [{ text: 'New ' }, ...runs.slice(0, 200), { text: 'New ' }, ...runs.slice(202),
    { text: 'end' }]).blocks[0].content;
  assert.equal(words(next), `New ${words(runs.slice(0, 200))}New ${words(runs.slice(202))}end`);
  assert.ok(next.filter((p) => p.id).length >= 298, 'every piece still there has its name');
});
