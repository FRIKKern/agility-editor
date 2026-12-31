// A move waits for the app's answer (`accept`, contract 0.2), somebody else saves, and no answer comes in 10 seconds.
// The author is told just that, and the block is shown where it was. If the yes comes after all, the move is stored: the
// page ends with it, or the author is told why not. A no that late is told, and changes nothing more.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answeredSaid, unansweredSaid } from '../src/element/move-said.js';
import { view } from '../test-support/held-saves.mjs';
import { moved, old, otherPage, saving, WAYS, yes } from '../test-support/move-in-save.mjs';

const GIVES = /** @type {const} */ ({ rev: ['rev'], fieldRevs: ['fieldRevs'], 'rev and fieldRevs': ['rev', 'fieldRevs'] });
const SILENT = 'No answer came. Paragraph “Draft” is shown where it was.';
const NOT = 'Could not move Paragraph “Draft”.';
const LATE = 'Paragraph “Draft” was moved, and this page shows it now.';
const UNSURE = 'Paragraph “Draft” is shown where it was, and the move may not be stored. '
  + 'When your work is saved, open the page again to see where it is.';
const further = [1, 4, 4, 15];

/** The move is given up. @param {import('node:test').TestContext} t @param {string} [way]
 * @param {readonly string[]} [what] what the app gave */
async function silent(t, way = 'Space', what = GIVES['rev and fieldRevs']) {
  const page = await saving(t), { editor, saved, move, flush, heard, bar, places } = page;
  await saved();
  const { rev } = editor;
  await move(way);
  if (what.includes('rev')) editor.rev = 'other';
  if (what.includes('fieldRevs')) editor.fieldRevs = { title: 'other' };
  await flush();
  heard.length = 0;
  t.mock.timers.tick(10_000);
  await flush();
  assert.deepEqual([bar(), heard], [SILENT, [SILENT]]);
  assert.deepEqual([places().page, places().seen], [old, old]);
  heard.length = 0;
  page.events.length = 0;
  return { ...page, given: what.includes('rev') ? 'other' : rev,
    /** The page, and what is seen. */ both: () => [places().page, places().seen],
    /** The app answers the next steps at once. @param {string} [as] */
    next(as = 'words') {
      editor.accept = async (/** @type {any[]} */ ops, /** @type {any} */ fence) => {
        page.asked.push({ ops, fence });
        return yes(as);
      };
    } };
}
const IN = [moved, moved], OUT = [old, old];

for (const way of WAYS) for (const [name, what] of Object.entries(GIVES)) {
  test(`${way}: the app gave ${name}. A late yes puts the move in`, async (t) => {
    const { editor, answers, both, bar, heard, events, next } = await silent(t, way, what);
    await answers('yes');
    assert.deepEqual([both(), bar(), heard], [IN, LATE, [LATE]]);
    assert.deepEqual([editor.rev, editor.fieldRevs], ['move', { title: 'move' }]);
    assert.deepEqual(events.map(({ ops, rev }) => [ops?.[0].op, rev]), [['place', 'move']]);
    next();
    assert.ok(editor.undo());
    await answers('yes');
    assert.deepEqual(both(), OUT, 'Undo takes it back');
  });

  test(`${way}: the app gave ${name}. A late no is told, and changes nothing more`, async (t) => {
    const { editor, answers, both, bar, heard, events, given } = await silent(t, way, what);
    const was = JSON.stringify([editor.section, editor.fieldRevs]);
    await answers('no');
    assert.deepEqual([both(), bar(), heard, events], [OUT, NOT, [NOT], []]);
    assert.deepEqual([JSON.stringify([editor.section, editor.fieldRevs]), editor.rev], [was, given]);
  });
}

test('words that went in meanwhile stay as the late yes puts the move in, and so does their revision', async (t) => {
  const { editor, answers, both, write, key, flush, text, next } = await silent(t);
  next();
  await write('p1', '!');
  key('Escape');
  await flush();
  assert.equal(text('p1'), 'Edited!');
  await answers('yes');
  assert.deepEqual([both(), text('p1'), editor.rev], [IN, 'Edited!', 'words']);
});

