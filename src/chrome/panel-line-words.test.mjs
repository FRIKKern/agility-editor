// Nothing typed in the panel is lost, or held back unsaid, where its form is closed: Escape and Enter in the line are
// about the field they are pressed in, and what waits in the form or with another block is told, with a way to it.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { panelPage } from '../../test-support/panel-page.mjs';

/** Where the words the author typed are now: in the box, or on the page.
 * @param {ReturnType<typeof panelPage>} i @param {string} id @param {string} field */
const kept = (i, id, field) => [i.box(field).value, i.block(id)[field === 'heading' ? 'text' : field]];

/** @type {[string, string, [string, string][], string, RegExp][]} what is typed in the form, then where Escape is
 * pressed in the line, and what the bar says before it */
const CASES = [
  ['a wrong address, Escape in Alt text', 'img', [['src', 'javascript:bad']], 'alt', /^Image URL not saved\./],
  ['a wrong address and a new caption, Escape in Alt text', 'img',
    [['caption', 'The pier at noon'], ['src', 'javascript:bad']], 'alt', /^Image URL not saved\./],
  ['a wrong Link URL and new words, Escape in Link URL', 'a1',
    [['href', 'javascript:bad'], ['label', 'Read the whole story']], 'href', /^Link URL not saved\./],
  ['a wrong level and a new link target, Escape in Level', 'h1',
    [['level', '9'], ['anchor', 'opening-hours']], 'level', /^Level not saved\./],
];
for (const [what, id, typed, from, words] of CASES) {
  test(`Escape in the closed line keeps what is typed, there and in the form: ${what}`, async (t) => {
    const i = panelPage(t);
    i.select(id);
    const stored = i.box(from).value;
    i.press('Details');
    for (const [field, value] of typed) i.type(field, value);
    i.press('Details');
    match(await i.said(), words);
    i.key(i.box(from), 'Escape');
    equal(i.box(from).value, typed.find(([field]) => field === from)?.[1] ?? stored, 'its own words stay');
    equal(i.focused(), id, 'and the focus is on the block');
    for (const [field, value] of typed) {
      equal(kept(i, id, field).includes(value), true, `${field} is not lost`);
    }
    if (typed.some(([field]) => field === 'src')) match(await i.said(), /^Image URL not saved\. \| Go to Image URL/);
  });
}

/** Each field that can stand in the line, right and wrong; and a field in the form that is wrong meanwhile.
 * @type {[string, string, string, string, [string, string]][]} */
const LINE = [['h1', 'level', '3', '9', ['anchor', 'two words']], ['img', 'alt', 'A kite', '', ['src', 'nowhere']],
  ['a1', 'href', '/tickets', 'javascript:bad', ['label', '']]];
for (const [id, field, good, bad, [other, wrong]] of LINE) {
  test(`${field} in the line: Escape puts it in, keeps it when it is wrong, and leaves the form's words`, (t) => {
    for (const value of [good, bad]) {
      const i = panelPage(t), page = JSON.stringify(i.editor.section);
      i.select(id);
      const stored = i.box(field).value;
      i.press('Details');
      i.type(other, wrong);
      i.press('Details');
      i.type(field, value);
      i.key(i.box(field), 'Escape');
      // Emptied, a field that needs words gets back those it had.
      deepEqual([i.box(field).value, i.box(other).value, i.focused()], [value || stored, wrong, id]);
      equal(i.steps.length, value === good ? 1 : 0);
      if (value === good) equal(String(i.block(id)[field]), good);
      else equal(JSON.stringify(i.editor.section), page, 'nothing has gone into the page');
    }
  });

  test(`${field} in the line goes in on its own while ${other} in the closed form is wrong`, async (t) => {
    for (const how of ['Enter', 'leaving']) {
      const i = panelPage(t);
      i.select(id);
      i.press('Details');
      i.type(other, wrong);
      i.press('Details');
      i.type(field, bad);
      i.box(field).blur();
      equal(i.steps.length, 0, 'wrong, it stays out');
      i.type(field, good);
      if (how === 'Enter') i.key(i.box(field), 'Enter');
      else i.box(field).blur();
      equal(String(i.block(id)[field]), good);
      deepEqual([i.steps.length, i.box(other).value], [1, wrong]);
      match(await i.said(), /not saved\. \| Go to /, 'and the other is still told');
    }
  });
}

test('Escape completes an address that is typed, and leaves a stored one as it is, also when emptied', (t) => {
  const stored = 'example.com/tickets';
  for (const [typed, want] of [[undefined, stored], ['', stored],
    ['market.example/map', 'https://market.example/map']]) {
    const i = panelPage(t, { a1: { href: stored } });
    i.select('a1');
    if (typed !== undefined) i.type('href', typed);
    i.key(i.box('href'), 'Escape');
    deepEqual([i.block('a1').href, i.box('href').value, i.steps.length], [want, want, typed ? 1 : 0]);
    equal(i.focused(), 'a1');
  }
});

test('Escape in Alt text asks for a description again where the picture has none', async (t) => {
  const i = panelPage(t, { img: { src: '/pier.png', alt: '' } });
  i.select('img');
  match(await i.said(), /^This picture has no description yet/);
  i.type('alt', 'A pier');
  equal(await i.said(), '');
  i.type('alt', '');
  i.key(i.box('alt'), 'Escape');
  match(await i.said(), /^This picture has no description yet/);
});

