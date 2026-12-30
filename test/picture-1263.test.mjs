import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { EMPTY, field, SRC, story } from '../test-support/first-picture-app.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';
import { file } from '../test-support/new-picture.mjs';

// An unplaced Image at the end of the page can be deleted under contract 0.2.
const target = { ...EMPTY, id: 'two' };
const doc = view.document;

async function open(t, mode = '0.2') {
  // Flush the bar's 50 ms gather explicitly. Count each paragraph actually added to its live region.
  const calls = [], spoken = [], later = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) =>
    ms === 50 ? -calls.push(fn) : later(fn, ms, ...args));
  const me = await story(t, EMPTY, { contract: mode, more: [target] }), { editor } = me;
  equal(editor.contract, mode === 'local' ? '0.1' : mode);
  const observer = new view.MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) spoken.push(node.textContent);
  });
  observer.observe(doc.querySelector('[data-slot=agility-said-aloud][role=status]'), { childList: true });
  t.after(() => observer.disconnect());
  const heard = async (pattern) => {
    for (const fn of calls.splice(0)) fn();
    await quiet();
    ok(spoken.length, 'the bar spoke');
    return spoken.filter((words) => pattern.test(words));
  };
  const shown = () => [...doc.querySelectorAll('[data-slot=agility-said-line] > div:not([hidden])')]
    .map((node) => node.textContent).join(' ');
  const focus = async (id) => {
    editor.focusBlock(id);
    await quiet();
    deepEqual(editor.selected, [id]);
  };
  await focus('two');

  // A host revision can overtake an outstanding reply.
  const pending = [];
  let next = 0, submitted;
  if (mode !== 'local') editor.accept = (ops) => new Promise((resolve, reject) => {
    const rev = String(++next);
    pending.push({ ops, answer: (no) => no ? reject(new Error('No room')) : resolve({ rev, field_revs: {} }) });
    submitted?.();
  });
  const answer = async (index = 0, no = false) => {
    ok(pending[index], 'a step reached the app');
    pending.splice(index, 1)[0].answer(no);
    await quiet();
  };

  // Hold the panel's 200 ms polls and the file timeout. No wall clock decides which event comes first.
  const polls = [], timer = view.setTimeout;
  t.mock.method(view, 'setTimeout', (fn, ms, ...args) => {
    if (ms === 200) return -polls.push(fn);
    if (ms === 60000) return 0;
    return timer.call(view, fn, ms, ...args);
  });
  const advance = async () => {
    for (const poll of polls.splice(0)) poll();
    await quiet();
  };

  // Release a real jsdom read and wait for the resulting picture submission.
  const reads = [], { readAsArrayBuffer } = view.FileReader.prototype;
  t.mock.method(view.FileReader.prototype, 'readAsArrayBuffer', function (blob) {
    reads.push(() => readAsArrayBuffer.call(this, blob));
  });
  const choose = async (one) => {
    const input = field('src').closest('[data-block-type]').querySelector('input[type=file]');
    input.files = [one];
    input.dispatchEvent(new view.Event('change', { bubbles: true }));
    await quiet();
    ok(me.panel().includes(one.name), me.panel());
  };
  const read = async () => {
    equal(reads.length, 1);
    const sent = new Promise((resolve) => { submitted = resolve; });
    if (mode === 'local') editor.addEventListener('bp-agility:ops', submitted, { once: true });
    reads.shift()();
    await sent;
    submitted = undefined;
    await quiet();
  };
  const history = async (side) => {
    ok(editor[side]());
    if (mode !== 'local') await answer(pending.length - 1);
    await quiet();
  };
  return { ...me, focus, pending, answer, advance, choose, read, shown, heard, history, image: () => me.block('two') };
}

