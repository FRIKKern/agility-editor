// What an author writes in "Edit paragraph" never goes away without a word, also when Apply isn't pressed
// (docs/TEXT-OWNER.md, rule 3): on Agility's own page and in an app.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { renderPageShape } from '@agility/editor/render';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { written } from '../src/chrome/paragraph-form.js';
import { mountViewport } from '../src/chrome/viewport-mount.js';
import { applyFieldStep } from '../src/element/field-step.js';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document, ONE = 'Draft', TWO = 'Another paragraph', MORE = `${TWO} and more`;
const FORM = '[aria-label="Edit paragraph"][role=group]';
const PANELS = [{ id: 'binding', mount({ editor, details, setFields, onBusy }) {
  const binding = mountBindingPanel(editor, details, { onFields: setFields });
  onBusy((busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
  return binding.load;
} }, { id: 'viewport', mount({ editor }) {
  mountViewport(editor, { parent: editor.querySelector('[data-slot=agility-bar]') });
} }];
const PLACES = { 'Agility’s own page': (/** @type {any} */ t) => own(t, PANELS), 'an app': WAYS['an app'] };

/** @param {any} root */
const tools = (root) => {
  const form = () => root.querySelector(FORM), box = () => form()?.querySelector('textarea');
  const press = async (/** @type {string} */ label) => {
    root.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
    await quiet();
  };
  const type = async (/** @type {any} */ input, /** @type {string} */ value) => {
    input.value = value;
    input.dispatchEvent(new view.Event('input', { bubbles: true }));
    await quiet();
  };
  const choose = async (/** @type {string} */ slot, /** @type {string} */ value) => {
    const part = root.querySelector(`ui-segmented-control[aria-label="${slot}"]`);
    // As BarkUI does: the value is there unless the page says no.
    const was = part.value, event = new view.CustomEvent('valuechange', { detail: { value }, cancelable: true });
    if (part.dispatchEvent(event)) part.value = value;
    await quiet();
    return { was, stopped: event.defaultPrevented };
  };
  const said = () => [...root.querySelectorAll('[data-slot=agility-said-line] [role=status]')]
    .filter((line) => !line.closest('[hidden]')).map((line) => line.textContent).filter(Boolean).join(' ');
  const open = () => !!form();
  return { form, open, box, press, type, choose, said, note: () => form().lastChild.textContent };
};

/** The form is open on the last paragraph. @param {any} t @param {(t: any) => Promise<any>} mount */
async function opened(t, mount) {
  const page = await mount(t), { editor } = page, at = tools(doc);
  editor.select(['p1']);
  await quiet();
  await at.press('Edit paragraph');
  assert.equal(doc.activeElement, at.box());
  const steps = () => editor.canUndo?.() ?? !doc.querySelector('ui-button[aria-label=Undo]').hasAttribute('disabled');
  const words = () => editor.section.blocks.map((/** @type {any} */ block) => block.text
    ?? block.content.blocks[0].content.map((/** @type {any} */ run) => run.text).join(''));
  const text = (/** @type {string} */ id) => editor.querySelector(`[data-block-id=${id}] p`).textContent;
  return { ...page, ...at, words, steps, text, chosen: () => doc.activeElement?.getAttribute('data-block-id') };
}

// One comparison per table cell, and no more cells than the test says. Only the synchronous call has the counter.
function measured(run, most = 4_000_000) {
  const original = globalThis.Uint16Array;
  let cells = 0, writes = 0;
  globalThis.Uint16Array = new Proxy(original, {
    construct(Type, [length]) {
      cells += length;
      assert.ok(cells <= most, 'Cancel exceeded the word table budget');
      return new Proxy(new Type(length), {
        set(row, key, value) {
          if (++writes > most) assert.fail('too many word comparisons');
          row[key] = value;
          return true;
        },
      });
    },
  });
  try { return { result: run(), cells, writes }; }
  finally { globalThis.Uint16Array = original; }
}

test('Cancel in 100,000 saved words closes in the click and names just the insertion', async (t) => {
  const a = await opened(t, PLACES['Agility’s own page']);
  const left = 'a '.repeat(50_000), right = 'b '.repeat(50_000).trim(), was = left + right;
  assert.equal(was.split(' ').length, 100_000);
  await a.type(a.box(), was);
  await a.press('Apply paragraph');
  assert.equal(a.waiting(), 1);
  await a.answer();
  assert.equal(a.words()[1], was);
  assert.deepEqual(a.stored().blocks[1], a.editor.section.blocks[1]);
  await a.press('Edit paragraph');
  assert.equal(a.box().value, was);
  const now = left + 'extra ' + right;
  await a.type(a.box(), now);
  assert.equal(a.text('p1'), now);
  const cancel = a.form().querySelector('ui-button[aria-label="Cancel paragraph"] [data-slot=button]');
  const { cells, writes } = measured(() => cancel.click());
  assert.deepEqual([cells, writes], [0, 0], 'after both ends are cut, no old words remain');
  assert.equal(a.open(), false);
  await quiet();
  assert.match(a.said(), /You pressed Cancel.*[Gg]one: extra\./);
  assert.equal(a.text('p1'), was);
  assert.equal(a.waiting(), 0);
  assert.deepEqual(a.stored().blocks[1], a.editor.section.blocks[1]);
});

// However long the paragraph is, what differs is compared word by word.
test('Cancel leaves out the shared word in a paragraph of any length', () => {
  const old = 'a '.repeat(999) + 'same ' + 'b '.repeat(1000);
  const first = 'x '.repeat(999).trim(), last = 'y '.repeat(1000).trim();
  const middle = first + ' same ' + last;
  assert.deepEqual([old.trim(), middle].map(s => s.split(' ').length), [2000, 2000]);
  const compare = (words, most) => measured(() => written('start ' + old + 'end', 'start ' + words + ' end'), most);
  assert.deepEqual(compare(middle), { result: [first, last], cells: 4_000_000, writes: 4_000_000 });
  const more = middle + ', extra';
  assert.equal(more.split(' ').length, 2001);
  const cells = 2000 * 2001;
  assert.deepEqual(compare(more, cells), { result: [first, last + ', extra'], cells, writes: cells });
});

test('Cancel keeps the earliest matching copy when the last word is repeated', () => {
  const before = 'start a b', after = 'start c b d, b';
  assert.equal(after.split(' ').filter(word => word === 'b').length, 2);
  assert.deepEqual(measured(() => written(before, after)), { result: ['c', 'd, b'], cells: 3, writes: 3 });
  assert.deepEqual(written('a b', 'b a'), ['a'], 'skip the old word on a tie');
  assert.deepEqual(written('15', '1.5'), []);
});

// e212ba7b calls both stretches of saved words lost, with or without the one new word.
for (const count of [2001, 2002]) {
  const left = 'a '.repeat(999), right = 'b '.repeat(count - 1002).trim();
  const was = 'first ' + left + 'middle ' + right + ' last';
  for (const added of ['', 'fresh ']) {
    const now = left + added + right, side = count === 2001 ? 'below' : 'above';
    test(`Cancel just ${side} the limit after three deletions names ${added ? 'only fresh' : 'nothing'}`, async (t) => {
      const a = await opened(t, PLACES['Agility’s own page']);
      const m = was.split(' ').length, n = now.split(' ').length;
      assert.deepEqual([m, n], [count, count - (added ? 2 : 3)]);
      assert.ok(side === 'below' ? m * n < 4_000_000 : m * n > 4_000_000);
      await a.type(a.box(), was);
      await a.press('Apply paragraph');
      assert.equal(a.waiting(), 1);
      await a.answer();
      await a.press('Edit paragraph');
      assert.equal(a.box().value, was);
      await a.type(a.box(), now);
      assert.equal(a.text('p1'), now);
      await a.press('Cancel paragraph');
      assert.deepEqual([a.open(), a.text('p1'), a.words()[1], a.waiting()], [false, was, was, 0]);
      assert.ok(doc.querySelector('[data-slot=agility-said-line]'));
      if (added) assert.match(a.said(), /You pressed Cancel.*[Gg]one: fresh\.$/);
      else {
        assert.doesNotMatch(a.said(), /Cancel|[Gg]one/);
        assert.deepEqual(measured(() => written(was, now)), { result: [], cells: 0, writes: 0 });
      }
    });
  }
}

// b04a9fa8 calls about 2,000 saved words lost in both: a word at the front has another copy near the end.
const NUMBERED = Array.from({ length: 2100 }, (_, i) => (i === 2049 ? 'net' : `o${i + 1}`));
const FAR_APART = {
  'the last word moved to the front and the middle one deleted names nothing': [
    'a '.repeat(1000) + 'middle ' + 'b '.repeat(1000) + 'end', 'end ' + 'a '.repeat(1000) + 'b '.repeat(1000).trim()],
  'two words written at the front and one deleted near the end names just the two': [NUMBERED.join(' '),
    ['net', 'fresh', ...NUMBERED.filter((word) => word !== 'o2095')].join(' '), 'net fresh'],
};
for (const [name, [was, now, gone]] of Object.entries(FAR_APART)) {
  test(`Cancel in a long paragraph with ${name}`, async (t) => {
    const a = await opened(t, PLACES['Agility’s own page']);
    await a.type(a.box(), was);
    await a.press('Apply paragraph');
    assert.equal(a.waiting(), 1);
    await a.answer();
    await a.press('Edit paragraph');
    assert.equal(a.box().value, was);
    await a.type(a.box(), now);
    assert.equal(a.text('p1'), now);
    await a.press('Cancel paragraph');
    assert.deepEqual([a.open(), a.text('p1'), a.words()[1], a.waiting()], [false, was, was, 0]);
    assert.ok(doc.querySelector('[data-slot=agility-said-line]'));
    if (gone) assert.ok(a.said().endsWith(`one: ${gone}.`), a.said().slice(0, 200));
    else assert.doesNotMatch(a.said(), /Cancel|[Gg]one/);
  });
}

const piece = (text, ...marks) => ({ type: 'text', text, marks });
const guide = { type: 'link', href: 'https://example.org/guide' };
const map = { type: 'link', href: 'https://example.org/map' };
const italic = { type: 'italic' };
const twice = [piece('here', guide), piece(' or '), piece('here', map)];
const town = [piece('to '), piece('town', map)];

function change(box, inputType, start, end, text = '') {
  box.setSelectionRange(start, end);
  const fire = (type) => box.dispatchEvent(new view.InputEvent(type, { bubbles: true, cancelable: true, inputType }));
  assert.ok(fire('beforeinput'));
  box.setRangeText(text, start, end, 'end');
  assert.deepEqual([box.selectionStart, box.selectionEnd], [start + text.length, start + text.length]);
  fire('input');
}

const EDITS = [
  ['delete the first link and the words between', [piece('our guide', guide), piece(' or '), piece('our map', map)],
    [['deleteContentBackward', 0, 13]], [piece('our map', map)]],
  ['delete plain words before a link', town, [['deleteContentBackward', 0, 3]], [piece('town', map)]],
  ['delete plain words before italics', [piece('to '), piece('town', italic)],
    [['deleteContentBackward', 0, 3]], [piece('town', italic)]],
  ['delete the first here', twice, [['deleteContentBackward', 0, 8]], [piece('here', map)]],
  ['delete the second here', twice, [['deleteContentBackward', 4, 12]], [piece('here', guide)]],
  ['type and paste in a link', town, [['insertText', 4, 4, 'h'], ['insertFromPaste', 5, 5, 'e t']],
    [piece('to '), piece('the town', map)]],
  ['undo a deletion in the box and write on', twice,
    [['deleteContentBackward', 0, 8], ['historyUndo', 0, 0, 'here or '], ['insertText', 12, 12, '!']],
    [piece('here', guide), piece(' or '), piece('here!', map)]],
  ['replace two emoji with the second', [piece('👍'), piece('👎', italic)],
    [['insertReplacementText', 0, 4, '👎']], [piece('👎', italic)]],
];

for (const [place, mount] of Object.entries(PLACES)) {
  for (const [name, before, edits, after] of EDITS) {
    test(`Edit paragraph: ${name}, ${place}`, async (t) => {
      const a = await mount(t), { box, press } = tools(doc);
      const content = { blocks: [{ type: 'paragraph', content: before }] };
      const stored = () => a.stored().blocks[1].content.blocks[0].content;
      a.editor.apply({ op: 'paragraph-content', id: 'p1', set: { content } }, 'Set paragraph');
      await a.settle();
      assert.deepEqual(stored(), before);
      a.editor.select(['p1']);
      await quiet();
      await press('Edit paragraph');
      for (const edit of edits) change(box(), ...edit);
      await press('Apply paragraph');
      await a.settle();
      assert.deepEqual(stored(), after);
      a.undo();
      await a.settle();
      assert.deepEqual(stored(), before, 'one Undo restores both words and marks');
    });
  }
}

// Decision 0016. A title can be the paragraph itself, or a separate line above it in email.
const OLD = { id: 'p1', type: 'paragraph', title: 'Open Friday' };
const TITLED = { ...OLD, title: 'Opening hours', text: 'Open Friday' };
const CLOSED = portableParagraph([{ text: 'Closed Friday' }]);

test('a paragraph edit cannot write a new title or empty a separate title', () => {
  for (const [block, title] of [[OLD, 'Other'], [TITLED, '']]) {
    const op = { op: 'paragraph-content', id: 'p1', set: { content: CLOSED, title } };
    assert.throws(() => applyFieldStep({ blocks: [block] }, op, true, false), { code: 'field' });
  }
});

test('a paragraph step without a title leaves it out of Undo too', () => {
  const op = { op: 'paragraph-content', id: 'p1', set: { content: CLOSED } };
  const { section, inverse } = applyFieldStep({ blocks: [TITLED] }, op, true, false);
  assert.equal(section.blocks[0].title, TITLED.title);
  assert.deepEqual(inverse.set, { text: TITLED.text });
});

for (const [place, mount] of Object.entries(PLACES)) {
  const withTitle = async (t, block) => {
    const page = await mount(t), { editor } = page, section = editor.section, at = tools(doc);
    section.blocks[1] = { ...block };
    editor.section = section;
    editor.select(['p1']);
    await quiet();
    const shown = () => editor.querySelector('[data-block-id=p1] p').textContent;
    assert.equal(shown(), 'Open Friday');
    await at.press('Edit paragraph');
    return { ...page, ...at, shown };
  };

  for (const end of ['Apply paragraph', 'Cancel paragraph', 'Escape']) {
    test(`${end} without a change leaves the title's words on the canvas, ${place}`, async (t) => {
      const a = await withTitle(t, OLD);
      assert.equal(a.box().value, OLD.title);
      if (end === 'Escape') await a.key(end);
      else await a.press(end);
      assert.deepEqual([a.open(), a.shown(), a.waiting()], [false, OLD.title, 0]);
      assert.deepEqual(a.editor.section.blocks[1], OLD);
    });
  }

  test(`Escape after emptying the form brings back the title's words, ${place}`, async (t) => {
    const a = await withTitle(t, OLD);
    await a.type(a.box(), '');
    await a.key('Escape');
    assert.deepEqual([a.open(), a.shown(), a.editor.section.blocks[1]], [false, OLD.title, OLD]);
  });

  for (const word of ['Friday', 'Saturday']) {
    test(`Cancel after adding “${word}” to “Open Friday” names only a missing word, ${place}`, async (t) => {
      const a = await withTitle(t, OLD);
      await a.type(a.box(), `${a.box().value} ${word}`);
      assert.equal(a.shown(), `Open Friday ${word}`);
      await a.press('Cancel paragraph');
      assert.deepEqual([a.open(), a.editor.section.blocks[1], a.waiting()], [false, OLD, 0]);
      assert.ok(doc.querySelector('[data-slot=agility-said-line]'));
      if (word === 'Saturday') assert.match(a.said(), /You pressed Cancel.*[Gg]one: Saturday\./);
      else assert.doesNotMatch(a.said(), /Cancel|[Gg]one/);
    });
  }

  test(`Cancel shows the latest title when another step changes it under a draft, ${place}`, async (t) => {
    const a = await withTitle(t, OLD);
    const change = async (title) => {
      assert.ok(a.editor.apply({ op: 'patch-block', id: 'p1', set: { title } }, 'Changed hours'));
      await quiet();
    };
    await change('Open Saturday');
    assert.deepEqual([a.box().value, a.shown()], ['Open Saturday', 'Open Saturday']);
    await a.type(a.box(), 'Open Saturday Sunday');
    await change('Open Sunday');
    assert.deepEqual([a.box().value, a.shown()], ['Open Saturday Sunday', 'Open Saturday Sunday']);
    await a.press('Cancel paragraph');
    assert.deepEqual([a.open(), a.shown(), a.editor.section.blocks[1].title], [false, 'Open Sunday', 'Open Sunday']);
    assert.doesNotMatch(a.said(), /Cancel|[Gg]one/);
    await a.settle();
  });

  test(`a refused edit stays in view until Cancel restores the title, ${place}`, async (t) => {
    const a = await withTitle(t, OLD);
    await a.type(a.box(), 'Closed Friday');
    a.editor.accept = () => Promise.reject(new Error('No room'));
    await a.press('Apply paragraph');
    a.editor.accept = null;
    assert.match(a.note(), /refused.*still here/);
    assert.deepEqual([a.box().value, a.shown()], ['Closed Friday', 'Closed Friday']);
    assert.deepEqual(a.editor.section.blocks[1], OLD);
    await a.press('Cancel paragraph');
    assert.deepEqual([a.open(), a.shown()], [false, OLD.title]);
    assert.match(a.said(), /[Gg]one: Closed\./);
  });

  for (const [kind, block, title] of [['a title used as text', OLD, ''], ['a separate title', TITLED, TITLED.title]]) {
    test(`Edit paragraph with ${kind} in storage, Web, Email and Undo, ${place}`, async (t) => {
      const a = await withTitle(t, block);
      await a.type(a.box(), 'Closed Friday');
      await a.press('Apply paragraph');
      assert.equal(a.open(), false);
      await a.settle();
      const section = a.stored(), mail = inspectSection(section, {}, section.blocks);
      const web = renderPageShape({ ...initialPage(), sections: [section] });
      assert.equal(web.status, 200);
      for (const body of [mail.envelope.multipart.plainText.body, mail.html, web.html]) {
        assert.match(body, /Closed Friday/);
        assert.doesNotMatch(body, /Open Friday/);
      }
      if (title) assert.match(mail.envelope.multipart.plainText.body, /Opening hours[\s\S]*Closed Friday/);
      const saved = { id: 'p1', type: 'paragraph', title, content: CLOSED };
      assert.deepEqual(section.blocks[1], saved);
      a.editor.undo();
      await a.settle();
      assert.deepEqual(a.stored().blocks[1], block);
      assert.equal(a.shown(), 'Open Friday');
      a.editor.redo();
      await a.settle();
      assert.deepEqual(a.stored().blocks[1], saved);
      assert.equal(a.shown(), 'Closed Friday');
    });
  }

  const cases = (/** @type {string} */ name, /** @type {(page: any) => Promise<void>} */ run) =>
    test(`${name}, ${place}`, async (t) => run(await opened(t, mount)));

  cases('another block is chosen: the words are in the page, as one step', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    editor.focusBlock('h1');
    await quiet();
    assert.deepEqual([a.words(), a.open(), editor.selected, a.chosen()], [[ONE, MORE], false, ['h1'], 'h1']);
    editor.undo();
    await quiet();
    assert.deepEqual([a.words(), a.steps()], [[ONE, TWO], false]);
    editor.redo();
    await quiet();
    assert.deepEqual(a.words(), [ONE, MORE]);
    await a.settle();
  });

  cases('italics alone are kept too', async ({ editor, ...a }) => {
    a.box().setSelectionRange(0, 7);
    await a.press('Italic');
    editor.select([]);
    await quiet();
    assert.equal(editor.querySelector('[data-block-id=p1] em')?.textContent, 'Another');
    assert.equal(a.open(), false);
    await a.settle();
  });

  cases('a form nothing is written in closes without a step', async ({ editor, ...a }) => {
    editor.focusBlock('h1');
    await quiet();
    assert.deepEqual([a.open(), a.steps(), a.warns()], [false, false, false]);
    editor.focusBlock('p1');
    await a.press('Edit paragraph');
    await a.press('Apply paragraph');
    assert.deepEqual([a.open(), a.steps(), a.chosen()], [false, false, 'p1']);
  });

  cases('Compact and a width: the words are applied, and then the view changes', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    assert.equal((await a.choose('Screen size', 'compact')).stopped, false);
    assert.deepEqual([a.words(), a.open(), editor.frame], [[ONE, MORE], false, 'compact']);
    await a.press('Edit paragraph');
    await a.type(a.box(), 'Third');
    await a.choose('Preview width', '1280');
    assert.deepEqual([a.words(), a.open(), editor.frame], [[ONE, 'Third'], false, 'wide']);
    await a.settle();
  });

  cases('Compact, a width and Undo with an empty form: nothing happens, and the page says why', async (page) => {
    const { editor, ...a } = page;
    await a.type(a.box(), '');
    for (const act of [() => a.choose('Screen size', 'compact'), () => a.choose('Preview width', '375'),
      async () => { editor.undo(); await quiet(); }]) {
      /** @type {HTMLElement} */ (doc.activeElement).blur();
      await act();
      assert.deepEqual([editor.frame, a.box().value, doc.activeElement === a.box()], ['wide', '', true]);
      assert.match(a.said(), /Another paragraph.* isn’t applied: Enter paragraph text/);
      assert.match(a.note(), /Enter paragraph text/);
      await a.type(a.box(), '');
      assert.deepEqual([/applied/.test(a.said()), a.note()], [false, ''], 'until the author writes on');
    }
    for (const control of ['Screen size', 'Preview width']) {
      const { value } = doc.querySelector(`ui-segmented-control[aria-label="${control}"]`);
      assert.ok(!['compact', '375'].includes(value), `${control} shows the view there is`);
    }
  });

  cases('Undo takes back the words in the form, not the step before', async ({ editor, ...a }) => {
    await a.press('Cancel paragraph');
    editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Earlier' } }, 'Earlier');
    await quiet();
    await a.press('Edit paragraph');
    await a.type(a.box(), MORE);
    // By key, from the block itself.
    editor.focusBlock('p1');
    await a.key('z', { ctrlKey: true });
    assert.deepEqual([a.words(), a.open()], [['Earlier', TWO], false]);
    editor.redo();
    await quiet();
    assert.deepEqual(a.words(), ['Earlier', MORE]);
    await a.settle();
  });

  cases('the canvas is drawn again: the same form goes on, with its words and the caret', async (page) => {
    const { editor, ...a } = page, box = a.box();
    await a.type(box, MORE);
    box.setSelectionRange(3, 5);
    for (const draw of [() => { editor.frame = 'compact'; },
      () => editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Else' } }, 'Else')]) {
      draw();
      await quiet();
      assert.ok(a.box() === box && doc.activeElement === box, 'the same box, and the author in it');
      assert.deepEqual([box.value, box.selectionStart, box.selectionEnd, a.text('p1')], [MORE, 3, 5, MORE]);
      assert.equal(a.warns(), true);
    }
    await a.press('Apply paragraph');
    assert.deepEqual(a.words(), ['Else', MORE]);
    await a.settle();
  });

  cases('Escape belongs to a letter that is being composed', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    for (const props of [{ isComposing: true }, { keyCode: 229 }]) await a.key('Escape', props);
    assert.equal(a.box()?.value, MORE);
    a.box().dispatchEvent(new view.Event('compositionstart', { bubbles: true }));
    editor.undo();
    await quiet();
    assert.deepEqual([a.words(), a.box().value], [[ONE, TWO], MORE]);
    assert.match(a.note(), /Finish the letter/);
    // Another block takes the focus, and that finishes the letter.
    const box = a.box();
    editor.select(['h1']);
    await quiet();
    assert.ok(a.box() === box);
    await a.type(box, `${MORE}é`);
    box.dispatchEvent(new view.Event('compositionend', { bubbles: true }));
    await new Promise((done) => { setTimeout(done, 5); });
    assert.deepEqual([a.words(), a.open(), editor.selected], [[ONE, `${MORE}é`], false, ['h1']]);
    await a.settle();
  });

  cases('unlocking leaves a refused paragraph in its form until the author tries again', async ({ editor, ...a }) => {
    const box = a.box();
    await a.type(box, MORE);
    editor.readOnly = true;
    editor.select(['h1']);
    await quiet();
    assert.match(a.note(), /can’t be edited now/);
    editor.readOnly = false;
    await quiet();
    assert.equal(a.box(), box);
    assert.equal(box.closest('[data-block-id]').dataset.blockId, 'p1');
    assert.deepEqual([box.value, a.words(), editor.selected, a.warns()], [MORE, [ONE, TWO], ['h1'], true]);
  });

  cases('words that can’t be applied stay, and the page says which and why', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    editor.readOnly = true;
    editor.select(['h1']);
    await quiet();
    assert.deepEqual([a.words(), a.box().value, editor.selected, a.warns()], [[ONE, TWO], MORE, ['h1'], true]);
    assert.match(a.said(), /Another paragraph.*can’t be edited now.*still here/);
    editor.readOnly = false;
    editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Else' } }, 'Else');
    await quiet();
    assert.equal(a.box().value, MORE);
    // Edit paragraph on the other one, once more: this one goes in first.
    await a.press('Edit paragraph');
    assert.deepEqual([a.words(), a.box().value], [['Else', MORE], 'Else']);
    await a.press('Cancel paragraph');
    await a.settle();
  });

  cases('a step that is refused, and an app that hasn’t answered', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    editor.accept = () => new Promise(() => {});
    a.box().setSelectionRange(2, 2);
    await a.key('Enter', { ctrlKey: true });
    assert.deepEqual([a.box().value, a.box().selectionStart, a.text('p1')], [MORE, 2, MORE]);
    assert.ok(doc.activeElement === a.box());
    assert.match(a.note(), /refused.*still here/);
    editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Slow' } }, 'Slow');
    editor.select(['h1']);
    await quiet();
    assert.deepEqual([a.box().value, a.words()], [MORE, [ONE, TWO]]);
    editor.accept = null;
  });

  cases('an address that isn’t used is not dropped', async ({ editor, ...a }) => {
    const link = a.form().querySelector('input');
    await a.type(a.box(), MORE);
    await a.type(link, 'https://example.org/story');
    await a.press('Apply paragraph');
    assert.match(a.note(), /Apply link/);
    editor.select(['h1']);
    await quiet();
    assert.deepEqual([link.isConnected, link.value, a.words()], [true, 'https://example.org/story', [ONE, TWO]]);
    editor.select(['p1']);
    a.box().setSelectionRange(0, 7);
    await a.press('Apply link');
    editor.select(['h1']);
    await quiet();
    assert.equal(editor.querySelector('[data-block-id=p1] a')?.textContent, 'Another');
    assert.deepEqual([a.words(), a.open()], [[ONE, MORE], false]);
    assert.doesNotMatch(a.said(), /applied/);
    await a.settle();
  });

  cases('the block is deleted: Undo brings it back with the words', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    editor.deleteBlock();
    await quiet();
    assert.deepEqual(a.words(), [ONE]);
    editor.undo();
    await quiet();
    assert.deepEqual(a.words(), [ONE, MORE]);
    await a.settle();
  });

  cases('the paragraph is changed or taken away by something else', async ({ editor, ...a }) => {
    const change = (/** @type {string} */ text) => editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'It');
    change('Theirs');
    await quiet();
    assert.equal(a.box().value, 'Theirs', 'nothing of the author’s was there');
    await a.type(a.box(), 'Mine');
    change('Theirs again');
    await quiet();
    assert.equal(a.box().value, 'Mine');
    assert.match(a.note(), /has changed.*in its place/);
    editor.apply({ op: 'remove-block', id: 'p1' }, 'Gone');
    await quiet();
    assert.equal(a.open(), false);
    assert.match(a.said(), /^The paragraph was deleted, so words you hadn’t applied there are gone: Mine\.$/);
    await a.settle();
  });

  cases('the paragraph is filled from a field, or not any more: the words go first', async ({ editor, ...a }) => {
    for (const [name, value] of [['Field name', 'summary'], ['Field title', 'Summary']]) {
      await a.type(doc.querySelector(`input[aria-label="${name}"]`), value);
    }
    doc.querySelector('ui-select[aria-label="Field type"]').value = 'portableDoc';
    await a.type(a.box(), MORE);
    await a.press('Add field and fill this block');
    assert.deepEqual([a.open(), editor.section.blocks[1].binding?.field], [false, 'summary']);
    assert.match(JSON.stringify(editor.values.summary), /and more/);
    await a.press('Edit paragraph');
    await a.type(a.box(), '');
    await a.press('Stop filling this block');
    assert.deepEqual([a.open(), editor.section.blocks[1].binding?.field], [true, 'summary'], 'it says why first');
    assert.match(a.note(), /Enter paragraph text/);
    await a.type(a.box(), 'Third');
    await a.press('Stop filling this block');
    assert.deepEqual([a.open(), editor.section.blocks[1].binding], [false, undefined]);
    assert.match(JSON.stringify(editor.values.summary), /Third/);
    await a.settle();
  });

  cases('Edit paragraph pressed twice, and Enter on the block, go back to the one form', async ({ editor, ...a }) => {
    const box = a.box();
    await a.type(box, MORE);
    editor.focusBlock('p1');
    await a.press('Edit paragraph');
    assert.ok(doc.activeElement === box);
    editor.focusBlock('p1');
    await a.key('Enter');
    assert.ok(doc.activeElement === box);
    assert.equal(doc.querySelectorAll(`${FORM}, [data-slot=agility-text]`).length, 1);
    await a.key('Escape');
    assert.deepEqual([a.open(), a.words(), a.text('p1'), a.chosen()], [false, [ONE, MORE], MORE, 'p1']);
    await a.settle();
  });

  cases('another page is put in: the form isn’t put into it', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    editor.section = editor.section;
    await quiet();
    assert.deepEqual([a.open(), a.text('p1')], [false, TWO]);
    editor.select(['p1']);
    await quiet();
    await a.press('Edit paragraph');
    assert.equal(a.box().value, TWO);
    await a.key('Escape');
  });
}

