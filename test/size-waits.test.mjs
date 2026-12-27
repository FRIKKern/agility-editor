// The window gets another size while the author is in a field of the panel: the layout waits until they are done with
// the field, and is then the one for the size the window has (docs/TEXT-OWNER.md, rule 3). In the block's own fields,
// in Layout, and in a new field's name. jsdom lays nothing out: where the field and the bar stand meanwhile is seen in
// Chrome only (test-support/text-owner-size.mjs).
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { panelPage } from '../test-support/panel-page.mjs';
import { mountAgilityEditor } from '@agility/editor';
import { mountViewport } from '../src/chrome/viewport-mount.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';

const section = (p1 = [3, 5, 5, 15]) => {
  const blocks = [{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
    ...['One', 'Two'].map((text, i) => ({ id: `p${i + 1}`, type: 'paragraph', text })),
    { id: 'l1', type: 'list', items: ['Oil', 'Wick'] }];
  return { type: 'section', id: 's1', blocks, layout: { mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 24, ref: true, places: Object.fromEntries(
      blocks.map(({ id }, i) => [id, { area: id === 'p1' ? p1 : [i * 2 + 1, 5, i * 2 + 3, 15] }])) } } } };
};
const WIDE = ['wide', '1440px'], COMPACT = ['compact', '375px'];
/** @typedef {{ editor: any, doc: Document, app?: any, field: () => HTMLInputElement, typed: string,
 *   applied: () => unknown, after: unknown }} Open `applied`: what the page has of it, and `after`: once it is in */

/** On Agility's own page, with block `id` chosen. @param {any} t @param {string} id */
async function own(t, id) {
  const i = panelPage(t), { editor, doc } = i;
  editor.section = section();
  const view = mountViewport(editor, { parent: editor.querySelector('[data-slot=agility-bar]') });
  t.after(() => view.destroy());
  editor.focusBlock(id);
  await pause(5);
  return { ...i, block: () => editor.section.blocks.find((/** @type {any} */ each) => each.id === id) };
}
/** With the cursor in the block's heading. @param {any} t @returns {Promise<Open>} */
async function heading(t) {
  const { editor, doc, box, block } = await own(t, 'h1');
  return { editor, doc, field: () => box('heading'), typed: 'Lamp notes, more', applied: () => block()?.heading,
    after: 'Lamp notes, more' };
}
/** With the cursor in the first item of a list. @param {any} t @returns {Promise<Open>} */
async function item(t) {
  const { editor, doc, box, block } = await own(t, 'l1');
  return { editor, doc, field: () => box('list-item'), typed: 'Lamp oil', applied: () => block()?.items[0],
    after: 'Lamp oil' };
}
/** With the cursor in a paragraph's Text. @param {any} t @returns {Promise<Open>} */
async function words(t) {
  const { editor, doc, box, block } = await own(t, 'p1');
  return { editor, doc, field: () => box('text'), typed: 'One more', applied: () => block()?.text, after: 'One more' };
}
/** An app. @param {any} t @param {number[]} [p1] where the first paragraph is */
async function app(t, p1) {
  const { doc } = panelPage(t), host = doc.createElement('div');
  doc.body.replaceChildren(host);
  const app = await mountAgilityEditor(host, { section: /** @type {any} */ (section(p1)) });
  t.after(() => { app.destroy(); host.remove(); });
  const editor = /** @type {any} */ (app.editor);
  editor.focusBlock('p1');
  await pause(5);
  return { app, editor, doc, host };
}
/** In an app, with the cursor in Row under Layout. @param {any} t @returns {Promise<Open>} */
async function row(t, /** @type {number[] | undefined} */ p1 = undefined) {
  const i = await app(t, p1);
  /** @type {HTMLElement} */ (i.host.querySelector('[data-slot=agility-place-toggle] [data-slot=button]')).click();
  return { ...i, field: () => /** @type {HTMLInputElement} */ (i.host.querySelector('input[name=row]')), typed: '12',
    applied: () => i.editor.section.layout.frames.wide.places.p1.area[0] !== 3, after: true };
}
/** In an app, with the cursor in a new field's name. @param {any} t @returns {Promise<Open>} */
async function name(t) {
  const i = await app(t);
  return { ...i, typed: 'intro', applied: () => i.editor.fields.length, after: 0,
    field: () => /** @type {HTMLInputElement} */ (i.host.querySelector('input[aria-label="Field name"]')) };
}
const FIELDS = { 'the block’s own field': heading, 'a number under Layout': row, 'a new field’s name': name };

