import { deepEqual, equal, match, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { project } from '../src/chrome/tui-project.js';
import { createRichTextEditor } from '../src/core/rich-text-editor.js';
import { planWordWorkspaceKey } from '../src/core/word-workspace.js';
import { applyFieldStep } from '../src/element/field-step.js';
import { paragraphMarkup, paragraphRuns } from '../src/model/paragraph-runs.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { renderMailHtml } from '../src/ops/mail-render.js';
import { renderTuiFrame } from '../src/ops/tui-render.js';
import { applyTurnInto } from '../src/ops/turn-into.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

const href = 'https://example.org/book', link = { type: 'link', href };
const italic = { type: 'italic' }, bold = { type: 'bold' };
const run = (text, ...marks) => ({ type: 'text', text, marks });
const doc = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
const book = run('Book', link, italic);
const mixed = () => doc(book, run(' now', bold));
function pageOf(content) {
  const page = initialPage();
  page.draft = false;
  page.sections[0].blocks[1] = { id: 'p1', type: 'paragraph', content };
  return page;
}
const mail = block => renderMailHtml([{ id: block.id, type: block.type, content: block }]);
const parse = html => new DOMParser().parseFromString(html, 'text/html');

for (const mark of [bold, { type: 'code' }, { type: 'strike' }, { type: 'strong' },
  { type: 'link', href: 'javascript:alert(1)' }, { type: 'link' }, null]) {
  const name = mark?.href ?? mark?.type ?? 'supported only';
  test(`Book beside ${name} on the page, canvas and in mail`, async t => {
    const more = doc(run('See '), book, run(' &'), run(' now', ...(mark ? [mark] : [])), run('!'));
    const page = pageOf(mark === bold ? mixed() : more), words = mark === bold ? 'Book now' : 'See Book & now!';
    const section = page.sections[0], block = section.blocks[1], before = JSON.stringify(block);
    const web = renderPageShape(page);
    equal(web.status, 200);
    const { editor } = await ownPage(t, section);
    const nodes = [parse(web.html).querySelector('[data-block=p1]'), editor.querySelector('[data-block-id=p1] p'),
      parse(mail(block)).querySelector('p')];
    deepEqual(nodes.map(p => p.textContent.trim()), Array(3).fill(words));
    equal(renderMailPlainText({ blocks: [block] }), words.replace('Book', `Book (${href})`));
    equal(JSON.stringify(editor.section.blocks[1]), before);
    const tags = nodes.map(p => [...p.querySelectorAll('*')].map(el =>
      [el.localName, el.getAttribute('href'), el.textContent]));
    const drawn = mark === bold || mark?.type === 'strong' ? [['strong', null, ' now']] : [];
    deepEqual(tags, Array(3).fill([['a', href, 'Book'], ['em', null, 'Book'], ...drawn]));
  });
}

test('a link and bold on the same word, and a separate italic', async t => {
  const page = pageOf(doc(run('Book', bold, link), run(' now', italic)));
  const section = page.sections[0], { editor } = await ownPage(t, section);
  for (const p of [parse(renderPageShape(page).html).querySelector('[data-block=p1]'),
    editor.querySelector('[data-block-id=p1] p'), parse(mail(section.blocks[1])).querySelector('p')]) {
    equal(p.textContent.trim(), 'Book now');
    equal(p.querySelectorAll('a').length, 1);
    equal(p.querySelector('a').getAttribute('href'), href);
    equal(p.querySelector('a').innerHTML, '<strong>Book</strong>');
    equal(p.querySelector('em').textContent, ' now');
  }
});

test('the email preview keeps an absolute link and still explains a missing target', () => {
  for (const url of [href, '#gone']) {
    const section = pageOf(doc(run('Book', italic, { ...link, href: url }), run(' now', bold))).sections[0];
    const { sent, findings } = inspectSection(section, undefined, section.blocks);
    const p = parse(sent).querySelector('[data-block-id=p1] p');
    equal(p.innerHTML, url === href ? `<a href="${href}"><em>Book</em></a><strong> now</strong>`
      : '<em>Book</em><strong> now</strong>');
    deepEqual(findings.map(f => f.message), url === href ? []
      : ['“Book” links to #gone, which has no target in this email. Sent as plain text.']);
  }
});

test('Terminal and its check keep just the safe address', () => {
  const section = pageOf(doc(book, run(' now', bold, { type: 'link', href: 'javascript:bad' }))).sections[0];
  const { panes, blocks } = project(section, { cols: 80, readOnly: true });
  const frame = renderTuiFrame(panes, { cols: 80 });
  match(frame, /Book now/);
  deepEqual(frame.match(/https?:\S+|javascript:\S+/g), [href]);
  deepEqual(blocks.find(b => b.id === 'p1').detail, [href]);
});

test('plain words and whole-paragraph fallbacks keep their words without links', () => {
  for (const [value, words] of [['Plain', 'Plain'], [{ blocks: [...mixed().blocks, run('Two')] }, 'Book now Two'],
    [doc(book, { type: 'image', text: 'Pic' }), 'BookPic'],
    [{ blocks: [{ ...mixed().blocks[0], text: 'Actual' }] }, 'Actual']]) {
    const page = pageOf(value), p = parse(renderPageShape(page).html).querySelector('[data-block=p1]');
    equal(p.textContent.trim(), words);
    equal(p.childElementCount, 0);
  }
});

for (const [name, one, two, words] of [['an emoji', 'Hi \uD83D', '\uDE00!', 'Hi \u{1F600}!'],
  ['a Windows line end', 'First\r', '\nSecond', 'First\nSecond']]) {
  test(`${name} split between two runs stays whole on the page and in mail`, () => {
    for (const between of [[], [run('', italic)]]) {
      const stored = pageOf(doc(run(one, bold), ...between, run(two, italic)));
      for (const html of [renderPageShape(stored).html, mail(stored.sections[0].blocks[1])]) {
        const page = parse(html), p = page.querySelector('[data-block=p1]') ?? page.querySelector('p');
        equal(p.innerHTML.replaceAll('<br>', '\n').replace('\r\n', '\n').trim(), words);
      }
    }
  });
}

async function readers(t, content) {
  const page = pageOf(content), section = page.sections[0], block = section.blocks[1];
  const before = JSON.stringify(block), web = renderPageShape(page);
  equal(web.status, 200);
  const { editor } = await ownPage(t, section);
  const nodes = [parse(web.html).querySelector('[data-block=p1]'), editor.querySelector('[data-block-id=p1] p'),
    parse(mail(block)).querySelector('p')];
  const { panes, blocks } = project(section, { cols: 80, readOnly: true });
  const frame = renderTuiFrame(panes, { cols: 80 });
  equal(JSON.stringify(block), before);
  equal(JSON.stringify(editor.section.blocks[1]), before);
  return { nodes, frame, detail: blocks.find(b => b.id === 'p1').detail };
}

for (const [name, left, right] of [
  ['skin tone', '👍', '🏽'], ['flag', '🇳', '🇴'], ['family', '👩\u200d', '👩\u200d👧\u200d👦'],
  ['accent', 'e', '\u0301'], ['variation selector', '✈', '\uFE0F'], ['UTF-16 pair', '\uD83D', '\uDE00'],
  ['Windows line end', 'First\r', '\nSecond'],
]) for (const gap of [false, true]) {
  test(`split ${name}${gap ? ' across empty runs' : ''} makes the whole paragraph plain`, async t => {
    const content = gap ? doc(book, run(' ', bold), run(left), run(''), run('', italic), run(right, link))
      : doc(run(left, bold), run(right, link));
    const { nodes, frame, detail } = await readers(t, content);
    const words = ((gap ? 'Book ' : '') + left + right).replace('\r\n', '\n');
    const html = nodes.map(p => p.innerHTML.replaceAll('<br>', '\n').replace('\r\n', '\n').trim());
    const rows = frame.split('\n').filter(line => line.startsWith('│')).map(line => line.slice(1, -1).trim());
    deepEqual({ html, rows, detail }, { html: [words, words, words], rows: words.split('\n'), detail: [] });
    equal(paragraphRuns(content), undefined);
  });
}

for (const [name, first, second] of [['whole emoji beside a link', run('👍🏽', bold), book],
  ['a paragraph with only supported marks', run('👍'), run('🏽', link, italic)]]) {
  test(`${name} keeps the link and italics`, async t => {
    const { nodes, frame, detail } = await readers(t, doc(first, second));
    for (const p of nodes) {
      equal(p.textContent.trim(), first.text + second.text);
      equal(p.querySelector('a').getAttribute('href'), href);
      equal(p.querySelector('a em').textContent, second.text);
    }
    equal(frame.includes(first.text + second.text), true);
    deepEqual(frame.match(/https?:\S+/g), [href]);
    deepEqual(detail, [href]);
  });
}

test('a host replacing the grapheme methods cannot split a flag', t => {
  const parts = new Intl.Segmenter().segment('');
  const fail = () => { throw new Error('host method called'); };
  t.mock.method(Intl.Segmenter.prototype, 'segment', fail);
  t.mock.method(Object.getPrototypeOf(parts), 'containing', fail);
  equal(paragraphRuns(doc(run('🇳', bold), run('🇴', link)), { readOnly: true }), undefined);
});

test('an emoji and a line end inside one run keep the link beside them', () => {
  const page = pageOf(doc(run('\u{1F600}\r\n', bold), book));
  equal(parse(renderPageShape(page).html).querySelector('[data-block=p1] a').textContent, 'Book');
});

test('a sparse mark list cannot be read as a partial paragraph', () => {
  const content = mixed();
  content.blocks[0].content[1].marks = Array(1);
  equal(renderPageShape(pageOf(content)).status, 422);
  equal(paragraphRuns(content, { readOnly: true }), undefined);
});

test('mail still refuses oversized plain text beside a link', () => {
  const page = pageOf(doc(book, run('"'.repeat(166667), bold)));
  throws(() => mail(page.sections[0].blocks[1]), /longer than 1000000/);
});

test('mail refuses a field with more text than a string can hold', () => {
  const value = doc(...Array(600).fill(run('x'.repeat(1_000_000), bold, italic)));
  const content = { type: 'paragraph', binding: { field: 'story' } };
  const boundFields = [{ field: { name: 'story' }, placeholder: false, value }];
  throws(() => renderMailHtml([{ id: 'p1', type: 'paragraph', content, boundFields }]), /longer than 1000000/);
});

test('a field hides the stored paragraph', async t => {
  const page = pageOf(mixed()), section = page.sections[0];
  section.blocks[1].binding = { field: 'city', mode: 'text', fallback: 'York' };
  const { editor } = await ownPage(t, section);
  for (const p of [parse(renderPageShape(page).html).querySelector('[data-block=p1]'),
    editor.querySelector('[data-block-id=p1] p')]) {
    equal(p.textContent, 'York');
    equal(p.childElementCount, 0);
  }
});

test('reading the marks never enables a lossy edit, split, join, conversion or save', async t => {
  // Bold can be written since decision 0018. Code can't.
  const content = doc(book, run(' now', { type: 'code' }));
  const section = pageOf(content).sections[0], before = JSON.stringify(section.blocks[1]);
  const p = await ownPage(t, section);
  p.editor.focusBlock('p1');
  await settled();
  p.document.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
  match(p.document.body.textContent, /Only single paragraphs with bold, italic and link formatting/);
  equal(p.document.querySelector('[role=group][aria-label="Edit paragraph"]'), null);
  equal(p.field('text').readOnly, true);
  equal(paragraphRuns(content), undefined);
  equal(paragraphMarkup(content, String), undefined);
  throws(() => createRichTextEditor(content), /italic and link/);
  const key = (key, offset) => planWordWorkspaceKey(section, key, { blockId: 'p1', offset }, { newId: 'part' }).ops;
  deepEqual(key('Backspace', 0), []);
  deepEqual(key('Enter', 2)[0].after.blocks, [...section.blocks, { id: 'part', type: 'paragraph', text: '' }]);
  throws(() => applyTurnInto(section, { op: 'turn-into', id: 'p1', type: 'quote', map: {}, drops: [] }), /loss ledger/);
  throws(() => applyFieldStep(section, { op: 'paragraph-content', id: 'p1', set: { content } }, true, false),
    /Invalid paragraph edit/);
  equal(JSON.stringify(p.editor.section.blocks[1]), before);
  equal(p.s.asked.includes('PUT /api/draft'), false);
  await p.write('h1', '!');
  for (const [action, words] of [['', 'Draft!'], ['Undo', 'Draft'], ['Redo', 'Draft!'], ['conflict', 'Other']]) {
    if (action === 'conflict') { p.s.theirs('Other'); await p.write('h1', '?'); }
    else if (action) await p.pressBar(action);
    await p.s.settle();
    equal(p.stored()[0], words);
    equal(JSON.stringify(p.s.page.section.blocks[1]), before);
    equal(JSON.stringify(p.editor.section.blocks[1]), before);
  }
  match(p.line(), /changed somewhere else/);
});
