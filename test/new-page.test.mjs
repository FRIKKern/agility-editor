// The empty page on Agility's own page, whole and without a browser: the cursor is ready in the title, the first letter
// takes the place of the word, and every letter is accounted for whatever the server does. The test page lets go of
// the cursor when the element that holds it is taken out of the page or moved, as a browser does.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { project } from '../src/chrome/tui-project.js';
import { createNewPage } from '../src/model/new-page.js';
import { view } from '../test-support/held-saves.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

/** @typedef {Awaited<ReturnType<typeof ownPage>>} Page */
const open = (/** @type {any} */ t) => ownPage(t, createNewPage());
const all = (/** @type {any} */ section) => section.blocks.map((/** @type {any} */ b) => b.heading ?? b.text);
const page = (/** @type {Page} */ p) => all(p.editor.section);
const stored = (/** @type {Page} */ p) => all(p.s.page.section);
const node = (/** @type {Page} */ p, /** @type {string} */ id) =>
  /** @type {any} */ (p.document.querySelector(`[data-block-id=${id}]`));
/** What is drawn in each block: its words, or its sample word in brackets. */
const drawn = (/** @type {Page} */ p) => [...p.document.querySelectorAll('[data-slot=agility-canvas] [data-block-id]')]
  .map((/** @type {any} */ each) => {
    const box = each.querySelector('textarea'), host = each.firstElementChild;
    if (box) return box.value || `(${box.placeholder})`;
    return host.textContent || `(${host.dataset.said})`;
  });
/** Where the cursor is. */
const at = (/** @type {Page} */ p) => p.at().localName === 'textarea'
  ? p.at().closest('[data-block-id]')?.dataset.blockId ?? 'panel' : p.at().localName;
const click = async (/** @type {Page} */ p, /** @type {any} */ target) => {
  target.dispatchEvent(new p.document.defaultView.MouseEvent('click', { bubbles: true }));
  await settled();
};

/** A press on a block as a mouse or a finger does it: it goes down, focus moves, it comes up, and then the click.
 * @param {Page} p @param {string} id */
async function hand(p, id, pointerType = 'mouse') {
  const { MouseEvent } = p.document.defaultView;
  const event = (/** @type {string} */ type) => node(p, id).dispatchEvent(
    Object.assign(new MouseEvent(type, { bubbles: true }), { pointerType }));
  event('pointerdown');
  p.at().blur();
  await settled();
  event('pointerup');
  await click(p, node(p, id));
  await new Promise((done) => { setTimeout(done, 5); });
}

test('a new page: two sample words, the cursor in the title, and one thing said', async (t) => {
  const p = await open(t);
  deepEqual(drawn(p), ['(Title)', '(Start writing)']);
  equal(at(p), 'h1');
  equal(p.line(), 'Enter goes on to the text.');
  equal(p.at().getAttribute('aria-label'), 'Title text');
  equal(p.at().dataset.by, 'press', 'no frame: no key opened it');
  equal(node(p, 'p1').getAttribute('aria-label'), 'Start writing, empty');
  equal(p.editor.textContent.includes('Start writing'), false, 'it is drawn, and is no text on the page');
});

test('a press on a sample word with the mouse never scrolls the page', async (t) => {
  const p = await open(t), { prototype } = p.document.defaultView.HTMLElement;
  let scrolled = 0;
  prototype.scrollIntoView = () => { scrolled++; };
  t.after(() => { delete prototype.scrollIntoView; });
  for (const id of ['p1', 'h1']) {
    await hand(p, id);
    deepEqual([at(p), scrolled], [id, 0]);
  }
  // A finger brings it into view, as it always did.
  await hand(p, 'p1', 'touch');
  deepEqual([at(p), scrolled], ['p1', 1]);
});

test('the handle of a text without words chooses it, and a double click there opens nothing', async (t) => {
  const p = await open(t), { MouseEvent } = p.document.defaultView;
  await p.key('Escape');
  const grip = p.document.createElement('button');
  grip.dataset.grip = '';
  for (const type of ['click', 'dblclick']) {
    node(p, 'p1').append(grip);
    p.editor.focusBlock('p1');
    grip.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 }));
    await settled();
    equal(at(p), 'div', type);
  }
});

