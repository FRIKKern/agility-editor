import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { applySurfaceFallbacks as apply, auditFallbackCoverage as audit, planSurfaceFallbacks as plan }
  from './surface-fallback.js';

const href = 'https://example.test/visit';
const embed = { id: 'tour', type: 'embed',
  content: { url: href, title: 'Tour the trail', player: { autoplay: true } } };
const media = { id: 'trail', type: 'video', child: { src: '/trail.mp4', alt: 'Trail beside a stream' },
  caption: { blocks: [{ type: 'text', text: 'The first mile follows the stream.' }] } };
const prose = { id: 'tip', type: 'paragraph', text: 'Bring a map.' };
const columns = { id: 'guide', type: 'multi-column', columns: [{ blocks: [media] }, { blocks: [prose] }] };
const state = (...blocks) => ({ rev: 1, surfaces: { web: { blocks } } });
const field = (name, type) => ({ name, type, title: name });
const codes = ({ findings }) => findings.map(({ code }) => code);
const route = (field, mode) => ({ binding: { field, mode } });

function assertFrozen(value) {
  if (!value || typeof value !== 'object') return;
  ok(Object.isFrozen(value));
  Object.values(value).forEach(assertFrozen);
}

test('lowers embeds, media and columns in authored order on both targets and the mail alias', () => {
  const input = state(embed, columns);
  const before = structuredClone(input);
  for (const target of ['email', 'mail', 'tui']) {
    const result = plan(input, target);
    equal(result.surface, target === 'mail' ? 'email' : target);
    ok(result.ok);
    deepEqual(result.changes, [
      { blockId: 'tour', kind: 'link' },
      { blockId: 'guide', kind: 'stack' },
      { blockId: 'trail', kind: 'alt-text' },
    ]);
    const next = apply(input, result);
    deepEqual(next.surfaces.web, input.surfaces.web);
    const [link, stack] = next.surfaces[result.surface].blocks;
    deepEqual(link, { id: 'tour', type: 'link', href, label: 'Tour the trail', fallback: { kind: 'link' },
      ...(target === 'tui' && { title: `Tour the trail\n${href}` }) });
    equal(stack.type, 'section');
    deepEqual(stack.blocks.map(({ id }) => id), ['trail', 'tip']);
    const [description, tip] = stack.blocks;
    equal(description.type, 'paragraph');
    equal(description.text, 'Trail beside a stream\nThe first mile follows the stream.');
    if (target === 'tui') equal(description.title, description.text);
    deepEqual(description.fallback, { kind: 'alt-text', alt: media.child.alt, caption: media.caption });
    deepEqual(tip, prose);
    assertFrozen(result);
    assertFrozen(next);
  }
  deepEqual(plan(input, 'mail'), plan(input, 'email'));
  deepEqual(input, before);
});

test('stacks nested placement blocks by authored order', () => {
  const section = { id: 'group', type: 'section', blocks: [prose, embed],
    layout: { frames: { wide: { cols: 8, places: { tour: { area: [1, 1, 2, 4] } } } } } };
  const { projection } = plan(state(section), 'tui');
  deepEqual(projection.blocks[0].blocks.map(({ id }) => id), ['tip', 'tour']);
  deepEqual(projection.blocks[0].fallback, { kind: 'stack' });
  equal(Object.hasOwn(projection.blocks[0], 'layout'), false);
});

test('resolves live and fallback fields while retaining root, slot and indexed provenance', () => {
  const input = {
    ...state(
      { ...embed, binding: { field: 'story.link', mode: 'link', fallback: '/backup' } },
      { ...media, slots: { caption: { ...route('story.caption', 'text'), value: 'Local caption' } } },
    ),
    doc: { story: { link: '/live', photo: { src: '/still.png', alt: 'Still beside a stream' } } },
    schema: { fields: [field('story.link', 'url'), field('story.caption', 'text'), field('story.photo', 'image')] },
    bindings: [{ elementId: 'trail', slot: 'media', field: 'story.photo', mode: 'media' }],
  };
  for (const value of ['/live', null]) {
    input.doc.story.link = value;
    for (const surface of ['email', 'tui']) {
      const next = apply(input, plan(input, surface));
      const [link, description] = next.surfaces[surface].blocks;
      equal(link.href, value ?? '/backup');
      deepEqual(link.slots.action, { binding: input.surfaces.web.blocks[0].binding, value: link.href });
      deepEqual(description.slots.media, { ...route('story.photo', 'media'), value: input.doc.story.photo });
      deepEqual(description.slots.caption, { ...route('story.caption', 'text'), value: 'Local caption' });
      equal(description.text, 'Still beside a stream\nLocal caption');
      deepEqual(next.doc, input.doc);
      deepEqual(next.bindings, input.bindings);
    }
  }
});

