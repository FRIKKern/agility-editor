import assert from 'node:assert/strict';
import test from 'node:test';
import { MailTransformError, transformWebToMail, verifyMailIntegrity } from './mail-transform.js';

const section = (blocks, layout = {}) => ({ type: 'section', id: 'main', role: 'banner', layout, blocks });
const nodes = (mail) => mail.chunks.flatMap((chunk) => chunk.nodes);
const expectRefusal = (run, code) => assert.throws(run, (error) => {
  assert.ok(error instanceof MailTransformError);
  assert.equal(error.finding.code, code);
  return true;
});

/** @type {import('../model/binding.js').DocSchema} */
const schema = {
  type: 'page',
  fields: [
    { name: 'story.title', type: 'string', title: 'Story heading', required: true },
    { name: 'story.body', type: 'portableDoc', title: 'Story body' },
    { name: 'offer.count', type: 'number', title: 'Count' },
    { name: 'offer.live', type: 'boolean', title: 'Open' },
    { name: 'offer.href', type: 'url', title: 'Offer link' },
    { name: 'cover', type: 'image', title: 'Cover' },
  ],
};
const doc = {
  story: { title: '', body: { blocks: [{ type: 'text', id: 'p', text: 'A note' }] } },
  offer: { count: 0, live: false, href: '/offer' },
};
const context = { doc, schema };

test('maps a multi-column Web section to one responsive mail column in authored group and priority order', () => {
  const web = section([
    { id: 'detail', type: 'body', intent: { readingGroup: 'summary', priority: 1 } },
    { id: 'between', type: 'body', intent: { priority: 900 } },
    { id: 'click', type: 'action', href: '/next', label: 'Next', intent: { readingGroup: 'follow-up' } },
    { id: 'hero', type: 'hero', heading: 'News', intent: { readingGroup: 'summary', priority: 5 } },
    { id: 'image', type: 'figure', src: '/leaf.png', intent: { readingGroup: 'summary', priority: 1 } },
    { id: 'last', type: 'body' },
  ], {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { ref: true, cols: 24, places: {
      image: { area: [1, 1, 4, 12] }, hero: { area: [1, 12, 4, 25] },
    } } },
  });
  const snapshot = structuredClone(web);
  const mail = transformWebToMail(web);
  assert.deepEqual([mail.type, mail.frame, mail.columns, mail.responsive], ['table', 'mail', 1, true]);
  assert.deepEqual(mail.sectionData, { role: 'banner' });
  assert.deepEqual(nodes(mail).map(({ id, type }) => [id, type]), [
    ['hero', 'card'], ['detail', 'callout'], ['image', 'card'], ['between', 'callout'],
    ['click', 'button'], ['last', 'callout'],
  ]);
  assert.deepEqual(mail.ledger.entries.map(({ id }) => id), ['hero', 'detail', 'image', 'between', 'click', 'last']);
  assert.deepEqual(mail.ledger.losses.map(({ path, blockId }) => [path, blockId]), [['layout', 'image']]);
  assert.deepEqual(web, snapshot);
  assert.deepEqual(transformWebToMail(web), mail);
  assert.deepEqual(verifyMailIntegrity(web, JSON.parse(JSON.stringify(mail))), { ok: true, findings: [] });
});

test('keepTogether packs a reading group into one chunk and leaves other blocks independently stackable', () => {
  const web = section([
    { id: 'one', type: 'body', intent: { readingGroup: 'story', keepTogether: true } },
    { id: 'two', type: 'body', intent: { readingGroup: 'other', priority: 2, keepTogether: false } },
    { id: 'three', type: 'body', intent: { readingGroup: 'story', priority: 1, keepTogether: false } },
    { id: 'four', type: 'body', intent: { readingGroup: 'other' } },
    { id: 'five', type: 'body', intent: { keepTogether: true } },
  ]);
  const mail = transformWebToMail(web);
  assert.deepEqual(mail.chunks.map(({ keepTogether, nodes }) => [keepTogether, nodes.map(({ id }) => id)]), [
    [true, ['three', 'one']], [false, ['two']], [false, ['four']], [true, ['five']],
  ]);
  assert.equal(nodes(mail)[0].intent.keepTogether, false);
  const edited = structuredClone(mail);
  const first = edited.chunks.shift();
  edited.chunks.unshift(...first.nodes.map((node) => ({ ...first, nodes: [node] })));
  assert.equal(verifyMailIntegrity(web, edited).findings[0].code, 'mail-order');
});

