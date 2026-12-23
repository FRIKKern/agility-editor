import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openEditor } from '../test-support/details.mjs';
import { EDITOR, keyboard, until } from '../test-support/dev-editor-tab.mjs';

const ARABIC = 'تبدأ الجولة في Spring.';
const ENGLISH = 'Spring starts in مارس.';
const TITLE = 'جولات الربيع';
const HEBREW = 'חזרה למעלה.';
const EDIT = '[data-slot=agility-text]';
const INSPECTOR = '[data-slot=agility-block-inspector]';
const CAPTURES = process.env.AGILITY_RTL_CAPTURES;
const block = (id) => `[data-block-id=${id}]`;

function page(/** @type {import('../src/model/types.js').Section} */ section) {
  const [heading, paragraph, , action] = section.blocks;
  heading.heading = TITLE;
  paragraph.text = ENGLISH;
  action.label = HEBREW;
  section.blocks.splice(2, 0, { id: 'rtl-paragraph', type: 'paragraph', text: ARABIC },
    { id: 'rtl-callout', type: 'callout', title: TITLE, text: 'Meet here.' });
  Object.assign(section.layout.frames.compact.places, {
    h1: { area: [1, 1, 2, 9] }, p1: { area: [2, 1, 3, 9] },
    'rtl-paragraph': { area: [3, 2, 4, 9] }, 'rtl-callout': { area: [4, 1, 5, 9] },
    a1: { area: [5, 1, 6, 9] }, img: { area: [6, 1, 10, 9], focal: [0.5, 0.4] },
  });
}

// The first letter and sentence stop are measured as drawn, rather than inferred from the DOM order.
const prose = (selector) => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  const { direction, textAlign } = getComputedStyle(el);
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const text = walker.nextNode();
  const range = document.createRange();
  const glyph = (offset) => {
    range.setStart(text, offset);
    range.setEnd(text, offset + 1);
    return range.getBoundingClientRect();
  };
  const first = glyph(0), last = glyph(text.length - 1);
  const { left, right } = el.getBoundingClientRect();
  return [direction, textAlign, first.right >= right - 1, first.left <= left + 1, last.left < first.left];
})()`;

const field = (selector) => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  const { direction, textAlign } = getComputedStyle(el);
  const { width, height } = el.getBoundingClientRect();
  return [el.value, direction, textAlign, el === document.activeElement, el.matches(':focus-visible'),
    width > 0 && height > 0];
})()`;

for (const scheme of /** @type {const} */ (['light', 'dark'])) {
  test(`text follows its first strong letter at 390 px in ${scheme} mode`, { timeout: 90000 }, async (t) => {
    const tab = await openEditor(t, 390, scheme, page, CAPTURES);
    const { evaluate, send, shot } = tab;
    const { press } = keyboard(tab);
    await evaluate('document.fonts.ready.then(() => true)');
    const focus = async (id) => {
      assert.equal(await evaluate(`${EDITOR}.focusBlock(${JSON.stringify(id)})`), true);
    };
    const tabTo = async (selector) => {
      const focused = `document.activeElement.matches(${JSON.stringify(selector)})`;
      for (let tabs = 0; tabs < 12; tabs++) {
        if (await evaluate(focused)) return;
        await press('Tab');
      }
      assert.fail(`Tab never reached ${selector}`);
    };
    const rtlBlock = block('rtl-paragraph');
    const order = await evaluate(`(() => {
      const el = document.querySelector('${rtlBlock}');
      return [innerWidth, getComputedStyle(el.parentElement).direction, getComputedStyle(el).gridColumnStart];
    })()`);
    const words = await Promise.all([
      prose(block('h1') + ' h1'), prose(block('p1') + ' p'), prose(rtlBlock + ' p'),
      prose(block('rtl-callout') + ' p:first-child'), prose(block('rtl-callout') + ' p:last-child'),
    ].map((expression) => evaluate(expression)));
    const hebrew = await evaluate(`getComputedStyle(document.querySelector('${block('a1')} a')).direction`);
    await shot('canvas');

    await focus('rtl-paragraph');
    await press('Enter');
    const edit = await evaluate(field(EDIT));
    await shot('canvas-edit');
    await press('a', process.platform === 'darwin' ? 4 : 2);
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace',
      windowsVirtualKeyCode: 8 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace' });
    await press('Enter', 2);
    const invalid = await evaluate(`(() => {
      const el = document.querySelector('${EDIT}');
      const error = document.getElementById(el.getAttribute('aria-errormessage'));
      return [el.value, getComputedStyle(el).direction, el === document.activeElement, el.getAttribute('aria-invalid'),
        error?.textContent, getComputedStyle(error).direction, error.querySelector('bdi')?.matches(':dir(rtl)')];
    })()`);
    await shot('canvas-empty-error');
    await send('Input.insertText', { text: ENGLISH });
    const retyped = await evaluate(field(EDIT));
    assert.equal(await evaluate(`document.querySelector('${EDIT}').hasAttribute('aria-invalid')`), false);
    await press('Escape');
    const returned = await evaluate(`document.activeElement.matches('${rtlBlock}:focus-visible')`);

    const paragraphField = `${INSPECTOR} textarea[name=text]`;
    await tabTo(paragraphField);
    const saved = await evaluate(field(paragraphField));
    assert.deepEqual(saved, [ENGLISH, 'ltr', 'start', true, true, true], 'Esc kept the LTR edit');
    await press('Escape');
    await tab.ready();
    await focus('rtl-paragraph');
    await press('z', process.platform === 'darwin' ? 4 : 2);
    await until(() => evaluate(`${EDITOR}.section.blocks.find(b => b.id === 'rtl-paragraph').text === '${ARABIC}'`),
      'Undo restores the Arabic paragraph');
    await tab.ready();
    await tabTo(paragraphField);
    const inspector = await evaluate(field(paragraphField));
    await shot('inspector-text');
    await press('Escape');
    await focus('h1');
    const headingField = `${INSPECTOR} input[name=heading]`;
    await tabTo(headingField);
    const titleField = await evaluate(field(headingField));
    await shot('inspector-heading');

    const rtl = ['rtl', 'start', true, false, true];
    const ltr = ['ltr', 'start', false, true, false];
    assert.deepEqual(order, [390, 'ltr', '2']);
    assert.deepEqual(words, [rtl, ltr, rtl, rtl, ltr], 'each sentence aligns at its start and ends with its full stop');
    assert.equal(hebrew, 'rtl', 'Hebrew action text');
    assert.deepEqual(edit, [ARABIC, 'rtl', 'start', true, true, true], 'canvas box keeps visible keyboard focus');
    assert.deepEqual(invalid.slice(0, 4), ['', 'ltr', true, 'true']);
    assert.match(invalid[4], /cannot be empty: type words, or Esc to cancel/);
    assert.deepEqual(invalid.slice(5), ['ltr', true], 'the English instruction and Arabic name keep their directions');
    assert.deepEqual(retyped, [ENGLISH, 'ltr', 'start', true, true, true]);
    assert.equal(returned, true, 'Escape returns visible focus to the block');
    assert.deepEqual(inspector, [ARABIC, 'rtl', 'start', true, true, true], 'inspector textarea');
    assert.deepEqual(titleField, [TITLE, 'rtl', 'start', true, true, true], 'inspector single-line input');
  });
}