for (const id of ['p1', 'h1']) for (const how of ['yes', 'no']) {
  test(`a text that is open in ${id} keeps its words and its caret on a late ${how}`, async (t) => {
    const { answers, both, write, key, focused, flush, text, next } = await silent(t);
    await write(id, '!');
    const words = `${id === 'p1' ? 'Edited' : 'Draft'}!`;
    await answers(how);
    assert.deepEqual([focused().localName, focused().value], ['textarea', words]);
    assert.equal(both()[0][1], how === 'yes' ? moved[1] : old[1]);
    next();
    key('Escape');
    await flush();
    assert.equal(text(id), words);
    assert.deepEqual(both(), how === 'yes' ? IN : OUT);
  });
}

test('words the author took back can still be had again with Redo', async (t) => {
  const { editor, answers, both, flush, text, next } = await silent(t);
  next();
  assert.ok(editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'Mine' } }));
  await flush();
  assert.ok(editor.undo());
  await flush();
  assert.equal(text('p1'), 'Edited');
  await answers('yes');
  assert.deepEqual(both(), IN);
  assert.ok(editor.redo());
  await flush();
  assert.deepEqual([both(), text('p1')], [IN, 'Mine']);
});

test('the author has moved the block again: the late yes doesn’t take that away', async (t) => {
  const { editor, asked, answers, both, bar, heard, flush, next } = await silent(t);
  next();
  assert.ok(editor.apply({ op: 'place', id: 'h1', frame: 'wide', area: further }));
  await flush();
  assert.deepEqual(both(), [further, further]);
  heard.length = 0;
  await answers('yes');
  assert.deepEqual([both(), bar(), heard], [[further, further], '', []]);
  assert.deepEqual([editor.rev, asked.length], ['words', 2], 'nothing is sent');
});

for (const how of ['yes', 'no']) {
  test(`a step on its way as the late yes comes ends first, with a ${how}`, async (t) => {
    const { editor, asked, answers, both, bar, flush, text } = await silent(t);
    const step = Promise.withResolvers();
    editor.accept = (/** @type {any[]} */ ops, /** @type {any} */ fence) => {
      asked.push({ ops, fence });
      return step.promise;
    };
    assert.ok(editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'Mine' } }));
    await answers('yes');
    assert.deepEqual(both(), OUT, 'not yet');
    if (how === 'yes') step.resolve(yes('words')); else step.reject(new Error('Too old'));
    await flush();
    assert.deepEqual([both(), text('p1')], [IN, how === 'yes' ? 'Mine' : 'Edited']);
    assert.equal(editor.rev, how === 'yes' ? 'words' : 'move');
    if (how === 'no') assert.match(bar(), /was moved, and this page shows it now\./);
  });
}

test('an app’s own box with unsaved words stays on a late yes, and nobody can know if the move is stored', async (t) => {
  const { editor, block, answers, both, bar, given } = await silent(t);
  const box = block('p1').ownerDocument.createElement('textarea');
  box.setAttribute('data-agility-unsaved', 'true');
  box.value = 'My own words';
  block('p1').append(box);
  await answers('yes');
  assert.ok(box.isConnected);
  assert.deepEqual([box.value, both(), bar(), editor.rev], ['My own words', OUT, UNSURE, given]);
});

for (const [name, keys] of Object.entries({ 'lifted with Space': [[' '], ['ArrowRight'], ['ArrowRight']],
  'moved with Alt held': [['ArrowRight', { altKey: true }], ['ArrowRight', { altKey: true }]] })) {
  test(`the block is ${name} as the late yes comes: that is ended, and told of`, async (t) => {
    const { editor, asked, block, key, answers, both, bar, flush } = await silent(t);
    editor.focusBlock('h1');
    block().focus();
    for (const [press, how] of /** @type {[string, any][]} */ (keys)) key(press, how);
    await answers('yes');
    assert.deepEqual([both(), bar()], [IN, `${LATE} The change you were making was cancelled. You can make it again.`]);
    key('Alt', {}, 'keyup');
    await flush();
    assert.equal(asked.length, 1, 'nothing more is sent');
  });
}

test('a press on the page ends before the late yes draws it', async (t) => {
  const { block, answers, both, flush } = await silent(t);
  const send = (/** @type {string} */ type) => block('p1').dispatchEvent(Object.assign(
    new view.Event(type, { bubbles: true, cancelable: true }),
    { isPrimary: true, button: 0, pointerId: 7, clientX: 60, clientY: 55 }));
  send('pointerdown');
  await answers('yes');
  assert.deepEqual(both(), OUT);
  send('pointerup');
  // The mocked clock runs a timer without a delay only once those before it are done.
  t.mock.timers.tick(10_000);
  await flush();
  assert.deepEqual(both(), IN);
});