test('retains all authored hints, binding attachments, exact field types, and placeholder and readonly state', () => {
  const intent = {
    priority: 13, readingGroup: 'story', keepTogether: true, fallbackKind: 'static-card',
    boundFieldRefs: ['story.title', 'story.body', 'offer.live', 'offer.count', 'cover'],
    role: 'lead', emphasis: 'strong',
  };
  const hero = {
    id: 'hero', type: 'hero', heading: 'Draft heading', intent,
    binding: { field: 'story.title', mode: 'text', fallback: 'Guest' },
  };
  const action = { id: 'action', type: 'action', binding: { field: 'offer.href', mode: 'link' }, label: 'Open' };
  const countBlock = { id: 'count', type: 'field-bound', intent: { boundFieldRefs: ['offer.count'] } };
  const web = section([hero, action, countBlock]);
  const mail = transformWebToMail(web, context);
  const [lead, button, count] = nodes(mail);
  const sortedIntent = { ...intent, boundFieldRefs: [...intent.boundFieldRefs].sort() };
  assert.deepEqual(lead.intent, sortedIntent);
  assert.deepEqual(mail.ledger.entries[0].intent, sortedIntent);
  assert.deepEqual(lead.content, { heading: 'Draft heading', binding: hero.binding });
  assert.deepEqual(mail.ledger.entries[0].boundFieldRefs, sortedIntent.boundFieldRefs);
  const fields = lead.boundFields.map(({ field, placeholder, value }) => [field.name, field.type, placeholder, value]);
  assert.deepEqual(fields, [
    ['cover', 'image', true, undefined], ['offer.count', 'number', false, 0], ['offer.live', 'boolean', false, false],
    ['story.body', 'portableDoc', false, doc.story.body], ['story.title', 'string', false, ''],
  ]);
  assert.deepEqual(lead.boundFields.at(-1).field, schema.fields[0]);
  assert.ok(lead.boundFields.every(({ readonly }) => readonly));
  assert.deepEqual(button.intent, {});
  assert.equal(button.boundFields[0].value, '/offer');
  assert.equal(count.boundFields[0].value, 0);
  assert.equal(verifyMailIntegrity(web, JSON.parse(JSON.stringify(mail)), context).ok, true);
  assert.notEqual(lead.intent.boundFieldRefs, intent.boundFieldRefs);
  assert.notEqual(lead.boundFields[3].value, doc.story.body);
});

test('records explicit and default figure fallbacks and preserves a nested media binding', () => {
  const child = { type: 'image', src: '/leaf.png', alt: 'A leaf', binding: { field: 'cover' } };
  const web = section([
    { id: 'figure', type: 'figure', child, caption: 'From the garden', intent: { fallbackKind: 'linked-image' } },
    { id: 'image', type: 'image', alt: 'A branch' },
  ]);
  const mail = transformWebToMail(web, context);
  const [figure, image] = nodes(mail);
  assert.deepEqual(figure.fallback, {
    kind: 'linked-image', src: '/leaf.png', alt: 'A leaf', caption: 'From the garden',
  });
  assert.deepEqual(figure.fallback, mail.ledger.entries[0].fallback);
  assert.deepEqual(figure.content.child, child);
  assert.deepEqual(figure.boundFields, [{ field: schema.fields.at(-1), readonly: true, placeholder: true }]);
  assert.deepEqual(image.fallback, { kind: 'alt-text', alt: 'A branch' });
});

test('a missing Email block is named by its empty field title', () => {
  const web = section([{ id: 'intro', type: 'heading', binding: { field: 'story.title' } }]);
  const mail = transformWebToMail(web, { schema });
  mail.chunks[0].nodes.length = 0;
  const { findings } = verifyMailIntegrity(web, mail, { schema });
  assert.equal(findings.find(({ code }) => code === 'mail-block-missing')?.message,
    'missing “[Story heading: no value yet]”');
});

