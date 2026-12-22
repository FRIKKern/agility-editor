// Every field in the panels that turns red says in words what is wrong, with the real BarkUI in a real Chrome: at once,
// after focus has moved, for a second and different error, and when an error that was put right comes back. The words
// are tied to the field for a screen reader. A picture that can't be used says why for as long as that is so.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { EDITOR, keyboard, until } from '../test-support/dev-editor-tab.mjs';
import { ALT, openPhotoTab, PANEL, query } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const options = { skip: !findChrome(), timeout: 200000 };
const GROUP = `${PANEL} [data-block-type]:not([hidden])`, LAYOUT = '.inspector [data-slot=agility-place-disclosure]';
const named = (/** @type {string} */ name) => `${GROUP} [name="${name}"]`;
const placed = (/** @type {string} */ name) => `${LAYOUT} [name=${name}]`;
const button = (/** @type {string} */ name) => `${PANEL} ui-button[aria-label="${name}"] [data-slot=button]`;
/** Block, field, what is typed and what must then be said, and words that are right.
 * @typedef {[string, string, [string, RegExp][], string]} Field */
const EMPTY = / cannot be empty\.$/;
/** @type {Field[]} */ const CONTENT = [
  ['h1', named('heading'), [['', EMPTY]], 'New title'],
  ['h1', named('level'), [['9', /1 to 6/], ['', /1 to 6/]], '2'],
  ['h1', named('anchor'), [['a b', /^Use letters, numbers/], ['s1', /^The page itself is #s1/]], 'here'],
  ['p1', named('text'), [['', EMPTY]], 'New words'],
  ['img', named('alt'), [['', EMPTY]], 'A shape'],
  ['a1', named('label'), [['', EMPTY]], 'Go'],
  ['a1', named('href'), [['www.market', /^Add https:/], ['https://a b.example', /spaces or typing/], ['', EMPTY]],
    '/map'],
];
/** @type {Field[]} */ const MADE = [
  ['nested', named('list-item'), [['', /^Enter item text or remove/]], 'Seeds'],
  ['numbers', named('list-start'), [['', /^Enter a whole start number/], ['1.5', /^Enter a whole start number/]], '3'],
  ['form', named('form-submit'), [['', EMPTY]], 'Send'],
  ['quote', named('quote'), [['', EMPTY]], 'Said'],
  ['note', named('body'), [['', EMPTY]], 'Body'],
  ['metric', named('metricFigure'), [['', EMPTY]], '9'],
];
/** @type {Field[]} */ const PLACE = [
  ['h1', placed('row'), [['0', /^Enter a whole row number/]], '2'],
  ['h1', placed('col'), [['99', /^Enter a whole column number/], ['24', /must fit within 24/]], '2'],
  ['h1', placed('colSpan'), [['99', /^Enter a whole column span/], ['', /^Enter a whole column span/]], '3'],
  ['h1', '#field-binding input[aria-label="Field name"]', [['a b', /^Start with a letter/]], 'fresh'],
];

/** What an author and a screen reader get of the errors at a field. @param {string} input */
const SEEN = (input) => `(() => { const input = ${query(input)}, field = input.closest('ui-field');
  const ids = (input.getAttribute('aria-describedby') ?? '').split(/\\s+/);
  const shown = [...field.querySelectorAll('[data-slot=field-error]')]
    .filter((n) => n.checkVisibility() && n.getBoundingClientRect().height > 0);
  return { red: input.hasAttribute('data-invalid'), said: shown.map((n) => n.innerText.trim()),
    tied: shown.every((n) => n.id && ids.includes(n.id)) }; })()`;

/** @param {any} section */
function seed(section) {
  const inner = { type: 'list', items: ['Rake'] };
  const more = [{ id: 'nested', type: 'list', items: [{ text: 'Tools', children: [inner] }] },
    { id: 'numbers', type: 'list', ordered: true, start: 1, items: ['One', 'Two'] },
    { id: 'form', type: 'form', title: 'Garden signup', submit: 'Join' },
    { id: 'quote', type: 'quote', text: 'A line' }, { id: 'note', type: 'callout', title: 'Note', text: 'A body' },
    { id: 'metric', type: 'metric', title: '4', text: 'Four' }];
  section.blocks.push(...more);
  for (const { places } of /** @type {any[]} */ (Object.values(section.layout.frames))) if (places)
    more.forEach(({ id }, i) => { places[id] = { area: [60 + i * 3, 1, 63 + i * 3, 9] }; });
}

for (const [name, fields] of Object.entries({ 'the first blocks': CONTENT, 'lists and other blocks': MADE,
  'place and field name': PLACE })) test(`each red field says why: ${name}`, options, async (t) => {
  const tab = await openPhotoTab(t, seed), { evaluate, send, settled } = tab, { press } = keyboard(tab);
  const write = async (/** @type {string} */ input, /** @type {string} */ words) => {
    await evaluate(`(() => { const input = ${query(input)};
      input.scrollIntoView({ block: 'center' }); input.focus(); input.select(); })()`);
    for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Backspace',
      code: 'Backspace', windowsVirtualKeyCode: 8, ...(type === 'rawKeyDown' && { commands: ['DeleteBackward'] }) });
    if (words) await send('Input.insertText', { text: words });
    await press('Tab');
    await sleep(250);
  };
  const wrong = [];
  for (const [block, input, errors, right] of fields) {
    await evaluate(`${EDITOR}.select([])`);
    await evaluate(`${EDITOR}.select(['${block}'])`);
    if (input.startsWith(LAYOUT) && await evaluate(`${query(LAYOUT)}.hidden`))
      await evaluate(`${query('.inspector [data-slot=agility-place-toggle] [data-slot=button]')}.click()`);
    await until(() => evaluate(`!!${query(input)}?.checkVisibility()`), `${input} of ${block}`);
    const look = async (/** @type {string} */ when, /** @type {RegExp | null} */ want) => {
      const { red, said, tied } = await evaluate(SEEN(input));
      const good = want ? red && said.length === 1 && want.test(said[0]) && tied : !red && !said.length;
      if (!good) wrong.push(`${block} ${input.split(' ').at(-1)}, ${when}: ${JSON.stringify({ red, said, tied })}`);
    };
    for (const [words, why] of errors) {
      await write(input, words);
      await look(JSON.stringify(words), why);
      await evaluate(`${query(input)}.focus()`);
      await sleep(150);
      await look(`${JSON.stringify(words)}, back in the field`, why);
    }
    await write(input, right);
    await settled();
    await look('put right', null);
    await write(input, errors[0][0]);
    await look('wrong again', errors[0][1]);
    await write(input, right);
    await settled();
  }
  assert.deepEqual(wrong, []);
});

test('a picture that cannot be used says why until something else is chosen', options, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, select, choose, send, settled } = tab, { press } = keyboard(tab);
  const input = named('src'), wrong = [];
  const look = async (/** @type {string} */ when, /** @type {RegExp | null} */ want) => {
    const { said, tied } = await evaluate(SEEN(input));
    if (want ? said.length !== 1 || !want.test(said[0]) || !tied : said.length)
      wrong.push(`${when}: ${JSON.stringify({ said, tied })}`);
  };
  /** Focus goes to the description, to the address and back, as a reading author's does.
   * @param {string} when @param {RegExp} want */
  const stays = async (when, want) => {
    await until(async () => (await evaluate(SEEN(input))).said.length, when, 20000).catch(() => {});
    await look(when, want);
    for (const [name, to] of [['in the description', ALT], ['in the address', input], ['in the description', ALT]]) {
      await evaluate(`${query(to)}.focus()`);
      await sleep(200);
      await look(`${when}, then ${name}`, want);
    }
  };
  await select('img');
  await choose('cut.jpg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000)]));
  await stays('a file that is no picture', /^“cut\.jpg” could not be opened/);
  const address = async (/** @type {string} */ words) => {
    if (await evaluate(`!!${query(button('Use a web address'))}?.checkVisibility()`))
      await evaluate(`${query(button('Use a web address'))}.click()`);
    await evaluate(`${query(input)}.focus(); ${query(input)}.select()`);
    await send('Input.insertText', { text: words });
    await press('Enter');
    await settled();
    await sleep(400);
  };
  await address('http://127.0.0.1:9/none.png');
  await stays('an address with no picture', /^No image could be loaded/);
  await address('/media/start-shape.png');
  await look('one that works', null);
  await address('http://127.0.0.1:9/none.png');
  await stays('no picture again', /^No image could be loaded/);
  assert.deepEqual(wrong, []);
});

for (const width of [1440, 390]) for (const scheme of /** @type {const} */ (['light', 'dark']))
  test(`a list item that needs words, ${width} ${scheme}`, options, async (t) => {
    const { evaluate, send, shot } = await openPhotoTab(t, seed, width, scheme), input = named('list-item');
    await evaluate(`${EDITOR}.select(['nested'])`);
    await until(() => evaluate(`!!${query(input)}?.checkVisibility()`), 'the item');
    await evaluate(`${query(input)}.focus(); ${query(input)}.select()`);
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace',
      windowsVirtualKeyCode: 8, commands: ['DeleteBackward'] });
    await sleep(300);
    await evaluate(`${query(input)}.scrollIntoView({ block: 'center' })`);
    await shot('error-words');
    assert.deepEqual((await evaluate(SEEN(input))).said, ['Enter item text or remove this item.']);
  });