test('Enter is spoken of once in a browser, and to a screen reader each time', async (t) => {
  const described = (/** @type {Page} */ p) => p.at().getAttribute('aria-description');
  const first = await open(t), { MouseEvent, localStorage } = first.document.defaultView;
  const use = (/** @type {string} */ pointerType) => first.document.body.dispatchEvent(
    Object.assign(new MouseEvent('pointerdown', { bubbles: true }), { pointerType }));
  deepEqual([first.line(), described(first)], ['Enter goes on to the text.', 'Enter goes on to the text.']);
  await first.type('Mine');
  await first.key('Escape');
  await first.s.settle();
  await first.reset();
  await first.s.settle();
  deepEqual([at(first), first.line().includes('Enter'), described(first)],
    ['h1', false, 'Enter goes on to the text.'], 'Reset gives a blank page, and says it no more');
  first.at().blur();
  await settled();

  const next = await ownPage(t, createNewPage(), {}, { again: true });
  deepEqual([at(next), next.line(), described(next)], ['h1', '', 'Enter goes on to the text.']);
  next.at().blur();
  await settled();

  localStorage.clear();
  const phone = await ownPage(t, createNewPage(), {}, { again: true, touch: true });
  deepEqual([at(phone), drawn(phone)], ['body', ['(Title)', '(Start writing)']], 'nothing opens before a tap');
  await click(phone, node(phone, 'h1'));
  deepEqual([at(phone), phone.line(), described(phone)], ['h1', '', null]);
  phone.at().blur();
  await settled();
  use('mouse');
  await click(phone, node(phone, 'h1'));
  equal(phone.line(), 'Enter goes on to the text.', 'by touch it was never said, so this is the first time');
  phone.at().blur();
  await settled();

  // An app that embeds the editor has it each time, and nothing of ours in its storage.
  delete phone.document.documentElement.dataset.sheet;
  localStorage.clear();
  for (const time of ['first', 'second']) {
    await click(phone, node(phone, 'h1'));
    equal(phone.line(), 'Enter goes on to the text.', time);
    phone.at().blur();
    await settled();
  }
  equal(localStorage.length, 0);
});

test('by touch nothing is said of how to go on, in either text, also when a finger takes over from keys', async (t) => {
  const p = await open(t), { MouseEvent } = p.document.defaultView;
  const finger = () => p.at().dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true }),
    { pointerType: 'touch' }));
  t.after(() => { p.document.body.dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true }),
    { pointerType: 'mouse' })); });
  equal(p.line(), 'Enter goes on to the text.');
  finger();
  await settled();
  deepEqual([p.line(), p.at().getAttribute('aria-description')], ['', '']);
  await p.type('Mine');
  finger();
  p.at().blur();
  await p.s.settle();
  finger();
  await click(p, node(p, 'p1'));
  equal(at(p), 'p1');
  equal(/Enter|Esc|Tap/.test(p.line()), false, p.line());
});

for (const [first, then, words] of [['h1', 'p1', ['Mine', '']], ['p1', 'h1', ['', 'Mine']]]) {
  test(`by touch a new page waits for a tap, first on ${first}, and after Reset the cursor is ready`, async (t) => {
    const p = await ownPage(t, createNewPage(), {}, { touch: true });
    deepEqual([at(p), drawn(p)], ['body', ['(Title)', '(Start writing)']], 'nothing is open');
    await hand(p, String(first), 'touch');
    equal(at(p), first);
    await p.type('Mine');
    await hand(p, String(then), 'touch');
    equal(at(p), then);
    await p.s.settle();
    deepEqual(page(p), words);
    await p.reset();
    await p.s.settle();
    deepEqual([at(p), page(p)], ['h1', ['', '']]);
  });
}

test('a page nobody has touched is not saved, and leaving it asks nothing', async (t) => {
  const p = await open(t), asked = p.s.asked.length;
  await p.key('Enter');
  equal(at(p), 'p1', 'an empty title goes on to the text too');
  equal(p.line(), '', 'what was said goes at the first Enter');
  await p.key('Backspace');
  equal(at(p), 'h1', 'and back');
  await p.key('Escape');
  await click(p, node(p, 'p1'));
  equal(at(p), 'p1');
  p.at().blur();
  await settled();
  deepEqual([page(p), drawn(p)], [['', ''], ['(Title)', '(Start writing)']]);
  deepEqual([p.s.asked.length, p.asks()], [asked, false]);
});

