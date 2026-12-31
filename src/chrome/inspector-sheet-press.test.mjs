// The form under the page has taken room, and the page glides up under a press in it: the form gives the room back only
// once the click is through, so what was pressed is what is clicked. jsdom lays nothing out, and the clock is the
// test's own. How a glide and a press meet in a real browser is measured on GitHub.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { keepLow } from './inspector-low.js';
import { fitSheetToRoom } from './inspector-sheet-room.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const CAP = 321, WINDOW = 844, GLIDE = 16;

/** A form that is 500 px high in a window with 544 px for it. @param {import('node:test').TestContext} t */
function mount(t) {
  const { window } = new JSDOM(`<main><bp-agility></bp-agility><aside data-line data-open><div class="panel">
    <ui-field data-slot="field"><ui-field-label class="name">Label</ui-field-label>
      <ui-input><input data-slot="input" aria-label="Label"></ui-input></ui-field>
    <ui-field data-slot="field"><ui-button><button data-slot="button">Choose</button></ui-button></ui-field>
    <ui-button><button data-slot="button" class="apply">Apply</button></ui-button></div></aside>
    <ui-button><button data-slot="button" id="undo">Undo</button></ui-button></main>`);
  t.after(() => window.close());
  const { document: doc } = window, aside = /** @type {HTMLElement} */ (doc.querySelector('aside'));
  const editor = /** @type {any} */ (doc.querySelector('bp-agility')), at = { canvas: 300, content: 900 };
  let now = 0, refits = 0;
  /** @type {(() => void)[]} */ const frames = [];
  /** @type {Map<number, { at: number, run: () => void }>} */ const timers = new Map();
  Object.defineProperty(window, 'innerHeight', { value: WINDOW });
  Object.assign(window, { requestAnimationFrame: (/** @type {() => void} */ run) => frames.push(run),
    setTimeout: (/** @type {() => void} */ run, ms = 0) => {
      const id = timers.size + 1;
      timers.set(id, { at: now + ms, run });
      return id;
    },
    clearTimeout: (/** @type {number} */ id) => { if (timers.has(id)) timers.set(id, { at: Infinity, run() {} }); },
    getComputedStyle: () => ({ position: 'sticky', bottom: '0px', marginTop: '0px', maxHeight: `${CAP}px` }) });
  editor.selected = ['ask'];
  editor.getBoundingClientRect = () => ({ top: 0, bottom: at.canvas });
  const high = () => Math.min(at.content, parseFloat(aside.style.maxHeight) || CAP);
  aside.getBoundingClientRect = () => new window.DOMRect(0, WINDOW - high(), 390, high());
  const settle = fitSheetToRoom(/** @type {any} */ (window), aside, () => { refits++; });
  const frame = () => { for (const run of frames.splice(0)) run(); };
  const find = (/** @type {string} */ one) => /** @type {HTMLElement} */ (doc.querySelector(one));
  const send = (/** @type {EventTarget} */ on, /** @type {string} */ type, more = {}) =>
    on.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }),
      { isPrimary: true, button: 0, buttons: type === 'pointerdown' ? 1 : 0, pointerType: 'mouse', ...more }));
  frame();
  assert.equal(high(), 544, 'the form has grown');
  return { window, doc, editor, aside, at, high, frame, find, send, settle, refits: () => refits,
    down: (one = '.name', more = {}) => send(find(one), 'pointerdown', more),
    up: (one = '.name') => send(find(one), 'pointerup'), click: (one = '.name') => send(find(one), 'click'),
    /** The page glides on up, and a frame is drawn. */
    glide() {
      at.canvas += GLIDE;
      send(window, 'scroll');
      frame();
    },
    wait(/** @type {number} */ ms) {
      now += ms;
      for (const [id, one] of [...timers]) if (one.at <= now) { timers.set(id, { at: Infinity, run() {} }); one.run(); }
    } };
}
const GLIDED = 544 - GLIDE;

test('a press on Apply while the page glides: the form stands still, and has its height in the click', (t) => {
  const form = mount(t);
  /** @type {number[]} */ const seen = [];
  form.find('.apply').addEventListener('click', () => { seen.push(form.high()); });
  form.down('.apply');
  form.glide();
  assert.equal(form.high(), 544, 'under the press');
  form.up('.apply');
  form.frame();
  assert.equal(form.high(), 544, 'and until the click, which can come a frame later');
  form.click('.apply');
  assert.deepEqual([seen, form.refits()], [[GLIDED], 0], 'before the button acts');
});

test('scrolls that came under a press are not left behind: the next one after it moves the form too', (t) => {
  const form = mount(t);
  form.down('.apply');
  form.glide();
  form.glide();
  form.up('.apply');
  form.click('.apply');
  assert.equal(form.high(), 544 - 2 * GLIDE);
  form.glide();
  assert.equal(form.high(), 544 - 3 * GLIDE);
});

