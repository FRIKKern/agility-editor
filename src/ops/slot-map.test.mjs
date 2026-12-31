import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { OpRefused } from './place.js';
import { mapBlockSlots } from './slot-map.js';

const block = (slots) => ({ id: 'story', type: 'hero', slots });
const surfaces = /** @type {const} */ (['web', 'mail', 'tui']);
const image = (overrides = {}) => ({ src: '/trail.png', alt: 'Trail bend', ...overrides });

function refused(fn, code, path) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof OpRefused);
    assert.equal(error.code, code);
    assert.equal(error.findings[0].path, path);
    return true;
  });
}

test('projects all seven named slots in canonical order on each surface', () => {
  const slots = {
    badge: 'New', title: 'A day out', action: { type: 'button', label: 'Visit', href: '/visit' },
    caption: 'At the bend', body: ['Pack ', { type: 'text', text: 'lunch' }], media: image(),
    items: [{ id: 'first', slots: { title: 'First stop' } }, { title: 'Last stop', body: 'Rest' }],
  };
  for (const [index, surface] of surfaces.entries()) {
    const mapped = mapBlockSlots(block(slots), surface);
    const { title, body, media, caption, action, badge, items } = mapped.slots;
    assert.equal(mapped.surface, surface);
    assert.equal(mapped.id, 'story');
    assert.deepEqual(Object.keys(mapped.slots), ['title', 'body', 'media', 'caption', 'action', 'badge', 'items']);
    assert.deepEqual([title.text, body.text, caption.text, badge.text],
      ['A day out', 'Pack lunch', 'At the bend', 'New']);
    assert.equal(media.kind, ['responsive-image', 'static-image', 'ascii-alt'][index]);
    assert.equal(action.kind, ['interactive-link', 'link', 'text'][index]);
    assert.deepEqual(items.items.map((item) => item.slots.title.text), ['First stop', 'Last stop']);
    assert.equal(items.items[0].id, 'first');
  }
});

test('supports existing flat heading, paragraph, figure and action blocks', () => {
  const { blocks } = createM1Page();
  for (const surface of surfaces) {
    const mapped = blocks.map((entry) => mapBlockSlots(entry, surface).slots);
    assert.equal(mapped[0].title.text, 'Welcome');
    assert.match(mapped[1].body.text, /shape/);
    assert.match(mapped[2].media.alt, /triangle/);
    assert.equal(mapped[2].caption.text, 'A study in simple shapes.');
    assert.deepEqual(Object.keys(mapped[3]), ['action']);
    assert.equal(mapped[2].media.kind, { web: 'responsive-image', mail: 'alt-text', tui: 'ascii-alt' }[surface]);
  }
});

test('Web preserves responsive image variants and intrinsic dimensions', () => {
  const sources = [{ width: 960, src: '/wide.png' }, { width: 320, src: '/compact.png' }];
  const { media } = mapBlockSlots(block({ media: image({ width: 960, height: 540, sources }) }), 'web').slots;
  assert.equal(media.src, '/trail.png');
  assert.deepEqual([media.width, media.height], [960, 540]);
  assert.deepEqual(media.sources, [sources[1], sources[0]]);
});

test('Web enables native media controls and renders embeds as links', () => {
  const media = { type: 'video', src: '/tour.mp4', poster: '/tour.png', alt: 'A tour of the trail' };
  const video = mapBlockSlots(block({ media }), 'web').slots.media;
  assert.equal(video.kind, 'media-player');
  assert.equal(video.controls, true);
  assert.equal(video.poster, media.poster);
  const embed = mapBlockSlots(block({ media: { ...media, type: 'embed', src: '/tour' } }), 'web').slots.media;
  assert.equal(embed.kind, 'interactive-link');
  assert.equal(embed.href, '/tour');
});

test('Mail caps the cell and static media, replacing moving media with a poster or alt', () => {
  const media = { type: 'video', src: '/tour.mp4', poster: '/tour.png', width: 1440, alt: 'Route overview' };
  const mail = mapBlockSlots(block({ media }), 'mail');
  assert.deepEqual(mail.cell, { maxWidthPx: 600 });
  assert.equal(mail.slots.media.src, '/tour.png');
  assert.equal(mail.slots.media.maxWidthPx, 600);
  assert.equal(mail.slots.media.kind, 'static-image');
  assert.equal(mapBlockSlots(block({ media: image({ width: 240 }) }), 'mail').slots.media.maxWidthPx, 240);

  for (const fallback of [
    { type: 'video', src: '/tour.mp4', alt: 'Route overview' },
    image({ src: '/loop.gif?rev=2' }), image({ animated: true }),
  ]) {
    const { media } = mapBlockSlots(block({ media: fallback }), 'mail').slots;
    assert.equal(media.kind, 'alt-text');
    assert.equal(media.alt, fallback.alt);
    assert.equal(Object.hasOwn(media, 'src'), false);
  }
});

