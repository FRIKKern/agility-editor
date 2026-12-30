// An app says no late to a title, a heading or a caption with lines written below it, and the author writes on before
// the next answer. The letters stand where they went to write them (row 47 in docs/FAULTS.md).
import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { ALL, changes, escaped, FIRST, PAGES } from '../test-support/letters-below.mjs';
import { later } from '../test-support/slow-app.mjs';

for (const [name, blocks, over] of PAGES) {
  test(`${name}: “xy”, a click in the last line and “z”: the “z” is where the author clicked`, async (t) => {
    for (const answer of ['yes', 'no', 'two no’s', 'Escape']) for (const at of [0, 4, 8]) {
      const me = await escaped(t, blocks), red = `${'red nets'.slice(0, at)}zw${'red nets'.slice(at)}`;
      await me.type('xy');
      me.click('red nets', at);
      await me.type('z');
      if (answer === 'Escape') await me.key('Escape');
      else if (answer !== 'yes') await me.no();
      else await me.answer();
      await later();
      if (answer === 'two no’s') { await me.key('Escape'); await me.no(); }
      // After Escape no more is written there.
      if (answer !== 'Escape') await me.type('w');
      deepEqual(await me.sent(), [...over, 'Nets!', 'old boats', answer === 'Escape' ? red.replace('w', '') : red,
        'xy', FIRST], `${answer}, ${at}`);
    }
  });

  test(`${name}: arrows, Home and End move the next letters too`, async (t) => {
    const me = await escaped(t, blocks), red = ALL.indexOf('red nets');
    // Nothing is written yet: up, and down again to right before "red".
    await me.go('ArrowUp', 8);
    await me.go('ArrowDown', red);
    await me.type('xy');
    deepEqual(await me.sent(), [...over, 'Nets!', 'old boats', 'xyred nets', FIRST]);
    const to = await escaped(t, blocks);
    await to.type('xy');
    await to.go('ArrowUp', red + 2);
    await to.go('End', red + 8);
    await to.type('z');
    await to.go('Home', red);
    await to.type('w');
    deepEqual(await to.sent(), [...over, 'Nets!', 'old boats', 'wred netsz', 'xy', FIRST]);
  });

  test(`${name}: a click in a line on its way: the letters go on after the last ones`, async (t) => {
    for (const words of ['Nets!', 'old boats']) for (const yes of [false, true]) {
      const me = await escaped(t, blocks);
      await me.type('xy');
      me.click(words, 3);
      if (yes) { await me.answer(); await later(); }
      await me.type('zw');
      deepEqual(await me.sent(), [...over, 'Nets!', 'old boats', 'red nets', 'xyzw', FIRST], `${words}, ${yes}`);
    }
  });

  test(`${name}: Enter, marked words, Backspace and an emptied line, before the yes and after it`, async (t) => {
    /** @type {[string, (me: any) => any, string[]][]} */ const all = [
      ['Enter', async (me) => { me.click('red nets', 4); await me.enter(); await me.type('z'); },
        ['red', 'znets', 'xy']],
      ['Enter last', async (me) => { me.click('red nets'); await me.enter(); await me.type('z'); },
        ['red nets', 'z', 'xy']],
      ['marked', async (me) => { me.click('red nets', 4, 8); await me.type('z'); }, ['red z', 'xy']],
      ['Backspace', async (me) => { me.click('red nets'); await me.press('Backspace'); await me.type('z'); },
        ['red netz', 'xy']],
      ['emptied', async (me) => { me.click('red nets', 0, 8); await me.press('Backspace'); await me.type('z'); },
        ['z', 'xy']],
      ['left empty', async (me) => { me.click('red nets', 0, 8); await me.press('Backspace'); }, ['xy']]];
    for (const [how, write, lines] of all) for (const yes of [false, true]) {
      const me = await escaped(t, blocks);
      await me.type('xy');
      me.click('red nets', 4);
      if (yes) { await me.answer(); await later(); }
      await write(me);
      deepEqual(await me.sent(), [...over, 'Nets!', 'old boats', ...lines, FIRST], `${how}, ${yes}`);
    }
  });

  test(`${name}: a composed letter, and one pasted from the menu, where the author clicked`, async (t) => {
    for (const no of [false, true]) {
      const me = await escaped(t, blocks);
      await me.type('xy');
      me.click('red nets', 4);
      const box = me.box(), at = box.selectionStart;
      me.event('compositionstart');
      box.setRangeText('´', at, at, 'end');
      me.event('input');
      if (no) await me.no();
      box.setRangeText('é', at, at + 1, 'end');
      me.event('input');
      me.event('compositionend');
      me.click('red é', 1);
      me.box().setRangeText('ö', me.box().selectionStart, me.box().selectionStart, 'end');
      me.event('input');
      deepEqual(await me.sent(), [...over, 'Nets!', 'old boats', 'röed énets', 'xy', FIRST]);
    }
  });

  test(`${name}: Undo takes back what was written there, and Redo brings it again`, async (t) => {
    const me = await escaped(t, blocks);
    await me.type('xy');
    me.click('red nets', 4);
    await me.type('z');
    const after = [...over, 'Nets!', 'old boats', 'red znets', 'xy', FIRST];
    deepEqual(await me.sent(), after);
    me.editor.undo();
    await me.all();
    deepEqual(me.texts(), [...over, 'Nets!', 'old boats', 'red nets', FIRST]);
    me.editor.redo();
    await me.all();
    deepEqual(me.texts(), after);
  });
}

