// Old pages keep a block's words under other names than new pages do. What is drawn as a block's words is what opens,
// and what is written reaches every reader it reached before, and leaves none with the old ones. Words nobody saw are
// not replaced in silence. A page is never changed by being opened. By mouse and by key through the editor itself, and
// in the panel; dev-old-words.test.mjs clicks in Chrome.
import { deepEqual, doesNotMatch, equal, match, notEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';
import { ALL, barkparkShows, BODIES, CASES, CLOSED, mainWrote, pageWith, shownBy } from '../test-support/old-words.mjs';
import { applyBlockPatch, decodeHistoryOp, encodeHistoryOp } from '../src/ops/patch-block.js';
import { createBlockInspector } from '../src/chrome/block-inspector.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { fieldsSaid, sayGone } from '../src/chrome/fields-said.js';
import { goneNotice } from '../src/chrome/inspector-notice.js';
import { sayKey } from '../src/element/key-note.js';
import { WRITE_AGAIN } from '../src/element/one-click-said.js';

const { document } = view;
const golden = JSON.parse(readFileSync(new URL('../goldens/place/01-barkpark-place.json', import.meta.url), 'utf8'));
const same = (/** @type {any} */ a, /** @type {any} */ b, /** @type {string} */ why) =>
  equal(JSON.stringify(a), JSON.stringify(b), why);

/** @param {any} t @param {any} section */
async function open(t, section) {
  const editor = /** @type {any} */ (document.createElement('bp-agility')), sent = /** @type {any[]} */ ([]);
  const { getComputedStyle } = view;
  editor.addEventListener('bp-agility:ops', (/** @type {any} */ ev) => sent.push(...ev.detail.ops));
  document.body.replaceChildren(editor);
  t.after(async () => {
    /** @type {any} */ (document.activeElement)?.blur();
    await quiet();
    view.getComputedStyle = getComputedStyle;
    editor.remove();
  });
  editor.section = structuredClone(section);
  await quiet();
  ok(editor.section, 'the page is open');
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  draw(view, canvas);
  const node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  const key = async (/** @type {string} */ name, props = {}) => {
    document.activeElement.dispatchEvent(
      new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...props }));
    await quiet();
  };
  const hand = mouse(view, quiet), finger = mouse(view, quiet, 'touch');
  const target = (/** @type {string} */ id) => node(id).querySelector('figcaption, blockquote p, a, p, h1, h2')
    ?? node(id).firstElementChild;
  const twice = async (/** @type {any} */ with_, /** @type {string} */ id) => {
    await with_.click(target(id), placeOf(canvas, id, 2));
    if (box(id)) return;
    target(id).dispatchEvent(new view.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    await quiet();
  };
  const box = (/** @type {string} */ id) => node(id)?.querySelector('[data-slot=agility-text]');
  const WAYS = /** @type {Record<string, (id: string) => Promise<void>>} */ ({
    click: (id) => hand.click(target(id), placeOf(canvas, id, 2)),
    Enter: async (id) => { editor.focusBlock(id); await quiet(); await key('Enter'); },
    'double-click': (id) => twice(hand, id),
    finger: (id) => twice(finger, id),
  });
  /** What an eye meets in the bar. */
  const seen = () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
    .filter((each) => !each.hidden).map((each) => each.textContent).join(' ');
  return { editor, sent, node, key, box, WAYS, seen,
    drawn: (/** @type {string} */ id) => target(id).textContent,
    async write(/** @type {string} */ id, /** @type {string} */ value) {
      const at = box(id);
      at.value = value;
      at.setSelectionRange(value.length, value.length);
      at.dispatchEvent(new view.InputEvent('input', { bubbles: true, inputType: 'insertText' }));
      await quiet();
    },
    block: (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ b) => b.id === id) };
}

test('a page Barkpark wrote: a click in its heading, or Enter, finds the words, and a letter is added', async (t) => {
  for (const way of ['click', 'Enter']) {
    const section = golden.before.blocks[0], me = await open(t, section);
    await me.WAYS[way]('kiln-heading');
    equal(me.box('kiln-heading').value, 'Kiln shelf samples', way);
    await me.write('kiln-heading', 'Kiln shelf samples!');
    await me.key('Escape');
    const want = structuredClone(section.blocks);
    want[0].text = 'Kiln shelf samples!';
    want[0].heading = 'Kiln shelf samples!';
    same(me.editor.section.blocks, want, way);
    me.editor.undo();
    await quiet();
    same(me.editor.section.blocks, section.blocks, `${way}: Undo`);
  }
});

