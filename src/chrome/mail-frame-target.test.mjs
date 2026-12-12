import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMailHtml, validateMailHtml } from '../ops/mail-render.js';
import { CHIP_LINK } from '../ops/mail-cells.js';
import { mailFrameDoc } from './mail-frame.js';

test('the mail allowlist rejects target on either form of link', () => {
  for (const href of ['#notes', 'https://example.test/notes']) {
    const html = renderMailHtml([{ id: 'notes', type: 'action', content: { href, label: 'Notes', anchor: 'notes' } }]);
    const link = `<a href="${href}"`;
    assert.ok(html.includes(link));
    for (const opening of [`${link} target="_self"`, `<a target="_self" href="${href}"`]) {
      const result = validateMailHtml(html.replace(link, opening));
      assert.equal(result.ok, false);
      assert.deepEqual(result.findings.map(({ code }) => code), ['mail-markup']);
      assert.equal(mailFrameDoc(html.replace(link, opening)), '');
    }
  }
});

test('the frame rejects malformed links and markup outside the allowlist inside a mail table', () => {
  const content = { href: '#notes', label: 'Notes', anchor: 'notes' };
  const html = renderMailHtml([{ id: 'notes', type: 'action', content }]);
  // An in-message link is an Action's chip; swap its link for each case.
  const link = `<a href="#notes"${CHIP_LINK} dir="auto">Notes</a>`;
  assert.ok(html.includes(link));
  const cases = [
    ['unpaired quote in an unquoted value', "<a href=/notes?title=it's>Notes</a>"],
    ['nonbreaking space before a quote', '<a href=\u00a0"/notes">Notes</a>'],
    ['vertical tab before a quote', '<a href=\v"/notes">Notes</a>'],
    ['divider markup', '<hr>'],
    ['video markup', '<video></video>'],
    ['SVG link', '<svg><a href="#notes">Notes</a></svg>'],
    ['SVG XLink', '<svg><a xlink:href="#notes">Notes</a></svg>'],
    ['MathML', '<MaTh><mi>x</mi></MaTh>'],
  ];
  for (const [name, markup] of cases) {
    const unchecked = html.replace(link, markup);
    assert.equal(validateMailHtml(unchecked).ok, false, name);
    assert.equal(mailFrameDoc(unchecked), '', name);
  }
});
