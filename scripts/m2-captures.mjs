// M2.3. Each gesture starts with a fresh standalone draft and an empty history.
// Only browser input changes the page. AGILITY_EVIDENCE_DIR keeps the PNGs for owner review.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, openEditor, SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { keyboard, MOD, PAINT } from './lib/keyboard-journey.mjs';

const PAIR = ['h1', 'p1'];
const HEADING = 'bp-agility [data-block-id=h1]';
const TEXT = 'textarea[data-slot=agility-text]', BOX = `${HEADING} ${TEXT}`;
const evidence = process.env.AGILITY_EVIDENCE_DIR;

/** @typedef {Awaited<ReturnType<typeof openEditor>>} Tab */

// Read the canvas separately from the model. Measure relative to the grid so scrolling cannot fake a move.
const READ = `(() => {
  const editor = ${EDITOR}, canvas = editor.querySelector('[data-slot=agility-canvas]');
  const blocks = [...canvas.querySelectorAll('[data-slot=agility-block]')];
  const marked = attr => blocks.filter(b => b.getAttribute(attr) === 'true').map(b => b.dataset.blockId);
  const rect = canvas.getBoundingClientRect(), css = getComputedStyle(canvas);
  const boxes = Object.fromEntries(blocks.map(b => {
    const { x, y, width, height } = b.getBoundingClientRect();
    return [b.dataset.blockId, { x: x - rect.x, y: y - rect.y, width, height }];
  }));
  const undo = document.querySelector('ui-button[aria-label=Undo] [data-slot=button]');
  // An open text has the heading's words in its box, and none in the heading itself.
  const heading = document.querySelector('${HEADING} :is(h1, h2)');
  const written = document.activeElement.matches('${TEXT}') ? document.activeElement : null;
  return { section: editor.section, rev: editor.rev, selected: editor.selected, painted: marked('aria-selected'),
    grabbed: marked('aria-grabbed'), ghosts: canvas.querySelectorAll('[data-slot=agility-ghost]').length,
    undo: !undo.hasAttribute('data-disabled'), redo: editor.canRedo(),
    title: heading.querySelector('${TEXT}')?.value ?? heading.textContent,
    open: [...canvas.querySelectorAll('${TEXT}')].map(box => box.closest('[data-block-id]').dataset.blockId),
    caret: written && [written.closest('[data-block-id]').dataset.blockId, written.value,
      written.selectionStart, written.selectionEnd], under: !!written && 'draft' in written.dataset,
    focus: document.activeElement.dataset.blockId, boxes, origin: { x: rect.x, y: rect.y },
    pitch: parseFloat(css.gridTemplateColumns) + parseFloat(css.columnGap) };
})()`;

function selection(state, ids) {
  assert.deepEqual(state.selected, ids, 'editor selection');
  assert.deepEqual(state.painted, ids, 'aria-selected on exactly the selected blocks');
}

/** Check one forward edit, one Undo, one Redo. Every transition saves exactly once. The empty side of
 * the stack rules out extra steps that would happen to yield the same section. `ends` has the selection after each,
 * and the caret in the one text that is open then: block, words, from, to. No caret, no open text.
 * @param {Tab} tab @param {Record<string, { ids: string[], caret?: [string, string, number, number] }>} ends */
async function roundTrip(tab, name, before, after, ends, verify) {
  const { press } = keyboard(tab.send);
  let rev = Number(before.rev);
  const check = async (phase, section) => {
    const undone = phase === 'undo';
    rev++;
    const step = `${name}-${phase}`;
    await until(() => tab.evaluate(`${EDITOR}.rev === '${rev}' && !${EDITOR}.readOnly
      && !${EDITOR}.hasAttribute('draft-unsaved')`), step, 15000);
    await tab.evaluate(PAINT);
    const state = await tab.evaluate(READ);
    const draft = await tab.draft();
    assert.equal(draft.rev, String(rev), step);
    assert.deepEqual(draft.section, section, `${step} saved draft`);
    assert.deepEqual(state.section, section, `${step} editor`);
    assert.deepEqual([state.undo, state.redo], [!undone, undone], `${step} history`);
    const { ids, caret = null } = ends[phase];
    assert.deepEqual([state.open, state.caret], [caret ? [caret[0]] : [], caret], `${step} open text and caret`);
    assert.equal(state.ghosts, 0);
    assert.deepEqual(state.grabbed, []);
    selection(state, ids);
    verify(state, phase);
    await tab.shot(step);
  };
  await check('commit', after);
  await press('z', MOD);
  await check('undo', before.section);
  await press('Z', MOD | SHIFT);
  await check('redo', after);
}

