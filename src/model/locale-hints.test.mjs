import assert from 'node:assert/strict';
import test from 'node:test';
import { auditLocaleFit, estimateExpansion, resolveLocaleHints } from './locale-hints.js';

test('normalizes tag separators and subtag case without reading extensions or private use as scripts', () => {
  const input = '  ZH_hANT_tw_U_NU_HANIDEC_X_HEBR  ';
  const hints = resolveLocaleHints(input);
  assert.equal(hints.locale, 'zh-Hant-TW-u-nu-hanidec-x-hebr');
  assert.equal(hints.language, 'zh');
  assert.equal(hints.script, 'Hant');
  assert.equal(hints.region, 'TW');
  assert.equal(hints.direction, 'ltr');
  assert.deepEqual(resolveLocaleHints(hints.locale), hints);
  assert.equal(resolveLocaleHints('ES_419').locale, 'es-419');
  assert.equal(resolveLocaleHints('sl_ROZAJ_bISKE_1994').locale, 'sl-rozaj-biske-1994');
  assert.equal(resolveLocaleHints('en-u-ca-hebr').script, null);
  assert.equal(resolveLocaleHints('en-x-arab').direction, 'ltr');
  assert.equal(resolveLocaleHints('X_HEBR').locale, 'x-hebr');
  assert.equal(resolveLocaleHints('X_HEBR').direction, 'ltr');
  assert.equal(resolveLocaleHints('IW_il').locale, 'he-IL');
  assert.equal(resolveLocaleHints('EN_gb_OED').locale, 'en-GB-oxendict');
});

test('falls back deterministically for absent or structurally malformed tags', () => {
  const fallback = resolveLocaleHints('und');
  assert.equal(fallback.direction, 'ltr');
  assert.equal(fallback.expansionRatio, 1.25);
  for (const tag of [undefined, '', '  ', 'ar--EG', 'he-IL-Arab', 'ar-u', 'ar-u-ca-u-nu', 'sl-rozaj-rozaj']) {
    assert.deepEqual(resolveLocaleHints(tag), fallback);
  }
  const unfamiliar = resolveLocaleHints('zz-NZ');
  assert.equal(unfamiliar.locale, 'zz-NZ');
  assert.equal(unfamiliar.expansionRatio, fallback.expansionRatio);
});

test('uses explicit script direction before regional and language defaults', () => {
  for (const [tag, script] of [
    ['ar-EG', 'Arab'], ['he-IL', 'Hebr'], ['fa-IR', 'Arab'], ['ur-PK', 'Arab'], ['yi', 'Hebr'], ['dv', 'Thaa'],
    ['ps-AF', 'Arab'], ['pa-PK', 'Arab'], ['az-IR', 'Arab'], ['ku-IQ', 'Arab'], ['en_aRAB_GB', 'Arab'],
    ['en_hEBR', 'Hebr'], ['ff-Adlm-GN', 'Adlm'], ['ar_sCRT', 'Scrt'], ['he-Zzzz', 'Zzzz'],
  ]) {
    const hints = resolveLocaleHints(tag);
    assert.equal(hints.direction, 'rtl', tag);
    assert.equal(hints.script, script, tag);
  }
  for (const tag of ['ar-Latn', 'he-Cyrl', 'en-Scrt', 'pa-IN', 'sd-IN', 'az-AZ']) {
    assert.equal(resolveLocaleHints(tag).direction, 'ltr', tag);
  }
  assert.equal(resolveLocaleHints('en_SCRT_us').locale, 'en-Scrt-US');
  assert.equal(resolveLocaleHints('zh-TW').script, 'Hant');
  assert.equal(resolveLocaleHints('zh-yue').script, 'Hant');
  assert.equal(resolveLocaleHints('zh-Hans-TW').script, 'Hans');
});

