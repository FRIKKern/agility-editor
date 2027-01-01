import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { mouse } from '../test-support/drawn-page.mjs';
import { open, quiet, view } from '../test-support/held-article.mjs';

const yes = { rev: '2', field_revs: {} };
const title = 'Heading “Title”';

async function drop(t, contract, way, accept, turn = true) {
  const { editor, canvas, node } = open(t, 4);
  editor.contract = contract;
  editor.accept = accept;
  editor.select(way === 'group' ? ['b0', 'b1'] : ['b0']);
  const size = way === 'resize', hand = mouse(view, quiet, size ? 'touch' : 'mouse');
  const from = size ? node('b0').querySelector('[data-resize=e]') : node('b0').firstElementChild;
  const to = way === 'move' ? { x: 260, y: 240 } : { x: size ? 510 : 350, y: 140 };
  await hand.down(from, { x: size ? 600 : 260, y: 140 });
  hand.send(canvas, 'pointermove', to, { buttons: 1 });

  const note = editor.querySelector('[data-slot=agility-key-note]'), heard = [], seen = [];
  const watch = new view.MutationObserver(changes => {
    for (const { target, addedNodes } of changes) {
      const out = target === note ? seen : target.matches?.('[data-slot=agility-said-aloud], [data-slot=agility-status]')
        ? heard : null;
      for (const n of addedNodes) if (n.textContent) out?.push(n.textContent);
    }
  });
  watch.observe(editor, { childList: true, subtree: true });
  t.after(() => watch.disconnect());
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tick = async ms => { t.mock.timers.tick(ms); await quiet(); };
  await hand.up(canvas, to);
  if (turn) await tick(1);
  return { editor, heard, seen, tick, note, bar: () => note.parentElement.hidden ? '' : note.textContent };
}

for (const contract of ['0.1', '0.2']) {
  const moved = contract === '0.1' ? 'Lies under Paragraph “Words of 1”. Undo takes it back.'
    : 'Block 2 of 4. The phone page follows.';
  for (const [way, who, accepted, refused] of [
    ['move', title, `Moved ${title}. ${moved}`, 'move ' + title],
    ['resize', title, '', 'resize ' + title],
    ['group', '2 blocks', '', 'move selected blocks'],
  ]) for (const ok of [true, false]) test(`${contract} ${way}: a slow ${ok ? 'yes' : 'no'}`, async t => {
    const gate = Promise.withResolvers(), asks = `Dropping ${who}. The page waits for an answer.`;
    const { bar, heard, tick, note } = await drop(t, contract, way, () => gate.promise);
    equal(bar(), asks);
    await tick(98);
    deepEqual([note.hasAttribute('data-quiet'), heard], [true, []]);
    await tick(1);
    equal(note.hasAttribute('data-quiet'), false);
    await tick(50); // The bar gathers announcements for 50 ms.
    deepEqual([bar(), heard], [asks, [asks]]);
    if (ok) gate.resolve(yes); else gate.reject(Error('No room'));
    await quiet();
    const answer = ok ? accepted : `Could not ${refused}. No room`;
    equal(bar(), answer);
    await tick(300);
    deepEqual(heard, answer ? [asks, answer] : [asks]);
  });

  test(`${contract}: answered before 100 ms, seen but never read out`, async t => {
    const gate = Promise.withResolvers();
    const { bar, heard, tick } = await drop(t, contract, 'group', () => gate.promise);
    equal(bar(), 'Dropping 2 blocks. The page waits for an answer.');
    await tick(98);
    gate.resolve(yes);
    await quiet();
    await tick(300);
    deepEqual([bar(), heard], ['', []]);
  });
}

for (const [contract, accept] of [['0.1', null], ['0.1', () => yes], ['0.2', () => yes], ['0.2', async () => yes]])
  test(`${contract}: ${accept ?? 'local'} gives no flash of waiting`, async t => {
    const { seen, heard, tick } = await drop(t, contract, 'group', accept);
    await tick(300);
    deepEqual([seen, heard], [[], []]);
  });

for (const end of ['replace', 'remove']) test(`${end} before the announcement`, async t => {
  const { editor, note, heard, tick } = await drop(t, '0.2', 'group', () => new Promise(() => {}));
  equal(note.textContent, 'Dropping 2 blocks. The page waits for an answer.');
  if (end === 'replace') editor.section = editor.section;
  else editor.remove();
  await tick(100);
  await tick(100);
  deepEqual([note.textContent, heard], ['', []]);
});

for (const contract of ['0.1', '0.2']) {
  for (const way of ['move', 'resize', 'group']) for (const ms of [90, 110, 140, 200]) {
    test(`${contract} ${way}: only a wait still under way is read out (yes at ${ms} ms)`, async t => {
      const gate = Promise.withResolvers();
      const { bar, heard, tick } = await drop(t, contract, way, () => gate.promise);
      const wait = `Dropping ${way === 'group' ? '2 blocks' : title}. The page waits for an answer.`;
      equal(bar(), wait);
      await tick(Math.min(ms, 100) - 1);
      if (ms > 100) await tick(Math.min(ms, 150) - 100);
      if (ms > 150) await tick(ms - 150);
      const before = ms > 150 ? [wait] : [];
      deepEqual(heard, before);
      gate.resolve(yes);
      await quiet();
      const answer = bar();
      equal(!!answer, way === 'move');
      await tick(300);
      deepEqual(heard, answer ? [...before, answer] : before);
    });
  }

  for (const [action, ms] of [['Undo', 0], ['Undo', 30], ['choose', 30]]) {
    test(`${contract} group: ${action} at ${ms} ms has the last word`, async t => {
      const gate = Promise.withResolvers(), undo = Promise.withResolvers();
      const replies = [gate.promise, undo.promise];
      const { editor, bar, tick, seen, heard } = await drop(t, contract, 'group', () => replies.shift(), false);
      if (ms) await tick(ms);
      if (action === 'choose') editor.focusBlock('b3');
      else view.document.activeElement.dispatchEvent(new view.KeyboardEvent('keydown',
        { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
      await quiet();
      const newer = action === 'choose' ? '' : contract === '0.1'
        ? 'Cannot use Undo while the editor is locked.' : 'Undo after saving.';
      equal(bar(), newer);
      seen.length = 0;
      await tick(1);
      await tick(100);
      await tick(50);
      deepEqual([bar(), seen, heard.filter(text => text !== newer)], [newer, [], []]);
      gate.resolve(yes);
      await quiet();
      equal(bar(), newer);
      undo.resolve({ ...yes, rev: '3' });
      await quiet();
      if (newer && contract === '0.2') equal(bar(), 'Undid: moved selected blocks.');
    });
  }
}