/** The cursor is in the field, and something is typed. @param {any} t @param {(t: any) => Promise<Open>} at
 * @param {boolean} [types] */
async function open(t, at, types = true) {
  const observers = new Set(), screen = { width: 1440 };
  const { doc } = panelPage(t), win = /** @type {any} */ (doc.defaultView);
  win.ResizeObserver = class {
    constructor(/** @type {Function} */ run) { this.run = run; this.targets = /** @type {Element[]} */ ([]); }
    observe(/** @type {Element} */ target) { this.targets.push(target); observers.add(this); }
    unobserve() {}
    disconnect() { observers.delete(this); }
  };
  Object.defineProperty(win.HTMLElement.prototype, 'clientWidth', { configurable: true,
    get() { return this.localName === 'bp-agility' ? screen.width : 0; } });
  t.after(() => { delete win.ResizeObserver; delete win.HTMLElement.prototype.clientWidth; });
  const i = await at(t), { editor, field } = i, canvas = editor.querySelector('[data-slot=agility-canvas]');
  /** @type {string[]} */ const drawn = [];
  const watch = new win.MutationObserver(() => drawn.push(editor.frame));
  watch.observe(editor, { attributeFilter: ['frame'] });
  t.after(() => watch.disconnect());
  const input = field();
  const it = { ...i, win, input, drawn, canvas, shown: () => [editor.frame, canvas.style.inlineSize],
    /** The window gets these sizes, one after the other. */
    async sizes(/** @type {number[]} */ ...widths) {
      for (screen.width of widths) {
        for (const each of [...observers]) each.run(each.targets.map((/** @type {any} */ target) =>
          ({ target, contentRect: { width: target.clientWidth } })), each);
        await pause(2);
      }
      await pause(15);
    },
    send: (/** @type {string} */ type, /** @type {EventTarget} */ target, more = {}) => target.dispatchEvent(
      Object.assign(new win.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, detail: 1, ...more }),
        { pointerType: 'mouse', pointerId: 1, isPrimary: true })),
    async type(/** @type {string} */ words) {
      input.focus();
      input.value = words;
      input.dispatchEvent(new win.Event('input', { bubbles: true }));
      await pause(2);
    },
    async key(/** @type {string} */ key) {
      input.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      await pause(15);
    },
    async leave() { input.blur(); await pause(15); },
    /** The author goes on to another field: with Tab or Shift+Tab, or with the mouse, until it is let go.
     * @param {HTMLInputElement} to @param {string} how */
    goes(to, how) {
      if (how === 'a click') it.send('pointerdown', to, { buttons: 1 });
      else i.doc.activeElement?.dispatchEvent(new win.KeyboardEvent('keydown',
        { key: 'Tab', shiftKey: how === 'Shift+Tab', bubbles: true, cancelable: true }));
      to.focus();
    },
    /** A letter more in the field with the cursor. @param {HTMLInputElement} to @param {string} words */
    writes(to, words) {
      to.value = words;
      to.dispatchEvent(new win.Event('input', { bubbles: true }));
    },
    /** Nothing has happened to the field, and the layout is the one from before. */
    waits(words = i.typed) {
      assert.deepEqual([it.shown(), drawn], [WIDE, []], 'the layout waits');
      assert.equal(doc.activeElement, input, 'the cursor is in the field');
      assert.equal(input.value, words);
    } };
  assert.deepEqual(it.shown(), WIDE);
  if (types) await it.type(i.typed);
  else input.focus();
  return it;
}

