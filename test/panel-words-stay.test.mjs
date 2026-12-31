// Words in the panel's fields that aren't in the page yet, when their block is changed in another way than by Undo or
// deletion: the author writes in the same text on the page, an agent changes the block, or the host locks the page
// (docs/TEXT-OWNER.md). The words stay in the field, or the page names them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { fits } from '../src/chrome/block-inspector-kept.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { REPLACED } from '../src/chrome/form-said.js';
import { mountPictureDrop } from '../src/element/picture-drop.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';
import { PIXEL } from '../test-support/picture-panel.mjs';

const doc = view.document, SAID = shortOf(REPLACED), PANEL = '[data-slot=agility-block-inspector]';
const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector },
  { id: 'binding', mount({ editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];
const TITLE = 'Lamp notes', BAD = 'opening hours', MINE = 'Words from the panel';
const question = (/** @type {string} */ id, /** @type {string} */ prompt) => ({ id, type: 'text', prompt });
const blocks = () => /** @type {any[]} */ ([{ id: 'h1', type: 'heading', level: 1, heading: TITLE },
  { id: 'p1', type: 'paragraph', text: 'The lamp stands here.' },
  { id: 'li', type: 'list', ordered: true, start: 1, items: ['Oil', 'Wick'] },
  { id: 'go', type: 'action', label: 'Read on', href: 'https://example.org/' },
  { id: 'photo', type: 'figure', src: '/a.png', alt: 'A shape', caption: 'Dusk' },
  { id: 'h2', type: 'heading', level: 2, heading: 'Second' },
  { id: 'fo', type: 'form', title: 'Ask us', intro: 'Hello', submitLabel: 'Send',
    questions: [question('q1', 'Name'), question('q2', 'Town')] }]);
const section = (/** @type {any[]} */ more = []) => {
  const all = [...blocks(), ...more];
  return { type: 'section', id: 's1', blocks: all, layout: { mode: 'place', article: true, compactOrder: 'article',
    grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: { wide: { cols: 24, ref: true,
      places: Object.fromEntries(all.map(({ id }, i) => [id, { area: [i * 2 + 1, 5, i * 2 + 3, 21] }])) } } } };
};
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });

/** The page with its panel, an author, and an agent that the page hears of as from the server.
 * @param {import('node:test').TestContext} t @param {any[]} [more] blocks at the end */
async function page(t, more) {
  /** @type {any[]} */ const changes = [];
  /** @type {any} */ let live;
  Object.assign(view, { EventSource: class {
    constructor(/** @type {string} */ url) {
      live = this;
      const after = Number(new URL(url, 'https://example.org').searchParams.get('after'));
      setTimeout(() => { for (const each of changes) if (Number(each.rev) > after) this.tell(each); });
    }
    tell(/** @type {any} */ change) { if (!this.shut) this.onmessage?.({ data: JSON.stringify(change) }); }
    close() { this.shut = true; }
  } });
  t.after(() => { Reflect.deleteProperty(view, 'EventSource'); });
  const me = await own(t, PANELS, /** @type {any} */ ({ section: section(more), watch: true })), { editor } = me;
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const block = (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ each) => each.id === id);
  const boxes = () => /** @type {HTMLInputElement[]} */ (
    [...doc.querySelectorAll(`${PANEL} :is(input, textarea)[name]`)].filter((each) => !each.closest('[hidden]')));
  const field = (/** @type {string} */ name, i = 0) => boxes().filter((each) => each.name === name)[i];
  const it = { ...me, canvas, block, boxes, field,
    async leave() { /** @type {HTMLElement | null} */ (doc.activeElement)?.blur(); await quiet(); },
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); },
    async write(/** @type {string} */ name, /** @type {string} */ value, i = 0) {
      const input = field(name, i);
      input.focus();
      input.value = value;
      input.dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    },
    async press(/** @type {string} */ label) {
      await it.leave();
      /** @type {HTMLElement} */ ([...doc.querySelectorAll(`ui-button[aria-label="${label}"] [data-slot=button]`)]
        .find((each) => !each.closest('[hidden]'))).click();
      await quiet();
    },
    /** The author writes in the text on the page itself. */
    async onPage(/** @type {string} */ id, /** @type {string} */ words) {
      canvas.querySelector(`[data-block-id=${id}]`).focus();
      await quiet();
      if (doc.activeElement) await me.key('Enter');
      const at = me.box();
      if (!at || !canvas.contains(at) || at.localName !== 'textarea') return false;
      at.setSelectionRange(at.value.length, at.value.length);
      await me.type(words);
      await me.key('Escape');
      await later();
      return true;
    },
    agent: (/** @type {string} */ id, /** @type {any} */ set) => it.elsewhere({ op: 'patch-block', id, set }, (all) => {
      Object.assign(all.find((/** @type {any} */ each) => each.id === id), set);
    }),
    gone: (/** @type {string} */ id) => it.elsewhere({ op: 'remove-block', id }, (all, section) => {
      all.splice(all.findIndex((/** @type {any} */ each) => each.id === id), 1);
      delete section.layout.frames.wide.places[id];
    }),
    /** @param {any} patch @param {(blocks: any[], section: any) => void} store */
    async elsewhere(patch, store) {
      await me.settle();
      const prevRev = me.version();
      me.elsewhere(({ section }) => store(section.blocks, section));
      const change = { prevRev, rev: me.version(), actor: 'agent', start: false, patch };
      changes.push(change);
      live.tell(change);
      await later();
    },
    async lock(/** @type {boolean} */ on) { editor.readOnly = on; await quiet(); },
    /** Presses the canvas as a hand that takes the focus from the field first. */
    async down() {
      canvas.dispatchEvent(new view.Event('pointerdown', { bubbles: true }));
      await it.leave();
    },
    async up() {
      canvas.dispatchEvent(new view.Event('pointerup', { bubbles: true }));
      await later();
    },
    shown: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')].filter((each) => !each.hidden)
      .map((each) => each.textContent).join(' '),
  };
  return it;
}
/** @typedef {Awaited<ReturnType<typeof page>>} Me */

/** One field that can't be applied holds back what the author wrote in another. @type {[string, string, string,
 *   string, string, string][]} the block, what is wrong where, what is right there, and the field with the words */
const HELD = [['h1', 'anchor', BAD, 'opening-hours', 'heading', 'heading'],
  ['go', 'href', 'www example no', 'https://example.com/', 'label', 'label'],
  ['photo', 'src', 'not an address', 'https://example.com/b.png', 'caption', 'caption']];

/** @param {Me} me @param {typeof HELD[number]} held */
async function hold(me, [id, bad, wrong, , name]) {
  await me.choose(id);
  await me.write(bad, wrong);
  await me.write(name, MINE);
  await me.leave();
  assert.notEqual(me.block(id)[name], MINE, 'it waits for the other field');
}

for (const held of HELD) {
  const [id, bad, wrong, right, name] = held;
  for (const [who, change] of /** @type {[string, (me: Me) => Promise<unknown>][]} */ ([
    ['the author writes in the same text on the page', async (me) => {
      assert.ok(await me.onPage(id, ' xy'), 'the text opens');
    }],
    ['an agent changes the same words', (me) => me.agent(id, { [name]: 'Theirs' })],
    ['an agent changes them while another block is chosen', async (me) => {
      await me.choose('p1');
      await me.agent(id, { [name]: 'Theirs' });
      await me.choose(id);
    }]])) {
    test(`${id}, ${who}: the words stay in ${name}, and are told of when they replace the change`, async (t) => {
      const me = await page(t);
      await hold(me, held);
      await change(me);
      const theirs = me.block(id)[name];
      assert.match(theirs, / xy$|^Theirs$/);
      assert.deepEqual([me.field(bad).value, me.field(name).value], [wrong, MINE]);
      assert.ok(me.warns(), 'leaving asks');
      await me.choose('h2');
      await me.choose(id);
      assert.deepEqual([me.field(bad).value, me.field(name).value], [wrong, MINE], 'also after another block');
      assert.doesNotMatch(me.shown(), /replaced|gone/);
      await me.write(bad, right);
      await me.leave();
      assert.equal(me.block(id)[name], MINE);
      await later();
      assert.match(me.shown(), new RegExp(SAID));
      await me.press('Undo');
      assert.equal(me.block(id)[name], theirs, 'one Undo brings the change back');
      await me.settle();
    });
  }
  test(`${id}, an agent changes the field that can’t be applied: the author’s words stay there`, async (t) => {
    const me = await page(t), theirs = { h1: 'theirs', go: 'https://agent.org/', photo: '/theirs.png' }[id];
    await hold(me, held);
    await me.agent(id, { [bad]: theirs });
    assert.equal(me.block(id)[bad], theirs);
    assert.deepEqual([me.field(bad).value, me.field(name).value], [wrong, MINE]);
    await me.write(bad, right);
    await me.leave();
    await later();
    assert.equal(me.block(id)[bad], right);
    assert.match(me.shown(), new RegExp(SAID));
    await me.settle();
  });
}

