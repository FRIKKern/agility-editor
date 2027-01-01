import { deepEqual, equal, match, ok, throws } from 'node:assert/strict';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { createRichTextEditor } from '@agility/editor/rich-text';
import { renderPageShape } from '@agility/editor/render';
import { project } from '../src/chrome/tui-project.js';
import { renderMailHtml } from '../src/ops/mail-render.js';
import { renderTuiFrame } from '../src/ops/tui-render.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { view } from '../test-support/held-saves.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

const italic = { type: 'italic' }, link = { type: 'link', href: 'https://example.org/milk', title: 'Recipe' };
const run = (marks, text = 'Warm milk') => ({ type: 'text', text, marks });
const paragraph = item => ({ blocks: [{ type: 'paragraph', content: [item] }] });
const single = item => ({ blocks: [item] });
const form = () => view.document.querySelector('[role=group][aria-label="Edit paragraph"]');
const press = async label => {
  view.document.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
  await settled();
};

async function page(t, key, value, type = 'paragraph') {
  const section = initialPage().sections[0];
  section.blocks[1] = { id: 'p1', type, [key]: value };
  const p = await ownPage(t, section);
  p.editor.focusBlock('p1');
  await settled();
  return p;
}

async function explained(p) {
  equal(form(), null);
  match(p.line(), /This editor can’t keep everything in this paragraph\./);
  await setTimeout(80);
  const aloud = p.document.querySelector('[data-slot=agility-said-aloud][role=status]');
  match(aloud.textContent, /This editor can’t keep everything in this paragraph\./);
  equal(p.s.waiting(), 0);
}

for (const key of ['content', 'text']) {
  for (const mark of [italic, link]) test(`Apply paragraph keeps ${mark.type} in a text block under ${key}`, async t => {
    const value = single(run([mark])), after = paragraph(run([mark], 'Warm milk!'));
    const p = await page(t, key, value);
    await press('Edit paragraph');
    equal(p.at(), form()?.querySelector('textarea'));
    await p.type('!');
    await press('Apply paragraph');
    await p.s.settle();
    deepEqual(p.s.page.section.blocks[1].content, after);
    await p.pressBar('Undo');
    deepEqual(p.editor.section.blocks[1][key], value);
    await p.pressBar('Redo');
    deepEqual(p.editor.section.blocks[1].content, after);
  });

  for (const mark of ['bold', 'code', 'strike']) test(`Edit paragraph explains ${mark} under ${key}`, async t => {
    const value = single(run([{ type: mark }]));
    const p = await page(t, key, value);
    await press('Edit paragraph');
    await explained(p);
    deepEqual(p.editor.section.blocks[1][key], value);
  });
}

