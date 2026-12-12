import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromeUp, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { openTab, startServer } from '../../src/element/chrome-harness.mjs';
import { planTurnInto } from '../../src/model/contracts.js';
import { createM1Page } from '../../src/model/m1-page.js';
import { applyTurnInto } from '../../src/ops/turn-into.js';
import { loadFeelLaws, verifyFeelLaws } from '../lib/feel-laws.mjs';
import { canvasWalk, settle, stepKey } from './canvas-walk.mjs';

const HERO = '[data-block-id="h1"]';
const FIGURE = '[data-block-id="img"]';
const UNDO = 'ui-button[aria-label="Undo"] [data-slot="button"]';
const FRAME_ITEM = 'ui-segmented-control ui-segmented-control-item';
const META = 4;
const SHIFT = 8;

const HOST = `(section => {
  const mount = document.querySelector('#mount');
  const block = '[data-slot="agility-block"]', ghost = '[data-slot="agility-ghost"]';
  const canvas = () => mount.querySelector('[data-slot="agility-canvas"]');
  const heading = () => mount.querySelector('${HERO} h1');
  const boxes = () => [...canvas().querySelectorAll(block)].map((node) => box(node, node.dataset.blockId));
  const box = (node, block) => {
    const { x, y, width: w, height: h } = node.getBoundingClientRect();
    return { block, x, y, w, h };
  };
  const textBoxes = () => {
    const range = document.createRange();
    range.setStart(heading().firstChild, 0);
    range.setEnd(heading().firstChild, 1);
    return [...boxes(), box(range, 'glyph:h1:0')];
  };
  let batches = 0;
  const editor = document.createElement('bp-agility');
  editor.addEventListener('bp-agility:ops', () => batches++);
  editor.section = section;
  mount.append(editor);
  const focus = () => document.activeElement.closest(block)?.dataset.blockId ?? document.activeElement.localName;
  const snap = () => ({
    state: editor.section, rev: editor.rev, batches, focus: focus(), selected: editor.selected[0],
    lifted: canvas().querySelector('[aria-grabbed="true"]')?.dataset.blockId,
  });
  const undoDepth = () => {
    let depth = 0;
    while (editor.undo()) depth++;
    for (let i = 0; i < depth; i++) editor.redo();
    return depth;
  };
  const visit = () => ({
    ...snap(), frame: canvas().dataset.frame, width: innerWidth, boxes: boxes(), undo_depth: undoDepth(),
  });
  const target = (owner, resize) => {
    const node = mount.querySelector(owner + '[data-selected]');
    const home = box(node), hit = resize ? box(node.querySelector('[data-resize="e"]')) : home;
    const css = getComputedStyle(canvas());
    return { x: hit.x + hit.w / 2, y: hit.y + hit.h / 2,
      pitch: parseFloat(css.gridTemplateColumns) + parseFloat(css.columnGap), home };
  };
  let frame = 0, last, interval, next, sample;
  const gaps = [];
  function tick(stamp) {
    if (last && gaps.length < 9 && gaps.push(stamp - last) === 9) interval = gaps.sort((a, b) => a - b)[4];
    // Count vsync slots skipped between callbacks.
    frame += interval ? Math.max(1, Math.round((stamp - last) / interval)) : 1;
    last = stamp;
    if (next?.input_frame !== undefined) {
      const node = canvas().querySelector(ghost);
      const actual = node && box(node);
      if (actual && ['x', 'y', 'w', 'h'].every((k) => Math.abs(actual[k] - next.expected[k]) < 1)) {
        next.resolve({ input_frame: next.input_frame, present_frame: frame });
        next = null;
      }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  mount.addEventListener('pointermove', (event) => {
    if (next && event.isTrusted && event.buttons === 1) next.input_frame = frame;
  }, true);
  const arm = (expected) => {
    sample = new Promise((resolve) => { next = { expected, resolve }; });
  };
  const edit = () => {
    const node = heading();
    node.contentEditable = 'plaintext-only';
    node.focus();
    getSelection().collapse(node, node.childNodes.length);
    return node.textContent;
  };
  const commitText = () => {
    const state = editor.section;
    state.blocks.find((b) => b.id === 'h1').heading = heading().textContent;
    editor.section = state;
    return heading().textContent;
  };
  window.m1 = { snap, undoDepth, visit, target, arm, sample: () => sample, textBoxes, edit, commitText, editor };
})`;

