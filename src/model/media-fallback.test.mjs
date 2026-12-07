import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from './m1-page.js';
import { resolveMediaFallback } from './media-fallback.js';

/** @param {ReturnType<typeof resolveMediaFallback>} result */
function blockers(result) {
  assert.equal(result.ok, false);
  return result.blockers.map(({ code, path }) => [code, path]);
}

test('Web selects by width and detaches sorted renditions and focal coordinates', () => {
  const wide = Object.freeze({ src: '/ridge-large.png', width: 960 });
  const small = Object.freeze({ src: '/ridge-small.png', width: 320 });
  const media = Object.freeze({
    src: '/ridge.png', width: 640, alt: 'Trail along a ridge',
    srcset: Object.freeze([wide, small, Object.freeze({ src: '/spare.png', width: 320 })]),
    focal: /** @type {const} */ ([-0.2, 1.3]), aspect: '16:9',
  });
  Object.freeze(media.focal);
  const result = resolveMediaFallback(media, 'web', { width: 321 });
  assert.deepEqual(result, {
    ok: true, surface: 'web', kind: 'image', src: '/ridge.png', width: 640, alt: 'Trail along a ridge',
    srcset: [small, { src: '/ridge.png', width: 640 }, wide], focal: [0, 1], aspect: '16:9', ratio: 16 / 9,
  });
  assert.ok(result.ok && result.surface === 'web');
  result.srcset[0].src = '/other.png';
  result.focal[0] = 0.4;
  assert.deepEqual(media.srcset[1], { src: '/ridge-small.png', width: 320 });
  assert.deepEqual(media.focal, [-0.2, 1.3]);
});

test('Web uses exact width matches, the widest rendition above range and the primary by default', () => {
  const media = {
    src: '/ridge.png', srcset: [{ src: '/ridge-small.png', width: 320 }, { src: '/ridge-large.png', width: 960 }],
  };
  const cases = [
    [320, '/ridge-small.png'], [320.5, '/ridge-large.png'], [2000, '/ridge-large.png'],
    [undefined, '/ridge.png'], [0, '/ridge.png'], [Infinity, '/ridge.png'],
  ];
  for (const [width, src] of cases) {
    const plan = resolveMediaFallback(media, 'web', { width: Number(width) });
    assert.ok(plan.ok && plan.surface === 'web');
    assert.equal(plan.src, src);
  }
  const plan = resolveMediaFallback({ srcset: media.srcset }, 'web');
  assert.ok(plan.ok && plan.surface === 'web');
  assert.equal(plan.src, '/ridge-large.png');
});

test('Web resolves all aspect locks and defaults missing focal axes to the center', () => {
  const locks = /** @type {const} */ ([['16:9', 16 / 9], ['4:3', 4 / 3], ['1:1', 1], ['3:4', 3 / 4], ['auto', null]]);
  for (const [aspect, ratio] of locks) {
    const plan = resolveMediaFallback({ src: '/ridge.png', aspect, focal: [NaN, Infinity] }, 'web');
    assert.ok(plan.ok && plan.surface === 'web');
    assert.equal(plan.aspect, aspect);
    assert.equal(plan.ratio, ratio);
    assert.deepEqual(plan.focal, [0.5, 1]);
  }
  const plan = resolveMediaFallback({ src: '/ridge.png' }, 'web');
  assert.ok(plan.ok && plan.surface === 'web');
  assert.equal(plan.aspect, 'auto');
  assert.deepEqual(plan.focal, [0.5, 0.5]);
  for (const aspect of ['7:5', 'constructor', ['16:9']]) {
    const input = { src: '/ridge.png', aspect: /** @type {any} */ (aspect) };
    assert.deepEqual(blockers(resolveMediaFallback(input, 'web')), [['media-aspect', 'media.aspect']]);
  }
});

test('Web preserves a video poster and uses it as the image when the clip is absent', () => {
  const media = /** @type {const} */ ({ kind: 'video', src: '/walk.mp4', poster: '/start.png', posterWidth: 420 });
  const video = resolveMediaFallback(media, 'web');
  assert.ok(video.ok && video.surface === 'web');
  assert.equal(video.kind, 'video');
  assert.equal(video.src, '/walk.mp4');
  assert.equal(video.poster, '/start.png');
  const image = resolveMediaFallback({ ...media, src: undefined }, 'web');
  assert.ok(image.ok && image.surface === 'web');
  assert.equal(image.kind, 'image');
  assert.equal(image.src, '/start.png');
  assert.equal(image.width, 420);
});

