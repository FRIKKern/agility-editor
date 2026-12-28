// /live as markup, for what a reader's tab, screen reader and paper get: a page with no heading and no title is
// named by its first words, a link whose words are its address is read out by a readable name, a form's Submit is
// a button that says it can't send and why, and a link carries the address paper prints after its words.
import { deepEqual, equal, match } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { LIVE_CSS, renderLive } from './lib/dev-live-page.mjs';

const PREVIEW = 'This form is a preview and can’t be sent yet: nothing collects its answers.';
const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {import('node:test').TestContext} t @param {any[]} blocks @param {Record<string, unknown>} [more] */
function live(t, blocks, more = {}) {
  const section = Object.assign(createM1Page(), more);
  delete section.title;
  section.blocks = blocks;
  const { window } = new JSDOM(renderLive({ section, fields: [] }, 'wide'));
  t.after(() => window.close());
  return window.document;
}

test('a page with no heading and no title is named by its first words, cut short', (t) => {
  equal(live(t, [{ id: 'p', type: 'paragraph', text: 'Opening hours for the trail centre.' }]).title,
    'Opening hours for the trail centre.');
  const long = 'The trail centre is open every day from early spring until the first snow falls on the ridge.';
  equal(live(t, [{ id: 'p', type: 'paragraph', text: long }]).title, 'The trail centre is open every day from early…');
  equal(live(t, [{ id: 'd', type: 'divider' }, { id: 'p', type: 'paragraph', text: 'After the line' }]).title,
    'After the line');
});

test('a link whose words are its address is read out by a readable name; other links by their words', (t) => {
  const url = 'https://www.example.com/trails/';
  const document = live(t, [
    { id: 'bare', type: 'link', text: url, href: url },
    { id: 'named', type: 'link', text: url, label: 'Trail map', href: url },
    { id: 'words', type: 'link', text: 'Read the guide', href: url },
    { id: 'short', type: 'link', text: 'example.com', href: 'https://example.com' },
    { id: 'mail', type: 'button', text: 'desk@example.com', href: 'mailto:desk@example.com' },
  ]);
  deepEqual([...document.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('aria-label')]), [
    [url, 'example.com/trails'],
    [url, 'Trail map, example.com/trails'],
    ['Read the guide', null],
    ['example.com', null],
    ['desk@example.com', null],
  ]);
});

test('a mail link is read out with the whole mailbox when it starts with www., and never as another one', (t) => {
  const href = 'mailto:www.help@example.org', whole = 'www.help@example.org', other = 'help@example.org';
  const document = live(t, [
    { id: 'whole', type: 'link', text: whole, href },
    { id: 'named', type: 'link', text: whole, label: 'Help desk', href },
    { id: 'other', type: 'button', text: other, label: 'Help desk', href },
    { id: 'plain', type: 'link', text: other, label: 'Help desk', href: 'mailto:help@example.org' },
  ]);
  deepEqual([...document.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href'),
    a.getAttribute('aria-label'), a.dataset.print ?? null]), [
    [whole, href, null, null],
    [whole, href, 'Help desk, www.help@example.org', null],
    [other, href, 'Help desk, www.help@example.org', whole],
    [other, 'mailto:help@example.org', 'Help desk, help@example.org', null],
  ]);
});

test("the form's Submit is a button a reader reaches that says it can't send, and why", (t) => {
  const document = live(t, [{ id: 'rsvp', type: 'form', title: 'RSVP', questions: [{ prompt: 'Your name' }] }]);
  const submit = document.querySelector('[data-slot=agility-form-submit]');
  deepEqual([submit.localName, submit.type, submit.getAttribute('aria-disabled'), submit.textContent],
    ['button', 'button', 'true', 'Submit']);
  const note = document.getElementById(submit.getAttribute('aria-describedby'));
  equal(note?.textContent, PREVIEW);
  equal(document.querySelectorAll('form, input, textarea, select').length, 0, 'still nothing takes input');
});

test('a link carries the address paper prints after its words, except where its words are the address', (t) => {
  const document = live(t, [
    { id: 'path', type: 'link', text: 'Read the guide', href: '/guide' },
    { id: 'web', type: 'button', text: 'Sign up', href: 'https://example.com/join?plan=one' },
    { id: 'bare', type: 'link', text: 'https://example.com/map', href: 'https://example.com/map' },
    { id: 'here', type: 'link', text: 'Back to the top', href: '#top' },
    { id: 'mail', type: 'link', text: 'Write to us', href: 'mailto:desk@example.com' },
  ], { pageUrl: 'https://example.com/visit' });
  deepEqual([...document.querySelectorAll('a')].map((a) => a.dataset.print ?? null), [
    'https://example.com/guide', 'https://example.com/join?plan=one', null, null, 'desk@example.com',
  ]);
  match(LIVE_CSS, /@media print \{[^@]*a\[data-print\]::after \{ content: ' \(' attr\(data-print\) '\)'; \}/);
  equal(live(t, [{ id: 'path', type: 'link', text: 'Guide', href: '/guide' }]).querySelector('a')?.dataset.print,
    '/guide', 'with no page address, the path as written');
});

test('paper keeps a different path while the spoken name still gives the destination', (t) => {
  const href = 'https://example.org/abc', text = 'example.org/ABC';
  const doc = live(t, [
    { id: 'path', type: 'link', text, href, title: 'Guide' },
    { id: 'label', type: 'link', text: href, href, label: text, title: 'Guide' },
  ]);
  deepEqual([...doc.querySelectorAll('a')].map((a) => [a.dataset.print, a.getAttribute('aria-label')]),
    [[href, 'Guide, example.org/abc'], [undefined, 'Guide, example.org/abc']]);
});
