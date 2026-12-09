import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildProse, proseHtml } from '../src/canvas/prose.js';
import { displayBlock } from '../src/model/bound-display.js';
import { escapeHtml } from './lib/barkui-serve.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('<!doctype html>').window;
const MARK = 'data-block="b"', LABEL = 'Block';
const CALLOUT = { id: 'b', type: 'callout', title: 'Take note', text: 'Add a key detail.' };
const QUOTE = { id: 'b', type: 'quote', text: 'Good tools stay out of the way.', attribution: 'A designer' };
const MUTED = ' style="color: var(--ui-muted-foreground);"';

/** The block as the live page writes it, and as the canvas draws it, from the same shown block. */
function both(/** @type {any} */ block) {
  const shown = displayBlock(block);
  return {
    live: proseHtml(shown, { mark: MARK, escape: escapeHtml, label: LABEL }),
    canvas: buildProse(document, shown, LABEL).outerHTML,
  };
}

test('a callout draws its title above its body, a quote its text above its attribution', () => {
  equal(both(CALLOUT).live, `<div ${MARK}><p><strong>Take note</strong></p><p>Add a key detail.</p></div>`);
  equal(both(QUOTE).live, `<blockquote ${MARK}><p>Good tools stay out of the way.</p>`
    + `<footer${MUTED}><small>— A designer</small></footer></blockquote>`);
});

test('a paragraph writes the same live markup as before', () => {
  // Pinned from the live page before callouts and quotes had parts of their own.
  equal(both({ id: 'b', type: 'paragraph', text: 'Fish & chips' }).live, `<p ${MARK}>Fish &amp; chips</p>`);
  equal(both({ id: 'b', type: 'paragraph', content: 'From content' }).live, `<p ${MARK}>From content</p>`);
  equal(both({ id: 'b', type: 'paragraph', text: '' }).live, `<p ${MARK}></p>`);
  equal(both({ id: 'b', type: 'paragraph' }).live, `<p ${MARK}>${LABEL}</p>`);
});

test('a missing part is left out, never drawn empty', () => {
  equal(both({ ...CALLOUT, title: undefined }).live, `<div ${MARK}><p>Add a key detail.</p></div>`);
  equal(both({ ...CALLOUT, text: '' }).live, `<div ${MARK}><p><strong>Take note</strong></p></div>`);
  equal(both({ id: 'b', type: 'callout' }).live, `<div ${MARK}><p>${LABEL}</p></div>`);
  equal(both({ ...QUOTE, attribution: ' ' }).live, `<blockquote ${MARK}><p>Good tools stay out of the way.</p>`
    + '</blockquote>');
});

test('a bound callout keeps its title and shows its placeholder as the body', () => {
  equal(both({ ...CALLOUT, binding: { field: 'note' } }).live,
    `<div ${MARK}><p><strong>Take note</strong></p><p>[note: no value yet]</p></div>`);
});

test('the canvas and the live page draw every block alike', () => {
  for (const block of [CALLOUT, QUOTE, { ...CALLOUT, title: undefined }, { ...CALLOUT, text: '' },
    { ...QUOTE, attribution: undefined }, { ...QUOTE, text: '<b>&</b>', attribution: '"Them" & <us>' },
    { ...CALLOUT, binding: { field: 'note' } }, { id: 'b', type: 'paragraph', text: 'Plain' }]) {
    const { live, canvas } = both(block);
    // Parsed, so an escaped quote in the live text and a bare one on the canvas read alike.
    const parsed = document.createElement('template');
    parsed.innerHTML = live.replace(` ${MARK}`, '');
    equal(canvas, parsed.content.firstElementChild?.outerHTML, JSON.stringify(block));
  }
});