test('Email and mail resolve the same single image with a bounded width and alternate token', () => {
  const media = {
    src: '/map.png', width: 1200, alt: '  Trail map\nwith three stops  ', darkModeToken: 'token:media.map-dusk',
    srcset: [{ src: '/map-320.png', width: 320 }, { src: '/map-640.png', width: 640 }],
  };
  for (const surface of /** @type {const} */ (['email', 'mail'])) {
    assert.deepEqual(resolveMediaFallback(media, surface, { width: 900 }), {
      ok: true, surface: 'email', kind: 'image', src: '/map-640.png', width: 600,
      alt: 'Trail map with three stops', darkModeToken: 'token:media.map-dusk',
    });
  }
  const compact = resolveMediaFallback(media, 'email', { width: 290.8 });
  assert.ok(compact.ok && compact.surface === 'email');
  assert.equal(compact.src, '/map-320.png');
  assert.equal(compact.width, 290);
  const small = resolveMediaFallback({ src: '/glyph.png', width: 120, alt: 'Trail marker' }, 'mail');
  assert.ok(small.ok && small.surface === 'email');
  assert.equal(small.width, 120);
});

test('Email replaces video with its static poster and reports a missing poster', () => {
  const media = /** @type {const} */ ({ kind: 'video', src: '/walk.mp4', alt: 'Boardwalk over a stream' });
  assert.deepEqual(resolveMediaFallback({ ...media, poster: '/start.png', posterWidth: 480 }, 'email'), {
    ok: true, surface: 'email', kind: 'image', src: '/start.png', width: 480, alt: media.alt,
  });
  assert.deepEqual(blockers(resolveMediaFallback(media, 'mail')), [['media-missing-fallback', 'media.poster']]);
});

test('Email requires visible alt text or a literal decorative opt-out', () => {
  const media = { src: '/divider.png', caption: 'Caption beside the image' };
  for (const alt of [undefined, ' \t\n', '\u200b\u2060']) {
    assert.deepEqual(blockers(resolveMediaFallback({ ...media, alt }, 'email')), [
      ['media-missing-fallback', 'media.alt'],
    ]);
  }
  assert.deepEqual(resolveMediaFallback({ ...media, alt: 'Divider', decorative: true }, 'email'), {
    ok: true, surface: 'email', kind: 'image', src: '/divider.png', width: 600, alt: '',
  });
  const decorative = /** @type {any} */ ('true');
  assert.deepEqual(blockers(resolveMediaFallback({ ...media, decorative }, 'email')), [
    ['media-missing-fallback', 'media.alt'],
  ]);
});

test('Email reports missing image and alt independently and rejects a malformed alternate token', () => {
  const expected = [['media-missing-fallback', 'media.src'], ['media-missing-fallback', 'media.alt']];
  assert.deepEqual(blockers(resolveMediaFallback({}, 'email')), expected);
  assert.deepEqual(blockers(resolveMediaFallback({}, 'mail')), expected);
  const media = { src: '/map.png', alt: 'Trail map', darkModeToken: 'var(--ui-media)' };
  assert.deepEqual(blockers(resolveMediaFallback(media, 'email')), [['media-token', 'media.darkModeToken']]);
});

test('TUI carries the ASCII banner under half-block eligibility and uses it without the capability', () => {
  const media = Object.freeze({ tui: Object.freeze({ halfBlock: true, ascii: '  /\\\r\n /__\\' }) });
  const fallback = { kind: 'ascii', text: '  /\\\n /__\\' };
  assert.deepEqual(resolveMediaFallback(media, 'tui', { trueColor: true }), {
    ok: true, surface: 'tui', kind: 'half-block', fallback,
  });
  assert.deepEqual(resolveMediaFallback(media, 'tui'), { ok: true, surface: 'tui', ...fallback });
  assert.deepEqual(resolveMediaFallback({ tui: { ascii: '++' } }, 'tui', { trueColor: true }), {
    ok: true, surface: 'tui', kind: 'ascii', text: '++',
  });
});