for (const [what, at] of Object.entries(FIELDS)) {
  test(`one, two and many new sizes: ${what}`, async (t) => {
    const i = await open(t, at), number = i.input.type === 'number';
    if (!number) i.input.setSelectionRange(1, 4);
    await i.sizes(390);
    i.waits();
    await i.sizes(700);
    i.waits();
    await i.sizes(1300, 500, 1000, 320, 390);
    assert.deepEqual([i.editor.frame, i.drawn], ['wide', []]);
    if (!number) assert.deepEqual([i.input.selectionStart, i.input.selectionEnd], [1, 4]);
    await i.leave();
    assert.deepEqual([i.shown(), i.drawn], [COMPACT, ['compact']], 'the size the window has, once');
    assert.equal(i.applied(), i.after);
  });
  test(`back to the first size: ${what}`, async (t) => {
    const i = await open(t, at);
    await i.sizes(390, 1440);
    i.waits();
    await i.leave();
    assert.deepEqual([i.shown(), i.drawn], [WIDE, []], 'nothing is drawn in another layout');
  });
  test(`it is taken away without a word: ${what}`, async (t) => {
    const i = await open(t, at);
    await i.sizes(390);
    i.waits();
    i.input.remove();
    await pause(15);
    assert.deepEqual(i.shown(), COMPACT);
  });
  test(`its part of the panel is hidden: ${what}`, async (t) => {
    const i = await open(t, at);
    await i.sizes(390);
    /** @type {HTMLElement} */ (i.input.closest('ui-field')).hidden = true;
    await pause(15);
    assert.deepEqual(i.shown(), COMPACT);
  });
  test(`the author presses a block, and then lets go: ${what}`, async (t) => {
    const i = await open(t, at), node = i.canvas.querySelector('[data-block-id=p2]');
    await i.sizes(390);
    i.send('pointerdown', node, { buttons: 1 });
    i.input.blur();
    await pause(30);
    assert.deepEqual([i.shown(), i.drawn], [WIDE, []], 'the block stays under the press');
    assert.ok(node.isConnected);
    i.send('pointerup', node);
    await pause(30);
    assert.deepEqual([i.shown(), i.drawn], [COMPACT, ['compact']]);
    assert.equal(i.applied(), i.after);
  });
  test(`the author presses something beside the page: ${what}`, async (t) => {
    const i = await open(t, at), beside = i.doc.body.appendChild(i.doc.createElement('button'));
    t.after(() => beside.remove());
    for (const end of ['pointerup', 'pointercancel', 'pointermove']) {
      await i.type(i.typed);
      const was = i.shown();
      await i.sizes(was[0] === 'wide' ? 390 : 1440);
      i.send('pointerdown', beside, { buttons: 1 });
      beside.focus();
      await pause(15);
      assert.deepEqual(i.shown(), was, 'nothing moves under the press');
      // The release can go missing: the mouse then comes back without a button.
      i.send(end, beside);
      await pause(15);
      assert.notDeepEqual(i.shown(), was, end);
    }
  });
}

/** From one field to the next, and what the author then writes there.
 * @type {Record<string, [(t: any) => Promise<Open>, (doc: Document) => any, string]>} */
const NEXT = {
  'from Heading to Link target': [heading, (doc) => doc.querySelector('.inspector [name=anchor]'), 'lamps'],
  'from Row to Column under Layout': [row, (doc) => doc.querySelector('input[name=col]'), '7'],
  'from one item of a list to the next': [item, (doc) => doc.querySelectorAll('[name=list-item]')[1], 'Long wick'],
  'from a new field’s name to its title': [name, (doc) => doc.querySelector('input[aria-label="Field title"]'), 'In'],
};
for (const [what, [at, find, words]] of Object.entries(NEXT)) {
  for (const how of ['Tab', 'Shift+Tab', 'a click']) for (const types of [true, false]) {
    test(`${how} ${what}, ${types ? 'with words' : 'with nothing typed'}: the layout comes`, async (t) => {
      const i = await open(t, at, types), was = i.applied(), next = /** @type {HTMLInputElement} */ (find(i.doc));
      assert.ok(next && next !== i.input);
      await i.sizes(700, 390);
      i.waits(i.input.value);
      i.goes(next, how);
      if (how === 'a click') {
        await pause(15);
        assert.deepEqual(i.shown(), WIDE, 'the field stays under the press');
        i.send('pointerup', next);
      }
      await pause(15);
      assert.deepEqual([i.shown(), i.drawn], [COMPACT, ['compact']], 'once, at the size the window has');
      assert.equal(i.doc.activeElement, next, 'the cursor is in the new field');
      assert.deepEqual(i.applied(), types ? i.after : was);
      if (at === name) assert.equal(i.input.value, types ? i.typed : '', 'it stays until the field is added');
      // The next new size waits for the new field.
      i.writes(next, words);
      await i.sizes(1440);
      assert.deepEqual([i.shown(), next.value], [COMPACT, words]);
      assert.equal(i.doc.activeElement, next);
      next.blur();
      await pause(15);
      assert.deepEqual(i.shown(), WIDE);
    });
  }
  test(`${what}, with a letter there before the layout comes: it waits for that field`, async (t) => {
    const i = await open(t, at), next = /** @type {HTMLInputElement} */ (find(i.doc));
    await i.sizes(390);
    i.goes(next, 'Tab');
    i.writes(next, words[0]);
    await pause(15);
    assert.deepEqual([i.shown(), next.value], [WIDE, words[0]]);
    i.writes(next, words);
    await i.sizes(700, 390);
    assert.deepEqual([i.shown(), next.value], [WIDE, words]);
    assert.equal(i.doc.activeElement, next);
    next.blur();
    await pause(15);
    assert.deepEqual([i.shown(), i.applied()], [COMPACT, i.after]);
  });
}