test('normalizes a single legacy target and rejects both alias keys', () => {
  const input = state(embed);
  const legacy = { ...input, surfaces: { ...input.surfaces, mail: { blocks: [prose] } } };
  const tui = apply(legacy, plan(legacy, 'tui'));
  deepEqual(tui.surfaces.email, legacy.surfaces.mail);
  equal(Object.hasOwn(tui.surfaces, 'mail'), false);
  const conflict = { ...legacy, surfaces: { ...legacy.surfaces, email: legacy.surfaces.mail } };
  throws(() => plan(conflict, 'email'), /mail\/email conflict/);
  throws(() => audit(input, { surfaces: ['mail', 'email'] }), /distinct targets/);
});

test('blocks unsafe authored, bound and backup URLs and missing accessible descriptions', () => {
  const schemes = ['javascript:alert(1)', '//example.test/visit', 'https://u@example.test/visit',
    'https:///example.test/visit', '/\\example.test/visit', 'https://example.test/\u0007', 'data:text/plain,note'];
  for (const url of schemes) {
    const input = state({ ...embed, content: { url } });
    const result = plan(input, 'email');
    equal(result.ok, false, url);
    ok(codes(result).includes('fallback-url'), url);
    throws(() => apply(input, result), /blocked/);
  }
  const action = { href, binding: { field: 'tour', fallback: 'javascript:alert(1)' } };
  const input = {
    ...state({ ...embed, slots: { action } }, { id: 'clip', type: 'audio', src: '/clip.mp3' }),
    doc: { fields: [{ ...field('tour', 'url'), value: href }] },
  };
  for (const surface of audit(input).surfaces) {
    deepEqual(codes(surface), ['fallback-url', 'fallback-alt']);
  }
  input.doc.fields[0].value = 'javascript:alert(1)';
  ok(codes(plan(input, 'tui')).includes('binding-value'));
});

test('blocks structural, ambiguous and unresolved bindings', () => {
  const doc = { fields: [{ ...field('tour', 'url'), value: href }] };
  const badRoutes = [
    { ...state({ ...embed, slots: { items: route('tour', 'link') } }), doc },
    { ...state(embed), doc, bindings: [{ elementId: 'tour', slot: 'items', field: 'tour' }] },
    { ...state({ ...embed, ...route('tour', 'link'), slots: { action: route('tour', 'link') } }), doc },
  ];
  for (const bad of badRoutes) {
    const result = plan(bad, 'mail');
    ok(codes(result).includes('binding-slot'));
    throws(() => apply(bad, result), /blocked/);
  }
  deepEqual(codes(plan({ ...state({ ...embed, ...route('absent', 'link') }), doc }, 'tui')), ['binding-field']);
  const missing = { ...state(embed), doc, bindings: [{ elementId: 'missing', slot: 'action', field: 'tour' }] };
  deepEqual(codes(plan(missing, 'tui')), ['binding-element']);
});

test('coverage is ordered, selectable and fails for empty or incomplete source', () => {
  const clip = { id: 'clip', type: 'video', alt: ' ', caption: { blocks: [{}] } };
  const input = state(clip, { id: 'empty', type: 'multi-column', blocks: [] }, { id: 'blank', type: 'embed' });
  const result = audit(input, { surfaces: ['tui', 'mail'] });
  equal(result.ok, false);
  deepEqual(result.surfaces.map(({ surface }) => surface), ['email', 'tui']);
  deepEqual(result.surfaces.map(codes), Array(2).fill(['fallback-alt', 'fallback-stack', 'fallback-link']));
  assertFrozen(result);
  deepEqual(audit(input, { surfaces: ['mail'] }).surfaces, [result.surfaces[0]]);
  deepEqual(codes(plan(state(), 'email')), ['fallback-empty']);
});