test('TUI uses a compact caption when ASCII is blank, contains controls or is outside ASCII', () => {
  for (const ascii of [' \n ', '\x1b[2J', '◆']) {
    const plan = resolveMediaFallback({ alt: '  مسیر\n\t  کوه  ', tui: { ascii } }, 'tui');
    assert.deepEqual(plan, { ok: true, surface: 'tui', kind: 'caption', text: '[media: مسیر کوه]' });
  }
  const plan = resolveMediaFallback({ alt: 'Map', tui: { halfBlock: true, caption: 'Ridge\u202e route' } },
    'tui', { trueColor: true });
  assert.deepEqual(plan, {
    ok: true, surface: 'tui', kind: 'half-block', fallback: { kind: 'caption', text: '[media: Ridge route]' },
  });
  assert.deepEqual(resolveMediaFallback({ caption: 'Trailhead' }, 'tui'), {
    ok: true, surface: 'tui', kind: 'caption', text: '[media: Trailhead]',
  });
});

test('TUI requires a usable lower rung for informative art and can omit decorative media', () => {
  for (const media of [{}, { alt: '\u200b' }, { alt: '\x1b[2J', tui: { halfBlock: true, ascii: ' \n ' } }]) {
    assert.deepEqual(blockers(resolveMediaFallback(media, 'tui', { trueColor: true })), [
      ['media-missing-fallback', 'media.tui'],
    ]);
  }
  assert.deepEqual(resolveMediaFallback({ decorative: true }, 'tui'), { ok: true, surface: 'tui', kind: 'omitted' });
});

test('Web can use an embedded raster from the starter page and Email requires another source', () => {
  const { src } = createM1Page().blocks.find((block) => block.type === 'figure');
  assert.ok(typeof src === 'string');
  const media = { src, alt: 'A triangle', width: 48 };
  const plan = resolveMediaFallback(media, 'web');
  assert.ok(plan.ok && plan.surface === 'web');
  assert.equal(plan.src, src);
  assert.deepEqual(blockers(resolveMediaFallback(media, 'email')), [['media-missing-fallback', 'media.src']]);
  assert.deepEqual(resolveMediaFallback({ ...media, poster: '/triangle.png' }, 'email'), {
    ok: true, surface: 'email', kind: 'image', src: '/triangle.png', width: 600, alt: media.alt,
  });
});

test('Unsafe URLs in any source slot block every surface without exposing the supplied values', () => {
  const urls = [
    'javascript:run()', 'JaVaScRiPt:run()', ' java\tscript:run()', 'data:text/html;base64,AAAA',
    'data:image/svg+xml;base64,AAAA', 'data:image/png;base64,broken', 'data:image/png,AAAA',
    '//asset.png', '/\\asset.png', 'https:///asset.png', 'file:///asset.png',
  ];
  for (const src of urls) {
    assert.deepEqual(blockers(resolveMediaFallback({ src, poster: '/map.png' }, 'web')), [['media-url', 'media.src']]);
  }
  const media = {
    src: '/map.png', alt: 'Trail map', poster: 'javascript:run()',
    srcset: [{ src: '/map.png', width: 320 }, { src: 'data:text/html,active', width: 320 }],
  };
  for (const surface of /** @type {const} */ (['web', 'email', 'tui'])) {
    const result = resolveMediaFallback(media, surface);
    assert.deepEqual(blockers(result), [['media-url', 'media.poster'], ['media-url', 'media.srcset[1].src']]);
    assert.doesNotMatch(JSON.stringify(result), /javascript|data:text/);
  }
});

test('Missing Web sources and malformed width metadata produce structured blockers', () => {
  assert.deepEqual(blockers(resolveMediaFallback({}, 'web')), [['media-missing-fallback', 'media.src']]);
  const media = { src: '/map.png', srcset: [{ src: '', width: 0 }, { src: '/wide.png', width: Infinity }] };
  assert.deepEqual(blockers(resolveMediaFallback(media, 'web')), [
    ['media-srcset', 'media.srcset[0].src'], ['media-width', 'media.srcset[0].width'],
    ['media-width', 'media.srcset[1].width'],
  ]);
  assert.deepEqual(blockers(resolveMediaFallback({}, /** @type {any} */ ('other'))), [['media-surface', 'surface']]);
});
