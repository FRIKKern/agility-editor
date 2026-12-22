// What a block shown as plain words must never do: show an old value where the document has a live one, stop an email,
// or send control characters to a terminal. old-types-fields.test.mjs says what a reader is not shown at all.
// Pure Node and jsdom on every surface of test-support/old-types.mjs. No browser and no real mail app or terminal.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emailOf, missing, pageOf, SURFACES } from '../test-support/old-types.mjs';

const SURFACE_LIST = Object.entries(SURFACES);
const inline = (/** @type {string} */ value) => [{ type: 'text', value }];

const LIVE = { plain: 'Live words', 'as PortableDoc': [{ type: 'paragraph', content: inline('Live words') }],
  'as this editor': { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'Live words' }] }] } };
const BOUND = [{ type: 'ingress', content: inline('Old words') }, { type: 'ingress', text: 'Old words' },
  { type: 'blockquote', content: inline('Old words'), cite: 'Sam Example' }, { type: 'byline', items: ['Old words'] },
  { type: 'note', label: 'Kept', text: 'Old words' }];
/** The author sees what is stored; readers of an unknown type see neither that nor the field's value. */
const ODD = { type: 'x-odd', title: 'Kept', text: 'Old words' };

for (const [spelling, value] of Object.entries(LIVE)) {
  test(`a bound block shows its live value once on every surface: ${spelling}`, () => {
    const failed = [];
    for (const stored of BOUND) {
      for (const mode of [undefined, 'text', 'rich', 'value']) {
        const block = { ...stored, id: 'in', binding: { field: 'lead', ...(mode && { mode }), fallback: 'Fallback' } };
        const places = { 'on the page': block, 'in a section': { type: 'section', blocks: [block] },
          'in a step': { type: 'steps', steps: [{ title: 'One', blocks: [block] }] } };
        for (const [place, held] of Object.entries(places)) {
          for (const [surface, draw] of SURFACE_LIST) {
            let text;
            try { text = draw(pageOf(held, { lead: value })); } catch (error) { text = `threw ${error.message}`; }
            const once = text.split('Live words').length === 2 && !/Old|Fallback|threw/.test(text);
            if (!once) failed.push(`${stored.type} ${mode} ${place}, ${surface}: ${text.slice(0, 60)}`);
          }
        }
      }
    }
    assert.deepEqual(failed.slice(0, 12), [], `${failed.length} fail`);
  });
}

test('a bound block of a type nobody knows shows readers no value of the field, live or stored', () => {
  for (const values of [{}, { lead: 'Live words' }]) {
    for (const [surface, draw] of SURFACE_LIST) {
      const block = { ...ODD, id: 'in', binding: { field: 'lead', fallback: 'Fallback' } };
      for (const held of [block, { type: 'section', blocks: [block] }]) {
        if (surface !== 'editor') assert.doesNotMatch(draw(pageOf(held, values)), /Old|Live|Fallback|Kept/, surface);
        else assert.match(draw(pageOf(held, values)), /Readers don’t see.*Old words/);
      }
    }
  }
});

test('with no live value a bound block shows its fallback, never the stored words', () => {
  for (const stored of BOUND) {
    const block = { ...stored, binding: { field: 'lead', fallback: 'Fallback' } };
    for (const [surface, draw] of SURFACE_LIST) {
      for (const held of [block, { type: 'section', blocks: [{ ...block, id: 'in' }] }]) {
        const text = draw(pageOf(held));
        assert.ok(text.includes('Fallback') && !text.includes('Old words'), `${stored.type} on ${surface}: ${text}`);
      }
    }
  }
});

test('a line break inside italic words or a link does not stop the email', () => {
  const rich = (/** @type {any[]} */ marks) => ({ type: 'paragraph', text: { blocks: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Before ', marks: [] }, { type: 'text', text: 'one\ntwo', marks }] }] } });
  const italic = { type: 'italic' }, link = { type: 'link', href: 'https://example.com/a' };
  for (const marks of [[italic], [link], [italic, link]]) {
    const html = emailOf(pageOf(rich(marks)));
    assert.match(html, /one<br>two|one\ntwo/, JSON.stringify(marks));
    assert.deepEqual(missing(SURFACES.email(pageOf(rich(marks))), ['Before', 'one', 'two']), []);
  }
});

test('no control or direction character reaches the terminal, in words or in an address', () => {
  const bad = 'Read\u202e this\u0007 \u001b[31mnow\u2066', href = 'https://example.com/\u202egnp.exe';
  const link = { type: 'link', href, children: inline('this') };
  for (const block of [{ type: 'ingress', text: bad }, { type: 'note', label: bad, content: [link] },
    { type: 'paragraph', content: [...inline(bad), link] },
    { type: 'paragraph', text: { blocks: [{ type: 'paragraph', content: [
      { type: 'text', text: bad, marks: [{ type: 'link', href }] }] }] } }]) {
    const frame = SURFACES.terminal(pageOf(block));
    assert.doesNotMatch(frame, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/,
      JSON.stringify(frame));
    assert.doesNotMatch(frame, /gnp\.exe/, 'an address it can’t show is left out');
  }
  assert.match(SURFACES.terminal(pageOf({ type: 'ingress', content: [{ ...link, href: 'https://example.com/a' }] })),
    /https:\/\/example\.com\/a/);
});