const REPLACED = /^This text also had other words or formatting that the page didn’t show\. They were replaced\./;
const later = (ms = 90) => new Promise((done) => { setTimeout(done, ms); });
const note = (/** @type {any} */ me) => me.editor.querySelector('[data-slot=agility-key-note]')?.textContent ?? '';
/** The new words reach whoever they reached on main, and all of Agility's own readers; nobody has the old ones.
 * @param {any} block @param {string} field @param {string} words @param {any} now */
function reach(block, field, words, now) {
  const was = { ...block, ...mainWrote(block, field, words) };
  const [main, mine] = [was, now].map((one) => ({ ...shownBy(pageWith(one)), barkpark: barkparkShows(one) }));
  for (const [reader, shown] of Object.entries(mine)) {
    if (reader !== 'barkpark' || main.barkpark.includes(words)) ok(shown.includes(words), `${reader}: ${shown}`);
    ok(!/Hidden/.test(shown), `${reader} shows old words: ${shown}`);
    ok(!shown.replaceAll(words, '').includes('Old words'), `${reader} still has the old words: ${shown}`);
  }
  if (barkparkShows(block)) equal(mine.barkpark, words, 'Barkpark');
}

// One of each kind of text, by every way in. The panel's test below writes in every shape, by the same rules.
for (const name of ['heading in text and a list', 'paragraph in content, with a number in text',
  'quote in content, with an empty text', 'caption in text', 'button in text and label']) {
  const { block, drawn, after, field, unseen } = CASES[name];
  const oneClick = !/^(caption|button)/.test(name);
  test(`${name}: opens with what is drawn, and every reader has what is written`, async (t) => {
    const page = pageWith(block);
    for (const way of ['click', 'Enter', 'double-click', 'finger']) {
      if (way === 'click' && !oneClick) continue;
      const me = await open(t, page);
      equal(me.drawn('b'), drawn, `${way}: drawn`);
      await me.WAYS[way]('b');
      equal(me.box('b')?.value, drawn, `${way}: opened`);
      await me.key('Escape');
      same(me.editor.section, page, `${way}: opened and left`);
      deepEqual(me.sent, []);
      await me.WAYS[way]('b');
      await me.write('b', `${drawn}!`);
      await me.key('Escape');
      same(me.block('b'), { ...block, ...after(`${drawn}!`) }, `${way}: stored`);
      equal(me.drawn('b'), `${drawn}!`, `${way}: drawn after`);
      reach(block, field, `${drawn}!`, me.block('b'));
      await later();
      equal(REPLACED.test(note(me)), unseen, `${way}: ${note(me)}`);
      const written = structuredClone(me.editor.section);
      me.editor.undo();
      await quiet();
      same(me.editor.section, page, `${way}: Undo`);
      me.editor.redo();
      await quiet();
      same(me.editor.section, written, `${way}: Redo`);
      // The same edit, as an app that keeps the page itself gets it.
      const [op] = me.sent;
      const sent = applyBlockPatch(page, JSON.parse(JSON.stringify(op)));
      same(sent.section, written, `${way}: sent`);
      // Undo after a reload.
      const kept = decodeHistoryOp(JSON.parse(JSON.stringify(encodeHistoryOp(sent.inverse))));
      same(applyBlockPatch(sent.section, kept).section, page, `${way}: Undo after a reload`);
    }
  });

  test(`${name}: emptied, split, and changed by someone else`, async (t) => {
    const page = pageWith(block);
    const me = await open(t, page);
    await me.WAYS.Enter('b');
    await me.write('b', '');
    await me.key('Escape');
    // Words that can't be taken away stay; else none are left to come back from another key.
    const left = me.block('b');
    if (left && !name.startsWith('caption')) same(left, block, 'kept');
    else if (left) equal(me.drawn('b'), '', 'no caption');
    me.editor.undo();
    await quiet();
    same(me.editor.section, page, 'Undo');

    if (/^(heading|paragraph)/.test(name)) {
      const two = await open(t, page);
      await two.WAYS.Enter('b');
      two.box('b').setSelectionRange(3, 3);
      await two.key('Enter');
      if (name.startsWith('paragraph')) {
        equal(two.drawn('b'), drawn.slice(0, 3));
        const { blocks } = two.editor.section, at = blocks.findIndex((/** @type {any} */ b) => b.id === 'b');
        equal(blocks[at + 1].text, drawn.slice(3).trim());
      } else equal(two.drawn('b'), drawn);
    }

    const three = await open(t, page);
    three.editor.section = { ...page, blocks: page.blocks.map((/** @type {any} */ b) =>
      b.id === 'b' ? { ...b, ...after('From an agent') } : b) };
    await quiet();
    await three.WAYS.Enter('b');
    equal(three.box('b').value, 'From an agent');
  });
}