/** What is selected in a number, which a page can't ask for: jsdom takes it away with a new value, as a browser does.
 * @param {any} input @returns {[number, number]} */
const selected = (input) => {
  const own = input[/** @type {symbol} */ (Object.getOwnPropertySymbols(input).find((s) => s.description === 'impl'))];
  return [own._selectionStart, own._selectionEnd];
};
/** A digit, as a browser puts it in: over what is selected. @param {any} i @param {HTMLInputElement} input
 * @param {string} digit */
const types = (i, input, digit) => {
  const [from, to] = selected(input);
  i.writes(input, input.value.slice(0, from) + digit + input.value.slice(to));
};
/** The first paragraph stands beside the heading in Wide and below it in Compact, so each number is another there.
 * @type {[string, string, string, string, string][]} */
const NUMBERS = [['row', 'col', 'Tab', '15', '1'], ['col', 'row', 'Shift+Tab', '1', '3'],
  ['row', 'colSpan', 'Tab', '9', '8'], ['row', 'rowSpan', 'Tab', '2', '2']];
for (const [from, to, how, wide, compact] of NUMBERS) {
  const start = async (/** @type {any} */ t) => {
    const box = (/** @type {any} */ i, /** @type {string} */ name) => i.host.querySelector(`input[name=${name}]`);
    const i = await open(t, async (t) => {
      const at = /** @type {any} */ (await row(t, [1, 15, 3, 24]));
      return { ...at, field: () => box(at, from) };
    }, false), next = /** @type {HTMLInputElement} */ (box(i, to));
    await i.sizes(390);
    i.goes(next, how);
    next.select(); // as Tab does
    assert.deepEqual([i.shown(), next.value, selected(next)], [WIDE, wide, [0, wide.length]]);
    return { i, next, landed: async () => { await pause(15); assert.deepEqual([i.shown(), next.value],
      [COMPACT, compact]); } };
  };
  test(`${how} from ${from} to ${to}: the new layout’s number is selected, and a digit takes its place`, async (t) => {
    const { i, next, landed } = await start(t);
    await landed();
    assert.deepEqual([i.doc.activeElement === next, selected(next)], [true, [0, compact.length]]);
    types(i, next, '7');
    assert.equal(next.value, '7');
  });
  test(`${how} from ${from} to ${to}, then a key or a press: nothing is selected for the author`, async (t) => {
    for (const does of ['ArrowRight', 'pointerdown']) {
      const { i, next, landed } = await start(t);
      if (does === 'pointerdown') i.send(does, next, { buttons: 1 });
      else next.dispatchEvent(new i.win.KeyboardEvent('keydown', { key: does, bubbles: true }));
      next.type = 'text';
      next.setSelectionRange(1, 1);
      next.type = 'number';
      if (does === 'pointerdown') i.send('pointerup', next);
      await landed();
      assert.deepEqual(selected(next), [1, 1]);
    }
  });
}

test('back in the same field, the layout has come, and the next new size waits again', async (t) => {
  const i = await open(t, heading);
  await i.sizes(390);
  i.goes(/** @type {any} */ (i.doc.querySelector('.inspector [name=anchor]')), 'Tab');
  await pause(15);
  i.goes(i.input, 'Shift+Tab');
  await pause(15);
  assert.deepEqual([i.shown(), i.drawn], [COMPACT, ['compact']]);
  await i.sizes(1440);
  assert.deepEqual([i.shown(), i.doc.activeElement === i.input], [COMPACT, true]);
  await i.leave();
  assert.deepEqual([i.shown(), i.applied()], [WIDE, i.after]);
});

test('a number that can’t be used is named when the author goes on to the next field', async (t) => {
  const i = await open(t, row);
  await i.type('-1');
  await i.sizes(390);
  i.goes(/** @type {any} */ (i.doc.querySelector('input[name=col]')), 'Tab');
  await pause(15);
  assert.deepEqual([i.shown(), i.applied()], [COMPACT, false]);
  assert.match(i.doc.body.textContent ?? '', /Row -1/);
});

