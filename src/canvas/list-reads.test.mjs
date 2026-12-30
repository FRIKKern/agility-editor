import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildList, listHtml } from './list.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('').window;

/** @param {string} text */
const escape = (text) => text.replaceAll('<', '&lt;');
const item = (/** @type {string} */ text, /** @type {any[]} */ lists = []) => ({ text, checked: false, lists });
const list = (/** @type {any} */ items, more = {}) => ({ ordered: false, start: 1, task: false, items, ...more });
/** @param {any} value @param {any} [opts] */
const html = (value, opts = { escape }) => listHtml(value, opts);
/** An element as markup, written from its tags, attributes and words. @param {Element} node @returns {string} */
const markup = (node) => `<${node.localName}${[...node.attributes].map((at) => ` ${at.name}="${at.value}"`).join('')}>`
  + ([...node.children].map(markup).join('') || node.textContent) + `</${node.localName}>`;
/** @param {any} value */
const dom = (value) => markup(buildList(document, value));
const li = (/** @type {string} */ words, nested = '') => `<li><div dir="auto">${words}</div>${nested}</li>`;

test('a list nested inside itself is drawn once there, and no deeper than list-items.js reads', () => {
  /** @type {any} */ const value = list([]);
  value.items.push(item('self', [value]));
  equal(html(value), `<ul>${li('self')}</ul>`);
  equal(dom(value), `<ul>${li('self')}</ul>`);
  /** @type {any} */ let deep = list([item('bottom')]);
  for (let i = 0; i < 20; i += 1) deep = list([item(`level ${19 - i}`, [deep])]);
  equal((html(deep).match(/<ul>/g) ?? []).length, 7);
});