test('with the form open one wrong field holds back the others, as before', (t) => {
  const i = panelPage(t);
  i.select('h1');
  i.press('Details');
  i.type('anchor', 'two words');
  i.type('level', '3');
  i.box('level').blur();
  equal(i.steps.length, 0);
});

test('Escape on Choose image… in the line leaves what waits in the form', (t) => {
  const i = panelPage(t);
  i.select('img');
  i.press('Details');
  i.type('src', 'nowhere');
  i.press('Layout');
  i.type('row', '40');
  i.press('Details');
  i.key(i.button('Choose image…'), 'Escape');
  deepEqual([i.box('src').value, i.box('row').value], ['nowhere', '40']);
});

test('words left with another block are told with a way back to them, and give way to a newer answer', async (t) => {
  const i = panelPage(t);
  i.answer.textContent = 'Moved down.';
  i.select('h1');
  i.press('Details');
  i.type('anchor', 'two words');
  i.press('Details');
  i.select('p1');
  match(await i.said(), /^Your edit to Link target on .+ \| Go to Heading$/);
  i.press('Delete block');
  match(await i.said(), /^Deleted Paragraph .+ Undo takes it back\.$/);
  i.select('a1');
  match(await i.said(), /^Your edit to Link target/, 'it is told until it is mended');
  equal(i.button('Go to Heading').parentElement?.getAttribute('aria-label')?.startsWith('Go to Heading “'), true);
  i.press('Go to Heading');
  deepEqual([i.editor.selected, i.open(), i.box('anchor').value], [['h1'], true, 'two words']);
  equal(i.doc.activeElement?.getAttribute('name'), 'anchor');
});

test('the way back leads to the words also from two chosen blocks', async (t) => {
  const i = panelPage(t);
  i.select('h1');
  i.press('Details');
  i.type('anchor', 'two words');
  i.press('Details');
  i.select('p1', 'img');
  match(await i.said(), /\| Go to Heading$/);
  i.press('Go to Heading');
  deepEqual([i.editor.selected, i.box('anchor').value], [['h1'], 'two words']);
  equal(i.doc.activeElement?.getAttribute('name'), 'anchor');
});

test('a save that failed goes alone before words left with another block', async (t) => {
  const i = panelPage(t), error = i.doc.createElement('p');
  const { putSaid } = await import('./said-place.js');
  putSaid(i.editor, [error], 'error');
  i.select('h1');
  i.press('Details');
  i.type('anchor', 'two words');
  i.press('Details');
  i.select('p1');
  i.editor.toggleAttribute('draft-unsaved', true);
  error.textContent = 'Draft not saved.';
  equal(await i.said(), 'Draft not saved.');
});

test('numbers in Layout that are not applied are told where the form is closed over them', async (t) => {
  const i = panelPage(t);
  i.select('p1');
  i.press('Details');
  i.press('Layout');
  i.type('colSpan', '3');
  equal(await i.said(), '', 'open, the form shows them');
  i.press('Details');
  equal(await i.said(), 'Column span not saved. | Go to Column span');
  i.press('Go to Column span');
  deepEqual([i.open(), i.doc.activeElement?.getAttribute('name'), i.box('colSpan').value], [true, 'colSpan', '3']);
  i.key(i.box('colSpan'), 'Escape');
  i.press('Details');
  match(await i.said(), /^You pressed Esc, so numbers you hadn’t applied are gone: Column span 3\.$/);
});

for (const [name, label, value, beside] of [['rowSpan', 'Row span', '10000', 'row'],
  ['colSpan', 'Column span', '24', 'col']]) {
  test(`${label} that doesn’t fit is the one named where the form is closed, not the number beside it`, async (t) => {
    const i = panelPage(t);
    i.select('p1');
    i.press('Details');
    i.press('Layout');
    i.type(name, value);
    for (const each of [name, beside]) {
      equal(i.box(each).closest('ui-field')?.hasAttribute('invalid'), true, `${each} is marked`);
    }
    i.press('Details');
    equal(await i.said(), `${label} not saved. | Go to ${label}`);
    equal(i.steps.length, 0, 'it is still refused');
    i.press(`Go to ${label}`);
    deepEqual([i.open(), i.doc.activeElement?.getAttribute('name'), i.box(name).value], [true, name, value]);
  });
}

for (const name of ['Layout', 'Delete block']) {
  test(`a window that takes ${name} out of the line opens the form with the focus on it`, (t) => {
    const i = panelPage(t);
    i.select('h1');
    i.button(name).tabIndex = 0;
    i.button(name).focus();
    i.narrower();
    equal(i.open(), true);
    equal(i.doc.activeElement?.textContent, name);
  });
}

test('lost words never hide what is wrong in a field, whichever comes first', async (t) => {
  for (const first of ['the field', 'the words']) {
    const i = panelPage(t), pause = () => new Promise((done) => { setTimeout(done, 30); });
    const wrong = async (/** @type {string} */ id, /** @type {string} */ field, /** @type {string} */ value) => {
      i.select(id);
      await pause();
      if (!i.open()) i.press('Details');
      i.type(field, value);
      i.press('Details');
      await pause();
    };
    const lose = async () => {
      i.editor.apply({ op: 'remove-block', id: 'h1' }, 'Deleted');
      await pause();
    };
    await wrong('h1', 'anchor', 'two words');
    if (first === 'the words') await lose();
    await wrong('img', 'src', 'javascript:bad');
    if (first === 'the field') await lose();
    const said = await i.said();
    match(said, /was deleted, so words .* gone: two words/, first);
    match(said, /Image URL not saved\./, first);
    match(said, /Go to Image URL/, first);
  }
});
