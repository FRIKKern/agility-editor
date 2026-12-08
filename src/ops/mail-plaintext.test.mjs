import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMailPlainText } from './mail-plaintext.js';

const guide = 'https://example.invalid/guide';
const directions = 'http://example.invalid/directions';
const contact = 'mailto:team@example.invalid';

test('renders the title, preheader, sections and canonical blocks in reader order', () => {
  const document = Object.freeze({
    title: 'Workshop notes',
    preheader: 'Get ready.',
    sections: [{ title: 'Before you arrive', blocks: [
      { type: 'heading', heading: 'What to bring' },
      { type: 'paragraph', text: 'Bring a pen.' },
      { type: 'list', ordered: true, attrs: { start: 2 }, items: ['Notebook', { type: 'list-item', blocks: [
        { type: 'paragraph', text: 'Supplies' },
        { type: 'list', items: ['Pencil', 'Ruler'] },
      ] }] },
      { type: 'quote', text: 'Leave room\nfor sketches.', attribution: 'From the handbook' },
      { type: 'divider' },
    ] }, { type: 'section', blocks: [
      { type: 'figure', child: { alt: 'Venue map', src: guide }, caption: 'Enter from the courtyard.' },
      { type: 'card', slots: { title: 'Tickets', body: 'Registration is open.',
        media: { alt: 'Entrance sign' }, action: { label: 'See directions', href: directions } } },
      { type: 'cta', label: 'Get the guide', href: guide },
    ] }],
  });
  const expected = [
    'Workshop notes', 'Get ready.', 'Before you arrive', 'What to bring', 'Bring a pen.',
    '2. Notebook\n3. Supplies\n   - Pencil\n   - Ruler',
    '> Leave room\n> for sketches.\n> From the handbook',
    '---', 'Venue map\nEnter from the courtyard.',
    'Tickets\nRegistration is open.\nEntrance sign\nSee directions [1]',
    'Get the guide [2]', `Links:\n[1] ${directions}\n[2] ${guide}`,
  ].join('\n\n');
  const result = renderMailPlainText(document);
  assert.deepEqual(result, { surface: 'email', text: expected,
    footnotes: [{ number: 1, url: directions }, { number: 2, url: guide }],
    lineCount: expected.split('\n').length });
});

test('Document Fields resolve in nested slots with authored fallbacks', () => {
  const result = renderMailPlainText({
    fields: { title: 'Field notes', offer: { count: 0, active: false, photo: { alt: 'Room from the entrance' },
      destination: guide, story: { blocks: [{ type: 'paragraph', content: [
        'See the ', { type: 'text', text: 'schedule', marks: [{ type: 'link', attrs: { href: directions } }] }, '.',
      ] }] } } },
    blocks: [
      { type: 'heading', text: 'Draft heading', binding: { field: 'offer.count', fallback: 'Count unavailable' } },
      { type: 'paragraph', binding: { field: 'offer.active', fallback: 'Unknown' } },
      { type: 'paragraph', binding: { field: 'offer.story', mode: 'rich' } },
      { type: 'paragraph', text: 'Draft copy', binding: { field: 'offer.copy', fallback: 'Wait for updates.' } },
      { type: 'paragraph', text: 'Authored copy', binding: { field: 'offer.notes' } },
      { type: 'card', media: { alt: 'Draft image', binding: { field: 'offer.photo', mode: 'media' } },
        action: { text: 'Open the guide', href: directions, binding: { field: 'offer.destination', mode: 'link' } } },
      { type: 'image', fallback: { alt: 'Floor plan' } },
      { type: 'figure', caption: 'Decorative image', child: { alt: '' }, fallback: { alt: 'Draft alt' } },
      { type: 'button', content: 'Write to us', binding: { field: 'offer.email', fallback: contact } },
    ],
  });
  assert.deepEqual(result.text.split('\n\n'), [
    'Field notes', '0', 'false', 'See the schedule [1].', 'Wait for updates.', 'Authored copy',
    'Room from the entrance\nOpen the guide [2]', 'Floor plan', 'Decorative image', 'Write to us [3]',
    `Links:\n[1] ${directions}\n[2] ${guide}\n[3] ${contact}`,
  ]);
});