/** @param {Tab} tab */
async function start(tab, frame) {
  await until(() => tab.evaluate(`${EDITOR}.frame === '${frame}'`), frame);
  await tab.evaluate('document.fonts.ready.then(() => true)');
  await tab.evaluate(PAINT);
  const state = await tab.evaluate(READ);
  assert.deepEqual([state.undo, state.redo], [false, false]);
  selection(state, []);
  assert.deepEqual(state.section, (await tab.draft()).section);
  return state;
}

/** @param {Tab} tab */
async function pointer(tab, state, id, modifiers, tracks = 0) {
  const box = state.boxes[id];
  const x = state.origin.x + box.x + box.width / 2, y = state.origin.y + box.y + box.height / 2;
  const mouse = (type, at, buttons) => tab.send('Input.dispatchMouseEvent', {
    type, x: at, y, buttons, modifiers, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', clickCount: 1,
  });
  await mouse('mouseMoved', x, 0);
  await mouse('mousePressed', x, 1);
  const end = x + tracks * state.pitch;
  if (tracks) {
    await mouse('mouseMoved', end, 1);
    const preview = await tab.evaluate(READ);
    assert.equal(preview.ghosts, PAIR.length);
    assert.deepEqual(preview.section, state.section);
    await tab.shot('C02-pointer-preview');
  }
  await mouse('mouseReleased', end, 0);
}

function checkBoxes(before, state, tracks) {
  for (const [id, box] of Object.entries(before.boxes)) {
    const dx = PAIR.includes(id) ? tracks * before.pitch : 0;
    const expected = { ...box, x: box.x + dx };
    for (const [key, value] of Object.entries(expected)) {
      const actual = state.boxes[id][key];
      assert.ok(Math.abs(actual - value) < 0.5, `${id} ${key}: expected ${value}, got ${actual}`);
    }
  }
}

for (const method of ['pointer', 'keyboard']) {
  test(`M2.3 C01 Shift-click and C02 ${method} group move, UNDO-1`, { timeout: 120000 }, async (t) => {
    const tab = await openEditor(t, 1280, method === 'pointer' ? 'light' : 'dark', undefined, evidence);
    const { evaluate, shot } = tab;
    const initial = await start(tab, 'wide');
    await tab.chooseBlock(HEADING);
    await evaluate(PAINT);
    const one = await evaluate(READ);
    selection(one, ['h1']);
    await pointer(tab, one, 'p1', SHIFT);
    await evaluate(PAINT);
    const before = await evaluate(READ);
    selection(before, PAIR);
    assert.deepEqual(before.section, initial.section);
    assert.equal(before.rev, initial.rev);
    assert.equal(before.undo, false);
    assert.ok(before.pitch > 0);
    await shot('C01-selected');

    // Both input methods must reach the same places, leaving the other blocks and compact frame intact.
    const after = structuredClone(before.section);
    for (const id of PAIR) {
      const { area } = after.layout.frames.wide.places[id];
      area[1] += 2;
      area[3] += 2;
    }
    if (method === 'pointer') await pointer(tab, before, 'h1', 0, 2);
    else {
      const { press } = keyboard(tab.send);
      await press(' ');
      await press('ArrowRight');
      await press('ArrowRight');
      const preview = await evaluate(READ);
      assert.deepEqual(preview.grabbed, PAIR);
      assert.deepEqual(preview.section, after);
      assert.equal(preview.rev, before.rev);
      await shot('C02-keyboard-preview');
      await press('Enter');
    }
    const ends = { commit: { ids: PAIR }, undo: { ids: before.selected }, redo: { ids: PAIR } };
    await roundTrip(tab, `C02-${method}`, before, after, ends,
      (state, phase) => checkBoxes(before, state, phase === 'undo' ? 0 : 2));
  });
}