test('the first letter takes the place of the word, and Enter goes on to the text', async (t) => {
  const p = await open(t);
  await p.type('A day');
  equal(drawn(p)[0], 'A day');
  await p.key('Enter');
  equal(at(p), 'p1');
  await p.type('We left');
  await p.key('Enter');
  await p.type('at eight');
  await p.key('Escape');
  await p.s.settle();
  const words = ['A day', 'We left', 'at eight'];
  deepEqual([page(p), stored(p), p.asks()], [words, words, false]);
});

for (const how of /** @type {const} */ (['', 'no', 'before', 'late answer'])) {
  test(`every letter is there while the first save is answered: ${how || 'as it should'}`, async (t) => {
    const p = await open(t);
    await p.type('Title one');
    await p.key('Enter');
    let written = '';
    for (const word of ['first ', 'second ', 'third ', 'fourth']) {
      await p.type(word);
      written += word;
      equal(at(p), 'p1', `the cursor is still there after ${word}`);
      equal(p.at().value, written);
      if (word === 'second ' && how !== 'late answer') await p.s.answer(/** @type {any} */ (how));
    }
    await p.key('Escape');
    await p.s.settle();
    if (p.asks()) { await p.press(p.byId('retry-save')); await p.s.settle(); }
    deepEqual([page(p), stored(p), p.asks()], [['Title one', written], ['Title one', written], false]);
  });
}

/** Puts words in as a browser does it in one go. */
const put = async (/** @type {Page} */ p, /** @type {string} */ words, /** @type {string} */ inputType) => {
  p.at().value = words;
  p.at().dispatchEvent(new p.document.defaultView.InputEvent('input', { bubbles: true, data: words, inputType }));
  await settled();
};

test('words that are pasted, spoken or composed take the place of the word too', async (t) => {
  for (const how of ['insertFromPaste', 'insertDictationResult', 'insertReplacementText']) {
    const p = await open(t);
    await put(p, 'A day by\nthe sea', how);
    equal(drawn(p)[0], 'A day by\nthe sea');
    await p.key('Enter');
    await put(p, 'First line\n\nSecond line', how);
    await p.key('Escape');
    await p.s.settle();
    deepEqual(stored(p), ['A day by the sea', 'First line\n\nSecond line'], how);
  }
  const p = await open(t), { CompositionEvent } = p.document.defaultView, box = p.at();
  box.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
  await put(p, 'に', 'insertCompositionText');
  await p.key('Enter', { isComposing: true });
  equal(p.at() === box, true, 'that Enter chooses a letter');
  await put(p, '日', 'insertCompositionText');
  box.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
  await p.key('Enter');
  equal(at(p), 'p1');
  deepEqual(page(p), ['日', '']);
});

test('the cursor stands before the word, and nothing is marked', async (t) => {
  const p = await open(t);
  await p.key('Escape');
  await click(p, node(p, 'h1'));
  deepEqual([p.at().value, p.at().selectionStart, p.at().selectionEnd, p.at().placeholder], ['', 0, 0, 'Title']);
  const ink = () => p.at().style.getPropertyValue('-webkit-text-fill-color');
  equal(ink(), 'var(--ui-muted-foreground)', 'the word is muted in the open text too');
  await p.type('M');
  equal(ink(), '', 'and what the author writes is not');
});

test('an emptied title shows its word again, in the box and after, and Undo brings the words back', async (t) => {
  const p = await open(t);
  await p.type('Mine');
  await p.key('Escape');
  await p.s.settle();
  await p.key('Enter');
  p.at().value = '';
  p.at().dispatchEvent(new p.document.defaultView.Event('input', { bubbles: true }));
  deepEqual(drawn(p), ['(Title)', '(Start writing)']);
  await p.key('Escape');
  await p.s.settle();
  deepEqual([page(p), stored(p), drawn(p)], [['', ''], ['', ''], ['(Title)', '(Start writing)']]);
  await p.pressBar('Undo');
  await p.s.settle();
  deepEqual(page(p), ['Mine', '']);
});

