// Words the author has typed and not applied, when something else happens to their block (docs/TEXT-OWNER.md): a new
// field's name in Details, a number under Layout, and an address in "Edit paragraph". They stay in their field as long
// as it has a block to belong to. If not, the bar names them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { resolvePlaces } from '../src/canvas/grid.js';
import { keptFields } from '../src/chrome/binding-kept.js';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { formGone } from '../src/chrome/inspector-notice.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document;
const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector },
  { id: 'binding', mount({ editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];
const section = (/** @type {object} */ how) => {
  const blocks = [{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
    ...['One', 'Two', 'Three'].map((text, i) => ({ id: `p${i + 1}`, type: 'paragraph', text }))];
  return { type: 'section', id: 's1', blocks, layout: { mode: 'place', ...how,
    grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: { wide: { cols: 24, ref: true, places: Object.fromEntries(
      blocks.map(({ id }, i) => [id, { area: [i * 2 + 1, 5, i * 2 + 3, 21] }])) } } } };
};
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });

/** The page with its panels, an author, and an agent that the page hears of as from the server.
 * @param {import('node:test').TestContext} t @param {object} [how] what else its layout has */
async function page(t, how = {}) {
  /** @type {any} */ let live;
  Object.assign(view, { EventSource: class {
    constructor() { live = this; }
    tell(/** @type {any} */ change) { if (!this.shut) this.onmessage?.({ data: JSON.stringify(change) }); }
    close() { this.shut = true; }
  } });
  t.after(() => { Reflect.deleteProperty(view, 'EventSource'); });
  const me = await own(t, PANELS, /** @type {any} */ ({ section: section(how), watch: true })), { editor } = me;
  const input = (/** @type {string} */ label) => /** @type {HTMLInputElement} */ ([...doc.querySelectorAll(
    `input[aria-label="${label}"], textarea[aria-label="${label}"]`)].find((each) => !each.closest('[hidden]')));
  const it = { ...me, input,
    row: (/** @type {string} */ id) => editor.section.layout.frames.wide.places[id]?.area[0],
    has: (/** @type {string} */ id) => editor.section.blocks.some((/** @type {any} */ each) => each.id === id),
    async leave() { /** @type {HTMLElement | null} */ (doc.activeElement)?.blur(); await quiet(); },
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); },
    async press(/** @type {string} */ label) {
      await it.leave();
      /** @type {HTMLElement} */ ([...doc.querySelectorAll(`ui-button[aria-label="${label}"] [data-slot=button]`)]
        .find((each) => !each.closest('[hidden]'))).click();
      await quiet();
    },
    /** The author types in a field, and leaves it. */
    async write(/** @type {string} */ label, /** @type {string} */ value) {
      input(label).focus();
      input(label).value = value;
      input(label).dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
      await it.leave();
    },
    /** Somebody else's step, which the page hears of. @param {any} patch @param {(section: any) => void} store */
    async agent(patch, store) {
      await me.settle();
      const prevRev = me.version();
      me.elsewhere(({ section }) => store(section));
      live.tell({ prevRev, rev: me.version(), actor: 'agent', start: false, patch });
      await later();
    },
    removes: (/** @type {string} */ id) => it.agent({ op: 'remove-block', id }, (stored) => {
      stored.blocks = stored.blocks.filter((/** @type {any} */ each) => each.id !== id);
      delete stored.layout.frames.wide.places[id];
    }),
    moves: (/** @type {string} */ id, /** @type {number[]} */ area) => it.agent(
      { op: 'place', section: 's1', frame: 'wide', id, area },
      (stored) => { stored.layout.frames.wide.places[id].area = area; }),
    shown: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')].filter((each) => !each.hidden)
      .map((each) => each.textContent).join(' '),
  };
  return it;
}
/** @typedef {Awaited<ReturnType<typeof page>>} Me */

// Details: a new field's name (row 19).

test('a half-written Field name is there again after another block was chosen', async (t) => {
  const me = await page(t);
  await me.choose('p1');
  await me.write('Field name', 'summ');
  await me.choose('p2');
  assert.equal(me.input('Field name').value, '', 'another block has its own');
  await me.choose('p1');
  assert.equal(me.input('Field name').value, 'summ');
});

