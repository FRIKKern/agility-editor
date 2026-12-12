import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { canvasLabel } from '../src/canvas/grid.js';
import { buildProse, proseHtml } from '../src/canvas/prose.js';
import { displayBlock } from '../src/model/bound-display.js';
import { escapeHtml } from './lib/barkui-serve.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('<!doctype html>').window;
const MARK = 'data-block="l"';
const STEPS = { id: 'l', type: 'list', ordered: true, start: 3, items: ['Register & <sign>', {
  text: 'Prepare', children: [{ type: 'list', items: ['Notebook', { text: 'Pen', children: [
    { type: 'list', task: true, items: [{ text: 'Packed', checked: true }, 'Charged'] }] }] }],
}] };

/** The block as the live page writes it, and as the canvas draws it, from the same shown block. */
function both(/** @type {any} */ block) {
  const shown = displayBlock(block);
  return {
    live: proseHtml(shown, { mark: MARK, escape: escapeHtml }),
    canvas: buildProse(document, shown, canvasLabel(shown)),
  };
}

test('a list draws a native list with its items, nested lists inside their item, never its id', () => {
  equal(both({ id: 'l', type: 'list', items: ['One', 'Two'] }).live, `<ul ${MARK}><li>One</li><li>Two</li></ul>`);
  equal(both(STEPS).live, `<ol ${MARK} start="3"><li>Register &amp; &lt;sign&gt;</li><li>Prepare<ul><li>Notebook</li>`
    + '<li>Pen<ul style="list-style: none;" role="list"><li>☑ Packed</li><li>☐ Charged</li></ul></li></ul></li></ol>');
  equal(both({ id: 'l', type: 'list', ordered: true, items: ['A'] }).live, `<ol ${MARK}><li>A</li></ol>`);
  equal(both({ id: 'l-9c', type: 'list', items: [] }).live, `<ul ${MARK}></ul>`);
});

test('the canvas and the live page draw a list alike', () => {
  for (const block of [STEPS, { id: 'l', type: 'list', items: ['"Quoted" & <b>bold</b>'] },
    { id: 'l', type: 'list', task: true, items: ['Open'] }, { id: 'l', type: 'list', items: [] }]) {
    const { live, canvas } = both(block);
    // The canvas wraps each item's words for automatic direction. Compare structure and text outside that wrapper.
    for (const words of canvas.querySelectorAll('li > div[dir="auto"]')) words.replaceWith(...words.childNodes);
    // Parsed, so an escaped quote in the live text and a bare one on the canvas read alike.
    const parsed = document.createElement('template');
    parsed.innerHTML = live.replace(` ${MARK}`, '');
    equal(canvas.outerHTML, parsed.content.firstElementChild?.outerHTML, JSON.stringify(block));
  }
});

test('a bound list keeps the placeholder paragraph every bound block shows', () => {
  const bound = { id: 'l', type: 'list', items: ['Stored'], binding: { field: 'steps' } };
  equal(both(bound).live, `<p ${MARK}>[steps: no value yet]</p>`);
  equal(canvasLabel(displayBlock(bound)), '[steps: no value yet]');
});

test('the canvas names a list by its first words', () => {
  equal(canvasLabel(STEPS), 'Register & <sign>');
  equal(canvasLabel({ id: 'l-9c', type: 'list', items: [] }), 'List');
});
