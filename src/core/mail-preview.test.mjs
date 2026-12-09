import assert from 'node:assert/strict';
import test from 'node:test';
import { MailTransformError, transformWebToMail, verifyMailIntegrity } from '../ops/mail-transform.js';
import { planMailPreview } from './mail-preview.js';

const section = (blocks, data = {}) => ({ id: 'story', type: 'section', ...data, blocks });
const body = (text) => ({ id: 'body', type: 'body', text });
const checkpointFor = (text) => planMailPreview(section([body('Read the full story')], { preheader: text })).checkpoint;

/** @type {import('../model/binding.js').DocSchema} */
const schema = {
  type: 'story',
  fields: [
    { name: 'story.title', title: 'Story title', type: 'string' },
    { name: 'story.copy', title: 'Story copy', type: 'portableDoc' },
    { name: 'offer.path', title: 'Offer link', type: 'url' },
    { name: 'offer.count', title: 'Count', type: 'number' },
    { name: 'offer.live', title: 'Open', type: 'boolean' },
  ],
};

test('plans a 600px sheet and a 375px collapsed sheet with the same safe stack', () => {
  const web = section([
    { ...body('The meeting starts at noon'), intent: { readingGroup: 'intro', keepTogether: true } },
    { id: 'next', type: 'action', label: 'See the agenda', href: '/agenda' },
    { id: 'heading', type: 'heading', heading: 'Today', level: 1, intent: { readingGroup: 'intro', priority: 2 } },
  ], { layout: { mode: 'place', frames: { wide: { cols: 24 } } } });
  const before = structuredClone(web);
  const preview = planMailPreview(web);
  const { checkpoint } = preview;
  const { desktop, mobile } = checkpoint.sheets;
  const chunks = [
    { readingGroup: 'intro', keepTogether: true, blockIds: ['heading', 'body'] },
    { keepTogether: false, blockIds: ['next'] },
  ];
  assert.equal(preview.surface, 'mail');
  assert.equal(checkpoint.stage, 1);
  assert.deepEqual(desktop, {
    kind: 'sheet', width: 600, columns: 1, collapsed: false, chunks,
    snippet: { text: 'Today', limit: 120, truncated: false, unusedCharacters: 115 },
  });
  assert.deepEqual(mobile, {
    kind: 'sheet', width: 375, columns: 1, collapsed: true, chunks,
    snippet: { text: 'Today', limit: 75, truncated: false, unusedCharacters: 70 },
  });
  assert.deepEqual(checkpoint.mail, transformWebToMail(web));
  assert.deepEqual(verifyMailIntegrity(web, checkpoint.mail), { ok: true, findings: [] });
  assert.deepEqual(checkpoint.preheader, { text: 'Today', source: 'body', blockId: 'heading', hiddenPadding: false });
  assert.deepEqual(preview, planMailPreview(structuredClone(web)));
  assert.deepEqual(web, before);
});

test('prefers an authored preheader and treats its content as plain text', () => {
  const raw = ' \t Field notes\r\n  & a map <3 \u00a0';
  const { preheader, sheets, mail } = checkpointFor(raw);
  assert.deepEqual(preheader, { text: 'Field notes & a map <3', source: 'explicit', hiddenPadding: false });
  assert.equal(sheets.desktop.snippet.text, preheader.text);
  assert.equal(sheets.mobile.snippet.text, preheader.text);
  assert.equal(mail.sectionData.preheader, raw);
});

test('detects trailing inbox padding and preserves joiners inside the authored text', () => {
  const visible = 'سلام\u200cدنیا 👩‍💻';
  for (const padding of ['\u200c\u00a0'.repeat(200), '\u034f\u2007\u200b', '\u00ad\u2060\ufeff', '\u00a0\u00a0']) {
    const { preheader, sheets } = checkpointFor(visible + padding + ' ');
    assert.deepEqual(preheader, { text: visible, source: 'explicit', hiddenPadding: true });
    assert.deepEqual(sheets.mobile.snippet, { text: visible, limit: 75, truncated: false, unusedCharacters: 65 });
  }
  assert.equal(checkpointFor(visible).preheader.hiddenPadding, false);
});