test('a half-written Field name is there again when Undo went to another block', async (t) => {
  const me = await page(t);
  me.editor.apply({ op: 'patch-block', id: 'p2', set: { text: 'Changed' } }, 'Edited');
  await quiet();
  await me.choose('p1');
  await me.write('Field name', 'summ');
  me.undo();
  await quiet();
  await me.choose('p1');
  assert.equal(me.input('Field name').value, 'summ');
  await me.settle();
});

test('a half-written Field name stays when Undo changes its own block', async (t) => {
  const me = await page(t);
  await me.choose('p1');
  me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Changed' } }, 'Edited');
  await quiet();
  await me.write('Field name', 'summ');
  me.undo();
  await quiet();
  assert.deepEqual([me.editor.selected, me.input('Field name').value], [['p1'], 'summ']);
  await me.settle();
});

test('a half-written Field title goes the same way as the name', async (t) => {
  const me = await page(t);
  await me.choose('p1');
  await me.write('Field title', 'Summ');
  await me.choose('p2');
  await me.choose('p1');
  assert.equal(me.input('Field title').value, 'Summ');
});

test('a half-written Field name is named when its block is deleted', async (t) => {
  const me = await page(t);
  await me.choose('p1');
  await me.write('Field name', 'summ');
  await me.removes('p1');
  assert.equal(me.has('p1'), false);
  assert.match(me.shown(), /“One” was deleted, so words you hadn’t applied there are gone: summ/);
});

// Layout (row 41).

/** @param {Me} me @param {string} value */
async function number(me, value) {
  await me.choose('p2');
  await me.press('Layout');
  await me.write('Row', value);
}
for (const value of ['30', '0']) {
  test(`Row ${value} stays in its field when somebody else moves the block`, async (t) => {
    const me = await page(t);
    await number(me, value);
    await me.moves('p2', [11, 5, 13, 21]);
    assert.equal(me.row('p2'), 11, 'the step is in the page');
    assert.equal(me.input('Row').value, value);
    assert.ok(me.warns(), 'leaving asks');
  });

  test(`Row ${value} is named when somebody else deletes the block`, async (t) => {
    const me = await page(t);
    await number(me, value);
    await me.removes('p2');
    assert.equal(me.has('p2'), false);
    assert.match(me.shown(), new RegExp(`“Two” was deleted, so numbers you hadn’t applied are gone: Row ${value}\\.`));
  });
}

test('Row 30 stays in its field when somebody else deletes another block, and this one moves up', async (t) => {
  const me = await page(t, { article: true, compactOrder: 'article' });
  await number(me, '30');
  const was = me.input('Row').value;
  await me.removes('p1');
  t.diagnostic(`p1 there: ${me.has('p1')}; the field: ${was} and then ${me.input('Row').value}`);
  assert.equal(me.has('p1'), false);
  assert.equal(me.input('Row').value, '30');
});

test('the number that is typed stays, and the others show the block’s new place', async (t) => {
  const me = await page(t);
  await number(me, '30');
  await me.moves('p2', [11, 5, 13, 15]);
  assert.deepEqual([me.input('Row').value, me.input('Column span').value], ['30', '10']);
});

test('an app moves the block: Row 30 stays in its field', async (t) => {
  const me = await page(t);
  await number(me, '30');
  me.editor.apply({ op: 'place', section: 's1', frame: 'wide', id: 'p2', area: [11, 5, 13, 21] }, 'Moved');
  await quiet();
  t.diagnostic(`the bar: ${me.shown()}`);
  assert.equal(me.input('Row').value, '30');
  await me.settle();
});

// "Edit paragraph" (row 42).

const LINK = 'https://example.org/story';
/** @param {Me} me */
async function address(me) {
  await me.choose('p2');
  await me.press('Edit paragraph');
  await me.write('Link URL', LINK);
}

test('an address typed alone in Edit paragraph is named when somebody else deletes the paragraph', async (t) => {
  const me = await page(t);
  await address(me);
  await me.removes('p2');
  assert.equal(me.has('p2'), false);
  assert.equal(me.shown().trim(), `The paragraph was deleted, so words you hadn’t applied there are gone: ${LINK}`);
});