const missed = /pier\.png.*not added/i;
for (const when of ['before poll', 'after poll', 'after answer', 'after no']) {
  test(`Delete while the picture waits, Undo ${when}, then Redo`, async (t) => {
    const p = await open(t);
    await p.choose(file('pier.png'));
    await p.read();
    equal(p.pending[0].ops[0].patch.src, SRC);
    if (when === 'after no') await p.answer(0, true);
    else p.editor.rev = 'host';
    ok(p.editor.deleteBlock());
    await p.answer(p.pending.length - 1);
    equal(p.image(), undefined);
    if (when !== 'before poll') {
      await p.advance();
      match(p.shown(), missed);
    }
    if (when === 'after answer') await p.answer();
    await p.history('undo');
    if (p.pending.length) await p.answer();
    await p.advance();
    deepEqual(p.editor.selected, ['two']);
    deepEqual(p.image(), target);
    match(p.shown(), missed);
    await p.history('redo');
    await p.settle();
    equal(p.image(), undefined);
    match(p.shown(), missed);
    equal((await p.heard(missed)).length, 1);
  });
}

test('two choices, one block removed, the other picture goes in', async (t) => {
  const p = await open(t);
  await p.choose(file('pier.png'));
  await p.read();
  await p.focus('img');
  await p.choose(file('sea.png'));
  p.editor.rev = 'host';
  ok(p.editor.apply({ op: 'remove-block', id: 'two' }));
  await p.answer(1);
  await p.answer();
  await p.advance();
  equal(p.image(), undefined);
  await p.read();
  equal(p.pending[0].ops[0].id, 'img');
  await p.answer();
  await p.advance();
  await p.settle();
  equal(p.now().src, SRC);
  match(p.shown(), missed);
  equal((await p.heard(/not added/i)).length, 1);
});

const original = { ...target, src: SRC };
const swap = [{ op: 'remove-block', id: 'two' }, { op: 'insert-after', afterId: 'a1', block: original }];
const update = { op: 'patch-block', id: 'p1', set: { text: 'Elsewhere' } };
async function reopen(p, expected) {
  await p.reopened();
  const section = doc.querySelector('bp-agility').section;
  deepEqual(section.blocks.find((block) => block.id === 'two'), expected);
  const site = renderPageShape({ id: 'story', draft: false, rev: '1', updatedAt: null, fields: [],
    sections: [section], readingOrder: section.blocks.map((block) => block.id) });
  equal(site.status, 200);
  const html = new view.DOMParser().parseFromString(site.html, 'text/html');
  for (const img of [doc.querySelector('[data-block-id=two] img'), html.querySelector('img[data-block=two]')]) {
    ok(img);
    equal(img.getAttribute('src'), SRC);
    equal(img.alt, expected.alt ?? '');
    equal(img.closest('figure').querySelector('figcaption')?.textContent ?? '', expected.caption);
  }
}

async function picture(p) {
  await p.choose(file('pier.png'));
  await p.read();
  if (p.pending.length) await p.answer();
  await p.advance();
  deepEqual(p.image(), original);
}