test('the author leaves the lines that stayed open after a yes: each is stored', async (t) => {
  const me = await escaped(t, PAGES[0][1]), field = me.box().ownerDocument.createElement('input');
  await me.type('xy');
  me.click('red nets', 4);
  await me.answer();
  await later();
  await me.type('z');
  deepEqual(me.boxes(), ['red znets\nxy']);
  me.box().ownerDocument.body.append(field);
  field.focus();
  await later();
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['Nets!', 'old boats', 'red znets', 'xy', FIRST], []]);
});

test('somebody else changes “red nets” as the app says yes: their words stand, and no word is doubled', async (t) => {
  const me = await escaped(t, PAGES[0][1]);
  await me.type('xy');
  me.click('red nets', 4);
  await me.type('z');
  changes(me.editor, 'red nets', 'Theirs');
  await me.answer();
  await later();
  // As when nothing over the last line could be written in: it goes below, and that is sent.
  deepEqual([me.texts()[2], me.boxes()], ['Theirs', ['Theirs\nzxy']]);
});

test('random clicks and letters: each letter stands where it was written, through noes and a yes', async (t) => {
  let seed = 48;
  const next = (/** @type {number} */ below) => (seed = (seed * 48271) % 2147483647) % below;
  for (let round = 0; round < 40; round++) {
    const me = await escaped(t, PAGES[round % 3][1]), over = PAGES[round % 3][2], refused = [];
    await me.type('xy');
    let all = `${ALL}\nxy`, own = all.indexOf('red'), yes = false;
    for (let step = 0; step < 8; step++) {
      const at = own + next(all.length - own + 1), add = 'abcåéøQZ'[step];
      me.click(all, at);
      await me.type(add);
      all = all.slice(0, at) + add + all.slice(at);
      deepEqual([me.boxes(), me.box().selectionStart], [[all], at + 1], `round ${round}, ${step}`);
      if (yes || next(3)) continue;
      if (next(2)) { await me.no(); own = 6; refused.push(step); }
      else if (!refused.length && at < all.lastIndexOf('\n')) {
        await me.answer();
        await later();
        [all, own, yes] = [all.slice(own), 0, true];
        deepEqual([me.boxes(), me.box().selectionStart], [[all], at + 1 - ALL.indexOf('red')]);
      }
    }
    deepEqual(await me.sent(), [...over, ...yes ? ['Nets!', 'old boats'] : [], ...all.split('\n'), FIRST]);
  }
});
