import assert from 'node:assert/strict';
import test from 'node:test';
import { planMailEnvelope, renderMailPlainText } from './mail-envelope.js';
import { OpRefused } from './place.js';

const domain = ['dispatch', 'invalid'].join('.');
const from = `news+digest@${domain}`;
const replyTo = `responses@${domain}`;
const settings = { from };
const empty = { blocks: [] };

function refused(code, path) {
  return (error) => error instanceof OpRefused && error.code === code && error.findings[0]?.path === path;
}

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

test('subject and preheader budgets keep combining marks and joined emoji intact', () => {
  const unit = 'e\u0301👩🏽‍💻';
  const plan = planMailEnvelope(empty, { ...settings, subject: unit.repeat(40), preheader: unit.repeat(71) });
  assert.equal(plan.headers.Subject, unit.repeat(39));
  assert.deepEqual(plan.subject, {
    text: unit.repeat(39), graphemes: 78, sourceGraphemes: 80, limit: 78, mobileLimit: 45,
  });
  assert.equal(plan.preheader.text, unit.repeat(70));
  assert.equal(plan.preheader.graphemes, 140);
  assert.equal(plan.preheader.sourceGraphemes, 142);
  assert.deepEqual(plan.preheader.spacer, { count: 0, placement: 'after-preheader' });
  assert.ok(plan.preheader.html.endsWith(`${unit.repeat(70)}</div>`));
  assert.deepEqual(plan.warnings.map(({ code, path }) => [code, path]), [
    ['mail-subject-mobile', 'subject'], ['mail-copy-truncated', 'subject'], ['mail-copy-truncated', 'preheader'],
  ]);
});

test('subject recommendations and hard caps are inclusive at their boundaries', () => {
  const cluster = '👨‍👩‍👧‍👦';
  for (const [length, warnings] of [[45, 0], [46, 1], [78, 1], [79, 2]]) {
    const plan = planMailEnvelope(empty, { ...settings, subject: cluster.repeat(length) });
    assert.equal(plan.warnings.length, warnings);
    assert.equal(plan.headers.Subject, cluster.repeat(Math.min(length, 78)));
  }
});

test('the preheader opens the HTML as one hidden element and leads the text part', () => {
  const doc = { blocks: [{ type: 'text', text: 'Site navigation' }] };
  const plan = planMailEnvelope(doc, { ...settings, preheader: '  Inbox   brief  ' });
  assert.equal(plan.preheader.text, 'Inbox brief');
  assert.equal(plan.preheader.graphemes, 11);
  assert.deepEqual(plan.preheader.spacer, { count: 129, placement: 'after-preheader' });
  assert.equal(plan.preheader.html, '<div style="display: none; max-height: 0; overflow: hidden; mso-hide: all;"'
    + ' dir="auto">'
    + `Inbox brief${'&zwnj;&nbsp;'.repeat(129)}</div>`);
  assert.deepEqual(plan.multipart, { contentType: 'multipart/alternative', plainText: {
    contentType: 'text/plain', charset: 'UTF-8', body: 'Inbox brief\n\nSite navigation',
  } });
  // No preheader: spacers alone, so the inbox does not preview the body's first words, and the text part is the body.
  const none = planMailEnvelope(doc, settings);
  assert.equal(none.preheader.spacer.count, 140);
  assert.match(none.preheader.html, /^<div style="[^"]+" dir="auto">(?:&zwnj;&nbsp;){140}<\/div>$/);
  assert.equal(none.multipart.plainText.body, 'Site navigation');
});

test('both surface names produce the canonical mail plan and validated header values', () => {
  const https = `https://${domain}/leave?source=digest`;
  const mailto = `mailto:${replyTo}?subject=unsubscribe`;
  const options = { ...settings, replyTo, listUnsubscribe: [https, mailto] };
  const plan = planMailEnvelope(empty, { ...options, surface: 'email' });
  assert.deepEqual(plan, planMailEnvelope(empty, { ...options, surface: 'mail' }));
  assert.equal(plan.surface, 'mail');
  assert.deepEqual(plan.headers, { From: from, Subject: '', 'Reply-To': replyTo,
    'List-Unsubscribe': `<${https}>, <${mailto}>` });
  const one = planMailEnvelope(empty, { ...settings, listUnsubscribe: `MAILTO:${replyTo}` });
  assert.equal(one.headers['List-Unsubscribe'], `<MAILTO:${replyTo}>`);
  assert.throws(() => planMailEnvelope(empty, { ...settings,
    surface: /** @type {'mail'} */ (/** @type {unknown} */ ('web')) }), refused('mail-surface', 'surface'));
});