for (const key of ['caption', 'alt']) {
  test(`0.1 keeps the pending ${key} and refuses a replacement until the answer`, async (t) => {
    const p = await open(t, '0.1');
    await picture(p);
    await p.write(key, 'A pier');
    await p.leave(key);
    equal(p.pending.length, 1);
    p.editor.rev = 'host';
    equal(p.editor.apply(swap), false);
    await p.answer();
    await p.settle();
    deepEqual(p.image(), { ...original, [key]: 'A pier' });
    equal(p.pending.length, 0);
  });

  for (const how of ['elsewhere', 'move', 'style', 'replace', 'twice', 'selected', 'closed', 'changed', 'no']) {
    test(`${key} with an outstanding answer, ${how}`, async (t) => {
      const p = await open(t);
      await picture(p);
      await p.write(key, 'A pier');
      await p.leave(key);
      deepEqual(p.pending[0].ops[0].patch, { [key]: 'A pier' });
      const words = key === 'caption' ? 'A pier at noon' : 'A pier';
      if (key === 'caption') {
        await p.write(key, words);
        await p.leave(key);
      }
      if (how === 'closed') p.editor.select([]);
      else if (how !== 'selected') await p.focus('p1');
      equal(p.pending.length, 1);
      p.editor.rev = 'host';
      const replace = !['elsewhere', 'move', 'style', 'changed'].includes(how);
      const ops = [update];
      if (replace) ops.push(...swap);
      const other = how === 'changed' ? (key === 'caption' ? { alt: 'Blue' } : { caption: 'Trip' }) : {};
      if (how === 'changed') ops.push({ op: 'patch-block', id: 'two', set: other });
      if (how === 'move') ops.push({ op: 'move-block', id: 'two', section: p.editor.section.id, to: 0 });
      if (how === 'style') ops.push({ op: 'set-section-variant', section: p.editor.section.id, variant: 'inset' });
      ok(p.editor.apply(ops, 'Update'));
      deepEqual(p.pending[1].ops.map((op) => op.op), ops.map((op) => op.op));
      await p.answer(1);
      equal(p.block('p1').text, 'Elsewhere');
      if (how === 'style') equal(p.editor.section.variant, 'inset');
      if (how === 'move') equal(p.editor.section.blocks[0].id, 'two');
      if (how === 'twice') {
        ok(p.editor.apply(swap));
        await p.answer(1);
      }
      deepEqual(p.image(), { ...original, ...other });
      await p.answer(0, how === 'no'); // the first words, after the host's update
      await p.focus('two');
      const box = field(key).value;
      await p.focus('p1');
      if (p.pending.length) await p.answer();
      await p.settle();
      deepEqual(p.errors, []);
      deepEqual(p.image(), replace ? original : { ...original, ...other, [key]: words });
      equal(box, replace ? '' : words);
      if (replace) {
        const loss = new RegExp('gone: ' + words, 'i');
        match(p.shown(), loss);
        await p.history('undo');
        await p.history('redo');
        await p.settle();
        deepEqual(p.image(), original);
        match(p.shown(), loss);
        equal((await p.heard(loss)).length, 1);
        if (how === 'replace') await reopen(p, original);
      }
    });
  }
}

for (const mode of ['local', '0.1', '0.2']) {
  test(`${mode}: ordinary file, caption and first alt, Undo and Redo`, async (t) => {
    const p = await open(t, mode);
    await picture(p);
    const states = [target, original];
    for (const key of ['caption', 'alt']) {
      const words = key === 'alt' ? 'Boats' : 'At sea';
      await p.write(key, words);
      await p.leave(key);
      if (mode !== 'local') await p.answer();
      states.push({ ...states.at(-1), [key]: words });
      deepEqual(p.image(), states.at(-1));
    }
    // Core merges fields. Undo there writes empty strings for the first alt and source.
    if (mode === '0.2') {
      states[0] = { ...target, src: '', alt: '' };
      for (const i of [1, 2]) states[i] = { ...states[i], alt: '' };
    }
    for (const side of ['undo', 'redo']) for (const index of side === 'undo' ? [2, 1, 0] : [1, 2, 3]) {
      await p.history(side);
      deepEqual(p.image(), states[index]);
    }
    await p.settle();
    deepEqual(p.errors, []);
    await reopen(p, states[3]);
  });
}

test('another author saves first, the rejected save leaves the new caption in the editor', async (t) => {
  const p = await open(t, 'local');
  await picture(p);
  await p.settle();
  await p.write('caption', 'Boats');
  await p.leave('caption');
  equal(p.waiting(), 1);
  p.elsewhere(({ section }) => { section.blocks.at(-1).caption = 'Theirs'; });
  await p.settle();
  equal(p.image().caption, 'Boats');
  ok(p.unsaved());
  await p.renew();
  equal(p.image().caption, 'Theirs');
  await p.focus('two');
  equal(field('caption').value, 'Theirs');
});

for (const key of ['alt', 'caption']) {
  test(`without accept: an equal replacement while writing ${key}`, async (t) => {
    const p = await open(t, 'local');
    await picture(p);
    await p.write(key, 'Blue sea');
    ok(p.editor.apply(swap));
    await quiet();
    equal(field(key).value, '');
    await p.leave(key);
    await p.settle();
    deepEqual(p.image(), original);
    match(p.shown(), /gone: Blue sea/i);
    equal((await p.heard(/gone: Blue sea/i)).length, 1);
  });
}

