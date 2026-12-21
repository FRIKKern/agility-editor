// M2.3. Each gesture starts with a fresh standalone draft and an empty history.
// Only browser input changes the page. AGILITY_EVIDENCE_DIR keeps the PNGs for owner review.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, openEditor, SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { keyboard, MOD, PAINT } from './lib/keyboard-journey.mjs';

const PAIR = ['h1', 'p1'];
const HEADING = 'bp-agility [data-block-id=h1]';
const BOX = `${HEADING} textarea[data-slot=agility-text]`;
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
  const undo = editor.querySelector('ui-button[aria-label=Undo] [data-slot=button]');
  const paragraph = canvas.querySelector('[data-block-id=p1] textarea[data-slot=agility-text]');
  return { section: editor.section, rev: editor.rev, selected: editor.selected, painted: marked('aria-selected'),
    grabbed: marked('aria-grabbed'), ghosts: canvas.querySelectorAll('[data-slot=agility-ghost]').length,
    undo: !undo.hasAttribute('data-disabled'), redo: editor.canRedo(),
    title: document.querySelector('${HEADING} h1').textContent, editing: !!document.querySelector('${BOX}'),
    paragraphCaret: paragraph && document.activeElement === paragraph
      ? [paragraph.selectionStart, paragraph.selectionEnd] : null,
    focus: document.activeElement.dataset.blockId, boxes, origin: { x: rect.x, y: rect.y },
    pitch: parseFloat(css.gridTemplateColumns) + parseFloat(css.columnGap) };
})()`;

function selection(state, ids) {
  assert.deepEqual(state.selected, ids, 'editor selection');
  assert.deepEqual(state.painted, ids, 'aria-selected on exactly the selected blocks');
}

/** Check one forward edit, one Undo, one Redo. Every transition saves exactly once. The empty side of
 * the stack rules out extra steps that would happen to yield the same section.
 * @param {Tab} tab */
async function roundTrip(tab, name, before, after, afterSelection, verify) {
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
    assert.equal(state.editing, false);
    assert.equal(state.ghosts, 0);
    assert.deepEqual(state.grabbed, []);
    selection(state, undone ? before.selected : afterSelection);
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
    await tab.click(HEADING);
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
    await roundTrip(tab, `C02-${method}`, before, after, PAIR,
      (state, phase) => checkBoxes(before, state, phase === 'undo' ? 0 : 2));
  });
}

for (const scheme of /** @type {const} */ (['light', 'dark'])) {
  test(`M2.3 C03 inline typing, UNDO-1 at 390 px in ${scheme}`, { timeout: 120000 }, async (t) => {
    const tab = await openEditor(t, 390, scheme, undefined, evidence);
    const { evaluate, shot } = tab;
    const { press, type } = keyboard(tab.send);
    const initial = await start(tab, 'compact');
    await tab.click(HEADING);
    const before = await evaluate(READ);
    selection(before, ['h1']);
    assert.equal(before.focus, 'h1');
    const heading = section => section.blocks.find(b => b.id === 'h1');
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
    await roundTrip(tab, 'C03', before, after, ['p1'], (state, phase) => {
      assert.equal(state.title, phase === 'undo' ? original : edited);
      // Enter opens the paragraph. History restores the selected block without reopening its editor.
      if (phase === 'commit') assert.deepEqual(state.paragraphCaret, [0, 0], 'caret at the start of p1');
      else assert.equal(state.focus, phase === 'undo' ? 'h1' : 'p1');
    });
  });
}