test('maps live, local and fallback field content without changing attachment identity', () => {
  const source = {
    ...block({
      media: { ...image(), binding: { field: 'story.photo', mode: 'media' } },
      caption: { value: 'Local caption', binding: { field: 'story.caption', fallback: 'Draft caption' } },
      action: { label: 'Open route', href: '/draft', binding: { field: 'story.link', mode: 'link' } },
      badge: { binding: { field: 'story.count', mode: 'value', fallback: 'Pending' } },
      items: [{ body: { text: 'Local note', binding: { field: 'story.note' } } }],
    }),
    binding: { field: 'story.title', mode: 'text' },
    intent: { boundFieldRefs: ['story.note', 'story.title'] },
  };
  const doc = Object.freeze({ story: { title: '', photo: { src: '/updated.png' }, link: '/route', count: 0 } });
  for (const surface of surfaces) {
    const { slots, fieldRefs } = mapBlockSlots(source, surface, { doc });
    assert.deepEqual(fieldRefs,
      ['story.caption', 'story.count', 'story.link', 'story.note', 'story.photo', 'story.title']);
    assert.equal(slots.title.text, '');
    assert.equal(slots.badge.text, '0');
    assert.equal(slots.caption.text, 'Draft caption');
    assert.equal(slots.items.items[0].slots.body.text, 'Local note');
    assert.deepEqual(slots.title.binding, source.binding);
    assert.equal(slots.media.alt, 'Trail bend');
    if (surface === 'tui') assert.deepEqual(slots.action.lines, ['Open route', '/route']);
    else {
      assert.equal(slots.media.src, '/updated.png');
      assert.equal(slots.action.href, '/route');
    }
    slots.media.binding.field = 'changed';
    assert.equal(source.slots.media.binding.field, 'story.photo');
  }
});

test('projects text-bearing PortableDoc fields and preserves false scalar values', () => {
  const slots = {
    body: { binding: { field: 'content', mode: 'rich' } },
    badge: { binding: { field: 'available', mode: 'value' } },
  };
  const doc = { content: { blocks: [{ id: 'a', text: 'Intro' }, { content: ['One ', { value: 'step.' }] }] },
    available: false };
  for (const surface of surfaces) {
    const mapped = mapBlockSlots(block(slots), surface, { doc });
    assert.equal(mapped.slots.body.text, 'Intro\nOne step.');
    assert.equal(mapped.slots.badge.text, 'false');
  }
});

test('TUI bounds lines in cells, keeps regular graphemes together and escapes terminal controls', () => {
  const slots = {
    title: 'A界😀Z\r\nOK\t\u001b\u202e!', body: 'x\n\ny', action: { label: 'Open route', href: '/route' },
  };
  const projected = mapBlockSlots(block(slots), 'tui', { cols: 4 }).slots;
  assert.deepEqual(projected.title.lines.slice(0, 2), ['A界', '😀Z']);
  assert.equal(projected.title.lines.slice(2).join(''), 'OK\\u{9}\\u{1b}\\u{202e}!');
  assert.deepEqual(projected.body.lines, ['x', '', 'y']);
  assert.deepEqual(projected.action.lines, ['Open', ' rou', 'te', '/rou', 'te']);
  const veryNarrow = mapBlockSlots(block({ title: '😀' }), 'tui', { cols: 1 }).slots.title.lines;
  assert.equal(veryNarrow.join(''), '\\u{1f600}');
  assert.ok(veryNarrow.every((line) => line.length === 1));
});

