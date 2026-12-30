import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { buildForm, formHtml, formParts } from './form.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ mark: string, escape: (text: unknown) => string, note?: string }} Opts */

const asBlock = (/** @type {unknown} */ value) => /** @type {Block} */ (value);
const asOpts = (/** @type {unknown} */ value) => /** @type {Opts} */ (value);
const escape = (/** @type {unknown} */ text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const opts = () => ({ mark: 'data-block="f"', escape, note: 'n' });
const form = () => ({ id: 'f', type: 'form', title: 'RSVP', text: 'Tell us',
  questions: [{ id: 'q', type: 'text', prompt: 'Name' }, { id: 'q2', type: 'yesno', prompt: 'Coming?' }] });

/** A document that serializes what the canvas builds as a string, with no array or object member of its own. */
function stringDoc() {
  const createElement = (/** @type {string} */ tag) => {
    let attrs = '', text = '', kids = '';
    const set = (/** @type {object} */ _, /** @type {PropertyKey} */ key, /** @type {string} */ value) => {
      attrs += ` data-${String(key)}="${value}"`;
      return true;
    };
    const dataset = new Proxy({}, { set });
    return {
      dataset,
      setAttribute: (/** @type {string} */ name, /** @type {string} */ value) => { attrs += ` ${name}="${value}"`; },
      set textContent(/** @type {string} */ value) { text = value; },
      append: (/** @type {{ markup: string }} */ node) => { kids += node.markup; },
      get markup() { return `<${tag}${attrs}>${text}${kids}</${tag}>`; },
    };
  };
  return /** @type {Document} */ (/** @type {unknown} */ ({ createElement }));
}
const dom = (/** @type {unknown} */ block) =>
  /** @type {{ markup: string } | null} */ (/** @type {unknown} */ (buildForm(stringDoc(), asBlock(block))))?.markup;
const live = (/** @type {unknown} */ block, /** @type {unknown} */ options = opts()) =>
  formHtml(asBlock(block), asOpts(options));

const BASE_LIVE = live(form()), BASE_DOM = dom(form());

test('a key polluted onto Object.prototype adds no attribute, slot, child, note or escaper', () => {
  const proto = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Object.prototype));
  const planted = { attrs: ' onclick="planted()"', slot: 'planted', children: [{ tag: 'script', text: 'x' }],
    note: 'planted-note', escape: (/** @type {unknown} */ t) => `${t}`, mark: 'data-planted' };
  const keys = Object.keys(planted);
  let html = '', canvas = '', noOpts = '', noNote = '';
  try {
    for (const key of keys) proto[key] = planted[/** @type {keyof typeof planted} */ (key)];
    html = live(form());
    canvas = dom(form()) ?? '';
    noOpts = live(form(), {});
    noNote = live(form(), { mark: 'm', escape });
  } finally {
    for (const key of keys) delete proto[key];
  }
  equal(html, BASE_LIVE);
  equal(canvas, BASE_DOM);
  equal(noOpts, '', 'an inherited escaper is none');
  equal(noNote, live(form(), { mark: 'm', escape }), 'an inherited note is none');
  equal(noNote.includes('planted'), false);
});

test('a revoked or throwing proxy is no options and no block, and its error is left alone', () => {
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  let touched = 0;
  const error = new Proxy({}, { get() { touched += 1; }, getPrototypeOf() { touched += 1; return null; } });
  const throwing = new Proxy(opts(), { getOwnPropertyDescriptor() { throw error; }, get() { throw error; } });
  equal(live(form(), revoked), '');
  equal(live(form(), throwing), '');
  equal(live(revoked), '');
  equal(formParts(asBlock(revoked)), null);
  equal(touched, 0);
});