test('normalizes the surface alias and uses preheader metadata from a portable envelope', () => {
  const envelope = { version: 1, doc: { blocks: [
    { type: 'paragraph', binding: { field: 'message.details' } },
  ] }, values: { message: { details: 'Program details.' } },
  surfaces: { web: {}, mail: { preheader: 'From the legacy profile.' } } };
  const legacy = renderMailPlainText(envelope, { surface: 'mail' });
  assert.deepEqual(legacy, { surface: 'email', text: 'From the legacy profile.\n\nProgram details.',
    footnotes: [], lineCount: 3 });
  assert.match(renderMailPlainText(envelope, { preheader: 'Preview copy.' }).text, /^Preview copy\./);
  assert.throws(() => renderMailPlainText(envelope, /** @type {any} */ ({ surface: 'web' })), RangeError);
});

test('numbers unique URLs by first occurrence and retains the first spelling', () => {
  const first = 'HTTPS://EXAMPLE.INVALID:443/guide';
  const result = renderMailPlainText({ blocks: [
    { type: 'action', label: 'Start', href: first },
    { type: 'paragraph', runs: ['Read ', { type: 'link', text: 'the guide ', href: guide }, 'or ',
      { type: 'text', text: 'write', marks: [{ type: 'link', href: contact }] }, '.'] },
    { type: 'cta', href: guide },
    { type: 'button', text: 'Section', url: guide + '#schedule' },
  ] });
  assert.equal(result.text, [
    'Start [1]', 'Read the guide [1] or write [2].', '[1]', 'Section [3]',
    `Links:\n[1] ${first}\n[2] ${contact}\n[3] ${guide}#schedule`,
  ].join('\n\n'));
  assert.deepEqual(result.footnotes, [
    { number: 1, url: first }, { number: 2, url: contact }, { number: 3, url: guide + '#schedule' },
  ]);
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.footnotes));
  assert.ok(result.footnotes.every(Object.isFrozen));
});

test('omits unsafe, ambiguous and malformed link targets while keeping their labels', () => {
  const targets = ['JaVaScRiPt:run()', 'data:text/html,run()', 'tel:12345', '/relative', '//example.invalid/route',
    'https:example.invalid', 'mailto:', 'mailto://example.invalid',
    ' https://example.invalid', 'https://example.invalid/a b', 'https://example.invalid/%',
    'https://example.invalid/%00', 'https://person@example.invalid/', 'java\r\nscript:run()',
    `${contact}?subject=one%0d%0aBcc:two`, 'https://example.invalid/\u0000', 'https://example.invalid/\u202e'];
  const blocks = targets.map((href) => ({ type: 'cta', label: 'Read more', href }));
  const result = renderMailPlainText({ blocks: [...blocks,
    { type: 'cta', content: 'javascript:run()' },
    { type: 'cta', label: 'Bound action', href: guide, binding: { field: 'destination' } },
  ], fields: { destination: 'data:text/html,run()' } });
  assert.deepEqual(result.text.split('\n\n'), [...targets.map(() => 'Read more'), 'Bound action']);
  assert.deepEqual(result.footnotes, []);
});

test('wraps words, quotes, lists and long URLs within 72 columns in either newline mode', () => {
  const indivisible = '𐐷'.repeat(145);
  const url = 'https://example.invalid/' + 'route'.repeat(42) + '?ref=z';
  const sentence = 'Copy follows regular word breaks in the message. '.repeat(5).trim();
  const document = { blocks: [
    { type: 'paragraph', text: 'x'.repeat(72) + ' y' },
    { type: 'paragraph', text: indivisible },
    { type: 'paragraph', text: 'Line one\r\n\rLine two\nLine three\u2028Line four\u0000!' },
    { type: 'quote', text: sentence },
    { type: 'list', items: [sentence] },
    { type: 'cta', label: 'Open the route', href: url },
  ] };
  const local = renderMailPlainText(document, { newline: 'lf' });
  const wire = renderMailPlainText(document, { newline: 'CRLF' });
  const lines = local.text.split('\n');
  assert.ok(lines.every((line) => [...line].length <= 72 && !/\s$/u.test(line)));
  assert.doesNotMatch(local.text, /[\ud800-\udfff]/u);
  assert.equal(wire.text, lines.join('\r\n'));
  assert.equal(wire.lineCount, lines.length);
  const [boundary, token, first, rest, quote, list] = local.text.split('\n\n', 6);
  assert.equal(boundary, 'x'.repeat(72) + '\ny');
  assert.equal(token.replace(/\n/g, ''), indivisible);
  assert.equal(first, 'Line one');
  assert.equal(rest, 'Line two\nLine three\nLine four !');
  assert.ok(quote.split('\n').every((line) => line.startsWith('> ')));
  assert.match(list, /^- [^\n]+\n {2}\S/);
  const [, wrappedUrl] = local.text.split('Links:\n[1] ');
  assert.equal(wrappedUrl.replace(/\n {4}/g, ''), url);
  assert.equal(wire.footnotes[0].url, url);
});