test('TUI draws bounded half-block art with an ASCII alt and caption available', () => {
  const pixels = Array.from({ length: 4 }, (_, y) =>
    Array.from({ length: 4 }, (_, x) => (x + y) % 2 ? [234, 223, 212] : [11, 22, 33]));
  const source = block({ media: image({ pixels, alt: 'Høy tur', caption: 'Steep trail' }) });
  const art = mapBlockSlots(source, 'tui', { cols: 4, rows: 2 }).slots.media;
  assert.equal(art.kind, 'half-block');
  assert.deepEqual([art.cols, art.rows], [4, 2]);
  assert.deepEqual(art.lines.map((line) => line.replace(/\x1b\[[0-9;]+m/g, '')), ['▀▄▀▄', '▀▄▀▄']);
  assert.equal(art.fallback.kind, 'ascii-alt');
  assert.equal(art.fallback.lines.join(''), '[H\\u{f8}y tur]');
  assert.equal(art.fallback.captionLines.join(''), 'Steep trail');
  assert.ok(art.fallback.lines.every((line) => /^[ -~]{1,4}$/.test(line)));
  for (const options of [{ cols: 4, halfBlocks: false }, { cols: 3 }, { cols: 4, rows: 1 }]) {
    assert.equal(mapBlockSlots(source, 'tui', options).slots.media.kind, 'ascii-alt');
  }
  assert.equal(mapBlockSlots(block({ media: image({ pixels: [[[]]] }) }), 'tui').slots.media.kind, 'ascii-alt');
});

test('rejects unknown and conflicting slots before returning any surface result', () => {
  for (const surface of surfaces) {
    refused(() => mapBlockSlots(block({ title: 'Present', subtitle: 'Would disappear' }), surface),
      'slot-unmapped', 'block.slots.subtitle');
    refused(() => mapBlockSlots({ ...block({ body: 'First' }), body: 'Second' }, surface),
      'slot-conflict', 'block.slots.body');
    refused(() => mapBlockSlots(block({ items: [{ slots: { extra: 'Lost' } }] }), surface),
      'slot-unmapped', 'block.slots.items[0].slots.extra');
    refused(() => mapBlockSlots(block({ items: [{}] }), surface), 'slot-empty', 'block.slots.items[0]');
  }
});

test('rejects malformed slot values and nested text that cannot be represented', () => {
  for (const surface of surfaces) {
    refused(() => mapBlockSlots(block({ items: 'invalid' }), surface), 'slot-shape', 'block.slots.items');
    refused(() => mapBlockSlots(block({ body: { text: 'Look', href: '/hidden' } }), surface),
      'slot-text', 'block.slots.body');
    refused(() => mapBlockSlots(block({ title: null }), surface), 'slot-shape', 'block.slots.title');
    refused(() => mapBlockSlots(block(null), surface), 'slot-shape', 'block.slots');
    refused(() => mapBlockSlots(block({}), surface), 'slot-empty', 'block');
  }
});

test('refuses unsafe sources and destinations on every surface', () => {
  for (const surface of surfaces) {
    for (const href of ['javascript:idle', '//cdn.invalid/action', 'https:/incomplete', '/has spaces', '\\unsafe']) {
      refused(() => mapBlockSlots(block({ action: { href, label: 'Open' } }), surface),
        'slot-url', 'block.slots.action.href');
    }
    refused(() => mapBlockSlots(block({ media: image({ src: 'data:image/svg+xml;base64,AAAA' }) }), surface),
      'slot-url', 'block.slots.media.src');
    refused(() => mapBlockSlots(block({ media: image({ sources: [{ src: '/a.png,/b.png', width: 320 }] }) }), surface),
      'slot-media', 'block.slots.media.sources[0]');
  }
});

test('refuses missing alt, invalid attachments and conflicting bindings', () => {
  refused(() => mapBlockSlots(block({ media: { src: '/route.png' } }), 'mail'), 'slot-alt', 'block.slots.media.alt');
  refused(() => mapBlockSlots(block({ title: { binding: { field: 'x.constructor.title' } } }), 'web'),
    'binding-path', 'block.slots.title.binding');
  refused(() => mapBlockSlots(block({ action: { binding: { field: 'x', mode: 'media' } } }), 'web'),
    'binding-type', 'block.slots.action.binding');
  refused(() => mapBlockSlots({ id: 'x', type: 'heading', binding: { field: 'missing' } }, 'web'),
    'binding-value', 'block.slots.title');
  const source = { ...block({ title: { text: 'Draft', binding: { field: 'x' } } }), binding: { field: 'y' } };
  refused(() => mapBlockSlots(source, 'web'), 'slot-conflict', 'block.slots.title');
});

test('rejects accessors, sparse item lists and unsupported terminal budgets', () => {
  const slots = { get title() { throw new Error('the getter ran'); } };
  refused(() => mapBlockSlots(block(slots), 'web'), 'slot-data', 'block.slots');
  refused(() => mapBlockSlots(block({ items: Array(2) }), 'web'), 'slot-data', 'block.slots.items');
  for (const cols of [0, -1, 1.5, Infinity]) {
    refused(() => mapBlockSlots(block({ title: 'Label' }), 'tui', { cols }), 'slot-budget', 'options');
  }
});