test('the verifier rejects dropped, changed or duplicated blocks and traces them to the Web source', () => {
  const web = section([
    { id: 'a', type: 'body', required: true, label: 'Essentials', content: { text: 'Essential' } },
    { id: 'b', type: 'heading', binding: { field: 'story.title' }, intent: { boundFieldRefs: ['story.title'] } },
  ]);
  const baseline = transformWebToMail(web, context);
  /** @type {[(mail: typeof baseline) => void, string, string][]} */
  const scenarios = [
    [(mail) => { mail.chunks.shift(); }, 'mail-block-missing', 'chunks'],
    [(mail) => { mail.chunks.push(mail.chunks[0]); }, 'mail-block-extra', 'mail.nodes[2]'],
    [(mail) => { delete nodes(mail)[0].content.content; }, 'mail-block-changed', 'mail.nodes[0].content'],
    [(mail) => { nodes(mail)[1].intent.boundFieldRefs = []; }, 'mail-block-changed', 'mail.nodes[1].intent'],
    [(mail) => { nodes(mail)[1].boundFields = []; }, 'mail-block-changed', 'mail.nodes[1].boundFields'],
    [(mail) => { nodes(mail)[1].boundFields[0].readonly = false; }, 'mail-block-changed', 'mail.nodes[1].boundFields'],
    [(mail) => { nodes(mail)[1].boundFields[0].placeholder = true; },
      'mail-block-changed', 'mail.nodes[1].boundFields'],
    [(mail) => { nodes(mail)[1].boundFields[0].field.type = 'number'; },
      'mail-block-changed', 'mail.nodes[1].boundFields'],
    [(mail) => { mail.ledger.entries[1].boundFieldRefs = []; }, 'mail-contract', 'ledger'],
  ];
  for (const [mutate, code, path] of scenarios) {
    const candidate = structuredClone(baseline);
    mutate(candidate);
    const report = verifyMailIntegrity(web, candidate, context);
    assert.equal(report.ok, false);
    const finding = report.findings.find((item) => item.code === code && item.path === path);
    assert.ok(finding);
    if (code === 'mail-block-missing') assert.equal(finding.message, 'missing “Essentials”');
    if (code === 'mail-block-changed') {
      assert.equal(finding.message, path.endsWith('.content') ? 'changed “Essentials”' : 'changed “Heading”');
    }
  }
  const candidate = structuredClone(baseline);
  Object.assign(nodes(candidate)[0], { presentation: { padding: 'token:space.m' } });
  assert.equal(verifyMailIntegrity(web, candidate, context).ok, true);
  assert.equal(verifyMailIntegrity(web, null, context).ok, false);
});

test('lowering refuses unsupported required blocks, invalid metadata, and unknown or incompatible bindings', () => {
  const bound = { id: 'hero', type: 'heading', binding: { field: 'story.title' } };
  const cases = [
    [[{ id: 'unknown', type: 'interactive-widget', required: true }], 'mail-block-type'],
    [[{ ...bound, intent: { keepTogether: 'yes' } }], 'intent-value'],
    [[{ ...bound, intent: { boundFieldRefs: [] } }], 'intent-ref-missing'],
    [[{ ...bound, intent: { boundFieldRefs: ['story.title', 'wrong.path'] } }], 'binding-field'],
    [[{ ...bound, binding: { field: 'cover' } }], 'binding-type'],
    [[{ id: 'action', type: 'action', binding: { field: 'offer.count' } }], 'binding-type'],
    [[{ id: 'field', type: 'field-bound' }], 'binding-field'],
    [[bound, bound], 'mail-block-id'],
    [[], 'mail-section'],
  ];
  for (const [blocks, code] of cases) expectRefusal(() => transformWebToMail(section(blocks), context), code);
  const mistyped = { schema, doc: { story: { title: false } } };
  expectRefusal(() => transformWebToMail(section([bound]), mistyped), 'binding-value');
  expectRefusal(() => transformWebToMail(section([bound])), 'binding-field');
});

test('data validation refuses an input or candidate that would lose data during serialization', () => {
  const block = { id: 'a', type: 'body' };
  const web = section([block]);
  const mail = transformWebToMail(web);
  const access = { ...block, get content() { return assert.fail('read accessor'); } };
  expectRefusal(() => transformWebToMail(section([access])), 'mail-data');
  expectRefusal(() => transformWebToMail(section([block, , block])), 'mail-data');
  Object.defineProperty(nodes(mail)[0], 'boundFields', { value: [], enumerable: false });
  assert.equal(verifyMailIntegrity(web, mail).findings[0].code, 'mail-data');
});
