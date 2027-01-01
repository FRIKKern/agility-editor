import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { open, quiet, sleep, view } from '../test-support/held-article.mjs';

const active = () => view.document.activeElement;
const stored = (editor, id) => editor.section.blocks.find(block => block.id === id)?.text;
const caret = () => {
  const box = active();
  return [box.closest('[data-block-id]')?.dataset.blockId, box.value, box.selectionStart, box.selectionEnd];
};

// Each paragraph is one line, ten pixels a letter.
view.Range.prototype.getClientRects = function () {
  const { left, top } = this.startContainer.parentElement.getBoundingClientRect();
  return [{ left: left + 10 * this.startOffset, right: left + 10 * this.endOffset, top, bottom: top + 20 }];
};

function insert(box, data, inputType, isComposing = false) {
  if (box !== active() || box.localName !== 'textarea' || box.readOnly) return;
  box.setRangeText(data, box.selectionStart, box.selectionEnd, 'end');
  box.dispatchEvent(new view.InputEvent('input', { bubbles: true, data, inputType, isComposing }));
}

function key(key, more = {}) {
  const box = active();
  const event = new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more });
  if (box.dispatchEvent(event) && key.length === 1) insert(box, key, 'insertText');
}

async function press(letter) {
  key(letter);
  await quiet();
}

// The first stroke belongs to the box until the input method finishes the letter.
function compose(box) {
  const start = box.selectionStart;
  box.dispatchEvent(new view.CompositionEvent('compositionstart', { bubbles: true }));
  key('Process', { isComposing: true });
  insert(box, '´', 'insertCompositionText', true);
  return async () => {
    ok(active() === box && box.isConnected);
    equal(box.value[start], '´');
    box.setRangeText('é', start, start + 1, 'end');
    box.dispatchEvent(new view.InputEvent('input', { bubbles: true, data: 'é', inputType: 'insertCompositionText' }));
    box.dispatchEvent(new view.CompositionEvent('compositionend', { bubbles: true, data: 'é' }));
    await sleep(35);
  };
}

function receive(editor) {
  return editor[STANDALONE_HISTORY]().receive({ prevRev: editor.rev, rev: 'other', actor: 'agent',
    patch: { op: 'patch-block', id: 'b3', set: { text: 'Their words' } } });
}

function page(t, contract, answer) {
  let reply, rev = 1;
  const yes = () => ({ rev: String(++rev), field_revs: {} });
  const p = open(t, 4, { accept: ops => {
    if (reply) return yes();
    return new Promise((resolve, reject) => {
      reply = { ops, send: () => answer === 'yes' ? resolve(yes()) : reject(new Error('No room')) };
    });
  } });
  const { editor, hand, node, canvas } = p;
  editor.setAttribute('contract', contract);
  t.mock.method(view, 'scrollBy', () => {});
  return {
    editor,
    async drop(altKey = false) {
      await hand.down(node('b1').firstElementChild, { x: 300, y: 220 }, { altKey });
      await p.move(300, 470, { altKey });
      await p.letGo(300, 470, { altKey });
      const id = altKey ? 'b1-copy' : 'b1', row = altKey ? 5 : 4;
      ok(reply?.ops.some(op => op.op === 'place' && op.id === id && op.area[0] === row), 'asked for the last row');
    },
    async click(id) {
      const text = node(id).querySelector('textarea') ?? node(id).firstElementChild;
      const { left, top } = text.getBoundingClientRect(), at = { x: left + 30, y: top + 10 };
      await hand.down(text, at);
      await hand.up(canvas.hasPointerCapture(1) ? canvas : text, at);
    },
    async answer() {
      reply.send();
      await sleep(60);
      const copy = reply.ops.some(op => op.op === 'insert-after');
      const places = editor.section.layout.frames.wide.places;
      if (copy) equal(places['b1-copy']?.area[0], answer === 'yes' ? 5 : undefined);
      else equal(places.b1.area[0], answer === 'yes' ? 4 : 2);
      if (copy && answer === 'yes') equal(stored(editor, 'b1-copy'), 'Words of 1');
    },
  };
}

