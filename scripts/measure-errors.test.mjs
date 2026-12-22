// LAB ONLY: brings out each error in the panels with the real BarkUI, and says what an author sees of it.
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { EDITOR, keyboard, until } from '../test-support/dev-editor-tab.mjs';
import { openPhotoTab } from '../test-support/photo-tab.mjs';

const P = '[data-slot=agility-block-inspector]', L = '.inspector [data-slot=agility-place-disclosure]';
const B = '#field-binding';
const row = (block, name, input, wrong, right, before) => ({ block, name, input, wrong, right, before });
const own = (block, name, wrong, right, before) => row(block, name, `${P} [data-block-type]:not([hidden]) [name="${name}"]`, wrong, right, before);
const place = (name, wrong, right) => row('h1', name, `${L} [name=${name}]`, wrong, right, 'layout');
const CASES = [
  own('h1', 'heading', ['', '   '], 'New title'), own('h1', 'level', ['9', ''], '2'), own('h1', 'anchor', ['a b', 's1', '#x'], 'here'),
  own('p1', 'text', ['', '  '], 'New words'),
  own('img', 'src', ['javascript:alert(1)', 'a b', ''], '/media/start-shape.png', 'address'), own('img', 'alt', ['', ' '], 'A shape'),
  own('a1', 'label', ['', ' '], 'Go'), own('a1', 'href', ['www.market', 'a b', 'https://a b.example', ''], '/map'),
  own('quote', 'quote', ['', ' '], 'Said'), own('note', 'body', ['', ' '], 'Body'),
  own('metric', 'metricFigure', ['', ' '], '9'), own('metric', 'metricLabel', ['', ' '], 'Nine'),
  own('list', 'list-item', ['', '-'], 'Seeds'), own('nested', 'list-item', ['', ' '], 'Seeds'),
  own('numbers', 'list-start', ['', '1.5'], '3'),
  own('form', 'form-title', ['', ' '], 'Signup'), own('form', 'form-intro', ['', ' '], 'Join'),
  place('row', ['0', ''], '2'), place('col', ['99', '', '20'], '2'), place('rowSpan', ['0', ''], '2'),
  place('colSpan', ['99', '', '24'], '3'), place('z', ['1.5', ''], '1'),
  row('img', 'focalX', `${L} [name=focalX]`, ['200', ''], '50', 'layout'),
  row('h1', 'field name', `${B} input[aria-label="Field name"]`, ['a b', 'summary', '9'], 'fresh'),
];
const read = (input) => `(() => { const input = document.querySelector(${JSON.stringify(input)});
  if (!input) return { missing: true, names: [...document.querySelectorAll('${P} [name]')].filter((n) => n.checkVisibility()).map((n) => n.name) };
  const field = input.closest('ui-field'), all = [...field.querySelectorAll('[data-slot=field-error]')];
  const ids = (input.getAttribute('aria-describedby') ?? '').split(/\\s+/);
  const seen = (n) => n.checkVisibility() && n.getBoundingClientRect().height > 0;
  return { red: input.hasAttribute('data-invalid'), aria: input.getAttribute('aria-invalid'),
    all: all.map((n) => ({ said: seen(n) ? n.innerText.trim() : '', open: !n.hidden, h: Math.round(n.getBoundingClientRect().height), text: n.textContent.trim().slice(0, 60),
      tied: ids.includes(n.id) && !!n.id, role: n.getAttribute('role'), owned: 'message' in n.dataset, parts: n.childNodes.length })) }; })()`;

const seed = (section) => {
  section.blocks.push({ id: 'form', type: 'form', title: 'Garden signup', intro: 'Join the garden day.' },
    { id: 'list', type: 'list', items: ['Plant seeds', 'Clean tools'] },
    { id: 'nested', type: 'list', items: [{ text: 'Tools', children: [{ type: 'list', items: ['Rake'] }] }] },
    { id: 'numbers', type: 'list', ordered: true, start: 1, items: ['One', 'Two'] },
    { id: 'quote', type: 'quote', text: 'A line' }, { id: 'note', type: 'callout', title: 'Note', text: 'A body' },
    { id: 'metric', type: 'metric', title: '4', text: 'Four' });
  for (const { places } of Object.values(section.layout.frames)) if (places) {
    let at = 60; for (const id of ['form', 'list', 'nested', 'numbers', 'quote', 'note', 'metric']) { places[id] = { area: [at, 1, at + 3, 9] }; at += 3; }
  }
};