for (const how of ['replace', 'poll first', 'delete']) {
  test(`a submitted caption alone is named once, ${how}`, async (t) => {
    const p = await open(t);
    await picture(p);
    await p.write('caption', 'By the sea');
    await p.leave('caption');
    await p.focus('p1');
    equal(p.pending[0].ops[0].patch.caption, 'By the sea');
    p.editor.rev = 'host';
    if (how === 'poll first') await p.advance();
    ok(p.editor.apply(how === 'delete' ? swap[0] : swap));
    await p.answer(1);
    await p.answer();
    if (how === 'delete') await p.history('undo');
    await p.focus('two');
    await p.settle();
    equal(field('caption').value, '');
    match(p.shown(), /gone: By the sea/i);
    equal((await p.heard(/gone: By the sea/i)).length, 1);
  });
}

test('a late no leaves the original first alt available to retry', async (t) => {
  const p = await open(t);
  await picture(p);
  await p.write('alt', 'The bay');
  await p.leave('alt');
  await p.focus('p1');
  await p.answer(0, true);
  await p.focus('two');
  equal(field('alt').value, 'The bay');
  match(p.panel(), /alt text isn’t in the page/);
  await p.focus('p1');
  await p.answer();
  await p.settle();
  equal(p.image().alt, 'The bay');
});

test('a later Undo on another block cannot give an equal new picture the old caption', async (t) => {
  const p = await open(t, 'local');
  await picture(p);
  await p.write('caption', 'Blue sea');
  ok(p.editor.apply(swap[0]));
  await quiet();
  match(p.shown(), /gone: Blue sea/i);
  ok(p.editor.apply(swap[1]));
  await p.focus('p1');
  ok(p.editor.apply(update));
  await p.history('undo');
  await p.focus('two');
  equal(field('caption').value, '');
  await p.focus('p1');
  await p.settle();
  deepEqual(p.image(), original);
});

test('a new page with the same picture cannot get the pending alt', async (t) => {
  const p = await open(t);
  await picture(p);
  await p.write('alt', 'Old bay');
  await p.leave('alt');
  equal(p.pending[0].ops[0].patch.alt, 'Old bay');
  p.editor.section = p.editor.section;
  await p.focus('two');
  await p.answer();
  await p.advance();
  equal(field('alt').value, '');
  await p.focus('p1');
  await p.settle();
  equal(p.pending.length, 0);
  deepEqual(p.image(), original);
});

test('Undo of deletion alone still brings the draft back to its own picture', async (t) => {
  const p = await open(t, 'local');
  await picture(p);
  await p.write('caption', 'Sunset');
  ok(p.editor.apply(swap[0]));
  await quiet();
  match(p.shown(), /gone: Sunset/i);
  await p.history('undo');
  await p.focus('two');
  equal(field('caption').value, 'Sunset');
  await p.focus('p1');
  await p.settle();
  equal(p.image().caption, 'Sunset');
});

test('a later caption on the same picture stands after a dropped submission', async (t) => {
  const p = await open(t);
  await picture(p);
  await p.write('caption', 'By the sea');
  await p.leave('caption');
  await p.focus('p1');
  p.editor.rev = 'host';
  ok(p.editor.apply({ op: 'patch-block', id: 'two', set: { caption: 'Their caption' } }));
  await p.answer(1);
  await p.answer();
  await p.focus('two');
  equal(field('caption').value, 'Their caption');
  await p.focus('p1');
  await p.settle();
  deepEqual(p.image(), { ...original, caption: 'Their caption' });
});

test('Delete names the continued caption once, without the earlier version', async (t) => {
  const p = await open(t);
  await picture(p);
  await p.write('caption', 'A pier');
  await p.leave('caption');
  equal(p.pending[0].ops[0].patch.caption, 'A pier');
  await p.write('caption', 'A pier at noon');
  p.editor.rev = 'host';
  ok(p.editor.deleteBlock());
  await p.answer(1);
  await p.answer();
  await p.settle();
  equal(p.image(), undefined);
  match(p.shown(), /gone: A pier at noon/);
  equal((await p.heard(/gone: A pier/)).length, 1);
});
