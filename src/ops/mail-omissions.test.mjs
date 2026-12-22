import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMailHtml, validateMailHtml } from './mail-render.js';
import { MailTransformError, transformWebToMail, verifyMailIntegrity } from './mail-transform.js';

const divider = { id: 'rule', type: 'divider' };
const video = { id: 'clip', type: 'video', src: 'https://example.test/clip.mp4', title: 'A clip' };
const draft = { id: 'draft', type: 'heading', level: 2 };
const title = { id: 'title', type: 'heading', heading: 'Trail guide', level: 1 };
const body = { id: 'body', type: 'paragraph', text: 'Cross at the bridge.' };
const section = (blocks) => ({ id: 'story', type: 'section', blocks });

test('omission losses keep source order while only renderable blocks enter the mail stack and ledger', () => {
  const web = section([divider, title, video, draft, body]);
  const kept = transformWebToMail(section([title, body]));
  const mail = transformWebToMail(web);
  assert.deepEqual(mail.chunks, kept.chunks);
  assert.deepEqual(mail.ledger.entries, kept.ledger.entries);
  assert.deepEqual(mail.ledger.losses, [
    { path: 'blocks', blockId: 'rule', reason: 'not sent in email' },
    { path: 'blocks', blockId: 'clip', reason: 'not sent in email' },
    { path: 'blocks', blockId: 'draft', reason: 'no text yet' },
  ]);
  assert.equal(verifyMailIntegrity(web, mail).ok, true);
  assert.equal(verifyMailIntegrity(web, kept).ok, false, 'omissions must be recorded');
});

test('a type mail has no row for is sent as its words, and one nobody knows as a neutral line', () => {
  const stat = { id: 'extra', type: 'stat', value: 'Tide <table>', max: 118 };
  const widget = { id: 'extra', type: 'interactive-widget', required: true, title: 'Tide <table>', setting: 'raw' };
  /** @type {[any, string][]} */ const cases = [
    [stat, 'Tide &lt;table&gt;<br><em>Key figure, shown as text only\\.</em>'],
    [widget, '<em>This part of the page can’t be shown here\\.</em>']];
  for (const [block, says] of cases) {
    const web = section([title, block]), mail = transformWebToMail(web);
    assert.deepEqual(mail.ledger.losses, []);
    const html = renderMailHtml(mail.chunks.flatMap(({ nodes }) => nodes), { expectedSpec: mail.ledger });
    assert.match(html, new RegExp(`dir="auto">${says}</p>`));
    assert.doesNotMatch(html, /raw|interactive|118/);
    assert.equal(verifyMailIntegrity(web, mail).ok, true);
    // A node that never went through the transform gets the same words.
    const { id, type, ...content } = block;
    assert.match(renderMailHtml([{ id, type, content }]), new RegExp(says));
  }
});

test('omitting a placed block leaves the remaining columns intact', () => {
  const web = { ...section([title, divider, body]), layout: { mode: 'place', frames: {
    wide: { ref: true, cols: 6, places: {
      title: { area: [1, 1, 2, 3] }, rule: { area: [1, 3, 2, 5] }, body: { area: [1, 5, 2, 7] },
    } },
  } } };
  const { bands, ledger } = transformWebToMail(web);
  assert.deepEqual(bands.map(({ columns }) => columns), [[['title'], ['body']]]);
  assert.deepEqual(ledger.losses.map(({ blockId }) => blockId), ['rule']);
});

test('a mixed page renders only supported content and validates against those exact ledger rows', () => {
  const { chunks, ledger } = transformWebToMail(section([title, divider, video, body]));
  const html = renderMailHtml(chunks.flatMap(({ nodes }) => nodes), { expectedSpec: ledger });
  assert.match(html, /<h1 dir="auto">Trail guide<\/h1>.*<p dir="auto">Cross at the bridge\.<\/p>/);
  assert.doesNotMatch(html, /<hr|<video|clip\.mp4|data-block-id=\x22(?:rule|clip)\x22/);
  assert.deepEqual(validateMailHtml(html, ledger), { ok: true, findings: [] });
  const entries = [...ledger.entries, { id: divider.id, sourceType: divider.type, boundFieldRefs: [] }];
  assert.equal(validateMailHtml(html, { entries }).findings[0].code, 'mail-block-id');
  assert.throws(() => renderMailHtml([{ ...video, content: {} }]), { code: 'mail-node' });
});

test('an omissions-only section has no renderable rows or fabricated mail HTML', () => {
  const mail = transformWebToMail(section([divider, video]));
  assert.deepEqual(mail.chunks, []);
  assert.deepEqual(mail.ledger.entries, []);
  assert.deepEqual(mail.ledger.losses.map(({ blockId }) => blockId), ['rule', 'clip']);
  assert.throws(() => renderMailHtml([]), { code: 'mail-empty' });
});

test('omission preserves refusals for malformed blocks, metadata, and the content that remains', () => {
  assert.throws(() => transformWebToMail(section([title, divider, divider])),
    (e) => e instanceof MailTransformError && e.finding.code === 'mail-block-id');
  assert.throws(() => transformWebToMail(section([title, { ...video, intent: { priority: -1 } }])),
    (e) => e instanceof MailTransformError && e.finding.code === 'intent-value');
  const { chunks } = transformWebToMail(section([title, divider, { ...draft, level: 7 }]));
  assert.throws(() => renderMailHtml(chunks.flatMap(({ nodes }) => nodes)), { code: 'mail-heading' });
  // A heading cleared on the canvas saves '' and is left out like one with no text, never blanking the preview.
  for (const heading of ['', '  ']) {
    const mail = transformWebToMail(section([title, divider, { ...draft, heading }]));
    assert.deepEqual(mail.ledger.losses.map(({ blockId }) => blockId), ['rule', 'draft']);
  }
});