test('the bar goes on saying it when the author then changes a part that nobody else had changed', async (t) => {
  const me = await page(t);
  await hold(me, HELD[0]);
  await me.agent('h1', { heading: 'Theirs' });
  await me.write('anchor', 'opening-hours');
  await me.leave();
  await later();
  assert.match(me.shown(), new RegExp(SAID));
  await me.write('anchor', 'other-hours');
  await me.leave();
  assert.deepEqual([me.block('h1').heading, me.block('h1').anchor], [MINE, 'other-hours']);
  assert.match(me.shown(), new RegExp(SAID), 'the words that replaced the change are still there');
  await me.settle();
});

test('nothing is said when the words replace nobody’s', async (t) => {
  for (const change of [{ heading: MINE }, { level: 3 }]) {
    const me = await page(t);
    await hold(me, HELD[0]);
    await me.agent('h1', change);
    await me.write('anchor', 'opening-hours');
    await me.leave();
    await later();
    assert.deepEqual([me.block('h1').heading, me.block('h1').anchor, me.block('h1').level],
      [MINE, 'opening-hours', change.level ?? 1]);
    assert.doesNotMatch(me.shown(), /replaced/);
    await me.settle();
  }
});

test('a picture that is dropped on the block goes before an address begun earlier', async (t) => {
  const me = await page(t), { Image, createImageBitmap } = view, was = view.HTMLCanvasElement.prototype.getContext;
  t.after(() => {
    Object.assign(view, { Image, createImageBitmap });
    view.HTMLCanvasElement.prototype.getContext = was;
    for (const name of ['CSS', 'DataTransfer']) Reflect.deleteProperty(view, name);
  });
  /** @type {File[]} */ const files = [];
  Object.assign(view, { CSS: globalThis.CSS, createImageBitmap: async () => ({ width: 4000, height: 3000, close() {} }),
    Image: class extends view.EventTarget { decode() { return Promise.resolve(); } },
    DataTransfer: class { items = { add: (/** @type {File} */ one) => files.push(one) }; files = files; } });
  view.HTMLCanvasElement.prototype.getContext = /** @type {any} */ (() => null);
  mountPictureDrop(doc, me.editor);
  await me.choose('photo');
  await me.write('src', 'not an address');
  await me.leave();
  const input = doc.querySelector(`${PANEL} input[type=file]`);
  Object.defineProperty(input, 'files', { configurable: true, get: () => files, set() {} });
  const one = new view.File([PIXEL], 'pixel.png', { type: 'image/png' });
  const drop = new view.Event('drop', { bubbles: true, cancelable: true });
  Object.assign(drop, { dataTransfer: { types: ['Files'], items: [{ kind: 'file' }], files: [one] }, clientY: 0 });
  me.canvas.querySelector('[data-block-id=photo] img').dispatchEvent(drop);
  for (let n = 0; n < 100 && !/^data:/.test(me.block('photo').src); n++) await later();
  assert.match(me.block('photo').src, /^data:/);
  assert.doesNotMatch(me.field('src').value, /not an address/);
  await me.write('alt', 'What it shows');
  await me.leave();
  assert.equal(me.block('photo').alt, 'What it shows');
  await me.settle();
});

test('what is applied is shown as it is stored, and nothing is left to apply', async (t) => {
  const me = await page(t);
  await me.choose('h1');
  await me.write('level', '03');
  await me.leave();
  assert.deepEqual([me.block('h1').level, me.field('level').value], [3, '3']);
  await me.settle();
  assert.ok(!me.warns());
});

const ITEMS = ['Oil', 'Wick', 'Match'], ASKED = [question('q1', 'Agent'), question('q2', 'Town'),
  question('q3', 'Street')];
/** @param {Me} me */
async function list(me) {
  await me.choose('li');
  await me.write('list-start', '');
  await me.write('list-item', 'Whale oil');
  await me.leave();
}
/** @param {Me} me */
async function form(me) {
  await me.choose('fo');
  await me.write('form-label-0', '');
  await me.write('form-label-1', 'Village');
  await me.write('form-title', 'Ask me');
  await me.leave();
}
const COLLECTIONS = /** @type {[string, (me: Me) => Promise<void>, any, (me: Me) => string[], string[]][]} */ ([
  ['li', list, { items: ITEMS }, (me) => [me.field('list-start'), me.field('list-item'), me.field('list-item', 1)]
    .map(({ value }) => value), ['', 'Whale oil', 'Wick']],
  ['fo', form, { questions: ASKED, title: 'Theirs' }, (me) => ['form-title', 'form-label-0', 'form-label-1']
    .map((name) => me.field(name).value), ['Ask me', '', 'Village']]]);
for (const [id, write, theirs, seen, mine] of COLLECTIONS) {
  for (const [when, go] of /** @type {[string, (me: Me) => Promise<unknown>][]} */ ([
    ['', async (me) => { await write(me); await me.agent(id, theirs); }],
    [' while the author is still in the field', async (me) => {
      await write(me);
      const name = id === 'li' ? 'list-start' : 'form-label-0';
      me.field(name).focus();
      await me.agent(id, theirs);
      assert.notDeepEqual(me.block(id), { ...me.block(id), ...theirs }, 'it waits until the field is left');
      await me.leave();
      await later(60);
    }],
    [' after another block was chosen', async (me) => {
      await write(me);
      await me.choose('p1');
      await me.agent(id, theirs);
      assert.ok(me.warns(), 'leaving asks');
      await me.choose(id);
    }]])) {
    test(`${id}, an agent changes it${when}: the author’s words stay`, async (t) => {
      const me = await page(t);
      await go(me);
      assert.deepEqual(me.block(id), { ...me.block(id), ...theirs }, 'the change is in the page');
      assert.deepEqual(seen(me), mine);
      assert.ok(me.warns(), 'leaving asks');
      if (id === 'li') await me.write('list-start', '4');
      else await me.write('form-label-0', 'Your name');
      await me.leave();
      await later();
      const now = me.block(id);
      if (id === 'li') assert.deepEqual([now.start, now.items], [4, ['Whale oil', 'Wick']]);
      else assert.deepEqual([now.title, now.questions.map((/** @type {any} */ each) => [each.id, each.prompt])],
        ['Ask me', [['q1', 'Your name'], ['q2', 'Village']]]);
      assert.match(me.shown(), new RegExp(SAID));
      await me.press('Undo');
      assert.deepEqual(me.block(id), { ...me.block(id), ...theirs }, 'one Undo brings the change back');
      await me.settle();
    });
  }

  test(`${id}, the host locks the page, another block is chosen, and it is opened again: they are there`, async (t) => {
    const me = await page(t);
    await write(me);
    if (id === 'li') await me.write('list-start', '1');
    else await me.write('form-label-0', 'Your name');
    await me.lock(true);
    await me.leave();
    await me.choose('p1');
    assert.ok(me.warns(), 'leaving asks');
    await me.lock(false);
    await me.choose(id);
    assert.deepEqual(seen(me), id === 'li' ? ['1', 'Whale oil', 'Wick'] : ['Ask me', 'Your name', 'Village']);
    await me.press('Apply');
    if (id === 'li') assert.deepEqual(me.block(id).items, ['Whale oil', 'Wick']);
    else assert.equal(me.block(id).questions[1].prompt, 'Village');
    assert.doesNotMatch(me.shown(), /replaced/);
    await me.settle();
  });
}

test('a question is put first by somebody else: the author’s words go to the ones they were written for', async (t) => {
  const me = await page(t);
  await form(me);
  await me.agent('fo', { questions: [question('q0', 'Theirs'), question('q1', 'Name'), question('q2', 'Town')] });
  await me.write('form-label-0', 'Your name');
  await me.leave();
  await later();
  assert.deepEqual(me.block('fo').questions.map((/** @type {any} */ each) => [each.id, each.prompt]),
    [['q1', 'Your name'], ['q2', 'Village']]);
  assert.match(me.shown(), new RegExp(SAID));
  await me.press('Undo');
  assert.equal(me.block('fo').questions[0].prompt, 'Theirs');
  await me.settle();
});

test('the author takes their change back: the rows somebody else has changed since are not replaced', async (t) => {
  const me = await page(t);
  await list(me);
  await me.agent('li', { items: ITEMS });
  await me.write('list-item', 'Oil');
  await me.write('list-start', '1');
  await me.leave();
  await later();
  assert.deepEqual(me.block('li').items, ITEMS);
  assert.deepEqual(me.boxes().map(({ value }) => value), ['1', ...ITEMS], 'and the panel shows them');
  await me.choose('fo');
  await me.write('form-label-0', '');
  await me.leave();
  await me.agent('fo', { questions: ASKED });
  await me.write('form-label-0', 'Name');
  await me.leave();
  await later();
  assert.deepEqual(me.block('fo').questions, ASKED);
  assert.deepEqual([0, 1, 2].map((n) => me.field(`form-label-${n}`).value), ['Agent', 'Town', 'Street']);
  assert.doesNotMatch(me.shown(), /replaced/);
  await me.settle();
  assert.ok(!me.warns(), 'nothing is left');
});

