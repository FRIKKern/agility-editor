// Nothing typed in the panel is lost, or held back unsaid, where its form is closed: Escape and Enter in the line are
// about the field they are pressed in, and what waits in the form or with another block is told, with a way to it.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { panelPage } from '../../test-support/panel-page.mjs';

/** Where the words the author typed are now: in the box, or on the page.
 * @param {ReturnType<typeof panelPage>} i @param {string} id @param {string} field */
const kept = (i, id, field) => [i.box(field).value, i.block(id)[field === 'heading' ? 'text' : field]];

test('Escape in the closed line keeps what is typed, there and in the form', async (t) => {
  const i = panelPage(t);
  i.select('img');
  const stored = i.box('alt').value;
  i.press('Details');
  i.type('src', 'javascript:bad');
  i.press('Details');
  match(await i.said(), /^Image URL not saved\./);
  i.key(i.box('alt'), 'Escape');
  equal(i.box('alt').value, stored, 'its own words stay');
  equal(i.focused(), 'img', 'and the focus is on the block');
  equal(kept(i, 'img', 'src').includes('javascript:bad'), true, 'src is not lost');
  match(await i.said(), /^Image URL not saved\. \| Go to Image URL/);
});

test("level in the line: Escape puts it in, keeps it when it is wrong, and leaves the form's words", (t) => {
  for (const value of ['3', '9']) {
    const i = panelPage(t), page = JSON.stringify(i.editor.section);
    i.select('h1');
    i.press('Details');
    i.type('anchor', 'two words');
    i.press('Details');
    i.type('level', value);
    i.key(i.box('level'), 'Escape');
    deepEqual([i.box('level').value, i.box('anchor').value, i.focused()], [value, 'two words', 'h1']);
    equal(i.steps.length, value === '3' ? 1 : 0);
    if (value === '3') equal(String(i.block('h1').level), '3');
    else equal(JSON.stringify(i.editor.section), page, 'nothing has gone into the page');
  }
});

test('level in the line goes in on its own while anchor in the closed form is wrong', async (t) => {
  for (const how of ['Enter', 'leaving']) {
    const i = panelPage(t);
    i.select('h1');
    i.press('Details');
    i.type('anchor', 'two words');
    i.press('Details');
    i.type('level', '9');
    i.box('level').blur();
    equal(i.steps.length, 0, 'wrong, it stays out');
    i.type('level', '3');
    if (how === 'Enter') i.key(i.box('level'), 'Enter');
    else i.box('level').blur();
    equal(String(i.block('h1').level), '3');
    deepEqual([i.steps.length, i.box('anchor').value], [1, 'two words']);
    match(await i.said(), /not saved\. \| Go to /, 'and the other is still told');
  }
});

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

test('Row span that doesn’t fit is the one named where the form is closed, not the number beside it', async (t) => {
  const i = panelPage(t);
  i.select('p1');
  i.press('Details');
  i.press('Layout');
  i.type('rowSpan', '10000');
  for (const each of ['rowSpan', 'row']) {
    equal(i.box(each).closest('ui-field')?.hasAttribute('invalid'), true, `${each} is marked`);
  }
  i.press('Details');
  equal(await i.said(), 'Row span not saved. | Go to Row span');
  equal(i.steps.length, 0, 'it is still refused');
  i.press('Go to Row span');
  deepEqual([i.open(), i.doc.activeElement?.getAttribute('name'), i.box('rowSpan').value],
    [true, 'rowSpan', '10000']);
});

test('a window that takes Delete block out of the line opens the form with the focus on it', (t) => {
  const i = panelPage(t);
  i.select('h1');
  i.button('Delete block').tabIndex = 0;
  i.button('Delete block').focus();
  i.narrower();
  equal(i.open(), true);
  equal(i.doc.activeElement?.textContent, 'Delete block');
});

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