/** The form is open on the last paragraph with new words in it, and the page is drawn, with a pointer. */
async function pointed(/** @type {any} */ t, /** @type {any} */ mount, kind = 'mouse') {
  const { getComputedStyle } = view, page = await opened(t, mount), canvas = page.editor.querySelector(
    '[data-slot=agility-canvas]');
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  await page.type(page.box(), MORE);
  const words = () => canvas.querySelector('[data-block-id=h1]').firstElementChild;
  return { ...page, canvas, hand: mouse(view, quiet, kind), at: placeOf(canvas, 'h1', 2), heading: words,
    over: () => new Promise((done) => { setTimeout(done, 5); }) };
}

for (const [place, mount] of Object.entries(PLACES)) {
  test(`a press on another text: the form waits for the click, and every letter after it is kept, ${place}`,
    async (t) => {
      const { editor, ...a } = await pointed(t, mount), pressed = a.heading();
      await a.hand.down(pressed, a.at);
      assert.deepEqual([pressed.isConnected, a.open(), editor.selected, a.words()], [true, true, ['h1'], [ONE, TWO]]);
      a.hand.up(pressed, a.at); // the first letter doesn't wait
      await quiet();
      assert.deepEqual([a.open(), a.words(), a.caret()], [false, [ONE, MORE], ['h1', ONE, 2, 2]]);
      for (const letter of 'oo') {
        const box = doc.activeElement;
        /** @type {any} */ (box).setRangeText(letter, a.caret()[2], a.caret()[3], 'end');
        box.dispatchEvent(new view.Event('input', { bubbles: true }));
      }
      await a.key('Escape');
      assert.deepEqual(a.words(), ['Drooaft', MORE]);
      for (const want of [[ONE, MORE], [ONE, TWO]]) {
        editor.undo();
        await quiet();
        assert.deepEqual(a.words(), want, 'one step each');
      }
      await a.settle();
    });

  for (const [how, kind, end] of /** @type {[string, string, string][]} */ ([
    ['let go outside the canvas', 'mouse', 'pointerup'], ['a finger', 'touch', 'pointerup'],
    ['a finger that scrolls', 'touch', 'pointercancel']])) {
    test(`a press on another block, ${how}: the words go in when it is over, ${place}`, async (t) => {
      const a = await pointed(t, mount, kind), pressed = a.heading();
      await a.hand.down(pressed, a.at);
      await a.over();
      assert.deepEqual([pressed.isConnected, a.open()], [true, true]);
      a.hand.send(how.includes('outside') ? doc.body : pressed, end, a.at);
      await a.over();
      assert.deepEqual([a.open(), a.words(), a.editor.selected], [false, [ONE, MORE], ['h1']]);
      await a.settle();
    });
  }
}

