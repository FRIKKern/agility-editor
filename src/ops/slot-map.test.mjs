import assert from 'node:assert/strict';
import test from 'node:test';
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
    image({ animated: true }),
  ]) {
    const { media } = mapBlockSlots(block({ media: fallback }), 'mail').slots;
    assert.equal(media.kind, 'alt-text');
    assert.equal(media.alt, fallback.alt);
    assert.equal(Object.hasOwn(media, 'src'), false);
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

test('refuses unsafe sources and destinations on every surface', () => {
  for (const surface of surfaces) {
    for (const href of ['javascript:idle', '//cdn.invalid/action', '/has spaces']) {
      refused(() => mapBlockSlots(block({ action: { href, label: 'Open' } }), surface),
        'slot-url', 'block.slots.action.href');
    }
    refused(() => mapBlockSlots(block({ media: image({ src: 'data:image/svg+xml;base64,AAAA' }) }), surface),
      'slot-url', 'block.slots.media.src');
    refused(() => mapBlockSlots(block({ media: image({ sources: [{ src: '/a.png,/b.png', width: 320 }] }) }), surface),
      'slot-media', 'block.slots.media.sources[0]');
  }
});