test('Undo of the only step puts the cursor in the empty title, and no letter is lost', async (t) => {
  const p = await open(t);
  await p.type('Mine');
  await p.key('Enter');
  equal(at(p), 'p1');
  await p.key('z', { metaKey: true });
  deepEqual([page(p), drawn(p), at(p)], [['', ''], ['(Title)', '(Start writing)'], 'h1']);
  await p.type('Yours');
  await p.key('Escape');
  await p.s.settle();
  deepEqual([page(p), stored(p)], [['Yours', ''], ['Yours', '']]);
});

test('the only text that is emptied stays, and shows its word', async (t) => {
  const p = await open(t);
  await p.type('Mine');
  await p.key('Enter');
  await p.type('Text');
  p.at().blur();
  await settled();
  await click(p, node(p, 'p1'));
  equal(at(p) === 'p1', false, 'a click on words is no click on a sample word');
  p.editor.focusBlock('p1');
  await p.key('Enter');
  p.at().value = '';
  p.at().blur();
  await p.s.settle();
  deepEqual([page(p), drawn(p)], [['Mine', ''], ['Mine', '(Start writing)']]);
});

test('a letter on the block itself opens the text, and shortcuts and arrows don’t', async (t) => {
  const p = await open(t);
  await p.key('Escape');
  equal(at(p), 'div');
  for (const [name, props] of /** @type {[string, object][]} */ ([['ArrowDown', {}], ['ArrowUp', {}], ['Shift', {}],
    ['k', { metaKey: true }], ['b', { ctrlKey: true }]])) {
    await p.key(name, props);
    equal(p.document.querySelector('[data-slot=agility-text]') === null, true, name);
  }
  await p.key('H');
  equal(at(p), 'h1', 'the browser puts the letter where focus is now');
  await p.type('H');
  deepEqual(drawn(p), ['H', '(Start writing)']);
});

test('a drag that ends on a sample word opens nothing, and a screen reader’s own press opens it', async (t) => {
  const p = await open(t), { MouseEvent } = p.document.defaultView;
  await p.key('Escape');
  const text = node(p, 'p1');
  text.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 5, clientY: 5 }));
  text.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 60, detail: 1 }));
  await settled();
  equal(at(p), 'div');
  text.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 90, clientY: 90 }));
  await settled();
  equal(at(p), 'p1');
});

test('a composed letter, a dead key, a letter with Alt, and words that are pasted open the text too', async (t) => {
  const p = await open(t), { KeyboardEvent, Event } = p.document.defaultView;
  const down = async (/** @type {string} */ name, props = {}) => {
    await p.key('Escape');
    equal(at(p), 'div');
    const ev = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...props });
    p.at().dispatchEvent(ev);
    await settled();
    deepEqual([at(p), ev.defaultPrevented], ['h1', false], `${name} ${JSON.stringify(props)}`);
  };
  await down('Process', { keyCode: 229 });
  await down('Dead');
  await down('å', { altKey: true });
  await down('@', { ctrlKey: true, altKey: true, modifierAltGraph: true });
  await p.key('Escape');
  const paste = Object.assign(new Event('paste', { bubbles: true, cancelable: true }),
    { clipboardData: { getData: () => 'From elsewhere', files: [] } });
  p.at().dispatchEvent(paste);
  await settled();
  deepEqual([at(p), p.at().value, paste.defaultPrevented], ['h1', 'From elsewhere', true]);
  await p.type('!');
  await p.key('Escape');
  await p.s.settle();
  deepEqual(stored(p), ['From elsewhere!', '']);
});

test('a click beside a text that was just emptied, in the same block: the cursor is there', async (t) => {
  const p = await open(t), { MouseEvent, Event } = p.document.defaultView;
  await p.type('Mine');
  await p.key('Escape');
  await p.key('Enter');
  p.at().value = '';
  p.at().dispatchEvent(new Event('input', { bubbles: true }));
  node(p, 'h1').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  node(p, 'h1').focus();
  await settled();
  node(p, 'h1').dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
  await click(p, node(p, 'h1'));
  await new Promise((done) => { setTimeout(done, 5); });
  equal(at(p), 'h1');
  await p.type('Yours');
  await p.key('Escape');
  await p.s.settle();
  deepEqual(stored(p), ['Yours', '']);
});