test('an address that is data is never put in the bar when somebody else deletes the paragraph', async (t) => {
  const me = await page(t), DATA = 'data:image/png;base64,iVBORw0KGgo=';
  await address(me);
  await me.write('Link URL', DATA);
  await me.removes('p2');
  assert.equal(me.shown().trim(), 'The paragraph was deleted, so your edit that wasn’t applied there is gone.');
});

test('an address and new words in Edit paragraph are both named when somebody else deletes the paragraph', async (t) => {
  const me = await page(t);
  await address(me);
  await me.write('Paragraph text', 'Two and more');
  await me.removes('p2');
  assert.equal(me.shown().trim(),
    `The paragraph was deleted, so words you hadn’t applied there are gone: Two and more … ${LINK}`);
});

test('an address stands alone when the text beside it has only spaces, and the paragraph is deleted', async (t) => {
  const me = await page(t);
  await address(me);
  await me.write('Paragraph text', '  ');
  await me.removes('p2');
  assert.equal(me.shown().trim(), `The paragraph was deleted, so words you hadn’t applied there are gone: ${LINK}`);
});

test('an address typed alone in Edit paragraph is named when an app deletes the paragraph', async (t) => {
  const me = await page(t);
  await address(me);
  me.editor.apply({ op: 'remove-block', id: 'p2' }, 'Gone');
  await quiet();
  assert.ok(me.shown().includes(LINK), `the bar says: “${me.shown()}”`);
  await me.settle();
});

// Details, more: a field that isn't added has one block, and is never in a box nobody sees.

const kept = () => doc.querySelector('[data-slot=agility-field-kept]').textContent;
/** @param {Me} me @param {string} id @param {string} name */
async function named(me, id, name) {
  await me.choose(id);
  await me.write('Field name', name);
}

test('Undo of the deletion brings the Field name back, and Redo names it again', async (t) => {
  const me = await page(t);
  await named(me, 'p1', 'summ');
  await me.press('Delete block');
  assert.equal(me.has('p1'), false);
  assert.match(me.shown(), /“One” was deleted, .* gone: summ/);
  me.undo();
  await quiet();
  await me.choose('p1');
  assert.equal(me.input('Field name').value, 'summ');
  assert.doesNotMatch(me.shown(), /summ/, 'it isn’t gone any more');
  me.redo();
  await quiet();
  assert.equal(me.has('p1'), false);
  assert.match(me.shown(), /“One” was deleted, .* gone: summ/);
  await me.settle();
});

test('the panel says which blocks have a field that isn’t added, and both are named when both are deleted',
  async (t) => {
    const me = await page(t);
    await named(me, 'p1', 'summ');
    assert.equal(kept(), '', 'it stands in its box');
    await named(me, 'p2', 'lead');
    assert.equal(kept(), 'Your new field “summ” on “One” isn’t added. Select the block to return to it.');
    await me.choose('p3');
    assert.equal(kept(), 'Your new field “summ” on “One” isn’t added. Your new field “lead” on “Two” isn’t added. '
      + 'Select a block to return to its field.');
    await me.removes('p1');
    await me.removes('p2');
    assert.match(me.shown(), /“One” was deleted, .* gone: summ.*“Two” was deleted, .* gone: lead/);
    assert.equal(kept(), '');
  });

// A new block gets the id of one that was deleted (+ Block, src/core/block-template-ids.js).

/** @param {Me} me */
async function adds(me) {
  assert.ok(me.editor.apply({ op: 'insert-after', afterId: 'p3',
    block: { id: 'paragraph-block-1', type: 'paragraph', text: 'New' } }, 'Added'));
  await quiet();
}
const SUMM = /“New” was deleted, .* gone: summ/, UNDONE = /gone: summ/, NEW = 'paragraph-block-1';
/** What stands in Field name for the block that has the id now. @param {Me} me */
const nameIn = async (me) => { await me.choose(NEW); return me.input('Field name').value; };
for (const how of ['deleted', 'taken back with Undo']) {
  test(`a new block with the id of one that was ${how} gets none of its words, and they stay named`, async (t) => {
    const me = await page(t);
    await adds(me);
    await named(me, NEW, 'summ');
    if (how === 'deleted') await me.press('Delete block');
    else { me.undo(); await quiet(); }
    assert.equal(me.has(NEW), false);
    assert.match(me.shown(), how === 'deleted' ? SUMM : UNDONE);
    await adds(me);
    assert.equal(await nameIn(me), '');
    assert.equal(kept(), '');
    assert.match(me.shown(), UNDONE);
    await me.settle();
  });
}

