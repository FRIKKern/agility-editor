import assert from 'node:assert/strict';
import test from 'node:test';
import { auditMailAssets, planMailAssets, rewriteMailAssetRefs } from './mail-assets.js';

const COVER = 'https://assets.example.invalid/cover.png';
const DETAIL = 'https://assets.example.invalid/detail.png';
const asset = (overrides = {}) => ({ src: COVER, width: 240, height: 120, alt: 'A trail sign', ...overrides });
const email = (...assets) => ({ assets });

const codes = (input) => auditMailAssets(input).findings.map(({ code }) => code);

function assertFrozen(value) {
  assert.ok(Object.isFrozen(value));
  if (value && typeof value === 'object') Object.values(value).forEach(assertFrozen);
}

test('operations accept both Email spellings and return frozen results', () => {
  const request = email(asset());
  for (const run of [planMailAssets, rewriteMailAssetRefs, auditMailAssets]) {
    const result = run(request);
    assertFrozen(result);
    assert.equal(result.surface, 'email');
    assert.deepEqual(run({ ...request, surface: 'mail' }), run({ ...request, surface: 'email' }));
    const failure = run({ ...request, surface: 'web' });
    assertFrozen(failure);
    assert.equal(failure.ok, false);
    assert.equal(failure.surface, 'email');
    assert.deepEqual(failure.findings.map(({ code }) => code), ['mail-asset-surface']);
  }
  for (const surface of [null, '', 'EMAIL', 'tui', {}]) {
    assert.deepEqual(codes({ ...email(asset()), surface }), ['mail-asset-surface']);
  }
});

test('manifests sort and deduplicate while references keep occurrence order', () => {
  const http = 'http://assets.example.invalid:80/Legacy.png';
  const assets = [asset({ src: DETAIL }), asset({ src: 'CID:map%40media.invalid' }),
    asset({ src: http.replace('assets', 'ASSETS') }), asset({ src: 'HTTPS://ASSETS.EXAMPLE.INVALID/cover.png' }),
    asset({ alt: 'A close view of the sign', width: 120, height: 60 }), asset({ src: 'cid:badge' })];
  const plan = planMailAssets(email(...assets));
  assertFrozen(plan);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.manifest, {
    cid: [{ contentId: 'badge', source: 'cid:badge' },
      { contentId: 'map@media.invalid', source: 'cid:map@media.invalid' }],
    https: [COVER, DETAIL], http: [http],
  });
  assert.deepEqual(plan.refs.map(({ src }) => src),
    [DETAIL, 'cid:map@media.invalid', http, COVER, COVER, 'cid:badge']);
  assert.equal(plan.refs[4].alt, 'A close view of the sign');
  assert.equal(plan.refs[4].width, 120);
  assert.deepEqual(planMailAssets(email(...assets.toReversed())).manifest, plan.manifest);
});

test('CID delivery rewrites URLs and deduplicates attachments', () => {
  const attached = Object.freeze(asset({ cid: 'cover@media.invalid' }));
  const direct = Object.freeze(asset({ src: 'cid:logo@media.invalid' }));
  const request = Object.freeze({ surface: 'mail', mode: 'cid', assets: Object.freeze([attached, attached, direct]) });
  const result = rewriteMailAssetRefs(request);
  assert.equal(result.ok, true);
  assert.deepEqual(result.manifest, { cid: [
    { contentId: 'cover@media.invalid', source: COVER },
    { contentId: 'logo@media.invalid', source: 'cid:logo@media.invalid' },
  ], https: [], http: [] });
  assert.match(result.refs[0].attributes, /^src="cid:cover@media\.invalid"/);
  assert.equal(result.refs[0].source, COVER);
  assert.notStrictEqual(result.refs[0], result.refs[1]);
  assertFrozen(result);
  assert.deepEqual(attached, asset({ cid: 'cover@media.invalid' }));
});

test('HTTPS delivery uses alternatives and existing HTTPS sources', () => {
  const request = { mode: 'https', assets: [asset({ src: 'cid:detail', https: DETAIL }), asset()] };
  const result = rewriteMailAssetRefs(request);
  assert.equal(result.ok, true);
  assert.deepEqual(result.manifest, { cid: [], https: [COVER, DETAIL], http: [] });
  assert.match(result.refs[0].attributes, /^src="https:\/\/assets\.example\.invalid\/detail\.png"/);
  assert.equal(result.refs[0].source, 'cid:detail');
  assert.deepEqual(codes({ mode: 'https', assets: [asset({ src: 'http://assets.example.invalid/cover.png' })] }),
    ['mail-asset-transport']);
  assert.deepEqual(codes({ mode: 'cid', assets: [asset()] }), ['mail-asset-transport']);
});