/** A page that an agent writes on too. @param {any} t @param {any} section */
async function withAgent(t, section) {
  /** @type {any} */ let live;
  const win = /** @type {any} */ (view);
  win.EventSource = class { constructor() { live = this; } close() {} };
  t.after(() => { delete win.EventSource; });
  const p = await ownPage(t, section, { watch: true });
  /** @param {string} rev @param {string} id @param {object} set */
  const step = async (rev, id, set) => {
    const patch = { op: 'patch-block', id, set }, prevRev = String(Number(rev) - 1);
    live.onmessage({ data: JSON.stringify({ prevRev, rev, actor: 'agent', start: false, patch }) });
    await settled();
  };
  return { p, step };
}

for (const [who, id, set] of /** @type {[string, string, object][]} */ ([['the text', 'p1', { text: 'Theirs' }],
  ['the title', 'h1', { heading: 'Theirs' }]])) {
  test(`an agent writes ${who} of an untouched new page: it shows at once, and the cursor is back`, async (t) => {
    const { p, step } = await withAgent(t, createNewPage());
    await step('2', id, set);
    equal(page(p)[id === 'h1' ? 0 : 1], 'Theirs');
    equal(at(p), 'h1');
    // Once the author has written, the text is theirs, and the step waits as before.
    await p.type(' Mine');
    await step('3', 'p1', { text: 'Later' });
    equal(p.at().value.endsWith(' Mine'), true);
    equal(page(p)[1] === 'Later', false);
  });
}

for (const [where, words] of /** @type {[string, string[]][]} */ ([['below a text', ['Mine', 'First paragraph']],
  ['below an empty title', ['']]])) {
  test(`an agent’s step while the author is in a new paragraph ${where}: the next words are its own`, async (t) => {
    const start = /** @type {any} */ (createNewPage());
    start.blocks = start.blocks.slice(0, words.length);
    if (words.length === 1) for (const { places } of Object.values(start.layout.frames)) delete places.p1;
    words.forEach((each, i) => { start.blocks[i][i ? 'text' : 'heading'] = each; });
    const { p, step } = await withAgent(t, start);
    if (at(p) !== 'h1') {
      p.editor.focusBlock('p1');
      await p.key('Enter');
    }
    await p.key('Enter');
    equal(p.at().getAttribute('aria-label'), 'New paragraph text');
    await step('2', 'h1', { heading: 'Theirs' });
    await p.type('Next one');
    await p.key('Escape');
    await p.s.settle();
    const all = page(p);
    deepEqual([all.at(-1), all.length], ['Next one', words.length + 1], JSON.stringify(all));
    equal(all.slice(1, -1).join(), words.slice(1).join(), 'the text above is as it was');
  });
}

test('one click on the other sample word: the title is put in the page first, and the cursor stays', async (t) => {
  const p = await open(t);
  await p.type('Mine');
  await hand(p, 'p1');
  equal(at(p), 'p1');
  await p.type('Text');
  await p.key('Escape');
  await p.s.settle();
  deepEqual([page(p), stored(p)], [['Mine', 'Text'], ['Mine', 'Text']]);
});

test('Reset gives an empty page with the cursor ready, Undo reset the words, and an empty page has nothing to reset',
  async (t) => {
    const p = await open(t);
    await p.press(p.byId('reset'));
    equal(p.byId('reset-status').textContent, 'Nothing to reset: the page is blank already.');
    equal(at(p), 'h1');
    await p.type('Mine');
    await p.key('Enter');
    await p.type('Text');
    await p.key('Escape');
    await p.s.settle();
    await p.press(p.byId('reset'));
    equal(p.document.querySelector('#reset-dialog [data-slot=dialog-title]')?.textContent,
      'Start over with a blank page?');
    equal(p.question(), 'Your edits will be removed. Undo reset brings them back until you reload.');
    await p.say('reset');
    await p.s.settle();
    deepEqual([page(p), drawn(p), at(p)], [['', ''], ['(Title)', '(Start writing)'], 'h1']);
    equal(p.byId('reset-status').textContent,
      'The page is blank again. Undo reset brings your edits back until you reload.');
    await p.press(p.undoButton());
    await p.s.settle();
    deepEqual([page(p), stored(p)], [['Mine', 'Text'], ['Mine', 'Text']]);
  });

