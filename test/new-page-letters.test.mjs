import { deepEqual, equal } from 'node:assert/strict';
import test from 'node:test';
import { quiet, slow } from '../test-support/slow-app.mjs';

for (const contract of ['0.1', '0.2']) for (const keep of [true, false]) {
  test(`${contract}: letters after a new page closes an unchanged text, block ${keep ? 'kept' : 'gone'}`, async (t) => {
    t.after(() => t.mock.timers.reset());
    const me = await slow(t), { editor, canvas } = me;
    editor.contract = contract;
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
    await me.open('p1');
    equal(me.box().value, 'Another paragraph');
    t.mock.timers.tick(60);

    const next = editor.section;
    next.id = 'new';
    next.blocks[0].text = 'First';
    if (!keep) next.blocks.pop();
    editor.section = next;
    await quiet();
    deepEqual(me.boxes(), []);
    equal(me.box(), canvas);
    await me.press('x');
    await me.press('y');
    deepEqual(me.texts(), keep ? ['First', 'Another paragraph'] : ['First']);

    const line = editor.querySelector('[data-slot=agility-said-line]');
    const aloud = editor.querySelector('[data-slot=agility-said-aloud][role=status]');
    const why = ' was not written: no text is open. Choose a text and press Enter to write.';
    equal(line.querySelector(':scope > :not([hidden]) [data-slot=agility-key-note]')?.textContent, '“xy”' + why);
    t.mock.timers.tick(60);
    equal(aloud.textContent, '“x”' + why);
    t.mock.timers.tick(1500);
    t.mock.timers.tick(60);
    equal(aloud.textContent, '“xy”' + why);

    await me.open('h1');
    await me.press('z');
    equal(me.box().value, 'Firstz');
  });
}