for (const [how, end] of /** @type {[string, (form: ReturnType<typeof mount>) => void][]} */ ([
  ['the click', (form) => { form.up('.apply'); form.click('.apply'); }],
  ['a press that is taken away', (form) => { form.send(form.find('.apply'), 'pointercancel'); }],
  ['300 ms without a click', (form) => { form.up('.apply'); form.wait(300); }],
  ['a window that is left', (form) => { form.send(form.window, 'blur'); }],
  ['a mouse that moves with no button down', (form) => { form.send(form.doc.body, 'pointermove'); }],
  ['a control above the form that takes the focus by key', (form) => { form.settle(); }],
  ['another block', (form) => {
    form.editor.selected = ['next'];
    form.send(form.doc, 'bp-agility:select');
    form.frame();
  }],
])) {
  for (const gone of [false, true]) {
    test(`${how} ends it${gone ? ', also when what was pressed is gone' : ''}`, (t) => {
      const form = mount(t);
      form.down('.apply');
      form.glide();
      if (gone) {
        // The browser tells the next one there of the release.
        const next = form.find('.apply').cloneNode(true);
        form.find('.apply').replaceWith(next);
      }
      assert.equal(form.high(), 544);
      end(form);
      assert.equal(form.high(), GLIDED);
      form.glide();
      assert.equal(form.high(), GLIDED - GLIDE, 'and the page has it again');
    });
  }
}

test('what isn’t the end of it: a field that loses the focus, a mouse that is dragged, another finger', (t) => {
  const form = mount(t);
  form.down('.apply');
  form.glide();
  form.send(form.find('input'), 'blur');
  form.send(form.find('.name'), 'pointermove', { buttons: 1 });
  form.send(form.find('.name'), 'pointerup', { isPrimary: false });
  form.send(form.find('.name'), 'pointercancel', { isPrimary: false });
  form.wait(1000);
  assert.equal(form.high(), 544);
});

test('only the main button of the first pointer holds it, and only in the form', (t) => {
  for (const [one, more] of /** @type {[string, object][]} */ ([['.apply', { button: 2 }],
    ['.apply', { isPrimary: false }], ['#undo', {}]])) {
    const form = mount(t);
    form.down(one, more);
    form.glide();
    assert.equal(form.high(), GLIDED, `${one} ${JSON.stringify(more)}`);
  }
});

test('a new press goes on holding it: the wait of the one before is over', (t) => {
  const form = mount(t);
  form.down('.apply');
  form.up('.apply');
  form.wait(200);
  form.down('.apply');
  form.glide();
  form.wait(200);
  assert.equal(form.high(), 544, '400 ms after the first release');
  form.up('.apply');
  form.click('.apply');
  assert.equal(form.high(), GLIDED);
});

for (const one of ['.name', 'input']) {
  test(`two presses at one spot, ${one}: the form stands still for both, and is lower half a second after`, (t) => {
    const form = mount(t);
    for (let press = 0; press < 2; press++) {
      form.down(one);
      form.glide();
      form.up(one);
      form.click(one);
      form.frame();
      form.send(form.find(one), 'pointermove'); // the hand shakes
      form.wait(450);
      assert.equal(form.high(), 544, `press ${press + 1}`);
    }
    assert.equal(form.refits(), 0);
    form.wait(50);
    assert.equal(form.high(), 544 - 2 * GLIDE);
    assert.equal(form.refits(), 1, 'the field with the caret is brought clear again');
  });
}

test('after a press in a field that moved nothing the form’s scroll is left alone', (t) => {
  const form = mount(t);
  form.down();
  form.up();
  form.click();
  form.wait(500);
  assert.deepEqual([form.high(), form.refits()], [544, 0]);
});

test('a press beside the form in that half second doesn’t make it longer', (t) => {
  for (const button of [0, 2]) {
    const form = mount(t);
    form.down();
    form.glide();
    form.up();
    form.click();
    form.wait(400);
    form.down('#undo', { button });
    form.up('#undo');
    if (!button) form.click('#undo');
    assert.equal(form.high(), 544, 'nor does it end it');
    form.wait(100);
    assert.deepEqual([form.high(), form.refits()], [GLIDED, 1], `button ${button}`);
  }
});

test('a window that is left in that half second: the field with the caret is brought clear again', (t) => {
  const form = mount(t);
  form.down();
  form.glide();
  form.up();
  form.click();
  form.send(form.window, 'blur');
  assert.deepEqual([form.high(), form.refits()], [GLIDED, 1]);
});

test('a button in a field, as Choose image…, waits for no second press', (t) => {
  const form = mount(t);
  form.down('[data-slot=field] button');
  form.glide();
  form.click('[data-slot=field] button');
  assert.equal(form.high(), GLIDED);
});

test('a form that was down for a drag comes up under the press with its height at once', (t) => {
  const form = mount(t), { aside, editor } = form;
  /** @type {number[]} */ const shown = [];
  keepLow(/** @type {any} */ (form.window), editor, aside, () => { shown.push(form.high()); });
  const ghost = editor.appendChild(form.doc.createElement('div'));
  ghost.dataset.slot = 'agility-ghost';
  editor.addEventListener('pointerup', () => { ghost.remove(); form.send(editor, 'bp-agility:ops'); }, { once: true });
  form.send(editor, 'pointerdown');
  form.send(editor, 'pointerup');
  assert.equal(aside.hasAttribute('data-low'), true);
  form.glide();
  form.down('.apply');
  form.up('.apply');
  assert.equal(aside.hasAttribute('data-low'), false);
  assert.deepEqual(shown, [GLIDED], 'before the block is brought clear of it');
});