test('falls back to body copy for a blank or padding-only authored value', () => {
  for (const [input, hiddenPadding] of /** @type {const} */ ([['\t\n ', false], ['', false], ['\u200c\u00a0', true]])) {
    assert.deepEqual(checkpointFor(input).preheader, {
      text: 'Read the full story', source: 'body', blockId: 'body', hiddenPadding,
    });
  }
  const { checkpoint } = planMailPreview(section([body('An update\u200b')], { preheader: null }));
  assert.deepEqual(checkpoint.preheader, { text: 'An update', source: 'body', blockId: 'body', hiddenPadding: false });
});

test('omits URL, alternate media metadata, and invisible text from body extraction', () => {
  const web = section([
    { id: 'image', type: 'figure', child: { src: '/trail.png', alt: 'View from the summit' } },
    { id: 'action', type: 'button', href: '/agenda' },
    { id: 'heading', type: 'heading', heading: '\u200d\u200b' },
    body('Meet at the trailhead'),
  ]);
  assert.deepEqual(planMailPreview(web).checkpoint.preheader, {
    text: 'Meet at the trailhead', source: 'body', hiddenPadding: false, blockId: 'body',
  });
  const { preheader, sheets } = planMailPreview(section(web.blocks.slice(0, 3))).checkpoint;
  assert.deepEqual(preheader, { text: '', source: 'none', hiddenPadding: false });
  assert.deepEqual(sheets.desktop.snippet, { text: '', limit: 120, truncated: false, unusedCharacters: 120 });
});

test('skips omitted page-top actions when picking inbox preview text', () => {
  const action = { id: 'top', type: 'action', label: 'Back to top' };
  const hero = { id: 'hero', type: 'hero', slots: { action: { href: '#story', label: 'Back to top' } } };
  const snippet = (blocks) => planMailPreview(section(blocks)).checkpoint.preheader.text;
  assert.equal(snippet([{ ...action, href: '#' }, { ...action, id: 'root', href: '#story' },
    hero, body('Trail news')]), 'Trail news');
  assert.equal(snippet([{ ...action, href: '#story' }, { ...body('Trail news'), anchor: { slug: 'story' } }]),
    'Back to top');
  const binding = { field: 'offer.path', mode: 'link', fallback: '#' };
  const bound = section([{ ...action, href: '/agenda', binding }, body('Trail news')]);
  assert.equal(planMailPreview(bound, { schema }).checkpoint.preheader.text, 'Trail news');
});

test('reads the display slots of cards, callouts, figures and actions', () => {
  const examples = [
    { type: 'hero', slots: { title: 'This week', body: 'See the schedule' }, expected: 'This week' },
    { type: 'cards', items: [{}, { slots: { body: 'This week' } }], expected: 'This week' },
    { type: 'callout', slots: { body: 'Office hours' }, expected: 'Office hours' },
    { type: 'figure', child: { caption: 'View from the summit' }, expected: 'View from the summit' },
    { type: 'action', href: '/agenda', label: 'See the agenda', expected: 'See the agenda' },
  ];
  for (const { expected, ...block } of examples) {
    assert.equal(planMailPreview(section([{ id: 'lead', ...block }])).checkpoint.preheader.text, expected);
  }
});

test('reads live rich-text fields in block and inline order and retains the binding in the checkpoint', () => {
  const context = { schema, doc: { story: { copy: { blocks: [
    { type: 'paragraph', content: [{ text: 'First ' }, { text: 'line' }, { text: '.' }] },
    { type: 'section', blocks: [{ type: 'paragraph', text: 'Second line' }] },
  ] } } } };
  const binding = { field: 'story.copy', mode: 'rich' };
  const web = section([{ ...body('Draft copy'), type: 'paragraph', binding }]);
  const { mail, preheader } = planMailPreview(web, context).checkpoint;
  assert.deepEqual(preheader, {
    text: 'First line. Second line', blockId: 'body', source: 'body', hiddenPadding: false,
  });
  assert.deepEqual(mail.chunks[0].nodes[0].content.binding, binding);
  assert.deepEqual(mail.ledger.entries[0].boundFieldRefs, ['story.copy']);
  assert.deepEqual(verifyMailIntegrity(web, JSON.parse(JSON.stringify(mail)), context), { ok: true, findings: [] });
  assert.notEqual(mail.chunks[0].nodes[0].boundFields[0].value, context.doc.story.copy);
});

