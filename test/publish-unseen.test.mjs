// The list of changes is for the author. No name, setting or note from the stored page may stand in it: only words from
// known content fields, and plain sentences about everything else.
import assert from 'node:assert/strict';
import test from 'node:test';
import { publishChanges } from '../src/core/publish-changes.js';
import { TYPE_CONTRACTS } from '../src/model/type-contracts.js';
import { fullPage } from '../test-support/barkpark-rows.mjs';
import { stored } from '../test-support/barkpark-publish.mjs';

/** Everything the author can read of a list of changes. @param {any[]} list */
const read = (list) => list.map(({ what, from, to, note = '' }) => [what, from, to, note].join('\n')).join('\n');
const HIDDEN = /internal|SECRET/i;
const note = () => ({ internalKey: 'SECRET value', text: 'SECRET text', type: 'internal-note', title: 'SECRET title' });
const page = () => /** @type {any} */ (stored(fullPage()));
/** @param {(content: any) => void} change @param {(content: any) => void} [first] */
function changes(change, first = () => {}) {
  const before = page();
  first(before.content);
  const after = structuredClone(before);
  change(after.content);
  return publishChanges(before, after);
}
const section = () => page().content.sections[0];

test('no internal key or value shows, whatever the block and wherever it sits', () => {
  let tried = 0;
  const kinds = ['SECRET value', null, note(), [note()], { type: 'text', internalKey: 'SECRET value' }];
  for (const type of [...Object.keys(TYPE_CONTRACTS), undefined, 'acme-chart']) {
    const fields = type && TYPE_CONTRACTS[type]?.fields.map((path) => path.split('.')[0]) || [];
    /** Places in a block that hold something nobody meant to show. @type {((block: any, value: any) => void)[]} */
    const spots = [(block, value) => { block.internalKey = value; }, (block, value) => { block._internal = value; },
      (block, value) => { block.acmeNote = value; },
      ...['items', 'steps', 'tabs', 'columns', 'rows', 'questions', 'blocks', 'children', 'content'].flatMap((key) =>
        [(/** @type {any} */ block, /** @type {any} */ value) => {
          block[key] = [{ text: 'Words', internalKey: value }];
        }, (/** @type {any} */ block, /** @type {any} */ value) => {
          const marks = [{ type: 'internal', note: value }];
          block[key] = [{ type: 'text', text: 'Words', internalKey: value, marks }];
        }, (/** @type {any} */ block) => { block[key] = [{ type: 'text', text: 'Words' }, note()]; }]),
      (block, value) => { block.slots = { title: 'Words', internalKey: value }; },
      (block, value) => { block.binding = { field: 'internalField', mode: 'value', internalKey: value }; }];
    for (const spot of spots) for (const value of kinds) {
      const text = fields.includes('text') ? { text: 'Hi' } : {};
      const block = { id: 'internal-id', ...(type ? { type } : {}), ...text };
      const filled = structuredClone(block);
      spot(filled, value);
      const lists = [changes(({ sections }) => { sections[0].blocks[1] = filled; }, ({ sections }) => {
        sections[0].blocks[1] = block;
      }), changes(({ sections }) => { sections[0].blocks.push(filled); }),
      changes(({ sections }) => { sections[1].blocks.pop(); }, ({ sections }) => { sections[1].blocks.push(filled); }),
      changes(({ sections }) => { sections.push({ ...section(), id: 'internal-section', blocks: [filled] }); })];
      for (const list of lists) {
        assert.ok(list.length > 0);
        assert.doesNotMatch(read(list), HIDDEN, `${type}: ${spot} ${JSON.stringify(value)}`);
        tried += 1;
      }
    }
  }
  assert.ok(tried > 5000, `${tried}`);
});