for (const shape of [single, paragraph]) for (const how of ['Enter', 'double-click']) {
  test(`${how} explains why the form stays closed for a ${shape.name} with code`, async t => {
    const value = shape(run([{ type: 'code' }]));
    const p = await page(t, how === 'Enter' ? 'text' : 'content', value);
    if (how === 'Enter') await p.key('Enter');
    else p.at().querySelector('p').dispatchEvent(new view.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    await explained(p);
  });
}

// The app's listener is added after the panel's, as when it mounts the panel first.
const two = { blocks: [...paragraph(run([])).blocks, ...paragraph(run([])).blocks] };
for (const [name, value] of Object.entries({ 'bold in a text block': single(run([{ type: 'bold' }])),
  'code in a paragraph': paragraph(run([{ type: 'code' }])), 'two paragraphs': two })) {
  for (const key of ['Enter', 'F2']) for (const takes of [true, false]) {
    test(`${key} asks the app once for its own editor for ${name}, app takes it ${takes}`, async t => {
      const p = await page(t, 'content', value), asked = [];
      p.editor.addEventListener('bp-agility:edit-block', event => {
        asked.push(event.detail.id);
        if (takes) event.preventDefault();
      });
      await p.key(key);
      deepEqual(asked, ['p1']);
      if (!takes) await explained(p);
      equal(form(), null);
      deepEqual(p.editor.section.blocks[1].content, value);
    });
  }
}

for (const shape of [single, paragraph]) test(`a ${shape.name} with a language stays in its original editor`, async t => {
  const value = shape({ ...run([italic]), lang: 'en' });
  const p = await page(t, 'content', value);
  await press('Edit paragraph');
  await explained(p);
  deepEqual(p.editor.section.blocks[1].content, value);
  equal(p.editor.querySelector('[data-block-id=p1] em').textContent, 'Warm milk');
});

test('a text block with an incomplete mark list reads as plain words', async t => {
  const value = single(run('italic'));
  const p = await page(t, 'content', value);
  equal(p.editor.querySelector('[data-block-id=p1] p').innerHTML, 'Warm milk');
  await press('Edit paragraph');
  await explained(p);
});

test('the SDK edits a single text block with a titled link and italics', () => {
  const marks = [italic, link], editor = createRichTextEditor(single(run(marks)));
  editor.setText('Warm milk!');
  deepEqual(editor.serialize(), paragraph(run(marks, 'Warm milk!')));
  throws(() => createRichTextEditor(single(run([{ type: 'code' }]))), TypeError);
});

test('Enter opens rich-text with a titled link under text and Escape applies the edit', async t => {
  const marks = [italic, link], p = await page(t, 'text', single(run(marks)), 'rich-text');
  await p.key('Enter');
  equal(p.at(), form()?.querySelector('textarea'));
  await p.type('!');
  await p.key('Escape');
  await p.s.settle();
  deepEqual(p.s.page.section.blocks[1].content, paragraph(run(marks, 'Warm milk!')));
});

test('a double-click opens the linked text block and Cancel keeps the original', async t => {
  const value = single(run([link])), p = await page(t, 'content', value);
  p.at().querySelector('p').dispatchEvent(new view.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  equal(p.at(), form()?.querySelector('textarea'));
  await p.type('!');
  equal(p.editor.querySelector('[data-block-id=p1] a').textContent, 'Warm milk!');
  await press('Cancel paragraph');
  deepEqual(p.editor.section.blocks[1].content, value);
  equal(p.s.waiting(), 0);
});

test('a link without an address reads as plain words and stays outside the form', async t => {
  const value = single(run([{ type: 'link' }]));
  const p = await page(t, 'text', value);
  equal(p.editor.querySelector('[data-block-id=p1] p').innerHTML, 'Warm milk');
  await press('Edit paragraph');
  await explained(p);
});

test('the page, canvas, email and terminal read a link beside other marks in a text block', async t => {
  const content = single(run([italic, link, { type: 'code' }]));
  const p = await page(t, 'content', content);
  const section = p.editor.section, block = section.blocks[1];
  const web = renderPageShape({ ...initialPage(), draft: false, sections: [section] });
  const mail = renderMailHtml([{ id: block.id, type: block.type, content: block }]);
  const read = html => new DOMParser().parseFromString(html, 'text/html');
  for (const node of [p.editor.querySelector('[data-block-id=p1] p'), read(web.html).querySelector('[data-block=p1]'),
    read(mail).querySelector('p')]) {
    equal(node.textContent.trim(), 'Warm milk');
    equal(node.querySelector('a')?.getAttribute('href'), link.href);
    equal(node.querySelector('a em')?.textContent, 'Warm milk');
  }
  const { panes } = project(section, { cols: 80, readOnly: true });
  const frame = renderTuiFrame(panes, { cols: 80 });
  ok(frame.includes('Warm milk') && frame.includes(link.href));
});

for (const shape of [single, paragraph]) {
  const extra = { ...link, rel: 'author', target: '_blank', data: { edition: 2 } };
  const second = { ...link, href: 'https://example.org/coffee' };
  for (const [property, value] of [
    ['a document version', { version: 1, ...shape(run([italic])) }],
    ['a run identifier', shape({ ...run([italic]), _key: 'intro' })],
    ['an italic class', shape(run([{ ...italic, class: 'x' }]))],
    ['two links', shape(run([link, second]))],
    ['two italic marks', shape(run([italic, italic]))],
    ['a mark on empty text', shape(run([italic], ''))],
  ]) test(`Edit paragraph explains a ${shape.name} with ${property}`, async t => {
    const p = await page(t, 'content', value);
    await press('Edit paragraph');
    await explained(p);
    deepEqual(p.editor.section.blocks[1].content, value);
  });

  for (const marks of [[], [italic, extra]]) {
    test(`Apply and reopen a ${shape.name} with ${marks.length ? 'saved link attributes' : 'plain text'}`, async t => {
      const p = await page(t, 'text', shape(run(marks)));
      await press('Edit paragraph');
      await p.type('!');
      await press('Apply paragraph');
      await p.s.settle();
      deepEqual(p.s.page.section.blocks[1].content, paragraph(run(marks, 'Warm milk!')));
      await press('Edit paragraph');
      equal(form()?.querySelector('textarea').value, 'Warm milk!');
    });
  }
}

test('Edit paragraph explains a paragraph with an alignment', async t => {
  const value = paragraph(run([italic]));
  value.blocks[0].align = 'center';
  const p = await page(t, 'text', value);
  await press('Edit paragraph');
  await explained(p);
  deepEqual(p.editor.section.blocks[1].text, value);
});