/** @param {Awaited<ReturnType<typeof openTab>>} tab @param {string} url */
async function capture(tab, url, section) {
  const { send, evaluate, click } = tab;
  const cpu_throttle = 4;
  await send('Emulation.setCPUThrottlingRate', { rate: cpu_throttle });
  await send('Page.navigate', { url });
  await evaluate(`Promise.all(['bp-agility', 'ui-button', 'ui-segmented-control-item']
    .map((tag) => customElements.whenDefined(tag)))`);
  await evaluate(`${HOST}(${JSON.stringify(section)})`);
  const read = (method, ...args) => evaluate(`m1.${method}(${args.map((arg) => JSON.stringify(arg)).join(',')})`);
  const snap = () => read('snap');
  const events = [], visits = [];
  await evaluate(`m1.editor.frame = 'compact'`);
  await evaluate('document.fonts.ready.then(() => undefined)');
  const compact = await read('visit');
  await evaluate(`m1.editor.frame = 'wide'`);
  const identity = { doc_id: section.id, rev: (await snap()).rev };
  const reading_order = section.blocks.map((b) => b.id);
  for (const frame of ['wide', 'compact', 'wide']) {
    if (visits.length) await click(`${FRAME_ITEM}[value="${frame}"]`);
    const { state, width, boxes, undo_depth, ...view } = await read('visit');
    assert.deepEqual([view.frame, view.rev, view.batches], [frame, identity.rev, 0]);
    visits.push({ frame, width, boxes, state, undo_depth });
  }
  const [wide] = visits;
  const boxes = { wide: { [wide.width]: structuredClone(wide.boxes) }, compact: { [compact.width]: compact.boxes } };
  events.push({ type: 'frame-switch', visits });

  const key = async (key, modifiers = 0) => {
    const code = key === ' ' ? 'Space' : key.toLowerCase() === 'z' ? 'KeyZ' : key;
    for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code, modifiers });
  };
  // A step one block on in the canvas's walk order, or back (shift_key): Tab or Shift+Tab, or roving ArrowDown or Up.
  async function tabOrder(shift_key, count) {
    await settle(evaluate);
    for (let i = 0; i < count; i++) {
      const { focus: from } = await snap();
      const step = stepKey(model, shift_key);
      await key(step.key, step.modifiers);
      const { focus, selected } = await snap();
      events.push({ type: 'tab', key: step.key, shift_key, focus: [from, focus], selected });
    }
  }
  async function keys(before, sequence, shift_key = false) {
    const focus = [before.focus];
    let after = before;
    for (const name of sequence) {
      await key(name === 'Space' ? ' ' : name, shift_key ? SHIFT : 0);
      after = await snap();
      focus.push(after.focus);
      if (name === 'Space' && focus.length === 2) assert.equal(after.lifted, 'h1');
    }
    return { keys: sequence.map((key) => ({ key, shift_key })), focus, after };
  }
  async function record(action, before, keyboard = null) {
    const button = !keyboard && action === 'resize';
    const after = await snap();
    if (button) await click(UNDO);
    else await key('z', META);
    const undo = await snap();
    const undo_steps = Number(undo.batches > after.batches) + await read('undoDepth');
    if (button) await click(FIGURE);
    await key('Z', META | SHIFT);
    const redo = await snap();
    events.push({
      type: 'gesture', input: keyboard ? 'keyboard' : 'pointer', action,
      before: before.state, after: after.state, undo: undo.state, redo: redo.state,
      undo_steps, op_batches: after.batches - before.batches,
      ...(keyboard && { keys: keyboard.keys, focus: keyboard.focus }),
    });
    await key('z', META);
  }
  for (const action of ['move', 'resize']) {
    const move = action === 'move', owner = move ? HERO : FIGURE;
    await click(owner);
    const before = await snap();
    const p = await read('target', owner, !move);
    const mouse = (type, tracks, buttons) => send('Input.dispatchMouseEvent', {
      type, x: p.x + tracks * p.pitch, y: p.y, buttons, clickCount: 1,
      button: buttons || type === 'mouseReleased' ? 'left' : 'none',
    });
    await mouse('mouseMoved', 0, 0);
    await mouse('mousePressed', 0, 1);
    const count = move ? 51 : 5, gesture_index = events.length + count;
    for (let i = 0; i < count; i++) {
      const tracks = i % 2 ? 0 : 1;
      const expected = { ...p.home };
      expected[move ? 'x' : 'w'] += p.pitch * tracks;
      await read('arm', expected);
      await mouse('mouseMoved', tracks, 1);
      events.push({ type: 'pointer-move', gesture_index, ...await read('sample') });
    }
    await mouse('mouseReleased', 1, 0);
    await record(action, before);
  }
  // Tab goes in page order, roving arrows in drawn order (canvas-walk.mjs).
  await settle(evaluate);
  const { model, order: walk } = await canvasWalk(evaluate, '[data-slot="agility-canvas"]', reading_order);
  const distance = walk.indexOf('img') - walk.indexOf('h1');
  await tabOrder(true, distance);
  const move = await snap();
  await record('move', move, await keys(move, ['Space', 'ArrowRight', 'Space']));
  const before = await snap();
  const { after: preview, focus } = await keys(before, ['Space', 'ArrowRight']);
  await key('Escape');
  const after = await snap();
  assert.equal(after.lifted, undefined);
  events.push({ type: 'escape', before: before.state, preview: preview.state, after: after.state,
    focus: [...focus, after.focus], op_batches: after.batches - before.batches, undo_steps: await read('undoDepth') });
  await tabOrder(false, distance);
  const resize = await snap();
  await record('resize', resize, await keys(resize, ['ArrowRight'], true));
  await tabOrder(false, walk.length - 1 - walk.indexOf('img'));

  // The host supplies the edit surface.
  const beforeEdit = await read('textBoxes');
  const text = await read('edit') + '!';
  await send('Input.insertText', { text: '!' });
  const editing = await read('textBoxes');
  assert.equal(await read('commitText'), text);
  events.push({ type: 'text-edit', before: beforeEdit, editing, after: await read('textBoxes') });
  events.push(opLoss((await snap()).state));
  return { proof: { ...identity, reading_order, boxes }, trace: { ...identity, cpu_throttle, events } };
}