/** The author takes their change back and goes on, letter by letter, before the panel has shown the new rows.
 * @type {[string, string, any, (me: Me) => Promise<void>, (me: Me) => Promise<void>, string[]][]} */
const GOES_ON = [
  ['li', 'in another item', { items: ['Oil', 'Agent wick', 'Agent third'] }, async (me) => {
    await me.write('list-start', '');
    await me.write('list-item', 'Oil x');
  }, async (me) => {
    await me.write('list-item', 'Oil');
    await me.write('list-item', 'My wick', 1);
    await me.write('list-start', '1');
  }, ['Oil', 'My wick']],
  ['li', 'in the same item', { items: ['Agent', 'Wick', 'Third'] }, async (me) => {
    await me.write('list-start', '');
    await me.write('list-item', 'Oil x');
  }, async (me) => {
    for (const value of ['Oil ', 'Oil', 'Oil ', 'Oil lamp']) await me.write('list-item', value);
    await me.write('list-start', '2');
  }, ['Oil lamp', 'Wick']],
  ['li', 'past the agent’s own word', { items: ['Oil y', 'Wick'] }, async (me) => {
    await me.write('list-start', '');
    await me.write('list-item', 'Oil x');
  }, async (me) => {
    for (const value of ['Oil ', 'Oil y', 'Oil yard']) await me.write('list-item', value);
    await me.write('list-start', '1');
  }, ['Oil yard', 'Wick']],
  ['fo', 'in the same question', { questions: ASKED }, (me) => me.write('form-label-0', ''), async (me) => {
    for (const value of ['Nam', 'Name', 'Name?']) await me.write('form-label-0', value);
  }, ['Name?', 'Town']],
  ['fo', 'in two questions', { questions: ASKED }, async (me) => {
    await me.write('form-label-0', '');
    await me.write('form-label-1', 'Town x');
  }, async (me) => {
    await me.write('form-label-1', 'Town');
    await me.write('form-label-0', 'Name');
    await me.write('form-label-1', 'Town hall');
  }, ['Name', 'Town hall']],
  ['fo', 'in another question', { questions: ASKED }, (me) => me.write('form-label-0', ''), async (me) => {
    await me.write('form-label-0', 'Name');
    await me.write('form-label-1', 'Village');
  }, ['Name', 'Village']]];
for (const [id, where, theirs, begin, goOn, mine] of GOES_ON) for (const away of [false, true]) {
  test(`${id}, the author’s change is taken back, and they go on ${where}${away ? ', after another block' : ''}: `
    + 'the rows that replace somebody else’s are told of', async (t) => {
    const me = await page(t);
    await me.choose(id);
    await begin(me);
    await me.leave();
    if (away) await me.choose('p1');
    await me.agent(id, theirs);
    if (away) await me.choose(id);
    await goOn(me);
    await me.leave();
    await later();
    const { items, questions } = me.block(id);
    assert.deepEqual(items ?? questions.map((/** @type {any} */ each) => each.prompt), mine);
    assert.match(me.shown(), new RegExp(SAID));
    await me.press('Undo');
    assert.deepEqual(me.block(id), { ...me.block(id), ...theirs }, 'one Undo brings the change back');
    await me.settle();
  });
}

test('the author writes in an item what somebody else has put there: nobody’s words are replaced', async (t) => {
  for (const inside of [true, false]) {
    const me = await page(t);
    await list(me);
    await me.agent('li', { items: ['Oil y', 'Wick'] });
    await me.write('list-item', 'Oil y');
    if (inside) me.field('list-item', 1).focus();
    else await me.leave();
    await later();
    await me.write('list-item', 'My wick', 1);
    await me.write('list-start', '1');
    await me.leave();
    await later();
    assert.deepEqual(me.block('li').items, ['Oil y', 'My wick']);
    assert.doesNotMatch(me.shown(), /replaced/);
    await me.settle();
  }
});

/** Somebody else's step, as an app puts it in: also while the author is in the field.
 * @param {Me} me @param {string} id @param {any} set */
async function step(me, id, set) {
  assert.ok(me.editor.apply({ op: 'patch-block', id, set }, 'Theirs'));
  await quiet();
}
/** Letter by letter. @param {Me} me @param {string} name @param {string[]} all @param {number} [i] */
async function each(me, name, all, i = 0) { for (const value of all) await me.write(name, value, i); }
/** How the author ends it. @type {[string, (me: Me) => Promise<void>][]} */
const ENDS = [['the field is left', (me) => me.leave()], ['Escape', (me) => me.key('Escape')]];
/** @param {Me} me @param {string} id @param {any} theirs what one Undo brings back */
async function told(me, id, theirs) {
  await later();
  assert.match(me.shown(), new RegExp(SAID));
  await me.press('Undo');
  assert.deepEqual(me.block(id), { ...me.block(id), ...theirs });
  await me.settle();
}
/** @param {Me} me */
async function silent(me) {
  await later();
  assert.doesNotMatch(me.shown(), new RegExp(SAID));
  await me.settle();
}

const PAST = [['Lamp', 'Lamp post'], ['Lamp', 'Lam', 'La', 'L', '', 'D', 'Door']];
for (const [how, end] of ENDS) for (const past of PAST) {
  const last = /** @type {string} */ (past.at(-1));
  test(`somebody else writes “Lamp”, and the author types past it to “${last}”, ${how}: they are told`, async (t) => {
    const me = await page(t);
    await me.choose('h1');
    await me.write('heading', 'Lam');
    await step(me, 'h1', { heading: 'Lamp' });
    await each(me, 'heading', past);
    await end(me);
    assert.equal(me.block('h1').heading, last);
    await told(me, 'h1', { heading: 'Lamp' });
  });
  test(`“Lamp” comes when the field says it already, and the author types on to “${last}”, ${how}`, async (t) => {
    const me = await page(t);
    await me.choose('h1');
    await me.write('heading', 'Lamp');
    await step(me, 'h1', { heading: 'Lamp' });
    await each(me, 'heading', past.slice(1));
    await end(me);
    assert.equal(me.block('h1').heading, last);
    await told(me, 'h1', { heading: 'Lamp' });
  });
}

test('“Lamp” comes while it waits in the field for another one, and the author types on later', async (t) => {
  for (const away of [false, true]) {
    const me = await page(t);
    await me.choose('h1');
    await me.write('anchor', BAD);
    await me.write('heading', 'Lamp');
    await me.leave();
    if (away) await me.choose('p1');
    await me.agent('h1', { heading: 'Lamp' });
    if (away) await me.choose('h1');
    await me.write('heading', 'Lamp post');
    await me.write('anchor', 'opening-hours');
    await me.leave();
    assert.deepEqual([me.block('h1').heading, me.block('h1').anchor], ['Lamp post', 'opening-hours']);
    await told(me, 'h1', { heading: 'Lamp' });
  }
});

test('an app that refuses the words: the author is told all the same when they go in', async (t) => {
  const me = await page(t), { editor } = me;
  await me.choose('h1');
  await me.write('heading', 'Lam');
  await step(me, 'h1', { heading: 'Lamp' });
  Object.defineProperty(editor, 'apply', { configurable: true, value: () => false });
  await me.write('heading', 'Lamp post');
  await me.key('Enter');
  Reflect.deleteProperty(editor, 'apply');
  assert.equal(me.block('h1').heading, 'Lamp');
  await each(me, 'heading', ['Lamp', 'Lamp pos']);
  await me.key('Enter');
  assert.equal(me.block('h1').heading, 'Lamp pos');
  await told(me, 'h1', { heading: 'Lamp' });
});

test('an app that takes its time to answer: somebody else’s change is told of after a no, and the author’s own words '
  + 'are not after a yes', async (t) => {
  for (const [id, name, first, last, theirs, more] of /** @type {[string, string, string, string, any, string][]} */ ([
    ['h1', 'heading', 'Lamp post', 'Lamp posts', { heading: 'Lamp' }, 'Mine and more'],
    ['li', 'list-item', 'Oil yard', 'Oil yards', { items: ['Oil y', 'Wick'] }, 'Mine and more'],
    ['fo', 'form-title', 'Lamp post', 'Lamp posts', { title: 'Lamp' }, 'Mine and more']])) {
    for (const yes of [false, true]) await t.test(`${name}, ${yes ? 'yes' : 'no'}`, async (s) => {
      const me = await page(s), { editor } = me;
      /** @type {(() => void) | undefined} */ let answer;
      const slow = () => {
        editor.accept = () => new Promise((done, refuse) => {
          answer = () => yes ? done({ rev: '77' }) : refuse(new Error('No room'));
        });
      };
      await me.choose(id);
      if (yes) {
        slow();
        await me.write(name, 'Mine');
      } else {
        await me.write(name, 'x');
        await step(me, id, theirs);
        slow();
        await me.write(name, first);
      }
      me.field(name).dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await quiet();
      assert.ok(answer, 'the app is asked');
      // The author writes on before the answer.
      await me.write(name, yes ? 'Mine and' : last);
      answer();
      await later();
      editor.accept = null;
      await me.write(name, yes ? more : last);
      await me.leave();
      await later();
      assert.match(JSON.stringify(me.block(id)), new RegExp(`"${yes ? more : last}"`));
      if (yes) await silent(me);
      else await told(me, id, theirs);
    });
  }
});