test('header controls are refused before normalization or budgeting', () => {
  const injection = '\r\nBcc: another mailbox';
  for (const path of ['from', 'replyTo', 'subject', 'preheader', 'listUnsubscribe']) {
    assert.throws(() => planMailEnvelope(empty, { ...settings, [path]: 'x'.repeat(150) + injection }),
      refused('mail-header-value', path === 'listUnsubscribe' ? 'listUnsubscribe[0]' : path));
  }
  const doc = { ...empty, fields: { note: injection } };
  assert.throws(() => planMailEnvelope(doc, { ...settings, subject: '{{doc.fields.note}}' }),
    refused('mail-header-value', 'subject'));
  assert.throws(() => planMailEnvelope(doc, { ...settings, preheader: { template: 'Ready', fallback: injection } }),
    refused('mail-header-value', 'preheader.fallback'));
});

test('mailbox headers require a single valid address', () => {
  for (const address of ['dispatch', `.${from}`, `two..dots@${domain}`, `team@-${domain}`,
    `${from},${replyTo}`, `Team <${from}>`, `${from} `]) {
    assert.throws(() => planMailEnvelope(empty, { ...settings, from: address }), refused('mail-address', 'from'));
    assert.throws(() => planMailEnvelope(empty, { ...settings, replyTo: address }),
      refused('mail-address', 'replyTo'));
  }
});

test('unsubscribe rejects unsafe schemes, malformed URLs and encoded control characters', () => {
  for (const url of ['javascript:run()', 'data:text/plain,data', `http://${domain}/leave`, `//${domain}/leave`,
    '/leave', 'https://', `https:///${domain}/leave`, `https://login@${domain}/leave`,
    `https://${domain}/leave><mailto:${replyTo}`, `https://${domain}/%0a`, `mailto:${replyTo}?subject=%0D`,
    `mailto://${domain}/${replyTo}`, `mailto:${from},${replyTo}`, `mailto:${replyTo}%00`, 'mailto:dispatch']) {
    assert.throws(() => planMailEnvelope(empty, { ...settings, listUnsubscribe: [`https://${domain}/leave`, url] }),
      refused('mail-unsubscribe-url', 'listUnsubscribe[1]'));
  }
});

test('templates substitute nested scalar values in one pass and use explicit fallbacks', () => {
  const doc = { ...empty, fields: { offer: { count: 0, active: false, name: 'Workshop' },
    literal: '{{doc.fields.offer.name}}', nothing: null } };
  const plan = planMailEnvelope(doc, { ...settings,
    subject: '{{ doc.fields.offer.name }}: {{doc.fields.offer.count}} / {{doc.fields.offer.active}}',
    preheader: { template: '{{doc.fields.offer.name}} for {{doc.fields.nothing}}', fallback: 'Workshop details' },
  });
  assert.equal(plan.headers.Subject, 'Workshop: 0 / false');
  assert.equal(plan.preheader.text, 'Workshop details');
  assert.equal(planMailEnvelope(doc, { ...settings, subject: '{{doc.fields.literal}}' }).headers.Subject,
    '{{doc.fields.offer.name}}');
  assert.equal(planMailEnvelope(doc, { ...settings,
    subject: { template: '{{doc.fields.offer}}', fallback: 'Digest' } }).headers.Subject, 'Digest');
  assert.throws(() => planMailEnvelope(doc, { ...settings, subject: '{{doc.fields.missing}}' }),
    refused('mail-template-field', 'subject'));
  for (const subject of ['{{doc.fields.offer.name', '{{doc.fields.__proto__}}', '{{offer.name}}']) {
    assert.throws(() => planMailEnvelope(doc, { ...settings, subject }), refused('mail-template', 'subject'));
  }
});