test('uses language expansion, script density and pseudo-localization budgets', () => {
  for (const [tag, expansion, length] of /** @type {const} */ ([
    ['en-GB', 1, 10], ['de-AT', 1.4, 14], ['fi-FI', 1.4, 14], ['fr-CA', 1.3, 13],
    ['zh-TW', 0.75, 8], ['ja-JP', 0.8, 8], ['ko-KR', 0.85, 9], ['zh-Latn', 1.25, 13],
  ])) {
    const report = estimateExpansion('Entry plan', tag);
    assert.equal(report.hints.expansionRatio, expansion, tag);
    assert.equal(report.sourceLength, 10, tag);
    assert.equal(report.expandedLength, length, tag);
    assert.equal(report.expandedWidth, length, tag);
  }
  for (const tag of ['en-XA', 'ar-XB', 'qps-ploc', 'qps-ploca', 'qps-plocm']) {
    assert.equal(resolveLocaleHints(tag).pseudo, true, tag);
    assert.equal(estimateExpansion('Entry plan', tag).expandedLength, 17, tag);
  }
  assert.equal(resolveLocaleHints('ar-XB').direction, 'rtl');
  assert.equal(resolveLocaleHints('qps-plocm').direction, 'rtl');
  assert.equal(resolveLocaleHints('en-XA').direction, 'ltr');
  assert.equal(resolveLocaleHints('ar', { pseudo: true }).direction, 'rtl');
  assert.equal(estimateExpansion('Entry plan', 'de', { pseudo: true }).expandedLength, 17);
  assert.equal(estimateExpansion('Entry plan', 'fr', { localized: true }).expandedLength, 10);
});

test('treats email and mail identically in every public API', () => {
  const items = [{ id: 'cta', text: 'Read more', columns: 10 }];
  assert.equal(resolveLocaleHints('ar', { surface: 'mail' }).surface, 'email');
  assert.deepEqual(resolveLocaleHints('ar', { surface: 'email' }), resolveLocaleHints('ar', { surface: 'mail' }));
  assert.deepEqual(estimateExpansion('Read more', 'fr', { surface: 'email' }),
    estimateExpansion('Read more', 'fr', { surface: 'mail' }));
  assert.deepEqual(auditLocaleFit({ locale: 'fr', surface: 'email', items }),
    auditLocaleFit({ locale: 'fr', surface: 'mail', items }));
});

test('counts visible graphemes and hard lines, with terminal cells for CJK and emoji', () => {
  const copy = 'e\u0301👩🏽‍💻\u200f\r\n界𠮷\u2028z';
  const web = estimateExpansion(copy, 'en');
  assert.equal(web.hints.unit, 'grapheme');
  assert.equal(web.sourceLength, 5);
  assert.equal(web.expandedLength, 5);
  assert.equal(web.expandedWidth, 2);
  const terminal = estimateExpansion(copy, 'ja', { surface: 'tui', localized: true });
  assert.equal(terminal.hints.unit, 'cell');
  assert.equal(terminal.hints.widthUnits, 2);
  assert.equal(terminal.sourceLength, 5);
  assert.equal(terminal.sourceWidth, 4);
  assert.equal(terminal.expandedWidth, 4);
  assert.equal(estimateExpansion('A한ｱ', 'en', { surface: 'tui' }).expandedWidth, 4);
  assert.equal(estimateExpansion('', 'en-XA').expandedLength, 0);
});

test('audits fixed labels and wrapping budgets without changing frozen inputs', () => {
  const input = Object.freeze({ locale: 'de-DE', items: Object.freeze([
    Object.freeze({ id: 'tight', text: 'Continue', columns: 11 }),
    Object.freeze({ id: 'exact', text: 'Continue', columns: 12 }),
    Object.freeze({ id: 'body', text: '12345\r\nABCDE', columns: 6, lines: 3 }),
    Object.freeze({ id: 'wrapped', text: 'Continue', columns: 6, lines: 2 }),
    Object.freeze({ id: 'empty', text: '', columns: 1 }),
  ]) });
  const report = auditLocaleFit(input);
  assert.equal(report.ok, false);
  assert.deepEqual(report.findings, [{ id: 'tight', code: 'clipped-label' }, { id: 'body', code: 'text-overflow' }]);
  assert.deepEqual(report.measurements.map(({ id, requiredLines }) => [id, requiredLines]), [
    ['tight', 2], ['exact', 1], ['body', 4], ['wrapped', 2], ['empty', 1],
  ]);
  assert.deepEqual(report.measurements[0], {
    id: 'tight', columns: 11, lines: 1, requiredLines: 2, sourceLength: 8, expandedLength: 12,
    sourceWidth: 8, expandedWidth: 12,
  });
  assert.deepEqual(report, auditLocaleFit(input));
});