test('nothing is said of the author’s own words: after Enter, after Undo, in another heading, or written before',
  async (t) => {
    const ways = /** @type {[string, (me: Me) => Promise<unknown>, string][]} */ ([
      ['Enter, then typing on', async (me) => {
        await me.write('heading', 'Lamp');
        await me.key('Enter');
        assert.equal(me.block('h1').heading, 'Lamp');
        await each(me, 'heading', ['Lamp p', 'Lamp', 'Lamp post']);
      }, 'Lamp post'],
      ['the author presses Undo, sees theirs, and types over it', async (me) => {
        await me.write('heading', 'Mine');
        await step(me, 'h1', { heading: 'Lamp' });
        await me.write('heading', 'Door');
        await me.leave();
        await later();
        assert.match(me.shown(), new RegExp(SAID));
        await me.press('Undo');
        assert.equal(me.field('heading').value, 'Lamp');
        await later();
        assert.doesNotMatch(me.shown(), new RegExp(SAID));
        await each(me, 'heading', ['Lamp p', 'Lamp post']);
      }, 'Lamp post'],
      ['theirs comes to a field the author hasn’t changed', async (me) => {
        await each(me, 'heading', ['x', TITLE]);
        await step(me, 'h1', { heading: 'Lamp' });
        assert.equal(me.field('heading').value, 'Lamp');
        await me.write('heading', 'Lamp post');
      }, 'Lamp post'],
      ['their word is written, the field is left, and it is changed later', async (me) => {
        await me.write('heading', 'Lam');
        await step(me, 'h1', { heading: 'Lamp' });
        await me.write('heading', 'Lamp');
        await me.leave();
        await me.write('heading', 'Lamp post');
      }, 'Lamp post'],
      ['the author types past their word, and then on in the other heading', async (me) => {
        await me.write('heading', 'Lam');
        await step(me, 'h1', { heading: 'Lamp' });
        await me.write('heading', 'Lamp');
        await me.choose('h2');
        await me.write('heading', 'Second one');
        await me.leave();
        assert.equal(me.block('h2').heading, 'Second one');
      }, 'Lamp']]);
    for (const [what, go, end] of ways) await t.test(what, async (s) => {
      const me = await page(s);
      await me.choose('h1');
      await go(me);
      await me.leave();
      assert.equal(me.block('h1').heading, end);
      await silent(me);
    });
  });

for (const last of ['Oil x', 'Oil']) for (const away of [false, true]) {
  test(`somebody else’s “Oil y” is written, then another box, then “${last}”${away ? ', left in between' : ''}: `
    + 'the author’s word stands, and they are told', async (t) => {
    const me = await page(t);
    await me.choose('li');
    await me.write('list-start', '');
    await me.write('list-item', 'Oil x');
    if (away) await me.leave();
    await step(me, 'li', { items: ['Oil y', 'Wick'] });
    await each(me, 'list-item', ['Oil ', 'Oil y']);
    me.field('list-item', 1).focus();
    await later();
    await me.write('list-item', last);
    await me.write('list-start', '1');
    await me.leave();
    await later();
    assert.deepEqual(me.block('li').items, [last, 'Wick']);
    await told(me, 'li', { items: ['Oil y', 'Wick'] });
  });
}

test('the same in a form: their word in one question, on to another, and back to the first word', async (t) => {
  const theirs = [question('q1', 'Agent'), question('q2', 'Town')];
  // The app takes the step that changes nothing, or refuses it.
  for (const takes of [true, false]) for (const last of ['Agents', 'Name']) {
    await t.test(`“${last}”, ${takes ? 'taken' : 'refused'}`, async (s) => {
      const me = await page(s);
      await me.choose('fo');
      await me.write('form-label-0', 'Agen');
      await step(me, 'fo', { questions: theirs });
      await me.write('form-label-0', 'Agent');
      if (!takes) Object.defineProperty(me.editor, 'apply', { configurable: true, value: () => false });
      me.field('form-label-1').focus();
      await later();
      await me.write('form-label-0', last);
      if (!takes) Reflect.deleteProperty(me.editor, 'apply');
      await me.leave();
      await later();
      assert.deepEqual(me.block('fo').questions.map((/** @type {any} */ one) => one.prompt), [last, 'Town']);
      await told(me, 'fo', { questions: theirs });
    });
  }
});

test('an app says yes late to another part of a list or a form: the author is told of theirs all the same', async (t) => {
  for (const [id, first, back, theirs, other, more, prompts] of /** @type {[string, [string, string], string, any,
    [string, string], [string, string], string[]][]} */ ([
    ['li', ['list-item', 'Oil x'], 'Oil', { items: ['Oil y', 'Wick'] }, ['list-start', '5'], ['list-item', 'My wick'],
      ['Oil', 'My wick']],
    ['fo', ['form-label-0', 'Agen'], 'Name', { questions: [question('q1', 'Agent'), question('q2', 'Town')] },
      ['form-title', 'Lamp'], ['form-label-1', 'Village'], ['Name', 'Village']]])) await t.test(id, async (s) => {
    const me = await page(s), { editor } = me;
    /** @type {(() => void) | undefined} */ let yes;
    await me.choose(id);
    await me.write(...first);
    await step(me, id, theirs);
    await me.write(first[0], back);
    editor.accept = () => new Promise((done) => { yes = () => done({ rev: '77' }); });
    await me.write(...other);
    me.field(other[0]).dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await quiet();
    assert.ok(yes, 'the app is asked');
    await me.write(...more, id === 'li' ? 1 : 0);
    yes();
    await later();
    editor.accept = null;
    await me.leave();
    await later();
    const { items, questions } = me.block(id);
    assert.deepEqual(items ?? questions.map((/** @type {any} */ one) => one.prompt), prompts);
    await told(me, id, theirs);
  });
});

test('the list shows theirs again when another part of it goes in: what is written over it then isn’t told', async (t) => {
  const me = await page(t);
  await me.choose('li');
  await me.write('list-item', 'Oil x');
  await step(me, 'li', { items: ['Oil y', 'Wick'] });
  await me.write('list-item', 'Oil');
  await me.write('list-start', '5');
  await me.key('Enter');
  assert.equal(me.field('list-item').value, 'Oil y');
  await me.write('list-item', 'Door');
  await me.leave();
  assert.deepEqual(me.block('li').items, ['Door', 'Wick']);
  await silent(me);
});

/** Two parts that hold others. @type {[string, string, string, string, string, any][]} */
const ROWS = [['li', 'list-item', 'Oil x', 'Oil', 'Door', { items: ['Oil y', 'Wick'] }],
  ['fo', 'form-label-0', 'Agen', 'Name', 'Door', { questions: [question('q1', 'Agent'), question('q2', 'Town')] }]];
for (const [id, name, first, back, last, theirs] of ROWS) {
  /** @type {[string, (me: Me) => Promise<void>][]} */ const ways = [
    ['theirs comes after it', async (me) => { await me.write(name, back); await step(me, id, theirs); }],
    ['the author leaves', async (me) => {
      await step(me, id, theirs);
      await me.write(name, back);
      await me.leave();
      await later();
    }],
    ['the author goes straight to another block and comes back', async (me) => {
      await step(me, id, theirs);
      await me.write(name, back);
      await me.choose('p1');
      await me.choose(id);
    }]];
  for (const [how, go] of ways) test(`${id}, a change is taken back, ${how}: theirs is shown, and typing over it isn’t told`,
    async (t) => {
      const me = await page(t);
      await me.choose(id);
      await me.write(name, first);
      await go(me);
      assert.equal(me.field(name).value, id === 'li' ? 'Oil y' : 'Agent');
      await me.write(name, last);
      await me.leave();
      assert.match(JSON.stringify(me.block(id)), /"Door"/);
      await silent(me);
    });
}