for (const name of ['heading with a list', 'caption with an object']) {
  const block = CLOSED[name];
  test(`${name}: opens nothing, and nothing is changed`, async (t) => {
    const page = pageWith(block);
    for (const way of ['click', 'Enter', 'double-click', 'finger']) {
      const me = await open(t, page);
      await me.WAYS[way]('b');
      equal(me.box('b') ?? null, null, way);
      same(me.editor.section, page, way);
      deepEqual(me.sent, []);
    }
  });
}

test('the panel shows the words that are drawn, and writes them where every reader has them', () => {
  for (const [name, { block, drawn, after, field }] of Object.entries({ ...CASES, ...BODIES })) {
    const calls = /** @type {any[]} */ ([]);
    const { panel, sync, submit } = createBlockInspector(document,
      { onPatch: (/** @type {any} */ op) => { calls.push(op); }, onShowBinding() {} });
    sync({ block });
    const input = /** @type {any} */ (panel.querySelector(`div[data-block-type]:not([hidden]) [name="${field}"]`));
    equal(input.value, drawn, name);
    equal(submit(), false, `${name}: nothing to apply`);
    input.value = `${drawn}!`;
    input.dispatchEvent(new view.Event('input', { bubbles: true }));
    ok(submit(), name);
    same(calls[0].set, after(`${drawn}!`), name);
    reach(block, field, `${drawn}!`, { ...block, ...calls[0].set });
  }
  for (const [name, block] of Object.entries(CLOSED)) {
    const { panel, sync } = createBlockInspector(document, { onPatch() {}, onShowBinding() {} });
    sync({ block });
    const group = panel.querySelector('div[data-block-type]:not([hidden])');
    const input = /** @type {any} */ (group?.querySelector(
      '[name=heading], [name=text], [name=quote], [name=caption], [name=label]'));
    ok(input.readOnly, `${name}: can’t be written here`);
    const note = input.closest('ui-field').querySelector('ui-field-description');
    deepEqual([note.hidden, /view-only here/.test(note.textContent)], [false, true], `${name}: and says so`);
  }
});

test('a box that opens empty over words the page doesn’t show says that they were replaced', async (t) => {
  for (const block of [{ type: 'heading', id: 'b', level: 2, heading: '', text: 'Hidden text' },
    { type: 'paragraph', id: 'b', text: '', content: [{ type: 'text', value: 'Hidden list' }] }]) {
    const me = await open(t, pageWith(block));
    await me.WAYS.Enter('b');
    equal(me.box('b').value, '');
    await me.write('b', 'First');
    await me.key('Escape');
    reach(block, block.type === 'heading' ? 'heading' : 'text', 'First', me.block('b'));
    await later();
    match(note(me), REPLACED);
    // Said once: what is replaced the next time was seen.
    await me.WAYS.Enter('b');
    await me.write('b', 'Second');
    await me.key('Escape');
    await later();
    doesNotMatch(note(me), REPLACED);
  }
});

test('a heading whose only words are an empty list opens empty, and takes words', async (t) => {
  for (const key of ['content', 'text']) {
    const block = { type: 'heading', id: 'b', level: 2, [key]: [] }, page = pageWith(block);
    for (const way of ['click', 'Enter']) {
      const me = await open(t, page);
      await me.WAYS[way]('b');
      equal(me.box('b')?.value, '', `${key}, ${way}`);
      await me.key('Escape');
      same(me.editor.section, page, 'left as it was');
      await me.WAYS[way]('b');
      await me.write('b', 'First');
      await me.key('Escape');
      equal(me.drawn('b'), 'First');
      reach(block, 'heading', 'First', me.block('b'));
      await later();
      doesNotMatch(note(me), REPLACED);
      me.editor.undo();
      await quiet();
      same(me.editor.section, page, 'Undo');
    }
  }
});