test('only the Undo of its own deletion gives a block its Field name back, not that of another with its id',
  async (t) => {
    const me = await page(t), step = async (/** @type {'undo' | 'redo'} */ side) => { me[side](); await quiet(); };
    await adds(me);
    await named(me, NEW, 'summ');
    await me.press('Delete block');
    await adds(me);
    await me.choose(NEW);
    await me.press('Delete block');
    await step('undo');
    assert.equal(await nameIn(me), '', 'the second block');
    await step('undo');
    assert.equal(me.has(NEW), false);
    await step('undo');
    assert.equal(await nameIn(me), 'summ', 'the first one');
    assert.doesNotMatch(me.shown(), UNDONE);
    await step('redo');
    assert.match(me.shown(), SUMM);
    await step('redo');
    assert.equal(await nameIn(me), '', 'the second one again');
    await me.settle();
  });

test('Redo of the step that added the block brings its Field name back', async (t) => {
  const me = await page(t);
  await adds(me);
  await named(me, NEW, 'summ');
  me.undo();
  await quiet();
  assert.match(me.shown(), UNDONE);
  me.redo();
  await quiet();
  assert.equal(await nameIn(me), 'summ');
  assert.doesNotMatch(me.shown(), UNDONE);
  await me.settle();
});

for (const at of ['p1', 'p2']) {
  test(`a Field name is named when its block is filled, with ${at} chosen, and Undo brings it back`, async (t) => {
    const me = await page(t);
    await named(me, 'p1', 'summ');
    await me.choose(at);
    me.editor.apply({ op: 'set-block-binding', id: 'p1', field: 'intro' }, 'Filled');
    await quiet();
    assert.match(me.shown(), /“One” changed, .* gone: summ/);
    await me.choose('p1');
    assert.equal(/** @type {any} */ (doc.querySelector('input[aria-label="Field name"]')).value, '', 'not out of sight');
    me.undo();
    await quiet();
    await me.choose('p1');
    assert.equal(me.input('Field name').value, 'summ');
    await me.settle();
  });
}

test('a field that is added doesn’t come back, with Undo either', async (t) => {
  const me = await page(t);
  await named(me, 'p1', 'summ');
  await me.write('Field title', 'Summary');
  await me.press('Add field and fill this block');
  assert.equal(me.editor.section.blocks.find((/** @type {any} */ each) => each.id === 'p1').binding?.field, 'summ');
  assert.doesNotMatch(me.shown(), /gone/);
  me.undo();
  await quiet();
  await me.choose('p2');
  assert.equal(kept(), '');
  await me.choose('p1');
  assert.deepEqual([me.input('Field name').value, me.input('Field title').value], ['', '']);
  await me.settle();
});

test('a field that the editor refuses stays in its boxes', async (t) => {
  const me = await page(t);
  await named(me, 'p1', 'summ');
  await me.write('Field title', 'Summary');
  me.editor.accept = async () => ({ rev: '9' });
  await me.press('Add field and fill this block');
  assert.equal(me.editor.section.blocks.find((/** @type {any} */ each) => each.id === 'p1').binding, undefined);
  assert.deepEqual([me.input('Field name').value, me.input('Field title').value], ['summ', 'Summary']);
  me.editor.accept = null;
});

test('a page that is replaced takes the Field names with it', async (t) => {
  const me = await page(t);
  await named(me, 'p1', 'summ');
  await named(me, 'p2', 'lead');
  await me.renew();
  assert.equal(kept(), '');
  for (const id of ['p1', 'p2']) {
    await me.choose(id);
    assert.equal(me.input('Field name').value, '', id);
  }
  assert.doesNotMatch(me.shown(), /summ|lead/);
});