/** @param {ReturnType<typeof createM1Page>} state */
function opLoss(state) {
  const hero = state.blocks.find((b) => b.id === 'h1'), map = { heading: 'text' };
  const { drops } = planTurnInto(hero, 'paragraph', map);
  const op = { op: /** @type {const} */ ('turn-into'), id: hero.id, type: 'paragraph', map, drops };
  const { section, inverse } = applyTurnInto(state, op);
  const after = section.blocks.find((b) => b.id === hero.id);
  assert.equal(after.text, hero.heading);
  assert.deepEqual(applyTurnInto(section, inverse).section, state);
  const lost = Object.keys(hero).filter((k) => k !== 'heading' && (k === 'text' || !Object.hasOwn(after, k)))
    .map((k) => k.replace(/[\\.]/g, '\\$&'));
  return { type: 'op-loss', op, lost };
}

/** @param {{ port: number, section?: ReturnType<typeof createM1Page>, timeoutMs?: number }} options */
export async function runM1FeelProof({ port, section = createM1Page(), timeoutMs = 45000 }) {
  if (await chromeUp(port)) throw new Error(`port ${port} already has a Chrome`);
  let pid;
  try {
    pid = await startChrome(port, { waitMs: timeoutMs });
    const server = await startServer();
    try {
      const tab = await openTab(port, { timeoutMs });
      try {
        const bundle = await capture(tab, server.url, section);
        const verdicts = verifyFeelLaws(bundle, loadFeelLaws());
        return { ...bundle, verdicts, passed: verdicts.every((v) => v.status === 'pass') };
      } finally { await tab.close(); }
    } finally { await server.close(); }
  } finally {
    await stopOwnedChrome(port, pid);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runM1FeelProof({ port: 23500 + (process.pid % 1500) });
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.passed ? 0 : 1;
}