test('a question is changed back, somebody else changes a part the form doesn’t show, and the author writes on: '
  + 'they are told', async (t) => {
  const me = await page(t), theirs = { questions: [question('q1', 'Agent'), question('q2', 'Town')] };
  await me.choose('fo');
  await me.write('form-label-0', 'Agen');
  await step(me, 'fo', theirs);
  await me.write('form-label-0', 'Name');
  await step(me, 'fo', { description: 'Theirs' });
  assert.equal(me.field('form-label-0').value, 'Name', 'the rows stay as they are');
  await me.write('form-label-0', 'Name?');
  await me.leave();
  assert.deepEqual(me.block('fo').questions, [question('q1', 'Name?'), question('q2', 'Town')]);
  await told(me, 'fo', theirs);
});

test('the form shows theirs again when somebody else changes its title: what is written over it then isn’t told',
  async (t) => {
    const me = await page(t);
    await me.choose('fo');
    await me.write('form-label-0', 'Agen');
    await step(me, 'fo', { questions: [question('q1', 'Agent'), question('q2', 'Town')] });
    await me.write('form-label-0', 'Name');
    await step(me, 'fo', { title: 'Theirs' });
    assert.equal(me.field('form-label-0').value, 'Agent');
    await me.write('form-label-0', 'Door');
    await me.leave();
    assert.equal(me.block('fo').questions[0].prompt, 'Door');
    await silent(me);
  });

test('a change is taken back in a form that keeps other words, and it is opened again: theirs is shown, and typing over '
  + 'it isn’t told', async (t) => {
  for (const unseen of [false, true]) {
    const me = await page(t);
    await me.choose('fo');
    await me.write('form-submit', '');
    await me.write('form-label-0', 'Agen');
    await step(me, 'fo', { questions: [question('q1', 'Agent'), question('q2', 'Town')] });
    await me.write('form-label-0', 'Name');
    await me.choose('p1');
    if (unseen) await step(me, 'fo', { description: 'Theirs' });
    await me.choose('fo');
    assert.equal(me.field('form-submit').value, '');
    assert.equal(me.field('form-label-0').value, 'Agent');
    await me.write('form-label-0', 'Door');
    await me.write('form-submit', 'Post');
    await me.leave();
    assert.equal(me.block('fo').questions[0].prompt, 'Door');
    await silent(me);
  }
});

test('their word is written in a list, the list is left, and it is changed later: nothing is said', async (t) => {
  const me = await page(t);
  await me.choose('li');
  await me.write('list-item', 'Oil x');
  await step(me, 'li', { items: ['Oil y', 'Wick'] });
  await me.write('list-item', 'Oil y');
  await me.leave();
  await later();
  await me.write('list-item', 'Oil yard');
  await me.leave();
  assert.deepEqual(me.block('li').items, ['Oil yard', 'Wick']);
  await silent(me);
});

test('a list is left with the caret in it for another list, whose words wait over somebody else’s change: told',
  async (t) => {
    const me = await page(t, [{ id: 'l2', type: 'list', ordered: true, start: 1, items: ['Tar', 'Rope'] }]);
    const theirs = { items: ['Oil y', 'Wick'] };
    await me.choose('li');
    await me.write('list-start', '');
    await me.write('list-item', 'Oil x');
    await step(me, 'li', theirs);
    await me.choose('l2');
    await me.write('list-item', 'Tar x');
    await step(me, 'l2', { items: ['Tar y', 'Rope'] });
    await me.write('list-item', 'Tar');
    const caret = me.field('list-item');
    await me.choose('li');
    assert.ok(!caret.isConnected, 'the other list is shown');
    // As Chrome does when a field with the caret is taken out of the page. jsdom sends nothing then.
    caret.dispatchEvent(new view.FocusEvent('focusout', { bubbles: true }));
    await later();
    await me.write('list-start', '1');
    await me.leave();
    assert.deepEqual(me.block('li').items, ['Oil x', 'Wick']);
    await told(me, 'li', theirs);
  });

test('another window has the focus for a moment: the author is still in the field, and is told', async (t) => {
  const me = await page(t);
  await me.choose('h1');
  await me.write('heading', 'Lam');
  await step(me, 'h1', { heading: 'Lamp' });
  await me.write('heading', 'Lamp');
  me.field('heading').dispatchEvent(new view.Event('focusout', { bubbles: true }));
  await me.write('heading', 'Lamp post');
  await me.leave();
  await told(me, 'h1', { heading: 'Lamp' });
});