for (const props of [{ metaKey: true }, { ctrlKey: true }]) {
  test(`${Object.keys(props)}+Z right after Reset brings the words back, and with Shift resets again`, async (t) => {
    const p = await open(t);
    await p.type('Mine');
    await p.key('Escape');
    await p.s.settle();
    await p.press(p.byId('reset'));
    await p.say('reset');
    await p.s.settle();
    equal(at(p), 'h1');
    await p.key('z', props);
    await p.s.settle();
    deepEqual([page(p), stored(p)], [['Mine', ''], ['Mine', '']]);
    equal(at(p), 'h1', 'the cursor is in the title again');
    equal(p.at().value, 'Mine');
    await p.key('Z', { ...props, shiftKey: true });
    await p.s.settle();
    deepEqual([page(p), at(p)], [['', ''], 'h1']);
    await p.key('z', props);
    await p.s.settle();
    deepEqual(page(p), ['Mine', '']);
  });
}

const onSheet = (/** @type {any} */ t) => ownPage(t, createNewPage(), {}, { sheet: true });
/** What the bar's Undo says it would do, or 'off'. */
const undoSays = (/** @type {Page} */ p) => {
  const button = p.bar('Undo');
  return button.hasAttribute('data-disabled') ? 'off' : button.title;
};

test('the bar’s Undo: for the first letters, then for Reset, and never the wrong one', async (t) => {
  const p = await onSheet(t);
  const undo = () => undoSays(p);
  equal(undo(), 'off');
  await p.type('Mine');
  equal(undo(), 'Undo: what you wrote');
  // Reset with the text open: it closes, its words are a step, and what it lent goes back before Reset lends its own.
  p.s.hold = false; // a server that answers at once: Reset waits for a save
  await p.press(p.byId('reset'));
  ok(p.question(), 'it asks');
  await p.say('reset');
  await p.s.settle();
  deepEqual([page(p), undo()], [['', ''], 'Undo: reset']);
  equal(at(p), 'h1');
  await p.pressBar('Undo');
  await p.s.settle();
  deepEqual(page(p), ['Mine', '']);
  // And the other way: letters after Reset have Undo reset beside them until they are a step.
  await p.reset();
  await p.s.settle();
  await p.type('Other');
  equal(undo(), 'Undo: reset');
  p.at().blur();
  await p.s.settle();
  deepEqual([page(p), undo() === 'Undo: reset', undo() === 'off'], [['Other', ''], false, false]);
});

test('the bar’s Undo is off once it has taken the first letters back, and on with the next', async (t) => {
  const p = await onSheet(t);
  await p.type('Mine');
  p.bar('Undo').click(); // a press there leaves the cursor in the text
  await p.s.settle();
  deepEqual([page(p), at(p), undoSays(p)], [['', ''], 'h1', 'off'], 'nothing is left to undo');
  await p.type('Again');
  equal(undoSays(p), 'Undo: what you wrote');
});

test('a new page that opens in a tab behind: Undo is off until a letter is written', async (t) => {
  // The title is open, but the browser tells of no focus before the tab is in front.
  const hide = (/** @type {Event} */ ev) => ev.stopImmediatePropagation();
  view.addEventListener('focusin', hide, true);
  const p = await onSheet(t);
  view.removeEventListener('focusin', hide, true);
  deepEqual([at(p), undoSays(p)], ['h1', 'off']);
  p.at().dispatchEvent(new p.document.defaultView.FocusEvent('focusin', { bubbles: true }));
  await settled();
  equal(undoSays(p), 'off');
  await p.type('M');
  equal(undoSays(p), 'Undo: what you wrote');
});