test('where only marks or a link went, the bar says so too', async (t) => {
  for (const run of [{ type: 'text', value: 'Old words', marks: [{ type: 'strong' }] },
    { type: 'link', href: 'https://example.org', children: [{ type: 'text', value: 'Old words' }] }]) {
    const me = await open(t, pageWith({ type: 'paragraph', id: 'b', text: 'Old words', content: [run] }));
    await me.WAYS.Enter('b');
    await me.write('b', 'Mine');
    await me.key('Escape');
    await later();
    equal(note(me), 'This text also had other words or formatting that the page didn’t show. They were replaced. '
      + 'Undo brings them back.');
  }
});

test('an app on contract 0.2 can’t take back a new field, so the edit is refused and the words stay', async (t) => {
  for (const [block, taken] of /** @type {[any, boolean][]} */ ([
    [{ type: 'heading', id: 'b', level: 2, text: 'Old words' }, false],
    [{ type: 'paragraph', id: 'b', content: 'Old words' }, false],
    [{ type: 'heading', id: 'b', level: 2, heading: 'Old words', text: 'Hidden text' }, true]])) {
    const page = pageWith(block), me = await open(t, page);
    const asked = /** @type {any[]} */ ([]);
    me.editor.contract = '0.2';
    me.editor.accept = async (/** @type {any} */ ops) => { asked.push(ops); return { rev: '2', field_revs: {} }; };
    await quiet();
    await me.WAYS.Enter('b');
    equal(me.box('b').value, 'Old words');
    await me.write('b', 'Mine');
    await me.key('Escape');
    await later();
    equal(REPLACED.test(note(me)), taken, note(me));
    if (taken) equal(me.drawn('b'), 'Mine');
    else {
      equal(me.box('b')?.value, 'Mine', 'the words stay in the box');
      same(me.editor.section, page, 'the page is as it was');
      deepEqual([me.sent, asked], [[], []], 'and the app was never asked');
    }
  }
});

test('Undo right after says nothing of words that were replaced: they are back', async (t) => {
  const page = pageWith({ type: 'heading', id: 'b', level: 2, heading: 'Old words', text: 'Hidden text' });
  for (const undo of ['the bar', 'the keys']) {
    const me = await open(t, page);
    await me.WAYS.Enter('b');
    await me.write('b', 'Mine');
    await me.key('Escape');
    if (undo === 'the bar') me.editor.undo();
    else await me.key('z', { ctrlKey: true });
    await quiet();
    same(me.editor.section, page, undo);
    await later();
    match(note(me), /^Undid/, undo);
  }
});

const HIDDEN = () => pageWith({ type: 'paragraph', id: 'b', text: 'Old words',
  content: [{ type: 'text', value: 'Hidden' }] });
/** An app that answers each edit when the test lets it. @param {any} me */
async function slow(me) {
  const asked = /** @type {any[]} */ ([]);
  me.editor.accept = () => new Promise((yes, no) => { asked.push({ yes: () => yes({ rev: '2' }), no }); });
  await quiet();
  return asked;
}

test('said as the edit is stored; the help for a text that opens next may take its place', async (t) => {
  const root = document.documentElement;
  t.after(() => { delete root.dataset.sheet; });
  for (const sheet of [false, true]) {
    if (sheet) root.dataset.sheet = '';
    for (const way of ['Escape', 'Enter', 'click']) {
      const me = await open(t, HIDDEN());
      await me.WAYS.Enter('b');
      await me.write('b', 'Mine');
      if (way === 'click') await me.WAYS.click('last'); else await me.key(way);
      const said = note(me);
      // Agility's own page says how a text ends only the first time.
      if (way === 'Escape' || sheet) match(said, REPLACED, way);
      else doesNotMatch(said, REPLACED, way);
      await later();
      equal(note(me), said, `${way}: nothing comes over it later`);
    }
  }
});