test('flags only layouts still needing RTL mirroring across Tier-1 surfaces', () => {
  const items = Object.freeze([
    Object.freeze({ id: 'already-mirrored', text: 'متابعة', columns: 10, mirrored: true, localized: true }),
    Object.freeze({ id: 'navigation', text: 'التالي', columns: 10, localized: true }),
  ]);
  for (const surface of /** @type {const} */ (['web', 'mail', 'email', 'tui'])) {
    assert.deepEqual(auditLocaleFit({ locale: 'ar', surface, items }).findings, [
      { id: 'navigation', code: 'rtl-mirroring-required' },
    ]);
    assert.equal(auditLocaleFit({ locale: 'ar-Latn', surface, items }).ok, true);
    assert.equal(auditLocaleFit({ locale: 'he', surface, items: items.slice(0, 1) }).ok, true);
  }
});

test('detects translated and projected CJK overflow in fixed TUI grids', () => {
  const localized = true;
  const report = auditLocaleFit({ locale: 'ja', surface: 'tui', items: [
    { id: 'label', text: '保存', columns: 3, localized },
    { id: 'odd-grid', text: '保存先', columns: 3, lines: 2, localized },
    { id: 'exact-grid', text: '保存先', columns: 4, lines: 2, localized },
    { id: 'single-cell', text: '界', columns: 1, localized },
    { id: 'projected', text: 'Save file', columns: 12 },
    { id: 'emoji', text: '🙂', columns: 1, localized },
  ] });
  assert.deepEqual(report.findings, [
    { id: 'label', code: 'clipped-label' }, { id: 'label', code: 'cjk-width-overflow' },
    { id: 'odd-grid', code: 'text-overflow' }, { id: 'odd-grid', code: 'cjk-width-overflow' },
    { id: 'single-cell', code: 'clipped-label' }, { id: 'single-cell', code: 'cjk-width-overflow' },
    { id: 'projected', code: 'clipped-label' }, { id: 'projected', code: 'cjk-width-overflow' },
    { id: 'emoji', code: 'clipped-label' },
  ]);
  assert.deepEqual(report.measurements.map(({ requiredLines }) => requiredLines), [2, 3, 2, null, 2, null]);
  assert.equal(report.measurements[4].expandedLength, 8);
  assert.equal(report.measurements[4].expandedWidth, 16);
  assert.equal(estimateExpansion('保存', 'ja', { surface: 'tui' }).expandedWidth, 4);
});

test('rejects unsupported surfaces and malformed audit budgets', () => {
  assert.throws(() => resolveLocaleHints('fr', { surface: /** @type {any} */ ('pdf') }), RangeError);
  assert.throws(() => auditLocaleFit({ items: /** @type {any} */ ({}) }), TypeError);
  assert.throws(() => auditLocaleFit({ items: [{ id: '', text: 'Go', columns: 2 }] }), TypeError);
  assert.throws(() => auditLocaleFit({ items: [{ id: 'x', text: 'Go', columns: 0 }] }), RangeError);
  assert.throws(() => auditLocaleFit({ items: [{ id: 'x', text: 'Go', columns: 2, lines: 1.5 }] }), RangeError);
  assert.throws(() => estimateExpansion(/** @type {any} */ (null), 'en'), TypeError);
  assert.equal(auditLocaleFit({ items: [] }).ok, true);
});
