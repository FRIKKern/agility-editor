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
const section = () => {
  const all = blocks();
  return { type: 'section', id: 's1', blocks: all, layout: { mode: 'place', article: true, compactOrder: 'article',
    grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: { wide: { cols: 24, ref: true,
      places: Object.fromEntries(all.map(({ id }, i) => [id, { area: [i * 2 + 1, 5, i * 2 + 3, 21] }])) } } } };
};
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });

/** The page with its panel, an author, and an agent that the page hears of as from the server.
 * @param {import('node:test').TestContext} t */
async function page(t) {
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
  const me = await own(t, PANELS, /** @type {any} */ ({ section: section(), watch: true })), { editor } = me;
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
    const all = steps.join(' then ');
    assert.match(all, /In the form/, `${last}, ${how}`);
    if (last === 'field' && how === 'a press') {
      // The form's words go in first, as formatted text, which the field can't take.
      assert.match(said, /changed, so words you hadn’t applied there are gone: In the field$/);
      await me.choose('p1');
      assert.equal(me.field('text').value, 'In the field', 'and Undo brings them back');
    } else {
      // The field's words went in first. The form, when it had others by then, replaced them, and the bar says so.
      assert.match(all, /In the field/, `${last}, ${how}`);
      if (last === 'field') assert.match(said, /replaced a change/, how);
    }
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