async function finish(editor, id, next, words, at) {
  const before = caret(), result = words.slice(0, at) + next + words.slice(at);
  await press(next);
  const after = caret();
  active().blur();
  await sleep(35);
  deepEqual({ before, after, stored: stored(editor, id) }, {
    before: [id, words, at, at], after: [id, result, at + 1, at + 1], stored: result,
  });
}

for (const contract of ['0.1', '0.2']) for (const answer of ['yes', 'no']) {
  const run = (name, body) => test(`${contract}, ${answer}: ${name}`, t => body(page(t, contract, answer)));

  for (const click of [false, true]) run('Alt-drag, then ' + (click ? 'click' : 'Enter') + ' on the original', async p => {
    await p.drop(true);
    if (click) await p.click('b1'); else await press('Enter');
    await press('x');
    await p.answer();
    await finish(p.editor, 'b1', 'y', click ? 'Worxds of 1' : 'Words of 1x', click ? 4 : 11);
  });

  run('Enter, x and Enter on the moved block', async p => {
    await p.drop();
    await press('Enter');
    await press('x');
    await press('Enter');
    await p.answer();
    await finish(p.editor, 'b1', 'y', 'Words of 1x', 11);
  });

  run('click after Wor in the block passed, then Z and Enter', async p => {
    await p.drop();
    await p.click('b3');
    await press('Z');
    await press('Enter');
    await p.answer();
    await finish(p.editor, 'b3', 'X', 'WorZds of 3', 4);
  });

  const again = ['draft', 'receive', 'composition', 'one input'];
  for (const what of again) run('return to an open text: ' + what, async p => {
    p.editor.focusBlock('b3');
    await press('Enter');
    await press('q');
    const box = active();
    await p.drop();
    equal(stored(p.editor, 'b3'), 'Words of 3');
    await p.click('b3');
    ok(active() === box);
    deepEqual(caret(), ['b3', 'Words of 3q', 3, 3]);
    if (what === 'receive') equal(receive(p.editor), false, 'only a local editor takes this patch');
    const end = what === 'composition' && compose(box);
    if (what === 'one input') insert(box, 'abc', 'insertText');
    await p.answer();
    if (end) await end();
    const added = end ? 'é' : what === 'one input' ? 'abc' : '';
    await finish(p.editor, 'b3', 'y', 'Wor' + added + 'ds of 3q', 3 + added.length);
  });

  run('a burst of letters and a paste', async p => {
    await p.drop();
    await press('Enter');
    for (const letter of 'abc') key(letter);
    const box = active(), paste = new view.Event('paste', { bubbles: true, cancelable: true });
    if (box.dispatchEvent(Object.assign(paste, { clipboardData: { getData: () => ' two words' } }))) {
      insert(box, ' two words', 'insertFromPaste');
    }
    await p.answer();
    await finish(p.editor, 'b1', '!', 'Words of 1abc two words', 23);
  });
}

test('a local drop: another author changes the text before the landing frame', async t => {
  const p = open(t, 4), { editor, hand, canvas } = p;
  await p.take('b1', 300, 220);
  await p.move(300, 470);
  hand.send(canvas, 'pointerup', { x: 300, y: 470 });
  hand.send(canvas, 'click', { x: 300, y: 470 });
  equal(p.order(), 'b0,b2,b3,b1');
  editor.focusBlock('b3');
  key('Enter');
  const box = active(), end = compose(box);
  ok(receive(editor));
  await sleep(60);
  await end();
  deepEqual(caret(), ['b3', 'Words of 3é', 11, 11]);
  box.blur();
  await sleep(35);
  equal(stored(editor, 'b3'), 'Their words');
  ok(box.isConnected && box.value === 'Words of 3é');
});