test('nor from a section, the page, its search settings, or a field it has no definition of', () => {
  for (const value of ['SECRET value', 7, null, note(), [note()], { a: note() }]) {
    for (const change of /** @type {((content: any) => void)[]} */ ([
      content => { content.internalKey = value; }, content => { content.seo.internalKey = value; },
      content => { content.sections[0].internalKey = value; },
      content => { content.sections[0].layout.internal = value; },
      content => { content.sections[0].siteStyles = value; }, content => { content.values = { internalField: value }; },
      content => { content.fields = [{ name: 'internalField', type: 'internal', internalKey: value }]; },
      content => {
        content.fields = [{ name: 'internalField', type: 'string' }];
        content.values = { internalField: note() };
      },
      content => { content.slug = { current: 'my-page', internalKey: value }; },
      content => { content.sections = { internalKey: value }; }, content => { content.seo = value; },
    ])) {
      const list = changes(change);
      assert.ok(list.length > 0, `${change}`);
      assert.doesNotMatch(read(list), HIDDEN, `${change} ${JSON.stringify(value)}`);
    }
  }
});

const layout = (/** @type {(layout: any) => void} */ change) =>
  changes(({ sections }) => { change(sections[0].layout); });
/** Sentences only: no words before and after, and nothing from the layout. @param {any[]} list */
function plain(list) {
  for (const { from, to, note: said, what, kind } of list) {
    assert.deepEqual([from, to], ['', '']);
    assert.ok(kind === 'stored' || /^[A-Z][^{}[\]_:]*\.$/.test(said), said);
    assert.doesNotMatch(said ?? '', /\d|token|owner|frames|cols|\barea\b/);
  }
  return list.map(({ what, note: said }) => `${what} | ${said}`);
}

test('a block that is moved or resized is said to be, in words', () => {
  // The small screen follows the wide one here, so what is said holds on both.
  const follow = (/** @type {any} */ { sections }) => { sections[0].layout.frames.compact = { cols: 8 }; };
  const area = (/** @type {number[]} */ next) => changes(({ sections: [{ layout: { frames } }] }) => {
    frames.wide.places.p1.area = next.map((by, i) => frames.wide.places.p1.area[i] + by);
  }, follow);
  const name = 'Paragraph “Start with a shape. See how it fits on a wide…”: place and size';
  for (const [by, says] of /** @type {[number[], string][]} */ ([
    [[1, 0, 1, 0], 'It moves down.'], [[-1, 0, -1, 0], 'It moves up.'], [[0, 1, 0, 1], 'It moves sideways.'],
    [[2, 3, 2, 3], 'It moves sideways and down.'], [[0, 0, 0, 2], 'It gets wider.'],
    [[0, 0, 1, -1], 'It gets narrower and taller.'], [[1, 0, 1, 1], 'It moves down and gets wider.'],
  ])) assert.deepEqual(plain(area(by)), [`${name} | ${says}`]);
  const both = plain(changes(({ sections }) => { sections[0].layout.frames.wide.places.p1.area[3] += 1; }));
  assert.deepEqual(both, [`${name} | On wide screens it gets wider.`], 'the small screen has its own arrangement');
  const pin = (/** @type {any} */ content) => {
    const { frames } = content.sections[0].layout;
    frames.compact = { cols: 8, pin: { by: 'internal-owner', reason: 'SECRET reason' },
      places: { p1: { area: [1, 1, 3, 8] } } };
  };
  assert.deepEqual(plain(changes(({ sections }) => {
    sections[0].layout.frames.compact.places.p1.area = [4, 1, 6, 8];
    sections[0].layout.frames.wide.places.p1.area[3] += 1;
  }, pin)), [`${name} | On wide screens it gets wider. On small screens it moves down.`]);
  assert.match(plain(changes(pin, follow)).join(), /The small screen has its own arrangement now/);
  assert.match(plain(changes(follow, pin)).join(), /follows the arrangement of the wide one again/);
});