test('one field goes in from the closed line: a change to another one is told of, its own words aren’t', async (t) => {
  const closed = (/** @type {Me} */ me) => me.field('heading').closest(PANEL)?.setAttribute('data-line', 'wide');
  await t.test('the other', async (s) => {
    const me = await page(s);
    await me.choose('h1');
    closed(me);
    await me.write('anchor', BAD);
    await step(me, 'h1', { anchor: 'theirs' });
    await me.write('heading', 'Door');
    await me.key('Enter');
    assert.deepEqual([me.block('h1').heading, me.block('h1').anchor], ['Door', 'theirs']);
    await me.write('anchor', 'mine');
    await me.leave();
    assert.equal(me.block('h1').anchor, 'mine');
    await told(me, 'h1', { anchor: 'theirs' });
  });
  await t.test('its own, after a late yes', async (s) => {
    const me = await page(s), { editor } = me;
    /** @type {(() => void) | undefined} */ let yes;
    await me.choose('h1');
    closed(me);
    await me.write('anchor', BAD);
    editor.accept = () => new Promise((done) => { yes = () => done({ rev: '77' }); });
    await me.write('heading', 'Door');
    me.field('heading').dispatchEvent(
      new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await quiet();
    assert.ok(yes, 'the app is asked');
    await me.write('heading', 'Doors');
    yes();
    await later();
    editor.accept = null;
    await me.write('heading', 'Doorstep');
    await me.key('Enter');
    assert.equal(me.block('h1').heading, 'Doorstep');
    await silent(me);
  });
});

test('their word is written in a list, and the start number goes in before the author types on: they are told', async (t) => {
  const me = await page(t);
  await me.choose('li');
  await me.write('list-item', 'Oil x');
  await step(me, 'li', { items: ['Oil y', 'Wick'] });
  await me.write('list-item', 'Oil y');
  await me.write('list-start', '5');
  await later(1); // The list hears in a `setTimeout` that the author went on to another box (inspector-rows.js).
  await me.write('list-item', 'Oil yard');
  await me.leave();
  assert.deepEqual([me.block('li').items, me.block('li').start], [['Oil yard', 'Wick'], 5]);
  await told(me, 'li', { items: ['Oil y', 'Wick'] });
});

test('words on their way from one heading don’t count as the author’s in the next', async (t) => {
  const me = await page(t), { editor } = me;
  /** @type {(() => void) | undefined} */ let yes;
  await me.choose('h1');
  editor.accept = () => new Promise((done) => { yes = () => done({ rev: '77' }); });
  await me.write('heading', 'Door');
  await me.choose('h2');
  assert.ok(yes, 'the app is asked');
  yes();
  await later();
  editor.accept = null;
  await me.write('heading', 'Do');
  await step(me, 'h2', { heading: 'Door' });
  await me.write('heading', 'Doorstep');
  await me.leave();
  assert.equal(me.block('h2').heading, 'Doorstep');
  await told(me, 'h2', { heading: 'Door' });
});

/** An app that answers when `yes` is called. @param {Me} me */
function slow({ editor }) {
  /** @type {(() => void)[]} */ const asked = [];
  editor.accept = () => new Promise((done) => { asked.push(() => done({ rev: '77' })); });
  return { asked, async yes() {
    assert.ok(asked.length, 'the app is asked');
    editor.accept = null;
    while (asked.length) {
      asked.shift()?.();
      await later();
    }
  } };
}
/** Enter, before an answer. @param {Me} me @param {string} name @param {number} [i] */
async function enter(me, name, i = 0) {
  me.field(name, i).focus();
  me.field(name, i).dispatchEvent(
    new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await quiet();
}

for (const [first, last] of [['Au1', 'Oil'], ['Th', 'Th1s']]) {
  test(`their word is in one item, another one is on its way in an app, and “${last}” is written: they are told`,
    async (t) => {
      const me = await page(t);
      await me.choose('li');
      await me.write('list-item', first);
      await step(me, 'li', { items: ['Th1', 'Wick'] });
      await me.write('list-item', 'Th1');
      const app = slow(me);
      await me.write('list-item', 'Au3', 1);
      await enter(me, 'list-item', 1);
      await me.write('list-item', last);
      await app.yes();
      assert.deepEqual(me.block('li').items, ['Th1', 'Au3']);
      await me.leave();
      assert.deepEqual(me.block('li').items, [last, 'Au3']);
      await told(me, 'li', { items: ['Th1', 'Au3'] });
    });
}

for (const [how, between] of /** @type {[string, (me: Me) => Promise<void>][]} */ ([
  ['straight on', async () => {}],
  ['the first word in between', (me) => me.write('label', 'Read on')],
  ['their word again, and back to the address', async (me) => {
    await me.write('label', 'Th1');
    me.field('href').focus();
    await quiet();
  }]])) test(`their label is written, two addresses are sent to an app, and the label is changed, ${how}: they are told`,
  async (t) => {
    const me = await page(t);
    await me.choose('go');
    await me.write('label', 'Th');
    await step(me, 'go', { label: 'Th1' });
    await me.write('label', 'Th1');
    const app = slow(me);
    for (const href of ['https://a.org/au3', 'https://a.org/au4']) {
      await me.write('href', href);
      await enter(me, 'href');
    }
    await between(me);
    await me.write('label', 'Au6');
    await app.yes();
    assert.deepEqual([me.block('go').label, me.block('go').href], ['Th1', 'https://a.org/au3']);
    await me.leave();
    assert.deepEqual([me.block('go').label, me.block('go').href], ['Au6', 'https://a.org/au4']);
    await told(me, 'go', { label: 'Th1' });
  });

for (const [id, name] of [['h1', 'heading'], ['p1', 'text'], ['go', 'label'], ['li', 'list-item'], ['li', 'list-start'],
  ['fo', 'form-label-0'], ['fo', 'form-title']]) for (const before of [false, true]) {
  test(`the author alone, in ${name}: another block is shown while an app thinks, and they are back ${
    before ? 'before' : 'after'} the yes: nothing is said`, async (t) => {
    const me = await page(t), app = slow(me), number = name === 'list-start';
    const [mine, last] = number ? ['5', '7'] : ['Mine', 'Town hall'];
    await me.choose(id);
    await me.write(name, mine);
    await enter(me, name);
    if (name === 'text') await me.leave(); // Enter is a new line there
    await me.choose('h2');
    if (!before) await app.yes();
    await me.choose(id);
    await me.write(name, last);
    if (before) await app.yes();
    await me.leave();
    assert.match(JSON.stringify(me.block(id)), new RegExp(number ? ':7' : `"${last}"`));
    await silent(me);
  });
}

/** The author chooses a photo for the figure. It is made ready when the answer is called, and lands.
 * @param {import('node:test').TestContext} t @param {Me} me */
async function photo(t, me) {
  const { Image } = view;
  /** @type {(() => void)[]} */ const opening = [];
  t.after(() => { Object.assign(view, { Image }); });
  Object.assign(view, { Image: class extends view.EventTarget {
    naturalWidth = 30; naturalHeight = 40;
    decode() { return new Promise((done) => { opening.push(() => done(undefined)); }); }
  } });
  await me.choose('photo');
  const input = doc.querySelector(`${PANEL} input[type=file]`);
  assert.ok(input);
  Object.defineProperty(input, 'files', { configurable: true,
    value: [new view.File([PIXEL], 'pixel.png', { type: 'image/png' })] });
  input.dispatchEvent(new view.Event('change'));
  for (let n = 0; n < 100 && !opening.length; n++) await later();
  assert.ok(opening.length, 'it is being made ready');
  return async () => {
    for (const open of opening.splice(0)) open();
    for (let n = 0; n < 100 && !/^data:/.test(me.block('photo').src); n++) await later();
    assert.match(me.block('photo').src, /^data:/);
  };
}

for (const [name, half, whole] of [['caption', 'At du', 'At dusk'], ['alt', 'A bo', 'A boat'], ['alt', '', 'A boat']])
  test(`the author alone: a photo lands while ${half ? `“${half}”` : 'nothing'} stands in ${name}, and they type on: `
    + 'nothing is said', async (t) => {
    const me = await page(t), lands = await photo(t, me);
    await me.write(name, half);
    await lands();
    assert.equal(me.block('photo')[name], half);
    assert.equal(me.field(name).value, half);
    await me.write(name, whole);
    await me.leave();
    assert.equal(me.block('photo')[name], whole);
    await silent(me);
  });

test('a photo lands with the author’s caption in the place of somebody else’s: they are told', async (t) => {
  const me = await page(t), lands = await photo(t, me);
  await me.write('caption', 'At du');
  await step(me, 'photo', { caption: 'Theirs' });
  await lands();
  assert.equal(me.block('photo').caption, 'At du');
  await told(me, 'photo', { caption: 'Theirs', src: '/a.png' });
});

/** Somebody else's step gives a text another key than the one it had. @type {[string, string, any, any, string][]} */
const MOVES = [['a callout’s body', 'body', { type: 'callout', slots: { body: 'A' } }, { text: 'B' }, 'text'],
  ['a form’s intro', 'form-intro', { type: 'form', title: 'Ask us', description: 'A', submitLabel: 'Send',
    questions: [question('q1', 'Name')] }, { intro: 'B' }, 'intro']];
for (const [what, name, block, theirs, key] of MOVES) for (const how of ['', ', in another block', ', and it is theirs'])
  test(`${what} is under another key after somebody else’s step${how}: they are told`, async (t) => {
    const me = await page(t, [{ id: 'old', ...block }]);
    await me.choose('old');
    await me.write(name, how.endsWith('theirs') ? 'B' : 'Mine');
    if (how.endsWith('block')) {
      await me.lock(true);
      await me.leave();
      await me.choose('p1');
      await me.lock(false);
    }
    await step(me, 'old', theirs);
    if (how.endsWith('block')) await me.choose('old');
    assert.equal(me.field(name).value, how.endsWith('theirs') ? 'B' : 'Mine');
    await me.write(name, 'Mine too');
    await me.leave();
    assert.equal(me.block('old')[key], 'Mine too');
    await told(me, 'old', theirs);
  });

test('the author alone, with words in two blocks and an app that thinks: nothing is said in the first', async (t) => {
  const me = await page(t), app = slow(me);
  await me.choose('h1');
  await me.write('heading', 'Mine');
  await enter(me, 'heading');
  await me.write('heading', 'Mine and more');
  await me.choose('h2');
  await app.yes();
  assert.equal(me.block('h1').heading, 'Mine');
  await me.write('heading', 'Second one');
  await me.leave();
  assert.equal(me.block('h2').heading, 'Second one');
  await me.choose('h1');
  assert.equal(me.field('heading').value, 'Mine and more');
  await me.write('heading', 'Mine and more yet');
  await me.leave();
  assert.equal(me.block('h1').heading, 'Mine and more yet');
  await silent(me);
});

for (const late of [false, true]) test(`the author’s words go in as another block is chosen${late ? ', in an app that '
  + 'thinks' : ''}, and somebody else’s change is taken back later: they are told`, async (t) => {
  const me = await page(t);
  await me.choose('h1');
  const app = late ? slow(me) : null;
  await me.write('heading', 'Mine');
  await me.choose('h2');
  await app?.yes();
  assert.equal(me.block('h1').heading, 'Mine');
  await step(me, 'h1', { heading: 'Lamp' });
  await me.choose('h1');
  await me.write('heading', 'Lamp p');
  await step(me, 'h1', { heading: 'Mine' });
  await me.write('heading', 'Lamp post');
  await me.leave();
  assert.equal(me.block('h1').heading, 'Lamp post');
  await told(me, 'h1', { heading: 'Mine' });
});

test('words wait in a heading as an app takes the ones before, and somebody else’s change there is taken back: they are '
  + 'told', async (t) => {
  const me = await page(t), app = slow(me);
  await me.choose('h1');
  await me.write('heading', 'Mine');
  await enter(me, 'heading');
  await me.write('heading', 'Mine and more');
  await me.choose('h2');
  await app.yes();
  assert.equal(me.block('h1').heading, 'Mine');
  await step(me, 'h1', { heading: 'Lamp' });
  await me.choose('h1');
  assert.equal(me.field('heading').value, 'Mine and more');
  await me.write('heading', 'Lamp p');
  await step(me, 'h1', { heading: 'Mine' });
  await me.write('heading', 'Lamp post');
  await me.leave();
  assert.equal(me.block('h1').heading, 'Lamp post');
  await told(me, 'h1', { heading: 'Mine' });
});

test('their word stands beside the author’s own in the page: only when theirs goes are they told', async (t) => {
  for (const [last, i, items] of /** @type {[string, number, string[]][]} */ ([
    ['Au3 and more', 1, ['Th1', 'Au3 and more']], ['Oil', 0, ['Oil', 'Au3']]])) await t.test(last, async (s) => {
    const me = await page(s);
    await me.choose('li');
    await me.write('list-item', 'Th');
    await step(me, 'li', { items: ['Th1', 'Wick'] });
    await me.write('list-item', 'Th1');
    await me.write('list-item', 'Au3', 1);
    await me.key('Enter');
    assert.deepEqual(me.block('li').items, ['Th1', 'Au3']);
    await me.write('list-item', last, i);
    await me.leave();
    assert.deepEqual(me.block('li').items, items);
    if (i) await silent(me);
    else await told(me, 'li', { items: ['Th1', 'Au3'] });
  });
});

test('a blank question stands in a form as the author goes on from theirs: the rows stay in step', async (t) => {
  const me = await page(t);
  await me.choose('fo');
  await me.write('form-label-0', 'Agen');
  await step(me, 'fo', { questions: [question('q1', 'Agent'), question('q2', 'Town')] });
  await me.write('form-label-0', 'Agent');
  await me.key('Enter');
  await later();
  assert.deepEqual(['form-label-0', 'form-label-new', 'form-label-1'].map((name) => me.field(name)?.value),
    ['Agent', '', 'Town']);
  me.field('form-label-0').focus();
  await later();
  await me.write('form-label-0', 'Name');
  await me.leave();
  await later();
  assert.deepEqual(me.block('fo').questions, [question('q1', 'Name'), question('q2', 'Town')]);
  await told(me, 'fo', { questions: [question('q1', 'Agent'), question('q2', 'Town')] });
});

test('in a list’s number and a form’s own words somebody else’s are typed past too', async (t) => {
  const me = await page(t);
  await me.choose('li');
  await me.write('list-start', '2');
  await step(me, 'li', { start: 7 });
  await each(me, 'list-start', ['7', '72']);
  await me.leave();
  assert.equal(me.block('li').start, 72);
  await told(me, 'li', { start: 7 });
  await me.choose('fo');
  await me.write('form-title', 'Lam');
  await step(me, 'fo', { title: 'Lamp' });
  await each(me, 'form-title', ['Lamp', 'Lamp post']);
  await me.leave();
  assert.equal(me.block('fo').title, 'Lamp post');
  await told(me, 'fo', { title: 'Lamp' });
});

test('theirs comes while the same words wait in a list or a form, and the author types on', async (t) => {
  for (const [id, bad, name, same, past, right, theirs] of /** @type {[string, string, string, string, string, string,
    any][]} */ ([['li', 'list-start', 'list-item', 'Oil y', 'Oil yard', '1', { items: ['Oil y', 'Wick'] }],
    ['fo', 'form-label-1', 'form-label-0', 'Agent', 'Agents', 'Town', { questions: [question('q1', 'Agent'),
      question('q2', 'Town')] }],
    ['fo', 'form-label-1', 'form-title', 'Lamp', 'Lamp post', 'Town', { title: 'Lamp' }]])) {
    for (const away of [false, true]) await t.test(`${name}${away ? ', after another block' : ''}`, async (s) => {
      const me = await page(s);
      await me.choose(id);
      await me.write(bad, '');
      await me.write(name, same);
      await me.leave();
      if (away) await me.choose('p1');
      await me.agent(id, theirs);
      if (away) await me.choose(id);
      await me.write(name, past);
      await me.write(bad, right);
      await me.leave();
      await later();
      assert.match(JSON.stringify(me.block(id)), new RegExp(`"${past}"`));
      await told(me, id, theirs);
    });
  }
});

test('theirs comes in the very moment the author leaves the list with the same words waiting', async (t) => {
  const me = await page(t);
  await me.choose('li');
  await me.write('list-start', '');
  await me.write('list-item', 'Oil y');
  /** @type {HTMLElement} */ (doc.activeElement).blur();
  assert.ok(me.editor.apply({ op: 'patch-block', id: 'li', set: { items: ['Oil y', 'Wick'] } }, 'Theirs'));
  await later();
  await me.write('list-item', 'Oil yard');
  await me.write('list-start', '1');
  await me.leave();
  assert.deepEqual(me.block('li').items, ['Oil yard', 'Wick']);
  await told(me, 'li', { items: ['Oil y', 'Wick'] });
});

test('the author writes their word in one question and changes another: nothing of theirs is gone', async (t) => {
  const me = await page(t);
  await form(me);
  await me.agent('fo', { questions: [question('q1', 'Agent'), question('q2', 'Town')] });
  await me.write('form-label-0', 'Agent');
  await me.leave();
  assert.deepEqual(me.block('fo').questions, [question('q1', 'Agent'), question('q2', 'Village')]);
  await silent(me);
});

test('Enter in a list, then typing on: nothing is said', async (t) => {
  const me = await page(t);
  await me.choose('li');
  await me.write('list-item', 'Oil x', 1);
  await me.key('Enter');
  await me.write('list-item', 'Match', 2);
  await me.write('list-item', 'Oil y', 1);
  await me.leave();
  assert.deepEqual(me.block('li').items, ['Oil', 'Oil y', 'Match']);
  await silent(me);
});

test('what they did is still in the list or gone: moved, deleted, two alike', async (t) => {
  for (const [began, theirs] of [[['Oil', 'Wick'], ['Wick', 'Oil']], [['Oil', 'Wick'], ['Wick']],
    [['Oil', 'Oil'], ['Oil']], [['Oil'], ['Oil', 'Oil']]]) {
    const me = await page(t);
    await step(me, 'li', { items: began });
    await me.choose('li');
    await me.write('list-item', 'Oil x');
    await step(me, 'li', { items: theirs });
    await me.leave();
    assert.deepEqual(me.block('li').items, ['Oil x', ...began.slice(1)]);
    await told(me, 'li', { items: theirs });
  }
});

test('what the author hasn’t changed in a list or a form follows the page', async (t) => {
  const me = await page(t);
  await me.choose('li');
  await me.write('list-start', '');
  await me.leave();
  await me.agent('li', { items: ITEMS });
  assert.deepEqual(me.boxes().map(({ value }) => value), ['', ...ITEMS]);
  await me.choose('fo');
  await me.write('form-title', 'Ask me');
  await me.write('form-label-0', '');
  await me.leave();
  await me.agent('fo', { intro: 'Theirs' });
  assert.deepEqual(['form-title', 'form-intro', 'form-label-0', 'form-label-1'].map((name) => me.field(name).value),
    ['Ask me', 'Theirs', '', 'Town']);
  await me.settle();
});

test('words with nowhere to stand in a heading that is filled are named, and come back with Undo', async (t) => {
  for (const away of [false, true]) {
    const me = await page(t);
    await hold(me, HELD[0]);
    if (away) await me.choose('p1');
    assert.ok(me.editor.apply({ op: 'set-block-binding', id: 'h1', field: 'title' }, 'Filled'));
    await quiet();
    assert.equal(me.shown(), `“${TITLE}” changed, so words you hadn’t applied there are gone: ${MINE}; ${BAD}`);
    await me.press('Undo');
    await me.choose('h1');
    assert.deepEqual([me.field('heading').value, me.field('anchor').value], [MINE, BAD]);
    await me.settle();
  }
});

test('the field is left before another block is chosen, within one press: the words are kept', async (t) => {
  const me = await page(t);
  await me.choose('h2');
  await me.write('anchor', 'second words');
  await me.leave();
  await me.choose('h1');
  await me.write('anchor', BAD);
  await me.down();
  await me.choose('p1');
  await me.up();
  await me.choose('h1');
  assert.equal(me.field('anchor').value, BAD);
  me.field('anchor').focus();
  await me.down();
  me.editor.select([]);
  await quiet();
  await me.up();
  for (const [id, words] of [['h1', BAD], ['h2', 'second words']]) {
    await me.choose(id);
    assert.equal(me.field('anchor').value, words);
  }
  await me.settle();
});

test('somebody else deletes the chosen block: words kept for another one stay', async (t) => {
  const me = await page(t);
  await hold(me, HELD[0]);
  await me.choose('fo');
  await me.gone('fo');
  assert.ok(!me.block('fo'));
  assert.ok(me.warns(), 'leaving asks');
  await me.choose('h1');
  assert.deepEqual([me.field('anchor').value, me.field('heading').value], [BAD, MINE]);
  await me.settle();
});

test('somebody else deletes the block while its words wait for the end of a press: they are named', async (t) => {
  for (const to of ['h1', 'p1']) {
    const me = await page(t), /** @type {string[]} */ errors = [];
    me.editor.addEventListener('bp-agility:error', (/** @type {any} */ { detail }) => errors.push(detail.message));
    await me.choose('h1');
    await me.write('heading', MINE);
    await me.down();
    if (to !== 'h1') await me.choose(to);
    await me.gone('h1');
    assert.ok(me.block('h1'), 'the press isn’t over');
    await me.up();
    assert.ok(!me.block('h1'));
    assert.match(me.shown(), new RegExp(`was deleted, so words you hadn’t applied there are gone: ${MINE}$`), to);
    assert.deepEqual(errors, []);
    await me.settle();
    assert.ok(!me.stored().blocks.some((/** @type {any} */ each) => each.id === 'h1'));
  }
});

test('words go back only in a block of the same kind, in fields that take them', () => {
  const kept = /** @type {any} */ ({ kind: 'heading', values: new Map([['heading', MINE]]) });
  const [heading, paragraph] = blocks();
  assert.ok(fits(kept, heading));
  assert.ok(!fits(kept, paragraph));
  const text = { kind: 'paragraph', values: new Map([['text', MINE]]) };
  assert.ok(fits(/** @type {any} */ (text), paragraph));
  const { text: _, ...bare } = paragraph;
  assert.ok(!fits(/** @type {any} */ (text), { ...bare, content: portableParagraph([{ text: 'With marks' }]) }));
});

test('which words are gone is seen also while the bar says that others replaced a change', async (t) => {
  const me = await page(t);
  await hold(me, HELD[0]);
  await hold(me, HELD[1]);
  await me.agent('go', { label: 'Theirs' });
  await me.write('href', 'https://example.com/');
  await me.leave();
  await later();
  assert.match(me.shown(), new RegExp(SAID));
  await me.gone('h1');
  assert.match(me.shown(), new RegExp(SAID));
  assert.match(me.shown(), new RegExp(`was deleted, so words you hadn’t applied there are gone: ${MINE}; ${BAD}`));
  await me.settle();
});

test('words that went with a block come back with it, also after Undo of another step first', async (t) => {
  const me = await page(t);
  await hold(me, HELD[0]);
  await me.press('Delete block');
  assert.match(me.shown(), /are gone: /);
  me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'More' } }, 'More');
  await quiet();
  await me.press('Undo');
  assert.ok(!me.block('h1'));
  assert.match(me.shown(), /are gone: /, 'they are still named');
  await me.press('Undo');
  await me.choose('h1');
  assert.deepEqual([me.field('anchor').value, me.field('heading').value], [BAD, MINE]);
  await me.settle();
});