test('treats empty documents as an empty frozen body', () => {
  const result = renderMailPlainText({ type: 'section', blocks: [] });
  assert.deepEqual(result, { surface: 'email', text: '', footnotes: [], lineCount: 0 });
  assert.throws(() => renderMailPlainText({ title: 'Missing the block list' }), /blocks or sections/);
});

test('refuses accessors at any depth without calling getters', () => {
  const get = () => assert.fail('getter was called');
  const accessor = (key) => Object.defineProperty({}, key, { get, enumerable: true });
  const indexed = Object.defineProperty([{}], 0, { get });
  const dataError = /expected an own data property/;
  assert.throws(() => renderMailPlainText(accessor('blocks')), dataError);
  assert.throws(() => renderMailPlainText({ blocks: indexed }), dataError);
  assert.throws(() => renderMailPlainText({ blocks: [{ type: 'cta', attrs: accessor('href') }] }), dataError);
  assert.throws(() => renderMailPlainText({ blocks: [], fields: { offer: accessor('title') } }), dataError);
  assert.throws(() => renderMailPlainText({ blocks: [] }, accessor('newline')), dataError);
});

test('ignores inherited properties on ordinary objects and accepts null-prototype records', () => {
  const title = 'Itinerary';
  const inherited = Object.create(null);
  for (const key of ['href', 'preheader', 'text']) {
    inherited[key] = { get: () => assert.fail(`read inherited ${key}`), configurable: true };
  }
  const document = Object.assign(Object.create(null), {
    title, surfaces: false, fields: Object.create(null),
    blocks: [{ type: 'heading', heading: 'First stop' }, { type: 'cta', label: 'No destination' }],
  });
  Object.defineProperties(Object.prototype, inherited);
  let result;
  try { result = renderMailPlainText(document); } finally {
    for (const key of Object.keys(inherited)) delete Object.prototype[key];
  }
  assert.equal(result.text, `${title}\n\nFirst stop\n\nNo destination`);
});

test('refuses custom prototypes and sparse arrays even when they could supply the missing value', () => {
  const get = () => assert.fail('inherited getter was called');
  const prototype = Object.defineProperty({}, 'text', { get });
  const inheritedBlock = Object.create(prototype);
  const inheritedSlot = Object.create(Array.prototype, { 0: { get } });
  const sparse = new Array(1);
  const altered = Object.setPrototypeOf(new Array(1), inheritedSlot);
  const extraKey = Object.assign(new Array(1), { other: 'Not an array slot' });
  assert.throws(() => renderMailPlainText({ blocks: [inheritedBlock] }), /expected plain data/);
  assert.throws(() => renderMailPlainText({ blocks: altered }), /expected plain data/);
  assert.throws(() => renderMailPlainText({ blocks: [{ type: 'list', items: sparse }] }), /expected a dense array/);
  assert.throws(() => renderMailPlainText({ blocks: extraKey }), /expected an own data property/);
});

test('rejects cycles and unsafe field paths while allowing a shared subtree', () => {
  const block = { type: 'paragraph', text: 'Repeat' };
  assert.equal(renderMailPlainText({ blocks: [block, block] }).text, 'Repeat\n\nRepeat');
  const cycle = [];
  cycle.push(cycle);
  assert.throws(() => renderMailPlainText({ blocks: cycle }), /cyclic data/);
  const binding = { type: 'paragraph', binding: { field: 'story' } };
  assert.throws(() => renderMailPlainText({ blocks: [binding], fields: { story: { blocks: [binding] } } }),
    /cyclic Document Field binding/);
  const unsafe = { binding: { field: '__proto__.text' } };
  assert.throws(() => renderMailPlainText({ blocks: [unsafe] }), /safe Document Field/);
});