for (const how of ['yes', 'no']) test(`another page never gets a late ${how} meant for the one before`, async (t) => {
  const { editor, answers, heard, events, bar } = await silent(t);
  editor.section = otherPage();
  const was = JSON.stringify(editor.section), { rev } = editor;
  heard.length = 0;
  await answers(how);
  assert.deepEqual([JSON.stringify(editor.section), editor.rev, bar(), heard, events], [was, rev, '', [], []]);
});

test('what waited for the move goes with it, and is told of', async (t) => {
  const { editor, asked, move, saved, bar, flush } = await saving(t);
  await saved();
  await move('Space');
  editor.undo();
  editor.rev = 'other';
  await flush();
  t.mock.timers.tick(10_000);
  await flush();
  assert.equal(bar(), `${SILENT} Cancelled 1 queued Undo request.`);
  assert.equal(asked.length, 1);
});

// The other person saved after the move, so the yes brings the older revision. Like Barkpark, the app takes no step on
// that. The author is stopped once, hears why, and keeps the words.
for (const when of ['in time', 'late']) {
  test(`the author’s next words are refused as too old after a yes ${when}: that is said, and the words stay`,
    async (t) => {
      const page = when === 'late' ? await silent(t) : await saving(t);
      const { editor, asked, move, saved, answers, places, write, key, focused, flush, text, bar, heard } = page;
      if (when === 'in time') {
        await saved();
        await move('Space');
        editor.rev = 'other';
        await flush();
      }
      await answers('yes');
      assert.deepEqual([places().page, editor.rev], [moved, 'move']);
      editor.accept = async (/** @type {any[]} */ ops, /** @type {any} */ fence) => {
        asked.push({ ops, fence });
        if (fence.ifRev !== 'other') throw Object.assign(new Error('Too old'), { status: 412 });
        return yes('words');
      };
      heard.length = 0;
      await write('p1', '!');
      key('Escape');
      await flush();
      assert.deepEqual([asked.length, asked[1].fence.ifRev], [2, 'move']);
      assert.equal(text('p1'), 'Edited', 'nothing went in');
      assert.match(bar(), /“Edited” not saved\. The words stay in the box\./);
      assert.ok(heard.length || page.alert(), 'and it is read out');
      const box = editor.querySelector('[data-slot=agility-text]');
      assert.equal(box?.value, 'Edited!', 'the words stay in their text');
      editor.rev = 'other';
      box.focus();
      focused().dispatchEvent(new view.Event('input', { bubbles: true }));
      key('Escape');
      await flush();
      assert.equal(text('p1'), 'Edited!', 'and go in once the app has given its revision');
    });
}

test('the words for each step, all and few', () => {
  const names = ['Moved Heading “Hero” by keyboard', 'Moved Heading “Hero” and 1 more block', 'Moved selected blocks',
    'Resized Heading “Hero”', 'Duplicated Heading “Hero”'];
  assert.deepEqual(names.map(unansweredSaid), [
    ['No answer came. Heading “Hero” is shown where it was.', 'No answer came. The block is back.'],
    ['No answer came. Heading “Hero” and 1 more block are shown where they were.', 'No answer came. The blocks are back.'],
    ['No answer came. The blocks are shown where they were.', 'No answer came. The blocks are back.'],
    ['No answer came. Heading “Hero” is shown in its old size.', 'No answer came. The old size is back.'],
    ['No answer came. The copy of Heading “Hero” isn’t shown.', 'No answer came. The copy isn’t shown.'],
  ]);
  assert.deepEqual(names.slice(2, 4).map((name) => answeredSaid(name, true, false)), [
    ['The blocks were moved, and this page shows them now.', 'Moved, and shown now.'],
    ['Heading “Hero” was resized, and this page shows it now.', 'Resized, and shown now.'],
  ]);
  assert.deepEqual(answeredSaid(names[1], false, false, { at: ' below Divider', page: ' on the phone page' }), [
    'Heading “Hero” and 1 more block were moved below Divider on the phone page, but this page can’t show them yet. '
      + 'When your work is saved, open the page again.',
    'Moved below Divider on the phone page, not shown yet. Save, then open the page again.']);
});
