// Resolve the button's list of ids after UTF-8 transport and HTML parsing. Equal note text can hide a wrong target.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderLiveHtml } from '../scripts/lib/live-page.mjs';
import { renderSitePage } from '../scripts/lib/site-live.mjs';
import { FORM_PREVIEW } from '../src/canvas/form.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { createM1Page } from '../src/model/m1-page.js';

const form = id => ({ type: 'form', id, title: 'Enquiries' });
const heading = anchor => ({ id: 'h1', type: 'heading', level: 1, heading: 'Contact', anchor });

function section(id, ...blocks) {
  const { layout } = createM1Page();
  for (const frame of Object.values(layout.frames)) frame.places = {};
  return { id, type: 'section', blocks, layout };
}

function check(sections, count, anchor, expected) {
  const readingOrder = sections.flatMap(s => s.blocks.map(b => b.id));
  const page = { id: 'home', draft: false, rev: 'r1', updatedAt: null, sections, fields: [], readingOrder };
  const result = renderPageShape(page);
  equal(result.status, 200, JSON.stringify(result.findings));
  equal(renderPageShape(structuredClone(page)).html, result.html);
  const parts = sections.map(section => ({ section, slot: 'main' }));
  const pages = [result.html, renderSitePage({ page: { title: 'Home' }, parts }, [], null, '')];
  if (sections.length === 1) pages.push(renderLive({ section: sections[0] }, 'wide'), renderLiveHtml(sections[0]));
  for (const [index, html] of pages.entries()) {
    const doc = JSDOM.fragment(Buffer.from(html).toString());
    // The standalone measurement page gives no heading an anchor.
    if (anchor && index !== 3) equal(doc.querySelector('h1')?.id, anchor);
    const buttons = [...doc.querySelectorAll('button[data-slot=agility-form-submit]')];
    equal(buttons.length, count);
    const ids = buttons.map(button => {
      const note = button.parentElement.nextElementSibling;
      equal(note?.textContent, FORM_PREVIEW);
      const refs = button.getAttribute('aria-describedby').split(/[\t\n\f\r ]+/);
      const targets = refs.map(id => doc.getElementById(id));
      equal(targets.length, 1, refs.join('|'));
      equal(targets[0], note, 'the button points to its own note');
      return note.id;
    });
    const all = [...doc.querySelectorAll('[id]')].map(el => el.id);
    equal(new Set(all).size, all.length, 'each id belongs to one element');
    if (expected) deepEqual(ids, expected);
    if (!count) {
      equal(doc.querySelector('h1')?.textContent, 'Contact');
      ok(!doc.textContent.includes(FORM_PREVIEW));
    }
  }
}

test('a plain form keeps its note id', () => {
  check([section('s', form('signup'))], 1, null, ['signup-preview-note']);
});

test('two forms keep distinct, escaped ids', () => {
  check([section('s', form('a&"b'), form('join'))], 2, null, ['a&"b-preview-note', 'join-preview-note']);
});

test('a space cannot make the heading describe the button', () => {
  check([section('s', heading('contact'), form('contact form'))], 1, 'contact');
});

test('tabs and line breaks cannot split a description', () => {
  check([section('s', form('a\tb'), form('a\nb'), form('a\rb'))], 3);
});

test('a space that does not split a list of ids is kept', () => {
  const ids = ['a\u00a0b', 'a\ufeffb', 'a\u2003b', 'a\vb'];
  check([section('s', ...ids.map(form))], 4, null, ids.map(id => `${id}-preview-note`));
});

test('the same form id in two sections gives each button its own note', () => {
  check([section('s', form('signup')), section('t', form('signup'))], 2);
});

test('a later heading keeps its anchor when a form would use it', () => {
  check([section('s', form('join'), heading('join-preview-note'))], 1, 'join-preview-note');
});

test('section ids and heading anchors also take precedence over generated names', () => {
  check([section('join-preview-note', form('join'), heading('form-note-1')), section('form-note-2')], 1,
    'form-note-1');
});

test('nested forms share the page ids even when HTML would read two names alike', () => {
  const tabs = { type: 'tabs', id: 't', tabs: [{ label: 'Ask', blocks: [form('a\0b'), form('a\ud800b'),
    form('a\ufffdb'), form('join')] }] };
  check([section('s', tabs, form('join'))], 5);
});

test('a page without forms keeps its heading alone', () => {
  check([section('s', heading('contact'))], 0, 'contact', []);
});