test('words in "Edit paragraph" and in the field for the same paragraph: none go in silence', async (t) => {
  for (const last of ['field', 'form']) for (const how of ['a press', 'chosen']) {
    const me = await page(t);
    await me.choose('p1');
    await me.press('Edit paragraph');
    const area = me.canvas.querySelector('[aria-label="Edit paragraph"][role=group] textarea');
    const inForm = async () => {
      area.focus();
      area.value = 'In the form';
      area.dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    };
    const inField = () => me.write('text', 'In the field');
    for (const write of last === 'form' ? [inField, inForm] : [inForm, inField]) await write();
    if (how === 'a press') me.canvas.dispatchEvent(new view.Event('pointerdown', { bubbles: true }));
    await me.choose('h2');
    if (how === 'a press') await me.up();
    await later();
    const steps = [JSON.stringify(me.block('p1'))], said = me.shown();
    await me.press('Undo');
    steps.push(JSON.stringify(me.block('p1')));
    // What was written last stands, and the other words are one Undo away. The bar says so when the field's take the
    // place of the form's. In the other order the form showed the field's words when the author wrote over them.
    const words = [/In the field/, /In the form/];
    if (last === 'form') words.reverse();
    words.forEach((each, i) => assert.match(steps[i], each, `${last}, ${how}`));
    if (last === 'field') assert.match(said, /replaced a change/, how);
    await me.settle();
  }
});