test('words that were not written are never covered', async (t) => {
  // The app answers, and takes no more: what was typed for the next text can't go in.
  const me = await open(t, HIDDEN()), asked = await slow(me);
  await me.WAYS.Enter('b');
  await me.write('b', 'Mine');
  await me.WAYS.click('last');
  for (const letter of 'my words') await me.key(letter);
  me.editor.toggleAttribute('readonly', true);
  asked[0].yes();
  await later(200);
  equal(me.drawn('b'), 'Mine');
  match(me.seen(), /Not written: “my words”/);
  doesNotMatch(me.seen(), REPLACED);

  // No app: Enter in a heading with a text right below it only saves, and a letter has nowhere to go.
  const two = await open(t,
    pageWith({ type: 'heading', id: 'b', level: 2, heading: 'Old words', text: 'Hidden text' }));
  await two.WAYS.Enter('b');
  await two.write('b', 'Mine');
  await two.key('Enter');
  match(note(two), REPLACED);
  await two.key('n');
  await later();
  match(note(two), /^“n” was not written/);

  // The app is slow, and the letter comes before its answer.
  const three = await open(t, HIDDEN()), waits = await slow(three);
  await three.WAYS.Enter('b');
  await three.write('b', 'Mine');
  await three.key('Escape');
  sayKey(three.editor.querySelector('[data-slot=agility-canvas]'), ...WRITE_AGAIN);
  waits[0].yes();
  await later();
  equal(three.drawn('b'), 'Mine');
  equal(note(three), WRITE_AGAIN[0]);

  // It was said before the edit.
  const four = await open(t, HIDDEN());
  await four.WAYS.Enter('b');
  sayKey(four.editor.querySelector('[data-slot=agility-canvas]'), ...WRITE_AGAIN);
  await four.write('b', 'Mine');
  await four.key('Escape');
  await later();
  equal(note(four), WRITE_AGAIN[0]);
});

for (const [name, tell, words] of /** @type {[string, (editor: any) => void, RegExp][]} */ ([
  ['words in the panel that are gone',
    (editor) => fieldsSaid(editor).gone(goneNotice('undo', 'Heading', ['My words'])),
    /words you hadn’t applied there are gone: My words/],
  ['words in the form that are gone', (editor) => sayGone(editor, 'My words', false),
    /words you hadn’t applied there are gone: My words/]])) {
  test(`the note about ${name} is not covered either`, async (t) => {
    const me = await open(t,
      pageWith({ type: 'heading', id: 'b', level: 2, heading: 'Old words', text: 'Hidden text' }));
    const shown = me.seen;
    me.editor.focusBlock('b');
    await quiet();
    tell(me.editor);
    await quiet();
    match(shown(), words);
    await me.key('Enter');
    await me.write('b', 'Mine');
    await me.key('Escape');
    equal(me.drawn('b'), 'Mine');
    match(shown(), words);
    await later();
    match(shown(), words, 'nor later');
  });
}

test('Undo while the text is open: the words are back, and nothing else is said', async (t) => {
  const page = HIDDEN();
  const ways = [() => open(t, page), () => own(t, [], /** @type {any} */ ({ section: page }))];
  for (const way of ways) {
    const me = /** @type {any} */ (await way());
    me.editor.focusBlock('b');
    await quiet();
    await me.key('Enter');
    const box = /** @type {any} */ (document.activeElement);
    equal(box.value, 'Old words');
    box.value = 'Mine';
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    me.editor.undo();
    await quiet();
    await me.settle?.();
    same(me.editor.section.blocks, page.blocks, 'Undo');
    match(note(me), /^Undid/);
    await later();
    match(note(me), /^Undid/, 'nor later');
  }
});

test('another page, or another edit, takes it away', async (t) => {
  const other = pageWith({ type: 'heading', id: 'b', level: 2, heading: 'From the app' });
  const edit = async () => {
    const me = await open(t, HIDDEN());
    await me.WAYS.Enter('b');
    await me.write('b', 'Mine');
    return me;
  };
  const after = await edit();
  await after.key('Escape');
  after.editor.section = other;
  await later();
  equal(note(after), '', 'right after');

  const during = await edit();
  during.editor.addEventListener('bp-agility:ops', () => { during.editor.section = other; }, { once: true });
  await during.key('Escape');
  await later();
  equal(note(during), '', 'as the app hears of the edit');

  const before = await edit(), asked = await slow(before);
  await before.key('Escape');
  before.editor.section = other;
  asked[0].yes();
  await later();
  equal(note(before), '', 'before the app has answered');

  const next = await edit();
  await next.key('Escape');
  match(note(next), REPLACED);
  ok(next.editor.apply({ op: 'patch-block', id: 'last', set: { text: 'Next' } }));
  await later();
  equal(note(next), '', 'Undo takes the next edit back first');

  const written = await edit();
  await written.key('Escape');
  await written.WAYS.Enter('last');
  await written.write('last', 'Next');
  await written.key('Escape');
  await later();
  equal(note(written), '', 'nor when it is written in the next text');
});