test('an app that saves after each step hears when a save the form stopped can be tried again', async (t) => {
  doc.body.replaceChildren(doc.createElement('main'));
  const app = await mountAgilityEditor(doc.querySelector('main'), { section: initialPage().sections[0] });
  t.after(app.destroy);
  const at = tools(doc);
  /** @type {string[]} */ const saves = [];
  const save = () => { if (app.dirty) app.save().then(() => saves.push('saved'), () => saves.push('refused')); };
  for (const type of ['ops', 'unsaved']) app.editor.addEventListener(`bp-agility:${type}`, save);
  app.editor.select(['p1']);
  await at.press('Edit paragraph');
  await at.press('Lead paragraph');
  assert.deepEqual([new Set(saves), at.open()], [new Set(['refused']), true]);
  await at.press('Cancel paragraph');
  assert.deepEqual([saves.at(-1), app.unsaved], ['saved', false]);
});

test('two editors: each keeps its own form', async (t) => {
  const host = doc.createElement('main');
  doc.body.replaceChildren(host);
  const { section } = (await own(t)).editor;
  doc.body.append(host);
  const [a, b] = [0, 1].map(() => {
    const root = doc.createElement('div'), editor = /** @type {any} */ (doc.createElement('bp-agility'));
    root.append(editor);
    host.append(root);
    editor.section = structuredClone(section);
    mountBindingPanel(editor, root);
    editor.select(['p1']);
    return { editor, ...tools(root) };
  });
  for (const each of [a, b]) await each.press('Edit paragraph');
  await a.type(a.box(), 'A');
  await b.type(b.box(), 'B');
  a.editor.frame = 'compact';
  a.editor.select(['h1']);
  await quiet();
  assert.deepEqual([a.open(), b.box().value], [false, 'B']);
  b.editor.undo();
  b.editor.redo();
  assert.match(JSON.stringify([a.editor.section.blocks[1], b.editor.section.blocks[1]]), /"A".*"B"/);
});