test('a picked type is kept, and is never called words when it stands alone', () => {
  /** @type {Record<string, any>} */ const blocks = { p1: { label: 'One', compatibleTypes: ['text', 'string'] },
    p2: { label: 'Two', compatibleTypes: ['text'] } };
  /** @type {string[]} */ const said = [];
  const told = /** @type {any} */ ({ page: () => 1, gone: (/** @type {string} */ words) => said.push(words),
    back() {} });
  const fields = keptFields(doc, told, (id) => blocks[id] ?? null);
  const mine = { id: 'p1', label: 'One', name: '', title: '', type: 'string' };
  assert.equal(fields.turn('p1', mine, 'p2'), null);
  assert.equal(fields.line.textContent,
    'The field type you picked on “One” isn’t used yet. Select the block to return to it.');
  assert.equal(fields.turn('p2', null, 'p1')?.type, 'string');
  blocks.p1.compatibleTypes = [];
  assert.equal(fields.turn('p1', mine, 'p1'), null, 'it can’t take a new field');
  assert.deepEqual(said, ['“One” changed, so your edit that wasn’t applied there is gone.']);
  blocks.p1.compatibleTypes = ['string'];
  assert.equal(fields.turn('p1', null, 'p1')?.type, 'string');
});

// Layout, more.

test('a number that takes the place of somebody else’s says so, when another block is chosen too', async (t) => {
  const me = await page(t);
  await number(me, '30');
  await me.moves('p2', [11, 5, 13, 21]);
  assert.doesNotMatch(me.shown(), /replaced/);
  await me.choose('p3');
  assert.match(me.shown(), /You replaced a change\. Undo brings it back\./);
  assert.notEqual(me.row('p2'), 11);
  me.undo();
  await quiet();
  assert.equal(me.row('p2'), 11);
  assert.doesNotMatch(me.shown(), /replaced/);
  await me.settle();
});

test('a number that closes up to where somebody else’s change put the block replaced nothing', async (t) => {
  const me = await page(t, { article: true, compactOrder: 'article' });
  await me.choose('p3');
  await me.press('Layout');
  await me.write('Row', '30');
  await me.removes('p1');
  assert.deepEqual([me.row('p3'), me.input('Row').value], [5, '30']);
  await me.choose('h1');
  assert.equal(me.row('p3'), 5, 'the empty rows closed');
  assert.doesNotMatch(me.shown(), /replaced/);
  await me.settle();
});

/** Field name “summ” goes with its block, and a number takes the place of somebody else's change. */
const GONE = /“Three” was deleted, so words you hadn’t applied there are gone: summ/, TOOK = /You replaced a change\./;
for (const first of ['gone', 'replaced']) {
  test(`words that are gone and a number that replaced a change are told together, ${first} first`, async (t) => {
    const me = await page(t);
    await named(me, 'p3', 'summ');
    await me.choose('p2');
    await me.press('Layout');
    await me.write('Column span', '4');
    await me.moves('p2', [5, 5, 7, 15]);
    if (first === 'gone') await me.removes('p3');
    else await me.choose('h1');
    assert.match(me.shown(), first === 'gone' ? GONE : TOOK);
    if (first === 'gone') await me.choose('h1');
    else await me.removes('p3');
    assert.match(me.shown(), GONE);
    assert.match(me.shown(), TOOK);
    await me.settle();
  });
}

test('words and then a number replace a change: once Undo has taken the number, the words are still told of',
  async (t) => {
    const me = await page(t), heading = () => me.editor.section.blocks[0].heading;
    await me.choose('h1');
    await me.write('Link target', 'opening hours');
    await me.write('Heading', 'Mine');
    await me.agent({ op: 'patch-block', id: 'h1', set: { heading: 'Theirs' } },
      (stored) => { stored.blocks[0].heading = 'Theirs'; });
    assert.equal(heading(), 'Theirs');
    await me.write('Link target', 'opening-hours');
    await later();
    assert.equal(heading(), 'Mine');
    assert.match(me.shown(), TOOK);
    await number(me, '30');
    await me.moves('p2', [11, 5, 13, 21]);
    await me.choose('p3');
    assert.notEqual(me.row('p2'), 11);
    me.undo();
    await quiet();
    assert.deepEqual([me.row('p2'), heading()], [11, 'Mine']);
    assert.match(me.shown(), TOOK);
    for (let i = 0; i < 3 && heading() === 'Mine'; i++) { me.undo(); await quiet(); }
    assert.equal(heading(), 'Theirs');
    assert.doesNotMatch(me.shown(), /replaced/);
    await me.settle();
  });