test('on Agility’s own page, after a click into the next text, it still goes with whatever comes next', async (t) => {
  const root = document.documentElement;
  root.dataset.sheet = '';
  t.after(() => { delete root.dataset.sheet; });
  const goes = /** @type {Record<string, (me: any) => unknown>} */ ({
    Undo: (me) => me.editor.undo(),
    'another edit': async (me) => { await me.write('last', 'Next'); await me.key('Escape'); },
    'another page': (me) => { me.editor.section = pageWith(); },
    'another block': (me) => me.editor.focusBlock('top'),
  });
  for (const [what, go] of Object.entries(goes)) {
    const page = HIDDEN(), me = await open(t, page);
    // The first text on this machine has the help.
    await me.WAYS.Enter('last');
    await me.key('Escape');
    await me.WAYS.click('b');
    await me.write('b', 'Mine');
    await me.WAYS.click('last');
    equal(me.box('last').value, 'Last', 'the next text is open');
    match(note(me), REPLACED);
    await later();
    match(note(me), REPLACED, 'and it stays');
    await go(me);
    await quiet();
    if (what !== 'Undo') { equal(note(me), '', what); continue; }
    match(note(me), /^Undid/);
    same(me.editor.section, page, what);
  }
});

test('it stands over the next text until something is written there', async (t) => {
  const root = document.documentElement, old = (/** @type {string} */ id) => ({ type: 'paragraph', id,
    text: 'Old words', content: [{ type: 'text', value: 'Hidden' }] });
  root.dataset.sheet = '';
  t.after(() => { delete root.dataset.sheet; });
  for (const way of ['click', 'Enter']) {
    const me = await open(t, pageWith(old('b'), old('c')));
    // The first text on this machine has the help.
    await me.WAYS.Enter('last');
    await me.key('Escape');
    const leave = async () => { if (way === 'click') await me.WAYS.click('last'); else await me.key('Enter'); };
    await me.WAYS.click('b');
    await me.write('b', 'Mine');
    await leave();
    const box = /** @type {any} */ (document.activeElement);
    equal(box.value, way === 'click' ? 'Last' : '', 'the next text is open');
    match(note(me), REPLACED, `${way}: nothing is written yet`);
    box.value = 'N';
    box.dispatchEvent(new view.InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    equal(note(me), '', `${way}: the first letter ends it`);
    await me.key('Escape');

    // Left without a letter, the next text takes nothing with it: this one is about another edit.
    await me.WAYS.click('c');
    await me.write('c', 'Mine too');
    await leave();
    await me.key('Escape');
    await later();
    match(note(me), REPLACED, `${way}: left without a letter`);
  }
});

test('with an app that answers later it is said with the answer, and not when that is a no', async (t) => {
  for (const yes of [true, false]) {
    const me = await open(t, HIDDEN()), asked = await slow(me);
    await me.WAYS.Enter('b');
    await me.write('b', 'Mine');
    await me.key('Escape');
    await later();
    doesNotMatch(note(me), REPLACED, 'nothing is stored yet');
    if (yes) asked[0].yes(); else asked[0].no(new Error('Declined'));
    await quiet();
    equal(REPLACED.test(note(me)), yes);
    equal(me.editor.section.blocks[1].text, yes ? 'Mine' : 'Old words');
  }
});

test('a step that comes in while the box is open doesn’t hide what is written in it', async (t) => {
  const steps = [['heading', { text: 'Old words' }, { heading: 'Theirs' }],
    ['heading', { content: 'Old words' }, { heading: 'Theirs' }],
    ['paragraph', { content: 'Old words' }, { text: 'Theirs' }],
    ['action', { title: 'Old words', href: 'https://example.org' }, { text: 'Theirs' }]];
  for (const [type, keys, set] of steps) {
    const block = { type, id: 'b', ...(type === 'heading' && { level: 2 }), .../** @type {any} */ (keys) };
    const me = await open(t, pageWith(block));
    await me.WAYS.Enter('b');
    await me.write('b', 'Mine');
    ok(me.editor.apply({ op: 'patch-block', id: 'b', set }), type);
    await quiet();
    equal(me.box('b').value, 'Mine', JSON.stringify([type, keys, me.block('b')]));
    const [own, theirs] = Object.entries(set)[0];
    await me.key('Escape');
    equal(me.block('b')[own], theirs, 'nobody’s words are written over yet');
    await me.key('Escape');
    equal(me.drawn('b'), 'Mine', JSON.stringify([type, keys, me.block('b')]));
  }
});

test('line breaks from another system are left as they are', async (t) => {
  for (const keys of [{ content: 'a\r\nb' }, { text: 'a\r\nb' }, { text: 'a\rb' }]) {
    const page = pageWith({ type: 'paragraph', id: 'b', ...keys }), me = await open(t, page);
    await me.WAYS.Enter('b');
    await me.key('Escape');
    same(me.editor.section, page, JSON.stringify(keys));
    deepEqual(me.sent, []);
  }
});

test('an op can write only where an old block has its words', () => {
  const page = pageWith({ type: 'heading', id: 'b', level: 2, heading: 'New' });
  for (const field of ['text', 'content', 'title', 'name']) {
    let code = '';
    try { applyBlockPatch(page, { op: 'patch-block', id: 'b', set: { [field]: 'Words' } }); }
    catch (/** @type {any} */ error) { ({ code } = error); }
    equal(code, 'field', field);
  }
});

test('every old shape, by every way in: a letter put in and taken away leaves it as it was', async (t) => {
  const ways = ['click', 'Enter', 'double-click', 'finger'];
  let opened = 0;
  const all = ways.flatMap((_, turn) => ALL.map((block, i) => ({ block, way: ways[(i + turn) % 4] })));
  // Four blocks to a page.
  for (let i = 0; i < all.length; i += 4) {
    const four = all.slice(i, i + 4), page = pageWith(...four.map(({ block }, n) => ({ ...block, id: `r${n}` })));
    const me = await open(t, page);
    for (const [n, { way }] of four.entries()) {
      const id = `r${n}`;
      await me.WAYS[way](id);
      const box = me.box(id);
      if (!box) continue;
      opened++;
      equal(box.value, me.box(id).value);
      const { value } = box;
      await me.write(id, `${value}x`);
      await me.write(id, value);
      await me.key('Escape');
      same(me.editor.section, page, `page ${i}, ${id}, ${way}: ${JSON.stringify(page.blocks)}`);
    }
    deepEqual(me.sent, []);
    me.editor.remove();
  }
  notEqual(opened, 0);
  t.diagnostic(`${opened} texts were opened`);
});

// Last: a panel listens to the document for good, and would slow every page after it.
test('the panel says it too, and only when words nobody saw are replaced', async (t) => {
  const prototype = /** @type {any} */ (view.HTMLElement.prototype);
  prototype.scrollIntoView = () => {};
  t.after(() => { delete prototype.scrollIntoView; });
  for (const [content, told] of /** @type {[string, boolean][]} */ ([['Hidden list', true], ['Old words', false]])) {
    const section = pageWith({ type: 'paragraph', id: 'b', text: 'Old words',
      content: [{ type: 'text', value: content }] });
    const me = await own(t,
      [{ id: 'block-inspector', mount: (ctx) => mountBlockInspector(ctx) }], /** @type {any} */ ({ section }));
    me.editor.focusBlock('b');
    await quiet();
    const group = document.querySelector('div[data-block-type=paragraph]');
    const input = /** @type {any} */ (group.querySelector('[name=text]'));
    equal(input.value, 'Old words');
    input.value = 'Mine';
    input.dispatchEvent(new view.Event('input', { bubbles: true }));
    /** @type {any} */ (document.querySelector('ui-button[aria-label=Apply] [data-slot=button]')).click();
    await later();
    equal(me.editor.section.blocks[1].text, 'Mine');
    equal(REPLACED.test(note(me)), told, `${content}: ${note(me)}`);
    await me.settle();
    if (!told) continue;
    // An app that says no, later: nothing was replaced.
    me.editor.section = section;
    await quiet();
    me.editor.accept = async () => { throw new Error('Declined'); };
    me.editor.focusBlock('b');
    await quiet();
    input.value = 'Mine';
    input.dispatchEvent(new view.Event('input', { bubbles: true }));
    /** @type {any} */ (document.querySelector('ui-button[aria-label=Apply] [data-slot=button]')).click();
    await later();
    equal(me.editor.section.blocks[1].text, 'Old words');
    doesNotMatch(note(me), REPLACED);
  }
});