test('Enter puts it in the page, and ends the wait, with the cursor still there. The next letter waits again',
  async (t) => {
    for (const at of [heading, row]) {
      const i = await open(t, at);
      await i.sizes(390);
      i.waits();
      await i.key('Enter');
      assert.deepEqual([i.shown(), i.applied()], [COMPACT, i.after]);
      assert.equal(i.doc.activeElement, i.input);
      await i.sizes(1440);
      assert.deepEqual(i.shown(), WIDE, 'at once, as nothing is open');
      await i.type(i.typed === '12' ? '9' : 'Lamp notes again');
      await i.sizes(390);
      assert.deepEqual(i.shown(), WIDE);
      await i.leave();
      assert.deepEqual(i.shown(), COMPACT);
    }
  });

test('Enter in a list goes to a new item, and the layout comes. In Text it is a new line, and it waits', async (t) => {
  const i = await open(t, item);
  await i.sizes(390);
  await i.key('Enter');
  assert.deepEqual([i.shown(), i.applied()], [COMPACT, i.after]);
  const at = /** @type {HTMLInputElement} */ (i.doc.activeElement);
  assert.deepEqual([at.name, at.value, at === i.input], ['list-item', '', false], 'the cursor is in the new item');
  const j = await open(t, words);
  await j.sizes(390);
  await j.key('Enter');
  j.waits();
  await j.leave();
  assert.deepEqual([j.shown(), j.applied()], [COMPACT, j.after]);
});

test('Enter that can’t put it in the page ends nothing, and leaving the field does', async (t) => {
  for (const [at, wrong] of /** @type {const} */ ([[heading, ''], [row, '-1'], [name, 'intro']])) {
    const i = await open(t, at);
    await i.type(wrong);
    await i.sizes(390);
    await i.key('Enter');
    i.waits(wrong);
    await i.leave();
    assert.deepEqual(i.shown(), COMPACT);
  }
});

test('Escape ends the wait', async (t) => {
  const i = await open(t, heading);
  await i.sizes(390);
  await i.key('Escape');
  assert.deepEqual([i.shown(), i.applied()], [COMPACT, i.after]);
});

test('a save takes nothing from the field, and the layout goes on waiting', async (t) => {
  const i = await open(t, row);
  await i.sizes(390);
  await i.app.save();
  await pause(15);
  i.waits();
  await i.leave();
  assert.deepEqual(i.shown(), COMPACT);
});

test('a lock leaves the field with the author, and the layout comes when they leave it, locked or not', async (t) => {
  for (const at of [heading, row]) {
    const i = await open(t, at);
    await i.sizes(390);
    i.editor.readOnly = true;
    await pause(15);
    i.waits();
    await i.key('Enter');
    i.waits();
    await i.leave();
    assert.deepEqual(i.shown(), COMPACT);
  }
});

test('somebody else’s step draws the page, and the layout still waits', async (t) => {
  for (const at of Object.values(FIELDS)) {
    const i = await open(t, at);
    await i.sizes(390);
    i.editor.apply([{ op: 'patch-block', id: 'p2', set: { text: 'Changed' } }], 'Agent');
    await pause(15);
    assert.match(i.canvas.textContent, /Changed/);
    i.waits();
  }
});

test('another block is chosen for the author, and the field goes with its own', async (t) => {
  const i = await open(t, heading);
  await i.sizes(390);
  i.editor.select(['p1']);
  await pause(15);
  assert.deepEqual([i.shown(), i.applied()], [COMPACT, i.after]);
});

/** Drawing the layout can take another turn after the page changes or the app answers. What comes must also stay:
 * for as long as the old fixed wait it is looked at again and again, so a wrong layout in between is seen too.
 * @param {() => boolean} ready @param {string} what */
async function waitFor(ready, what) {
  const end = performance.now() + 3000;
  while (!ready()) {
    if (performance.now() >= end) assert.fail(`Waited 3 seconds for ${what}`);
    await pause(5);
  }
  const stay = performance.now() + 20;
  while (performance.now() < stay) {
    await pause(1);
    assert.ok(ready(), `${what}: it came, and went again`);
  }
}
/** The layout for the small window is drawn, and is the one that stands. @param {any} i */
const smallStands = (i) => i.drawn.length > 0 && isDeepStrictEqual(i.shown(), COMPACT);

/** Record from before the act through its last wait. Watch the original nodes directly, including the parents
 * across a shadow boundary: replacing a field or moving its whole panel must not leave a fresh, clean history.
 * @param {any} i @param {() => void | Promise<void>} act */