test('no change of a layout ever shows a number, a name or a setting', () => {
  let tried = 0;
  const places = (/** @type {any} */ value, /** @type {string[]} */ at = []) => [at, ...(value
    && typeof value === 'object' ? Object.keys(value).flatMap((key) => places(value[key], [...at, key])) : [])];
  for (const at of places(section().layout).filter((path) => path.length)) {
    for (const value of ['SECRET', 'token:gap.l', 3, null, true, [], {}, [1, 2, 3, 4], note(), undefined]) {
      const list = layout((next) => {
        const parent = at.slice(0, -1).reduce((one, key) => one[key], next), key = /** @type {string} */ (at.at(-1));
        if (value === undefined) delete parent[key]; else parent[key] = value;
      });
      assert.doesNotMatch(read(list), HIDDEN);
      plain(list);
      tried += 1;
    }
  }
  assert.ok(tried > 300, `${tried}`);
});

test('a block filled from a field says which one, by its title, and what readers get', () => {
  const fields = [{ name: 'headline', title: 'Headline', type: 'string' }, { name: 'internalField', type: 'string' }];
  const start = (/** @type {any} */ content) => { Object.assign(content, { fields, values: { headline: 'From the field',
    internalField: 'Other words' } }); };
  const bind = (/** @type {any} */ binding) => (/** @type {any} */ { sections }) => {
    sections[0].blocks[1].binding = binding;
  };
  const words = section().blocks[1].text;
  const [on, ...none] = changes(bind({ field: 'headline', mode: 'text' }), start);
  assert.deepEqual([on.what, on.from, on.to, on.note, none], ['Paragraph “From the field”: where its words come from',
    words, 'From the field', 'Its words now come from the field “Headline”.', []]);
  const bound = (/** @type {any} */ content) => { start(content); bind({ field: 'headline', mode: 'text' })(content); };
  const [off] = changes(({ sections }) => { delete sections[0].blocks[1].binding; }, bound);
  assert.deepEqual([off.from, off.to, off.note],
    ['From the field', words, 'Its words no longer come from the field “Headline”.']);
  const [other] = changes(bind({ field: 'internalField', mode: 'text' }), bound);
  assert.equal(other.note, 'Its words now come from a field without a title.');
  const [mode] = changes(bind({ field: 'headline', mode: 'rich' }), bound);
  assert.equal(mode.note, 'How the field “Headline” fills it is different.');
  // Words that the field takes the place of don't reach readers.
  const [under] = changes(({ sections }) => { sections[0].blocks[1].text = 'Not seen by readers'; }, bound);
  assert.deepEqual([under.kind, under.from, under.to], ['stored', '', '']);
});

test('a key that Agility doesn’t know is said to be something it can’t show, once for each block', () => {
  const list = changes(({ sections }) => {
    Object.assign(sections[0].blocks[1], { internalKey: 'SECRET', other: 1 });
  });
  assert.deepEqual(list.map(({ kind, from, to, note: said }) => [kind, from, to, said]),
    [['changed', '', '', 'Agility can’t show this here. Open the page in Barkpark to see it.']]);
});

test('a new block is said once, not also as a place, and columns are said without guessing where blocks went', () => {
  const added = changes(({ sections }) => {
    sections[0].blocks.push({ id: 'new', type: 'paragraph', text: 'New' });
    sections[0].layout.frames.wide.places.new = { area: [20, 1, 22, 5] };
  });
  assert.deepEqual(added.map(({ kind, to }) => [kind, to]), [['added', 'New']]);
  const columns = plain(layout(({ frames }) => {
    frames.wide.cols = 12;
    frames.wide.places.p1.area = [3, 1, 5, 6];
  }));
  assert.deepEqual(columns.map((line) => line.split(' | ')[1]).sort(),
    ['How many columns the blocks are placed in is different.', 'On wide screens it has a new place or size.']);
});

test('the name of a heading in the editor, and which fields there are, are nothing that readers see', () => {
  const name = changes(({ sections }) => { sections[0].blocks[0].label = 'Another name'; });
  const fields = changes((content) => { content.fields = [{ name: 'a', title: 'A', type: 'string' }]; });
  assert.deepEqual([name, fields].map((all) => all.map(({ kind }) => kind)), [['stored'], ['stored']]);
  const [title] = changes(({ sections }) => { sections[0].blocks[0].text = 'Hello'; });
  assert.equal(title.to, 'Hello');
});
