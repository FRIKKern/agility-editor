import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { canvasLabel } from '../model/block-name.js';
import { buildForm, FORM_PREVIEW, formHtml, formParts } from './form.js';
import { blockLabel } from './grid.js';

const escape = (/** @type {unknown} */ text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A document that serializes what the canvas builds, in attribute order, escaped as the live page escapes. */
function fakeDoc() {
  const createElement = (/** @type {string} */ tag) => {
    /** @type {[string, string][]} */ const attrs = [];
    const children = /** @type {any[]} */ ([]);
    let text = '';
    const node = {
      tag, children,
      dataset: new Proxy({}, { set: (_, key, value) => (attrs.push([`data-${String(key)}`, value]), true) }),
      setAttribute: (/** @type {string} */ name, /** @type {string} */ value) => attrs.push([name, value]),
      set textContent(value) { text = value; },
      get textContent() { return text + children.map((child) => child.textContent).join(''); },
      append: (/** @type {any[]} */ ...nodes) => children.push(...nodes),
      get markup() {
        const open = attrs.map(([name, value]) => ` ${name}="${escape(value)}"`).join('');
        return `<${tag}${open}>${escape(text)}${children.map((child) => child.markup).join('')}</${tag}>`;
      },
      /** @returns {any[]} */ all() { return [node, ...children.flatMap((child) => child.all())]; },
    };
    return node;
  };
  return /** @type {any} */ ({ createElement });
}

const form = {
  id: 'form-group-form-1', type: 'form', kind: 'questionnaire',
  questions: [{ id: 'q', type: 'text', prompt: 'Your response' }, { id: 'q2', type: 'yesno', prompt: 'Coming?' }],
};

test('Web draws a form as its words, the same on the canvas and the live page, with no input and no id', () => {
  const node = /** @type {any} */ (buildForm(fakeDoc(), /** @type {any} */ (form)));
  const all = node.all();
  const text = (/** @type {string} */ tag) => all.filter((n) => n.tag === tag).map((n) => n.textContent);
  deepEqual(text('dt'), ['Your response', 'Coming?']);
  deepEqual(text('dd'), ['—', 'Yes / No']);
  deepEqual(text('span'), ['Submit']);
  equal(text('p').at(-1), FORM_PREVIEW, 'the canvas says what the live page says under Submit');
  deepEqual(all.filter((n) => /^(?:input|textarea|select|button|form|a)$/.test(n.tag)), [], 'nothing takes input');
  equal(node.textContent.includes(form.id), false);
  const live = formHtml(/** @type {any} */ (form), { mark: 'data-block="f"', escape });
  equal(live.replace(' data-block="f"', ''), node.markup, 'the live page draws the same parts');
  equal(live.startsWith('<div data-block="f" data-slot="agility-form" style="'), true);
  equal(formHtml(/** @type {any} */ ({ id: 'p', type: 'paragraph' }), { mark: '', escape }), '');
  equal(formParts(/** @type {any} */ ({ id: 'p', type: 'paragraph' })), null);
  const reached = formHtml(/** @type {any} */ (form), { mark: '', escape, note: 'n' });
  equal(reached.match(/<button[^>]*>|<p[^>]*id="n"/g)?.length, 2, 'live: Submit is a button, the line its note');
  const words = (/** @type {string} */ html) => html.replace(/<[^>]+>/g, '');
  equal(words(reached), words(node.markup), 'the canvas and the live page read the same words');
});

test('the canvas and every panel name a form by its title, else "Form"', () => {
  deepEqual([canvasLabel(/** @type {any} */ (form)), blockLabel(/** @type {any} */ (form))], ['Form', 'Form']);
  const titled = { ...form, title: 'RSVP', text: 'Tell us' };
  deepEqual([canvasLabel(/** @type {any} */ (titled)), blockLabel(/** @type {any} */ (titled))], ['RSVP', 'RSVP']);
});