test('plain text follows section and block order with links, nested lists and resolved media', () => {
  const doc = {
    fields: {
      title: 'Resolved heading', destination: '/reserve', photo: { src: '/photo', alt: 'Venue entrance' },
      story: { blocks: [{ type: 'paragraph', content: [
        { type: 'text', value: 'Read ' },
        { type: 'text', text: 'the guide', marks: [{ type: 'link', attrs: { href: '/guide' } }] },
        { type: 'link', children: [' or the FAQ'], href: '/faq' },
      ] }] },
    },
    sections: [{ type: 'section', blocks: [
      { type: 'heading', text: 'Draft heading', binding: { field: 'title' } },
      { type: 'paragraph', binding: { field: 'story', mode: 'rich' } },
      { type: 'list', ordered: true, items: ['Register', { type: 'list-item', blocks: [
        { type: 'text', text: 'Prepare' }, { type: 'list', items: ['Bring a notebook'] },
      ] }] },
      { type: 'figure', child: { alt: 'Old entrance' }, caption: 'Entrance from the courtyard',
        binding: { field: 'photo', mode: 'media' } },
    ] }, { type: 'section', blocks: [
      { type: 'action', label: 'Reserve a seat', href: '/draft', binding: { field: 'destination' },
        intent: { priority: 99 } },
      { type: 'button', content: 'Contact', binding: { field: 'contact', fallback: `mailto:${replyTo}` } },
      { type: 'text', text: 'Until next time', binding: { field: 'signoff' } },
    ] }],
  };
  const expected = [
    'Resolved heading', 'Read the guide or the FAQ', '1. Register\n2. Prepare\n   • Bring a notebook',
    '[Image: Venue entrance]\nEntrance from the courtyard', 'Reserve a seat', `Contact (mailto:${replyTo})`,
    'Until next time',
  ].join('\n\n');
  assert.equal(renderMailPlainText(doc), expected);
  assert.equal(planMailEnvelope(doc, settings).multipart.plainText.body, expected);
});

test('card slots preserve bound media and action labels while omitting relative and unsafe destinations', () => {
  const text = renderMailPlainText({ fields: { venue: { alt: 'Auditorium' }, url: '/register' }, blocks: [
    { type: 'cards', items: [{ slots: { title: 'Events', body: 'Upcoming dates',
      media: { binding: { field: 'venue' }, caption: 'Main hall' },
      action: { label: 'Register', binding: { field: 'url' } },
    } }, { title: 'Next session', body: 'Schedule pending' }] },
    { type: 'link', label: 'Details', href: 'javascript:run()' },
  ] });
  assert.equal(text, [
    'Events\nUpcoming dates\n[Image: Auditorium]\nMain hall\nRegister', 'Next session\nSchedule pending', 'Details',
  ].join('\n\n'));
});

test('planning is deterministic and leaves frozen caller data intact', () => {
  const input = freeze({ doc: { fields: { title: 'Digest' }, blocks: [
    { type: 'heading', binding: { field: 'title' } },
  ] }, options: { ...settings, subject: { template: '{{doc.fields.title}}', fallback: 'News' },
    listUnsubscribe: [`https://${domain}/leave`] } });
  const before = structuredClone(input);
  const first = planMailEnvelope(input.doc, input.options);
  const second = planMailEnvelope(input.doc, input.options);
  assert.deepEqual(first, second);
  first.headers.Subject = 'Edited plan';
  assert.equal(second.headers.Subject, 'Digest');
  assert.deepEqual(input, before);
});

test('field accessors and recursive field references fail without invoking caller code', () => {
  let called = false;
  const fields = { get note() { called = true; return 'Message'; } };
  assert.throws(() => planMailEnvelope({ ...empty, fields }, { ...settings, subject: '{{doc.fields.note}}' }),
    refused('mail-data', 'doc.fields'));
  assert.equal(called, false);
  const block = { type: 'paragraph', binding: { field: 'note' } };
  assert.throws(() => renderMailPlainText({ fields: { note: { blocks: [block] } }, blocks: [block] }),
    refused('mail-binding-cycle', 'doc.blocks'));
});

test('a callout\'s plain text draws its title by the one empty-title rule and reads its body slot', () => {
  const text = (/** @type {any} */ block) => renderMailPlainText({ blocks: [block] });
  assert.equal(text({ id: 'c', type: 'callout', text: 'Read this.' }), 'Read this.');
  for (const title of ['', '  ', '\u200b', '\u2800', 0, false]) {
    assert.equal(text({ id: 'c', type: 'callout', title, text: 'Read this.' }), 'Read this.', JSON.stringify(title));
  }
  assert.equal(text({ id: 'c', type: 'callout', title: 'Note', text: 'Read this.' }), 'Note\nRead this.');
  assert.equal(text({ id: 'c', type: 'callout', title: 'Note', slots: { body: 'From the slot' } }),
    'Note\nFrom the slot');
  assert.equal(text({ type: 'callout', text: [{ text: ' ' }], content: 'From content' }), 'From content');
});