test('CID collisions block the entire plan and rewrite', () => {
  const request = { mode: 'cid', assets: [asset({ cid: 'same' }), asset({ src: DETAIL, cid: 'same' })] };
  const audit = auditMailAssets(request);
  assert.deepEqual(audit.findings.map(({ code, path }) => [code, path]), [
    ['mail-asset-cid-conflict', 'input.assets[1]'],
  ]);
  for (const run of [planMailAssets, rewriteMailAssetRefs]) {
    assert.deepEqual(run(request), { ...audit, manifest: null, refs: [], outlookHead: '' });
  }
});

test('CSS and HTML sizes match across scales with one Outlook DPI setting', () => {
  const result = rewriteMailAssetRefs(email(asset(), asset({ pixelWidth: 360, pixelHeight: 180 }),
    asset({ pixelWidth: 480, pixelHeight: 240 })));
  assert.equal(result.ok, true);
  assert.match(result.outlookHead,
    /^<!--\[if mso\]><o:OfficeDocumentSettings [^>]+><o:PixelsPerInch>96<\/o:PixelsPerInch>/);
  assert.match(result.outlookHead, /<\/o:OfficeDocumentSettings><!\[endif\]-->$/);
  for (const [index, { attributes, dpi, pixelRatio, pixelWidth, pixelHeight }] of result.refs.entries()) {
    assert.equal(pixelRatio, 1 + index / 2);
    assert.equal(dpi, pixelRatio * 96);
    assert.equal(pixelWidth, 240 * pixelRatio);
    assert.equal(pixelHeight, 120 * pixelRatio);
    assert.ok(attributes.endsWith('width="240" height="120" style="width:240px;height:120px;" ' +
      `data-dpi="${dpi}" data-pixel-ratio="${pixelRatio}"`));
  }
});