for (const c of CASES) test(`${c.block} ${c.name}`, { timeout: 120000 }, async (t) => {
  const tab = await openPhotoTab(t, seed), { evaluate, send } = tab, { press } = keyboard(tab);
  const ids = await evaluate(`${EDITOR}.section.blocks.map((b) => b.id + ':' + b.type).join()`);
  await evaluate(`${EDITOR}.select(['${c.block}'])`); await sleep(300);
  if (c.before === 'layout') { await evaluate(`document.querySelector('.inspector [data-slot=agility-place-toggle] [data-slot=button]').click()`); await sleep(300); }
  if (c.before === 'address') { await evaluate(`document.querySelector('${P} ui-button[aria-label="Use a web address"] [data-slot=button]')?.click()`); await sleep(200); }
  const say = async (what) => { await sleep(350); t.diagnostic(`ROW ${JSON.stringify([c.block, c.name, what, await evaluate(read(c.input))])}`); };
  if ((await evaluate(read(c.input))).missing) { t.diagnostic(ids); return say('MISSING'); }
  const write = async (words) => {
    await evaluate(`(() => { const i = document.querySelector(${JSON.stringify(c.input)}); i.scrollIntoView({ block: 'center' }); i.focus(); i.select(); })()`);
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, commands: ['DeleteBackward'] });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace' });
    if (words) await send('Input.insertText', { text: words });
  };
  for (const words of c.wrong) {
    await write(words); await say(`typed ${JSON.stringify(words)}`);
    await press('Tab'); await say(`left ${JSON.stringify(words)}`);
    await evaluate(`document.querySelector(${JSON.stringify(c.input)})?.focus()`); await say(`back ${JSON.stringify(words)}`);
  }
  await write(c.right); await say('right, typed'); await press('Tab'); await sleep(600); await say('right, left');
  await write(c.wrong[0]); await press('Tab'); await say('wrong again');
});

test('picture', { timeout: 120000 }, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, select, choose, said } = tab, { press } = keyboard(tab);
  const input = `${P} [name=src]`;
  const say = async (what) => { await sleep(300); t.diagnostic(`ROW ${JSON.stringify(['img', 'picture', what, await evaluate(read(input)), await said()])}`); };
  await select('img'); await say('at first');
  const cut = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000)]);
  await choose('cut.jpg', cut); await until(async () => /cut/.test(await evaluate(`document.querySelector('${P}').textContent`)), 'an answer', 20000).catch(() => {});
  await say('a file that is no picture');
  await evaluate(`document.querySelector('${P} [name=alt]').focus()`); await say('then Alt text');
  await evaluate(`document.querySelector('${P} [name=src]').focus()`); await say('then the address');
  await choose('other.jpg', cut); await sleep(1500); await say('another such file');
  await evaluate(`${EDITOR}.select(['h1'])`); await sleep(300); await select('img'); await say('another block and back');
  await evaluate(`document.querySelector('${P} ui-button[aria-label="Use a web address"] [data-slot=button]')?.click()`); await say('Use a web address');
  const write = async (words) => { await evaluate(`(() => { const i = document.querySelector('${input}'); i.focus(); i.select(); })()`); await tab.send('Input.insertText', { text: words }); await press('Enter'); await sleep(1500); };
  await write('http://127.0.0.1:9/none.png'); await say('an address with no picture');
  await write('/media/start-shape.png'); await say('one that works');
  await write('http://127.0.0.1:9/none.png'); await say('no picture again');
  await evaluate(`document.querySelector('${P} [name=alt]').focus()`); await say('then Alt text');
});