async function checkLayout(i, act) {
  const { doc, input, editor, canvas } = i, path = new Set();
  /** @type {MutationRecord[]} */ const changes = [];
  const watch = new doc.defaultView.MutationObserver((records) => changes.push(...records));
  for (let node of [input, canvas, editor]) {
    for (; node && !path.has(node); node = node.parentNode ?? node.host) {
      path.add(node);
      const attributeFilter = ['hidden'];
      if (node === editor) attributeFilter.push('frame');
      if (node === canvas) attributeFilter.push('style');
      watch.observe(node, { childList: true, attributeOldValue: true, attributeFilter });
    }
  }
  const focus = [], note = (/** @type {Event} */ event) => focus.push(event.type);
  input.addEventListener('blur', note);
  input.addEventListener('focus', note);
  try {
    await act();
  } finally {
    changes.push(...watch.takeRecords());
    watch.disconnect();
    input.removeEventListener('blur', note);
    input.removeEventListener('focus', note);
  }

  // Each old value is the result of the previous write, even for two writes in the same turn. Only the last
  // value is read from the live node. Other style changes do not count as a new width.
  const frames = [], widths = [], style = doc.createElement('div').style;
  const width = (/** @type {string} */ value) => { if (value !== widths.at(-1)) widths.push(value); };
  for (const change of changes) {
    if (change.attributeName === 'frame') frames.push(change.oldValue);
    if (change.attributeName === 'style') {
      style.cssText = change.oldValue ?? '';
      width(style.inlineSize);
    }
    if (change.attributeName === 'hidden' && change.oldValue === null) assert.fail('the field or its page was hidden');
    for (const node of change.removedNodes) assert.ok(!path.has(node), 'the field or its page was removed');
  }
  frames.push(editor.getAttribute('frame'));
  width(canvas.style.inlineSize);
  assert.deepEqual(frames, [WIDE[0], COMPACT[0]], 'the layout changed once, to Compact');
  assert.deepEqual(widths, [WIDE[1], COMPACT[1]], 'the canvas changed size once, to 375px');
  assert.deepEqual(focus, [], 'the field kept the cursor');
  assert.ok(input.isConnected && input.getRootNode().activeElement === input, 'the field still has the cursor');
}

for (const hide of [false, true]) {
  const fault = hide ? 'a hidden heading' : 'a wrong canvas size';
  test(`the layout check catches ${fault} between two looks`, async (t) => {
    const { doc } = panelPage(t), editor = doc.createElement('div'), canvas = doc.createElement('div');
    const panel = doc.createElement('div'), input = doc.createElement('input');
    doc.body.append(editor);
    t.after(() => editor.remove());
    editor.append(canvas, panel);
    panel.attachShadow({ mode: 'open' }).append(input);
    input.name = 'heading';
    input.focus();
    editor.setAttribute('frame', WIDE[0]);
    canvas.style.inlineSize = WIDE[1];
    await assert.rejects(checkLayout({ doc, editor, canvas, input }, () => {
      editor.setAttribute('frame', COMPACT[0]);
      canvas.style.inlineSize = COMPACT[1];
      // Drive both timer callbacks before the next look, without yielding to the observer.
      for (const ms of [10, 18]) {
        if (hide) panel.hidden = ms === 10;
        else canvas.style.inlineSize = ms === 10 ? '768px' : COMPACT[1];
      }
      assert.deepEqual([editor.getAttribute('frame'), canvas.style.inlineSize], COMPACT);
      assert.equal(panel.hidden, false);
    }), hide ? /was hidden/ : /changed size once/);
  });
}

test('a new page has the layout for the window at once, with the cursor in a field that stays', async (t) => {
  const i = await open(t, heading), page = () => i.editor[STANDALONE_HISTORY]().page;
  await i.sizes(390);
  i.waits();
  const before = page();
  await checkLayout(i, async () => {
    i.editor.section = section();
    await waitFor(() => smallStands(i), 'the new page to draw its layout');
  });
  assert.notEqual(page(), before);
  assert.equal(i.doc.activeElement, i.input, 'the field is there, with the cursor');
  assert.equal(i.input.closest('[hidden]'), null, 'and can be seen');
  assert.deepEqual(i.shown(), COMPACT);
});