test('letters written while a save after Reset is on its way can be undone when it is answered', async (t) => {
  const p = await onSheet(t);
  await p.type('Mine');
  await p.key('Escape');
  await p.s.settle();
  await p.reset();
  await p.s.settle();
  await p.type('Later');
  await p.key('Escape');
  await p.s.settle();
  await p.pressBar('Undo');
  equal(p.s.waiting() > 0, true, 'the save is on its way');
  await hand(p, 'p1');
  equal(at(p), 'p1');
  await p.type('Text');
  const before = undoSays(p);
  await p.s.settle();
  deepEqual([before === 'off', undoSays(p) === 'off', p.at().value], [false, false, 'Text']);
  await p.key('Escape');
  await p.s.settle();
  deepEqual([page(p), undoSays(p) === 'off'], [['', 'Text'], false]);
});

test('once something is written in the text, Undo keys are the text’s own', async (t) => {
  const p = await open(t);
  await p.type('Mine');
  await p.key('Enter');
  await p.type('T');
  const { KeyboardEvent } = p.document.defaultView;
  const key = new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true });
  p.at().dispatchEvent(key);
  await settled();
  deepEqual([key.defaultPrevented, at(p), p.at().value], [false, 'p1', 'T']);
});

test('an older page with its words in another field opens with them, and isn’t taken for a blank one', async (t) => {
  const old = /** @type {any} */ (createNewPage());
  old.blocks = [{ type: 'heading', id: 'h1', level: 1, title: 'OLD TITLE' },
    { type: 'paragraph', id: 'p1', title: 'OLD TEXT' }];
  const p = await ownPage(t, old);
  equal(p.at().localName === 'textarea', false);
  deepEqual(drawn(p), ['OLD TITLE', 'OLD TEXT']);
  await p.press(p.byId('reset'));
  equal(p.byId('reset-status').textContent, 'Nothing to reset: the page already has its 2 blocks.');
  p.editor.focusBlock('h1');
  await p.key('Enter');
  equal(p.at().placeholder, 'OLD TITLE');
});

test('an empty title and a new level in one change is refused, whichever comes first', async (t) => {
  const p = await open(t);
  await p.type('Mine');
  await p.key('Escape');
  await p.s.settle();
  for (const set of [{ heading: '', level: 2 }, { level: 2, heading: '' }]) {
    equal(p.editor.apply({ op: 'patch-block', id: 'h1', set }), false);
  }
  deepEqual(page(p), ['Mine', '']);
});

test('somebody else’s empty page is loaded: the cursor is ready there too', async (t) => {
  const p = await open(t);
  await p.type('Mine');
  p.s.page = { ...p.s.page, section: createNewPage(), rev: '9' };
  await p.key('Escape');
  await p.s.settle();
  await p.press(p.byId('load-newer'));
  await p.say('load');
  await p.s.settle();
  deepEqual([page(p), at(p)], [['', ''], 'h1']);
});

test('readers, email and Terminal get neither word, and nothing where the text is empty', () => {
  for (const title of ['', 'Mine']) {
    const section = /** @type {any} */ (createNewPage());
    section.blocks[0].heading = title;
    const shape = /** @type {any} */ ({ id: 'a', rev: '1', draft: false, updatedAt: null, sections: [section],
      fields: [], readingOrder: ['h1', 'p1'] });
    const live = renderPageShape(shape), mail = inspectSection(section, {}, section.blocks);
    const terminal = project(section, {}, []);
    equal(live.status, 200);
    equal(live.html.includes('data-block="p1"'), false);
    const all = { live: live.html, mail: mail.html, terminal: JSON.stringify(terminal) };
    for (const [name, out] of Object.entries(all)) {
      equal(/>Title<|"Title"|Start writing/.test(String(out)), false, name);
    }
  }
});

test('a page with words opens as it did: no cursor, and no word of ours', async (t) => {
  const p = await ownPage(t);
  equal(at(p) === 'h1', false);
  deepEqual(page(p), ['Draft', 'Another paragraph']);
  equal(p.document.querySelector('[data-sample]') === null, true);
});

test('Publish request says to write a title first, for a page nobody has written on', async (t) => {
  const p = await open(t);
  equal(p.editor.isProofClean(), false);
  const why = p.document.querySelector('[data-slot=agility-publish] small')?.textContent;
  equal(why, 'Write a title first');
});