test('refuses stale, modified and partially applicable plans without writing', () => {
  const input = state(embed, media);
  const pending = plan(input, 'mail');
  const copy = structuredClone(input);
  copy.rev++;
  throws(() => apply(copy, pending), /stale/);
  copy.rev--;
  copy.surfaces.web.blocks[1].child.alt = 'A changed description';
  throws(() => apply(copy, pending), /stale/);
  throws(() => apply(apply(input, pending), pending), /stale/);
  const modified = structuredClone(pending);
  modified.projection.blocks[0].href = '/different';
  throws(() => apply(input, modified), /invalid plan/);
  deepEqual(apply(structuredClone(input), structuredClone(pending)), apply(input, pending));
});

test('refuses accessors on data, options, array entries and plans without invoking them', () => {
  let reads = 0;
  const trap = { enumerable: true, get() { reads++; throw new Error('unexpected read'); } };
  const input = state(embed);
  const block = Object.defineProperty({ ...embed }, 'content', trap);
  const options = Object.defineProperty({}, 'surfaces', trap);
  const array = Object.defineProperty([prose], '0', trap);
  const pending = Object.defineProperty({}, 'before', trap);
  throws(() => plan(state(block), 'tui'), /enumerable data/);
  throws(() => plan({ blocks: array }, 'tui'), /enumerable data/);
  throws(() => audit(input, options), /enumerable data/);
  throws(() => apply(input, pending), /enumerable data/);
  equal(reads, 0);
});

test('rejects giant sparse arrays, disguised holes and subclasses in every input position', () => {
  class Rows extends Array {}
  const sparse = new Array(1_000_000);
  const lastOnly = new Array(1_000_000);
  lastOnly[999_999] = 'tui';
  const masked = [embed, , prose];
  Object.assign(masked, { extra: prose });
  const input = state(prose), pending = plan(input, 'tui');
  for (const array of [sparse, lastOnly, masked, new Rows()]) {
    throws(() => plan({ blocks: array }, 'email'), TypeError);
    throws(() => plan(state({ ...media, caption: { blocks: array } }), 'tui'), TypeError);
    throws(() => audit(input, { surfaces: array }), TypeError);
    throws(() => apply(input, { ...pending, changes: array }), TypeError);
  }
});

test('accepts null prototypes and rejects custom or hidden data and invalid types', () => {
  const input = state(Object.assign(Object.create(null), embed));
  equal(plan(input, 'email').ok, true);
  const cycle = {};
  Object.assign(cycle, { self: cycle });
  const inherited = Object.create({ url: href });
  const hidden = Object.defineProperty({}, 'url', { value: href });
  for (const value of [null, 2, true, 'text', [], cycle, Object.create(input), state(inherited), state(hidden),
    state({ ...embed, content: new Date() }), state({ ...embed, fn: () => href }), { blocks: 'bad' },
    state({ ...embed, count: 1n }), state({ ...embed, label: Symbol('text') }), state({ ...embed, rev: Infinity })]) {
    throws(() => plan(value, 'tui'), TypeError);
  }
  for (const id of [null, {}, [], '']) throws(() => plan(input, id), RangeError);
  throws(() => audit(input, { surfaces: [] }), TypeError);
});

test('outputs are deeply frozen and detached from caller input', () => {
  const input = state(structuredClone(embed), structuredClone(media));
  const pending = plan(input, 'email');
  const next = apply(input, pending);
  assertFrozen(pending);
  assertFrozen(next);
  throws(() => pending.projection.blocks.push(prose), TypeError);
  throws(() => { next.surfaces.email.blocks[1].fallback.alt = 'Changed'; }, TypeError);
  input.surfaces.web.blocks[0].content.title = 'Edited';
  equal(pending.projection.blocks[0].label, embed.content.title);
  equal(next.surfaces.web.blocks[0].content.title, embed.content.title);
  throws(() => apply(input, pending), /stale/);
});