test('dimension audit requires both CSS pins and a consistent backing scale', () => {
  const { width: _width, height: _height, ...unpinned } = asset();
  assert.deepEqual(codes(email(unpinned)), ['mail-asset-size', 'mail-asset-size']);
  for (const width of [0, -1, 2.5, '240', '240px', '100%', null, Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(codes(email(asset({ width }))), ['mail-asset-size']);
  }
  for (const backing of [{ pixelHeight: 240 }, { pixelWidth: 480 }, { pixelWidth: 481, pixelHeight: 240 },
    { pixelWidth: 120, pixelHeight: 60 }, { pixelWidth: 480, pixelHeight: '240' }]) {
    assert.deepEqual(codes(email(asset(backing))), ['mail-asset-density']);
  }
  const big = Number.MAX_SAFE_INTEGER;
  const distorted = asset({ width: big - 2, height: big - 3, pixelWidth: big - 1, pixelHeight: big - 2 });
  assert.deepEqual(codes(email(distorted)), ['mail-asset-density']);
});

test('alt text must be visible unless the media is explicitly decorative', () => {
  const { alt: _alt, ...unnamed } = asset();
  assert.deepEqual(codes(email(unnamed)), ['mail-asset-alt']);
  for (const alt of [null, false, '', ' \t\n', '\u200b\u2067', '\0', '\u0085A sign']) {
    assert.deepEqual(codes(email(asset({ alt }))), ['mail-asset-alt']);
  }
  assert.deepEqual(codes(email({ ...unnamed, decorative: 'true' })), ['mail-asset-decorative', 'mail-asset-alt']);
  const request = email({ ...unnamed, decorative: true },
    asset({ decorative: true, alt: undefined }), asset({ decorative: true }));
  const result = rewriteMailAssetRefs(request);
  assert.equal(result.ok, true);
  assert.ok(result.refs.every(({ alt, attributes }) => alt === '' && attributes.includes(' alt="" ')));
});

test('rewrite emits generated attributes and escapes each value once', () => {
  const src = `${COVER}?A=1&b='2'&c=&quot;`;
  const alt = `The "sign" & '<path>'\r\n\t`;
  const result = rewriteMailAssetRefs(email(asset({ src, alt, style: 'width:auto', onerror: 'ignore' })));
  assert.equal(result.ok, true);
  assert.equal(result.refs[0].src, src);
  assert.equal(result.refs[0].alt, alt);
  assert.equal(result.refs[0].attributes,
    `src="${COVER}?A=1&amp;b=&#39;2&#39;&amp;c=&amp;quot;" ` +
    'alt="The &quot;sign&quot; &amp; &#39;&lt;path&gt;&#39;&#13;&#10;&#9;" width="240" height="120" ' +
    'style="width:240px;height:120px;" data-dpi="96" data-pixel-ratio="1"');
});

test('the URL allowlist blocks other schemes, obfuscation and malformed references', () => {
  for (const src of ['javascript:x', 'JaVaScRiPt:x', 'java\nscript:x', 'java&#115;cript:x',
    'javascript&colon;x', 'data:image/png;base64,AA==', 'file:///a', 'ftp://x.invalid/a',
    'blob:https://x.invalid/a', 'mailto:x', '//x.invalid/a', '/a', ' https://x.invalid/a',
    'https:/x.invalid/a', 'https:///x.invalid/a', 'https://', 'https://[invalid]/a', 'https://x.invalid:65536/a',
    'https://a@x.invalid/a', 'https://x.invalid\\a', 'https://x.invalid/a\r', 'cid:', 'cid:<logo>', 'cid:a?b',
    'cid:a%0A', 'cid:a%00', 'cid:a%ZZ', 'cid:a%2520b', 'cid:logo#fragment', 'cid:../../asset']) {
    const result = rewriteMailAssetRefs(email(asset({ src }), asset()));
    assert.equal(result.ok, false, JSON.stringify(src));
    assert.deepEqual(result.findings.map(({ code, path }) => [code, path]),
      [['mail-asset-url', 'input.assets[0].src']], JSON.stringify(src));
    assert.deepEqual(result.refs, []);
    assert.equal(result.manifest, null);
  }
});

test('audit checks unused alternatives and replaced URLs', () => {
  const request = email(asset({ https: 'http://assets.example.invalid/cover.png', cid: 'cid:<cover>' }));
  assert.deepEqual(auditMailAssets(request).findings.map(({ path }) => path),
    ['input.assets[0].cid', 'input.assets[0].https']);
  assert.deepEqual(codes({ mode: 'https', assets: [asset({ src: 'data:image/png;base64,AA==', https: COVER })] }),
    ['mail-asset-url']);
  assert.deepEqual(codes({ mode: 'cid', assets: [asset({ src: 'file:///asset.png', cid: 'cover' })] }),
    ['mail-asset-url']);
});

test('accessors at every level are rejected without invocation', () => {
  let calls = 0;
  const getter = { enumerable: true, get: () => { calls++; throw new Error('unexpected getter'); } };
  const list = [asset()];
  Object.defineProperty(list, '0', getter);
  const requests = [Object.defineProperty({}, 'assets', getter),
    Object.defineProperty(email(asset()), 'surface', getter),
    Object.defineProperty(email(asset()), 'mode', getter), { assets: list }];
  for (const key of ['src', 'https', 'cid', 'alt', 'decorative', 'width', 'height', 'pixelWidth', 'pixelHeight']) {
    requests.push(email(Object.defineProperty(asset(), key, getter)));
  }
  requests.push(email(asset({ metadata: Object.defineProperty({}, 'unused', getter) })));
  requests.push(email(Object.create(Object.defineProperty({}, 'src', getter))));
  for (const request of requests) {
    for (const run of [planMailAssets, rewriteMailAssetRefs, auditMailAssets]) {
      const result = run(request);
      assert.equal(result.ok, false);
      assert.equal(result.findings[0].code, 'mail-asset-data');
    }
  }
  assert.equal(calls, 0);
});

test('undefined optional fields act like omitted fields', () => {
  const media = asset({ cid: undefined, https: undefined, decorative: undefined,
    pixelWidth: undefined, pixelHeight: undefined });
  assert.deepEqual(planMailAssets({ ...email(media), mode: undefined, surface: undefined }),
    planMailAssets(email(asset())));
});

test('empty lists pass and malformed requests fail closed', () => {
  const result = rewriteMailAssetRefs(email());
  assert.deepEqual(result, { ok: true, surface: 'email', findings: [], manifest: { cid: [], https: [], http: [] },
    refs: [], outlookHead: '' });
  assert.deepEqual(codes(null), ['mail-asset-input']);
  assert.deepEqual(codes(undefined), ['mail-asset-input']);
  assert.deepEqual(codes({}), ['mail-asset-list']);
  assert.deepEqual(codes({ assets: {} }), ['mail-asset-list']);
  assert.deepEqual(codes({ mode: 'http', assets: [] }), ['mail-asset-mode']);
  assert.deepEqual(codes(email('asset')), ['mail-asset-record']);
  assert.deepEqual(codes({ assets: new Array(1) }), ['mail-asset-data']);
  const cyclic = { ...asset(), meta: {} };
  cyclic.meta = cyclic;
  assert.deepEqual(codes(email(cyclic)), ['mail-asset-data']);
});
