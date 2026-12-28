import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { createM1Page } from '../src/model/m1-page.js';
import { portableParagraph } from '../src/model/paragraph-runs.js';

function mail(runs) {
  const page = createM1Page();
  for (const { id } of page.blocks.splice(2)) {
    for (const frame of Object.values(page.layout.frames)) delete frame.places[id];
  }
  page.blocks[0].anchor = 'hours';
  page.blocks[1].text = portableParagraph(runs);
  const preview = inspectSection(page, undefined, page.blocks);
  const { email } = buildSurfaceExport(page, { emailTheme: { ink: [10, 10, 10], paper: [250, 250, 250] } });
  assert.ok(preview.sent, JSON.stringify(preview.findings));
  assert.ok(email.html, JSON.stringify(email.findings));
  return { messages: [preview.sent, email.html], findings: preview.findings,
    plain: preview.envelope.multipart.plainText.body };
}

test('one website-only paragraph link keeps its words and italics and gives one difference', () => {
  const href = '/hours';
  const { messages, findings, plain } = mail([
    { text: 'See ' }, { text: 'Hours & ', href }, { text: 'prices', italic: true, href }, { text: '.' },
  ]);
  for (const html of messages) {
    assert.doesNotMatch(html, /<a\b/);
    assert.match(html, /See Hours &amp; <em>prices<\/em>\.<\/p>/);
  }
  assert.match(plain, /See Hours & prices\./);
  assert.deepEqual(findings, [{ blockId: 'p1',
    message: '“Hours & prices” links to /hours, which only works on the website. Sent as plain text.' }]);
});

for (const href of ['#', '#s1', '#gone']) {
  test(`a paragraph link to ${href} leaves the words and the email can still be sent`, () => {
    const { messages, findings } = mail([{ text: 'Read more', href }]);
    for (const html of messages) {
      assert.doesNotMatch(html, /<a\b/);
      assert.match(html, />Read more<\/p>/);
    }
    assert.equal(findings.length, 1);
    assert.equal(findings[0].blockId, 'p1');
    assert.equal(findings[0].message, href === '#gone'
      ? '“Read more” links to #gone, which has no target in this email. Sent as plain text.'
      : 'Link to the top of the page left out: an email has no page top.');
  });
}

test('web, contact and heading links stay in the paragraph without a difference', () => {
  const { messages, findings } = mail([
    { text: 'Visit', href: 'https://example.org/hours' }, { text: ' or ' },
    { text: 'write', href: 'mailto:desk@example.org' }, { text: ' for ' }, { text: 'hours', href: '#hours' },
  ]);
  for (const html of messages) {
    assert.ok(html.includes('<a href="https://example.org/hours">Visit</a> or '
      + '<a href="mailto:desk@example.org">write</a> for <a href="#hours">hours</a>'));
  }
  assert.deepEqual(findings, []);
});