test('words written for one page are never in the next', async (t) => {
  const me = await page(t);
  await hold(me, HELD[0]);
  await me.choose('h2');
  await me.write('anchor', 'second words');
  await me.leave();
  await me.agent('p1', { text: 'Theirs' });
  me.fail('conflict');
  assert.ok(await me.onPage('p1', ' more'));
  await me.answer();
  me.fail('');
  await me.choose('h1');
  await me.renew();
  for (const [id, heading] of [['h1', TITLE], ['h2', 'Second']]) {
    await me.choose(id);
    assert.deepEqual([me.field('heading').value, me.field('anchor').value], [heading, '']);
  }
  await me.settle();
  assert.doesNotMatch(me.shown(), /gone/);
});

/** @param {number} seed */
function random(seed) {
  let a = seed * 7919 + 13;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const FROM = Number(process.env.FROM ?? 0), SEEDS = Number(process.env.SEEDS ?? 40);
test(`in ${SEEDS} random orders, with an agent and a host that locks, no word is lost in silence`, async (t) => {
  /** @type {string[]} */ const lost = [];
  let words = 0, named = 0;
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const me = await page(t), r = random(seed), pick = (/** @type {any[]} */ all) => all[Math.floor(r() * all.length)];
    const ids = blocks().map(({ id }) => id), log = [];
    /** What the author has written and not deleted: where, and whether it was named. */
    const mine = /** @type {Map<string, string>} */ (new Map());
    /** Every version of the page, and all that was said. */ let pages = '', said = '';
    const look = () => { pages += JSON.stringify(me.editor.section); said += `\n${me.shown()}`; };
    me.editor.addEventListener('bp-agility:ops', () => { look(); queueMicrotask(look); });
    const acts = {
      choose: async () => { const id = pick(ids); await me.choose(id); return id; },
      async write() {
        const all = me.boxes().filter((each) => !each.readOnly
          && !each.closest('[data-slot=agility-place-disclosure]'));
        if (!all.length) return '';
        const at = pick(all), bad = r() < .5, word = `w${seed}x${words++}z`, { name } = at;
        const value = name === 'level' || name === 'list-start' ? (bad ? '' : '3')
          : name === 'anchor' ? (bad ? `a ${word}` : word)
            : name === 'href' || name === 'src' ? (bad ? `${word} bad` : `https://example.org/${word}`)
              : bad && at.required ? '' : `${at.value} ${word}`;
        for (const each of mine.keys()) if (at.value.includes(each) && !value.includes(each)) mine.delete(each);
        await me.write(name, value, all.filter((each) => each.name === name).indexOf(at));
        if (value.includes(word)) mine.set(word, `${me.editor.selected} ${name}`);
        return `${name}=${value}`;
      },
      async leave() { await me.leave(); },
      async onPage() {
        const id = pick(['h1', 'p1', 'h2']), word = `w${seed}x${words++}z`;
        if (!await me.onPage(id, ` ${word}`)) return 'not open';
        mine.set(word, `${id} on the page`);
        return `${id} ${word}`;
      },
      async agent() {
        const id = pick(ids), x = `agent${words++}`;
        await me.agent(id, { h1: { heading: x }, h2: pick([{ anchor: x }, { heading: x }]), p1: { text: x },
          li: pick([{ items: ['Oil', x] }, { start: 7 }]), go: pick([{ label: x }, { href: `https://a.org/${x}` }]),
          photo: pick([{ caption: x }, { src: `/${x}.png` }]),
          fo: pick([{ title: x }, { questions: [question('q1', x), question('q2', 'Town')] }]) }[id]);
        return id;
      },
      async lock() {
        await me.lock(true);
        const id = r() < .6 ? await acts.choose() : '';
        await me.lock(false);
        return id;
      },
      async under() {
        await me.down();
        const id = await acts.choose();
        if (r() < .4) await acts.agent();
        await me.up();
        return id;
      },
      async undo() { await me.press('Undo'); }, async redo() { await me.press('Redo'); },
      /** Words that wait for another field of the block, and then the block is changed in another way. */
      async held() {
        const [id, bad, wrong, name, at, theirs] = pick([...HELD.map(([id, bad, wrong, , name]) =>
          [id, bad, wrong, name, 0, { [name]: 'Theirs' }]), ['li', 'list-start', '', 'list-item', 1, { items: ITEMS }],
        ['fo', 'form-label-0', '', 'form-label-1', 0, { questions: ASKED }]]);
        await me.choose(id);
        if (!me.field(name, at) || me.field(name, at).readOnly) return `${id} is filled`;
        const word = `w${seed}x${words++}z`, over = [me.field(bad).value, me.field(name, at).value].join(' ');
        for (const each of mine.keys()) if (over.includes(each)) mine.delete(each);
        await me.write(bad, wrong);
        await me.write(name, word, at);
        mine.set(word, `${id} ${name}, held`);
        await me.leave();
        const how = pick(['agent', 'agent', 'away', 'lock', ...id === 'h1' ? ['page'] : []]);
        if (how === 'away') await acts.choose();
        if (how === 'lock') {
          await me.lock(true);
          await acts.choose();
          await me.lock(false);
        } else if (how === 'page') await me.onPage(id, ' more');
        else await me.agent(id, theirs);
        return `${id} ${word} ${how}`;
      },
    };
    const names = /** @type {(keyof typeof acts)[]} */ ([...Object.keys(acts), 'write', 'write', 'write', 'agent',
      'held', 'held', 'held']);
    for (let i = 0; i < 12; i++) {
      const act = pick(names);
      log.push(`${act}(${await acts[act]() ?? ''})`);
      look();
    }
    // Then the author goes through the page, and looks in every field.
    for (const id of ids) {
      await me.choose(id);
      pages += me.boxes().map(({ value }) => value).join('\n');
      look();
    }
    for (const [word, at] of mine) {
      if (pages.includes(word)) continue;
      if (said.includes(word) || /and \d+ more/.test(said)) named++;
      else lost.push(`${word} in ${at}, seed ${seed}: ${log.join(' ')}`);
    }
    await me.settle();
  }
  t.diagnostic(`${words} words, ${named} named, ${lost.length} lost`);
  assert.equal(lost.length, 0, lost.slice(0, 4).join('\n'));
});