test('keeps paragraph boundaries when rich text uses a doc content array', () => {
  const web = section([{ id: 'lead', type: 'rich-text', content: { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'First line.' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Second line.' }] },
  ] } }]);
  assert.equal(planMailPreview(web).checkpoint.preheader.text, 'First line. Second line.');
});

test('uses a binding fallback for an absent value and honors a deliberately empty live value', () => {
  const web = section([
    { id: 'heading', type: 'heading', heading: 'Draft heading',
      binding: { field: 'story.title', mode: 'text', fallback: 'Welcome' } },
    body('Read the full story'),
  ]);
  assert.equal(planMailPreview(web, { schema }).checkpoint.preheader.text, 'Welcome');
  const { preheader } = planMailPreview(web, { schema, doc: { story: { title: '' } } }).checkpoint;
  assert.equal(preheader.blockId, 'body');
  assert.equal(preheader.text, 'Read the full story');
});

test('keeps scalar field values and skips a field that supplies only an action URL', () => {
  const context = { schema, doc: { offer: { path: '/offer', count: 0, live: false } } };
  const block = (name) => ({ id: name, type: 'field-bound', intent: { boundFieldRefs: [`offer.${name}`] } });
  for (const [name, text] of [['count', '0'], ['live', 'false']]) {
    const { preheader } = planMailPreview(section([block('path'), block(name)]), context).checkpoint;
    assert.equal(preheader.blockId, name);
    assert.equal(preheader.text, text);
  }
});

test('honors both exact snippet limits before adding an ellipsis', () => {
  for (const [key, limit] of /** @type {const} */ ([['desktop', 120], ['mobile', 75]])) {
    const exact = 'a'.repeat(limit);
    assert.deepEqual(checkpointFor(exact).sheets[key].snippet, {
      text: exact, limit, truncated: false, unusedCharacters: 0,
    });
    assert.deepEqual(checkpointFor(exact + 'b').sheets[key].snippet, {
      text: exact.slice(1) + '…', limit, truncated: true, unusedCharacters: 0,
    });
  }
});

test('keeps complete emoji and combining sequences at the mobile truncation boundary', () => {
  const phrase = 'e\u0301👩🏽‍💻🇳🇴';
  const prefix = 'a'.repeat(71);
  const long = prefix + phrase + ' extra';
  const { preheader, sheets } = checkpointFor(long);
  assert.equal(preheader.text, long);
  assert.equal(sheets.desktop.snippet.text, long);
  assert.equal(sheets.desktop.snippet.truncated, false);
  assert.equal(sheets.mobile.snippet.text, prefix + phrase + '…');
  assert.equal(sheets.mobile.snippet.truncated, true);
});

test('supplies Stage 2 comparison metadata independently of the Stage 1 snapshot', () => {
  const intent = { role: 'lead', emphasis: 'strong', priority: 0, keepTogether: true };
  const web = section([Object.freeze({ ...body('Read the story'), intent: Object.freeze(intent) })]);
  const preview = planMailPreview(web);
  const snapshot = structuredClone(preview.checkpoint);
  assert.deepEqual(preview.taste, {
    stage: 2, comparison: 'side-by-side', sectionId: 'story', webFrames: { desktop: 'wide', mobile: 'compact' },
    hints: [{ id: 'body', emphasis: 'strong', priority: 0, role: 'lead' }],
  });
  preview.taste.hints[0].emphasis = 'quiet';
  assert.deepEqual(preview.checkpoint, snapshot);
  assert.deepEqual(web.blocks[0].intent, intent);
  assert.deepEqual(JSON.parse(JSON.stringify(preview)), preview);
});

test('refuses malformed preheaders and inputs outside the mail transform contract', () => {
  assert.throws(() => planMailPreview(section([body('Copy')], { preheader: ['Copy'] })), TypeError);
  assert.throws(() => planMailPreview(section([])),
    (error) => error instanceof MailTransformError && error.finding.code === 'mail-section');
  const invalid = section([body('Copy')]);
  Object.defineProperty(invalid, 'preheader', {
    enumerable: true, get: () => assert.fail('called preheader accessor'),
  });
  assert.throws(() => planMailPreview(invalid),
    (error) => error instanceof MailTransformError && error.finding.code === 'mail-data');
});