test('a number says nothing of a change to another number', async (t) => {
  const me = await page(t);
  await number(me, '30');
  await me.moves('p2', [5, 5, 7, 15]);
  await me.press('Apply layout');
  const [, left, , right] = me.editor.section.layout.frames.wide.places.p2.area;
  assert.deepEqual([left, right], [5, 15], 'their width stays');
  assert.doesNotMatch(me.shown(), /replaced/);
  await me.settle();
});

test('a number under Layout goes with the page that is replaced, and none goes in', async (t) => {
  const me = await page(t);
  await number(me, '30');
  await me.renew();
  await me.choose('p2');
  assert.deepEqual([me.input('Row').value, me.row('p2')], ['5', 5]);
  assert.doesNotMatch(me.shown(), /numbers/);
});

test('Pin frame keeps a number that is typed, and Reset to derived layout takes it and names it', async (t) => {
  const me = await page(t);
  me.editor.frame = 'compact';
  await quiet();
  await number(me, '30');
  await me.press('Pin frame');
  assert.ok(me.editor.section.layout.frames.compact.pin);
  assert.equal(me.input('Row').value, '30');
  await me.press('Reset to derived layout');
  assert.equal(me.editor.section.layout.frames.compact.pin, undefined);
  assert.notEqual(me.input('Row').value, '30');
  assert.match(me.shown(), /The layout of “Two” changed, so numbers you hadn’t applied are gone: Row 30\./);
  await me.settle();
  assert.equal(me.warns(), false, 'nothing is left to ask about');
});

// An app that changes the view itself (row 73).

for (const value of ['9', '0']) {
  test(`app.setViewport: Column span ${value} ${value === '9' ? 'goes into Wide only' : 'is named'}`, async (t) => {
    const main = doc.createElement('main');
    doc.body.replaceChildren(main);
    const app = await mountAgilityEditor(main, { section: /** @type {any} */ (section({})) }), { editor } = app;
    t.after(app.destroy);
    const span = () => /** @type {any} */ (doc.querySelector('[data-slot=agility-place-inspector] [name=colSpan]'));
    const places = (/** @type {'wide' | 'compact'} */ frame) => resolvePlaces(editor.section, frame);
    app.setViewport('wide');
    editor.focusBlock('p2');
    await quiet();
    const compact = structuredClone(places('compact'));
    span().value = value;
    span().dispatchEvent(new view.Event('input', { bubbles: true }));
    app.setViewport('compact');
    await quiet();
    assert.equal(editor.frame, 'compact');
    assert.equal(span().value, String(compact.p2.area[3] - compact.p2.area[1]));
    assert.deepEqual(places('compact'), compact);
    assert.equal(editor.section.layout.frames.compact, undefined, 'nothing is stored for Compact');
    const [, left, , right] = places('wide').p2.area;
    assert.equal(right - left, value === '9' ? 9 : 16);
    if (value === '0') assert.match(editor.textContent, /Not applied on “Two”: Column span 0\. Enter a whole column span/);
    else assert.doesNotMatch(editor.textContent, /Not applied/);
    app.setViewport('wide');
    await quiet();
    assert.equal(span().value, String(right - left), 'not in the field after switching back');
    assert.equal(app.unsaved, value === '9');
  });
}

// "Edit paragraph", more.

test('an address that Apply link has used isn’t named', async (t) => {
  const me = await page(t);
  await address(me);
  const box = /** @type {any} */ (me.input('Paragraph text'));
  box.setSelectionRange(0, 3);
  await me.press('Apply link');
  await me.leave();
  await me.removes('p2');
  assert.match(me.shown(), /words you hadn’t applied there are gone: Two\./);
  assert.ok(!me.shown().includes(LINK));
});

test('an address stands last, without a full stop, for a paragraph that is changed and in few words too', () => {
  const said = formGone(`Two and more … ${LINK}`, false, LINK);
  assert.equal(said, `The paragraph was changed, so words you hadn’t applied there are gone: Two and more … ${LINK}`);
  assert.equal(shortOf(said), `The paragraph was changed. Gone: Two and more … ${LINK}`);
});