const heading = section => section.blocks.find(b => b.id === 'h1');
for (const scheme of /** @type {const} */ (['light', 'dark'])) {
  test(`M2.3 C03 inline typing, UNDO-1 at 390 px in ${scheme}`, { timeout: 120000 }, async (t) => {
    // A heading that isn't the page's title: the title may be left without words (below).
    const tab = await openEditor(t, 390, scheme, ({ blocks }) => { heading({ blocks }).level = 2; }, evidence);
    const { evaluate, shot } = tab;
    const { press, type } = keyboard(tab.send);
    const initial = await start(tab, 'compact');
    await tab.chooseBlock(HEADING);
    const before = await evaluate(READ);
    selection(before, ['h1']);
    assert.equal(before.focus, 'h1');
    const original = heading(initial.section).heading;
    assert.ok(original);
    assert.equal(before.title, original);
    await shot('C03-before');
    await press('Enter');
    const box = `document.querySelector('${BOX}')`;
    assert.equal(await evaluate(`document.activeElement === ${box} && ${box}.value`), original);
    await press('a', MOD);
    await press(' ');
    await press('Enter');
    assert.equal(await evaluate(`${box}.getAttribute('aria-invalid')`), 'true');
    await shot('C03-blank');
    await press('a', MOD);
    const edited = 'New home';
    assert.notEqual(edited, original);
    await type(edited);
    assert.equal(await evaluate(`document.activeElement === ${box} && ${box}.value`), edited);
    assert.equal(await evaluate(`${box}.hasAttribute('aria-invalid')`), false);
    assert.deepEqual((await tab.draft()).section, initial.section);
    assert.equal((await evaluate(READ)).rev, initial.rev);
    await shot('C03-typing');
    await press('Enter');
    const after = structuredClone(before.section);
    heading(after).heading = edited;
    // Enter goes on in a new paragraph below, which is no block before it has words. History puts the cursor back in
    // the text whose words changed, right after the change: both headings end in "ome", so the change ends before it.
    const at = (text) => text.length - 'ome'.length;
    await roundTrip(tab, 'C03', before, after, {
      commit: { ids: ['h1'], caret: ['h1', '', 0, 0] },
      undo: { ids: before.selected, caret: ['h1', original, at(original), at(original)] },
      redo: { ids: ['h1'], caret: ['h1', edited, at(edited), at(edited)] },
    }, (state, phase) => assert.equal(state.title, phase === 'undo' ? original : edited));
  });
}

test('M2.3 C03 the title left empty: stored, its word shown, and no publish before it has words', {
  timeout: 120000,
}, async (t) => {
  const tab = await openEditor(t, 390, 'light', undefined, evidence), { evaluate } = tab;
  const { press, type } = keyboard(tab.send);
  await start(tab, 'compact');
  await tab.chooseBlock(HEADING);
  const before = await evaluate(READ), original = before.title;
  await press('Enter');
  await press('a', MOD);
  await press(' ');
  await press('Enter');
  const after = structuredClone(before.section);
  heading(after).heading = '';
  // Without words the caret is at the title's end, so Enter goes on in a new empty text right under it, not in front of
  // the words below. That text isn't stored before it has words of its own.
  await roundTrip(tab, 'C03-title', before, after, {
    commit: { ids: ['h1'], caret: ['h1', '', 0, 0] },
    undo: { ids: before.selected, caret: ['h1', original, original.length, original.length] },
    redo: { ids: ['h1'], caret: ['h1', '', 0, 0] },
  }, (state, phase) => {
    assert.equal(state.title, phase === 'undo' ? original : '');
    assert.equal(state.under, phase === 'commit', 'the open text is the new one under the title, not the title itself');
  });
  const publish = () => evaluate(`(() => { const button = document.querySelector(
    '[data-slot=agility-publish] [data-slot=button]'), text = document.querySelector('${HEADING} :is(h1, textarea)');
    return [button.hasAttribute('data-disabled'), button.title, text.dataset.said]; })()`);
  await press('Escape');
  await evaluate(PAINT);
  assert.deepEqual(await publish(), [true, 'Write a title first', 'Title']);
  await press('Enter');
  await type('New home');
  await press('Enter');
  await until(() => evaluate(`${EDITOR}.section.blocks[0].heading === 'New home' && !${EDITOR}.readOnly
    && !${EDITOR}.hasAttribute('draft-unsaved')`), 'the new title');
  assert.notEqual((await publish())[1], 'Write a title first');
});