/** An app that answers each step when told to. @param {any} editor */
const answers = (editor) => {
  /** @type {{ yes: Function, no: Function }[]} */ const asked = [];
  editor.accept = () => new Promise((yes, no) => { asked.push({ yes, no }); });
  /** @param {'yes' | 'no'} how @param {{ ready: () => boolean, what: string }} [until] */
  async function answer(how, until) {
    asked.shift()?.[how](how === 'yes' ? { rev: 'next', field_revs: {} } : new Error('Declined'));
    if (!until) return pause(20); // Where nothing should happen, give it time to go wrong.
    await waitFor(until.ready, `${until.what} after a ${how} from the app`);
  }
  return { asked, answer };
};
for (const how of /** @type {const} */ (['yes', 'no'])) {
  test(`Enter in a number before an earlier step is answered, then a ${how}: the layout comes, and it goes in`,
    async (t) => {
      const i = await open(t, row), app = answers(i.editor);
      i.editor.apply([{ op: 'patch-block', id: 'p2', set: { text: 'Earlier' } }], 'Earlier');
      await i.sizes(390);
      await i.key('Enter');
      i.waits();
      assert.deepEqual([app.asked.length, i.applied()], [1, false], 'the number has to wait for the answer');
      await checkLayout(i, async () => {
        await app.answer(how, { ready: () => smallStands(i), what: 'the waiting layout to be drawn' });
        assert.deepEqual([i.shown(), i.drawn], [COMPACT, ['compact']]);
        assert.equal(i.doc.activeElement, i.input, 'the cursor is in the field');
        assert.equal(app.asked.length, 1, 'the number is on its way');
        await app.answer('yes', { ready: () => i.applied() === true, what: 'the number to go in the page' });
        assert.equal(i.applied(), true);
      });
    });
  test(`Enter in a number, one digit more, and then a ${how} to an earlier step: it waits`, async (t) => {
    const i = await open(t, row), app = answers(i.editor);
    i.editor.apply([{ op: 'patch-block', id: 'p2', set: { text: 'Earlier' } }], 'Earlier');
    await i.sizes(390);
    await i.key('Enter');
    await i.type('14');
    await app.answer(how);
    i.waits('14');
    assert.deepEqual([app.asked.length, i.applied()], [0, false], 'a number half typed is not put in the page');
    await i.leave();
    assert.deepEqual(i.shown(), COMPACT);
  });
}
test('Enter in a number before an earlier step is answered, beside one that can’t be used: both stay', async (t) => {
  const i = await open(t, row), app = answers(i.editor), col = i.doc.querySelector('input[name=col]');
  i.writes(/** @type {any} */ (col), '-1');
  i.editor.apply([{ op: 'patch-block', id: 'p2', set: { text: 'Earlier' } }], 'Earlier');
  await i.sizes(390);
  await i.key('Enter');
  await app.answer('yes');
  i.waits();
  assert.equal(/** @type {any} */ (col).value, '-1');
});

/** An article with three columns side by side, so narrow that a window of 900 px gets Compact. */
const columns = () => {
  const page = section(), places = page.layout.frames.wide.places;
  Object.assign(places, { p1: { area: [3, 1, 5, 7] }, p2: { area: [3, 7, 5, 13] }, l1: { area: [3, 13, 5, 25] } });
  Object.assign(page.layout, { article: true });
  return page;
};
test('a new page comes late, with the cursor in a field: its own layout comes, and the cursor stays', async (t) => {
  for (const at of [heading, item, words]) {
    const i = await open(t, at, false);
    await i.sizes(900);
    assert.equal(i.editor.frame, 'wide');
    i.input.setSelectionRange(1, 2);
    i.editor.section = columns();
    await pause(20);
    assert.equal(i.editor.frame, 'compact');
    assert.deepEqual([i.doc.activeElement === i.input, i.input.selectionStart, i.input.selectionEnd], [true, 1, 2]);
  }
});

test('a new page came, and then a new size: only a field with a letter typed since holds it up', async (t) => {
  for (const at of [heading, item, words]) {
    const i = await open(t, at, false), was = i.input.value;
    i.editor.section = section();
    await pause(20);
    i.input.setSelectionRange(1, 2);
    await i.sizes(390);
    assert.deepEqual([i.shown(), i.input.value], [COMPACT, was]);
    assert.deepEqual([i.doc.activeElement === i.input, i.input.selectionStart, i.input.selectionEnd], [true, 1, 2]);
    await i.type(i.typed);
    await i.sizes(1440);
    assert.deepEqual([i.shown(), i.input.value, i.doc.activeElement === i.input], [COMPACT, i.typed, true]);
    await i.leave();
    assert.deepEqual([i.shown(), i.applied()], [WIDE, i.after]);
  }
});

/** A page with a Compact layout of its own. */
const compact = () => {
  const page = section(), at = page.blocks.map(({ id }, i) => [id, { area: [i * 2 + 1, 1, i * 2 + 3, 9] }]);
  Object.assign(page.layout.frames, {
    compact: { cols: 8, pin: { by: 'owner', reason: 'Phone' }, places: Object.fromEntries(at) } });
  return page;
};
/** The pages an app brings, and the size that would give each of them Compact. */
const PAGES = /** @type {const} */ ({ 'the same layout': [section, 390], 'three columns': [columns, 900],
  'a Compact layout of its own': [compact, 390] });