test('the canvas edit box keeps a centred heading centred in English and Arabic', { timeout: 90000 }, async (t) => {
  const tab = await openEditor(t, 390, 'light', (section) => {
    section.blocks[0].heading = 'Spring tours';
    section.blocks.splice(1, 0, { id: 'rtl-heading', type: 'heading', level: 2, heading: TITLE });
    Object.assign(section.layout.frames.compact.places, {
      h1: { area: [1, 1, 2, 9] }, 'rtl-heading': { area: [2, 1, 3, 9] },
    });
  }, CAPTURES);
  const { evaluate, shot } = tab;
  const { press } = keyboard(tab);
  await evaluate(`(() => {
    const style = document.createElement('style');
    style.textContent = '[data-slot=agility-block] > :is(h1, h2) { text-align: center; }';
    document.head.append(style);
  })()`);
  await shot('centered-headings');

  const alignments = [];
  for (const [id, tag, language] of [['h1', 'h1', 'english'], ['rtl-heading', 'h2', 'arabic']]) {
    const heading = `${block(id)} > ${tag}`;
    const before = await evaluate(`getComputedStyle(document.querySelector('${heading}')).textAlign`);
    assert.equal(await evaluate(`${EDITOR}.focusBlock(${JSON.stringify(id)})`), true);
    await press('Enter');
    const [value, direction, textAlign, focused] = await evaluate(field(EDIT));
    alignments.push([value, direction, before, textAlign, focused]);
    await shot(`centered-edit-${language}`);
    await press('Escape');
  }
  assert.deepEqual(alignments, [
    ['Spring tours', 'ltr', 'center', 'center', true], [TITLE, 'rtl', 'center', 'center', true],
  ]);
});

test('/live gives the heading, each prose line and each list item its own direction', { timeout: 90000 }, async (t) => {
  const { evaluate, send, shot } = await openEditor(t, 390, 'light', (section) => {
    page(section);
    section.blocks.push({ id: 'rtl-quote', type: 'quote', text: ARABIC, attribution: 'A guide' },
      { id: 'rtl-list', type: 'list', items: [{ text: HEBREW,
        children: [{ type: 'list', items: ['Meet here.'] }] }] });
  }, CAPTURES);
  const url = await evaluate('new URL("/live", location.href).href');
  assert.equal((await send('Page.navigate', { url })).errorText, undefined);
  await until(() => evaluate(`location.pathname === '/live' && !!document.querySelector('[data-block=rtl-list]')`)
    .catch(() => false), 'the live page');
  await evaluate('document.fonts.ready.then(() => true)');
  await shot('live-rtl');

  const directions = await evaluate(`[
    '.canvas', '[data-block=h1]', '[data-block=p1]', '[data-block=rtl-paragraph]',
    '[data-block=rtl-callout] p:first-child', '[data-block=rtl-callout] p:last-child',
    '[data-block=rtl-quote] p', '[data-block=rtl-quote] footer',
    '[data-block=rtl-list] > li > div', '[data-block=rtl-list] li li > div',
  ].map((selector) => {
    const el = document.querySelector(selector);
    return el ? getComputedStyle(el).direction : null;
  })`);
  assert.deepEqual(directions, ['ltr', 'rtl', 'ltr', 'rtl', 'rtl', 'ltr', 'rtl', 'ltr', 'rtl', 'ltr']);
  assert.deepEqual(await evaluate(prose('[data-block=rtl-paragraph]')), ['rtl', 'start', true, false, true]);
});
