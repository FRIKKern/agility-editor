// An app takes its time to say yes to Enter at the end of the page's title. What is written meanwhile becomes a new
// text right under the title, and never goes in front of the words that stand there already.
import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { later, slow } from '../test-support/slow-app.mjs';

const page = () => [{ id: 'h1', type: 'heading', level: 1, heading: 'Nets' },
  { id: 'p1', type: 'paragraph', text: 'The first boats go out.' }];

test('letters after Enter at the end of the title are a new text under it, on a yes', async (t) => {
  const me = await slow(t, page());
  await me.open('h1');
  await me.type('!');
  await me.key('Enter');
  await me.type('We row');
  await me.answer();
  deepEqual([me.texts(), me.boxes()], [['Nets!', 'The first boats go out.'], ['We row']]);
  await me.type(' out.');
  await me.key('Escape');
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['Nets!', 'We row out.', 'The first boats go out.'], []]);
});

test('Escape in the title, then Enter before the answer: a new text under it', async (t) => {
  for (const early of ['', 'We row']) {
    const me = await slow(t, page());
    await me.open('h1');
    await me.type('!');
    await me.key('Escape');
    await me.key('Enter');
    if (early) await me.type(early);
    await me.answer();
    await later();
    await me.all();
    await me.type(early ? ' out.' : 'We row out.');
    await me.key('Escape');
    await me.all();
    deepEqual([me.texts(), me.boxes()], [['Nets!', 'We row out.', 'The first boats go out.'], []]);
  }
});

test('the same over a text that is filled from a field', async (t) => {
  const me = await slow(t, [page()[0], { ...page()[1], binding: { field: 'intro', mode: 'text' } }]);
  await me.open('h1');
  await me.type('!');
  await me.key('Enter');
  await me.type('We row out.');
  await me.answer();
  deepEqual(me.boxes(), ['We row out.']);
  await me.key('Escape');
  await me.all();
  deepEqual(me.texts(), ['Nets!', 'We row out.', 'The first boats go out.']);
});

test('letters after Enter at the end of the title stay with it on a no', async (t) => {
  const me = await slow(t, page());
  await me.open('h1');
  await me.type('!');
  await me.key('Enter');
  await me.type('We row');
  me.fail('no');
  await me.answer();
  deepEqual([me.texts(), me.boxes()], [['Nets', 'The first boats go out.'], ['Nets!\nWe row']]);
});