for (const [what, [page, size]] of Object.entries(PAGES)) {
  test(`a new page came, and a number typed before it still stands: it holds a new size up, ${what}`, async (t) => {
    const i = await open(t, row);
    i.editor.section = page();
    await pause(20);
    await i.sizes(size);
    i.waits();
  });
  test(`Enter in a number before an earlier step is answered, and then a new page: the number stays, ${what}`,
    async (t) => {
      const i = await open(t, row), app = answers(i.editor);
      i.editor.apply([{ op: 'patch-block', id: 'p2', set: { text: 'Earlier' } }], 'Earlier');
      await i.key('Enter');
      i.editor.section = page();
      await pause(20);
      await i.sizes(size);
      i.waits();
      await app.answer('yes');
      i.waits();
      assert.deepEqual([app.asked.length, i.applied()], [0, false], 'it does not go in the new page by itself');
      await i.key('Enter');
      assert.equal(app.asked.length, 1, 'Enter again sends it');
      await app.answer('yes', { ready: () => i.applied() === true, what: 'the number to go in the new page' });
      assert.equal(i.applied(), true);
    });
  test(`a new page came, and nothing is typed: a number under Layout keeps its field, ${what}`, async (t) => {
    const i = await open(t, row, false);
    i.editor.section = page();
    await pause(20);
    await i.sizes(size);
    i.waits('3');
    assert.equal(i.input.closest('[hidden]'), null, 'the field can be seen');
    await i.type(i.typed);
    i.waits();
    await i.key('Enter');
    assert.equal(i.applied(), true);
  });
  for (const [where, at] of Object.entries({ Text: words, 'a new field’s name': name }))
    test(`a number under Layout stands while the cursor is in ${where}, and a new page came: it stays, ${what}`,
      async (t) => {
        const i = await open(t, at, false), was = i.input.value;
        const number = /** @type {HTMLInputElement} */ (i.doc.querySelector('input[name=row]'));
        const layout = i.doc.querySelector('[data-slot=agility-place-toggle] [data-slot=button]');
        if (number.closest('[hidden]')) /** @type {HTMLElement} */ (layout).click();
        number.focus();
        i.writes(number, '12');
        i.goes(i.input, 'Tab');
        await pause(5);
        i.editor.section = page();
        await pause(20);
        await i.sizes(size);
        i.waits(was);
        assert.deepEqual([number.value, number.closest('[hidden]')], ['12', null]);
      });
}

test('a new page in an app has the layout for the window at once, where its field is hidden', async (t) => {
  const i = await open(t, row);
  await i.sizes(390);
  await i.app.reopen({ discard: true });
  await pause(15);
  assert.ok(i.input.closest('[hidden]'));
  assert.deepEqual(i.shown(), COMPACT);
});

test('with no field open the layout changes at once: on a block, and on a button in the panel', async (t) => {
  const i = await open(t, heading);
  await i.leave();
  await i.sizes(390);
  assert.deepEqual(i.shown(), COMPACT);
  const button = i.input.closest('[data-slot=agility-block-inspector]')?.querySelector('button, [data-slot=button]');
  /** @type {HTMLElement} */ (button).tabIndex = 0;
  /** @type {HTMLElement} */ (button).focus();
  assert.equal(i.doc.activeElement, button);
  await i.sizes(1440);
  assert.deepEqual(i.shown(), WIDE);
});

test('a field of the app’s own beside the editor holds nothing up', async (t) => {
  const i = await open(t, row), title = i.doc.body.appendChild(i.doc.createElement('input'));
  t.after(() => title.remove());
  title.focus();
  await i.sizes(390);
  assert.deepEqual(i.shown(), COMPACT);
});

test('a width the author picks meanwhile stands', async (t) => {
  const i = await open(t, row);
  await i.sizes(390);
  await i.leave();
  await i.sizes(1440);
  await i.type('8');
  await i.sizes(390);
  i.app.setViewport(768);
  await i.leave();
  assert.deepEqual(i.shown(), ['wide', '768px']);
});

test('an editor that is taken away meanwhile is left alone', async (t) => {
  const i = await open(t, row);
  await i.sizes(390);
  i.app.destroy();
  await pause(15);
  assert.deepEqual([i.editor.getAttribute('frame'), i.drawn], ['wide', []]);
});
