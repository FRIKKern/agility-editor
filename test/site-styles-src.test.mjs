// Site styles refuse failing pairs in the editor itself, not only at the judge: the set-site-styles op refuses a pair
// under its floor or one it cannot check, with each finding's code and path; a passing declaration lands, undoes and
// redoes exactly through every apply path and survives a save; the snapshot forwards it as site_styles so the judge
// grades the same pairs; and Publish request stays shut on a stored failing declaration even when a check passed.
// A stored refused declaration can be repaired or taken out (never replaced by another refused one); Undo puts it
// back exactly with restore-site-styles, which only history sends.
// A section that declares no site styles (every default page) is unchanged on each of those paths.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, loadSnapshot } from '../judge/judge.mjs';
import { validateSiteStyles } from '../judge/lib/site-styles.mjs';
import { readDraftBody } from '../scripts/lib/draft.mjs';
import { startPage } from '../scripts/lib/start-page.mjs';
import { createSession } from '../src/core/session.js';
import { checkRemoteOp, toCoreOp, fromCoreOp } from '../src/element/core-ops.js';
import { createController } from '../src/element/controller.js';
import { editorHistory } from '../src/element/editor-history.js';
import { applyEditorOp, createProofState, requestPublish, SITE_STYLES_REFUSED } from '../src/element/proof.js';
import { createStack } from '../src/history/stack.js';
import { createM1Page } from '../src/model/m1-page.js';
import { validateSection } from '../src/model/place.js';
import {
  auditSiteStyles, contrastRatio, siteStylesFindings, siteStylesSnapshot, SITE_STYLE_FLOORS, withSiteStyles,
} from '../src/model/site-styles.js';
import { applySectionOp, decodeHistoryOp, encodeHistoryOp } from '../src/ops/patch-block.js';
import { applyOp } from '../src/ops/place.js';

const text = { kind: 'normal', light: { fg: '#0a0a0a', bg: '#ffffff' }, dark: { fg: '#ffffff', bg: '#0a0a0a' } };
const control = (fg) => ({ kind: 'ui', light: { fg, bg: '#ffffff' }, dark: { fg: '#ffffff', bg: '#0a0a0a' } });
const site = (...pairs) => ({ skins: [{ pairs }] });
const passing = site(text, control('#949494'));
const failing = site(text, control('#959595'));
const page = () => createM1Page();
const set = (siteStyles, section = page()) => ({ op: 'set-site-styles', section: section.id, siteStyles });
const clean = () => loadSnapshot(new URL('../judge/mutations/clean/snapshot.json', import.meta.url).pathname);
const lawsFailed = (bundle) => bundle.laws.filter(({ status }) => status === 'fail').map(({ id }) => id);

test('the floors are the judge’s: text 7:1, large text 4.5:1, controls and focus rings 3:1', () => {
  assert.deepEqual(SITE_STYLE_FLOORS, { normal: 7, large: 4.5, ui: 3, ring: 3 });
  assert.ok(Object.isFrozen(SITE_STYLE_FLOORS));
  assert.equal(contrastRatio('#000', '#fff'), 21);
  assert.equal(contrastRatio('#fff', '#fff'), 1);
  for (const bad of ['', 'red', '#ffff', '#gggggg', null, 0, ['#fff']]) assert.equal(contrastRatio(bad, '#fff'), null);
});

test('passing pairs are accepted in light and dark, and a raised min is held too', () => {
  const audit = auditSiteStyles(passing);
  assert.deepEqual(audit, { ok: true, findings: [], pairs: 4, passed: 4, data: passing });
  assert.notEqual(audit.data, passing, 'data is the copy that was checked');
  const raised = auditSiteStyles(site({ ...control('#949494'), min: 4.5 }));
  assert.equal(raised.ok, false);
  assert.deepEqual(raised.findings.map(({ code, path, min }) => [code, path, min]),
    [['contrast', 'skins[0].pairs[0].light', 4.5]]);
  // A min below the kind's floor never lowers it.
  assert.equal(auditSiteStyles(site({ ...control('#959595'), min: 1 })).ok, false);
});

test('a failing pair is refused with a structured reason: code, path, floor and the ratio rounded down', () => {
  const { ok, findings, pairs, passed } = auditSiteStyles(failing);
  assert.equal(ok, false);
  assert.deepEqual([pairs, passed], [4, 3]);
  assert.equal(findings.length, 1);
  const [finding] = findings;
  assert.deepEqual({ ...finding, message: undefined },
    { code: 'contrast', path: 'skins[0].pairs[1].light', min: 3, ratio: 2.99, message: undefined });
  assert.ok(finding.ratio < 3 && contrastRatio('#959595', '#ffffff') > 2.99);
  assert.equal(finding.message, 'Controls in light is 2.99:1 against its background; it needs 3:1');
});

test('malformed declarations are refused, never read through an accessor', () => {
  const codes = (value) => auditSiteStyles(value).findings.map(({ code, path }) => [code, path]);
  assert.deepEqual(codes(null), [['invalid-site-styles', 'site']]);
  assert.deepEqual(codes([]), [['invalid-site-styles', 'site']]);
  assert.deepEqual(codes({}), [['invalid-list', 'skins']]);
  assert.deepEqual(codes({ skins: [] }), [['empty-list', 'skins']]);
  assert.deepEqual(codes({ skins: [null] }), [['invalid-skin', 'skins[0]']]);
  assert.deepEqual(codes({ skins: [{ pairs: [] }] }), [['empty-list', 'skins[0].pairs']]);
  assert.deepEqual(codes(site('pair')), [['invalid-pair', 'skins[0].pairs[0]']]);
  assert.deepEqual(codes(site({ ...text, kind: 'muted' })), [['invalid-kind', 'skins[0].pairs[0].kind']]);
  assert.deepEqual(codes(site({ ...text, min: null })), [['invalid-minimum', 'skins[0].pairs[0].min']]);
  assert.deepEqual(codes(site({ ...text, dark: { fg: 'white', bg: '#000' } })),
    [['ungradable', 'skins[0].pairs[0].dark']]);
  assert.deepEqual(codes(site({ kind: 'ring', light: text.light })), [['ungradable', 'skins[0].pairs[0].dark']]);
  assert.deepEqual(codes({ skins: { length: 1, 0: { pairs: [text] } } }), [['invalid-list', 'skins']]);
  assert.deepEqual(codes({ skins: new Array(10_001) }), [['list-too-long', 'skins']]);
  let reads = 0;
  const sneaky = { kind: 'normal', light: text.light, get dark() { reads += 1; return text.dark; } };
  assert.deepEqual(codes(site(sneaky)), [['invalid-site-styles', 'site']]);
  const cyclic = site(text);
  cyclic.skins[0].self = cyclic;
  assert.deepEqual(codes(cyclic), [['invalid-site-styles', 'site']]);
  assert.equal(reads, 0);
});

test('the editor and the judge agree on every declaration: same verdict, codes and paths', () => {
  const cases = [passing, failing, site({ ...control('#949494'), min: 4.5 }), site(text, { ...text, kind: 'x' }),
    site({ ...text, dark: { fg: '#fff' } }), { skins: [] }, {}, null, site({ ...text, kind: 'large' }),
    { skins: [{ pairs: [text] }, { pairs: [control('#767676'), control('#777777')] }] }];
  for (const value of cases) {
    const mine = auditSiteStyles(value), theirs = validateSiteStyles(value);
    assert.equal(mine.ok, theirs.ok, JSON.stringify(value));
    assert.deepEqual(mine.findings.map(({ code, path, min, ratio }) => ({ code, path, min, ratio })),
      theirs.failures.map(({ code, path, min, ratio }) => ({ code, path, min,
        ratio: ratio === undefined ? undefined : Math.floor(ratio * 100) / 100 })), JSON.stringify(value));
    assert.deepEqual([mine.pairs, mine.passed], [theirs.summary.pairs, theirs.summary.passed]);
  }
});

test('set-site-styles lands a passing declaration and its inverse takes it out exactly', () => {
  const before = page(), saved = structuredClone(before);
  const { section, inverse } = applyOp(before, set(passing));
  assert.deepEqual(before, saved, 'pure: the section passed in is unchanged');
  assert.deepEqual(section, { ...saved, siteStyles: passing });
  assert.deepEqual(validateSection(section), []);
  assert.deepEqual(inverse, { op: 'set-site-styles', section: saved.id, siteStyles: null });
  assert.deepEqual(applyOp(section, inverse).section, saved);
  const replaced = applyOp(section, set(site(text)));
  assert.deepEqual(replaced.inverse.siteStyles, passing);
  assert.deepEqual(applyOp(replaced.section, replaced.inverse).section, section);
});

test('set-site-styles refuses a failing or malformed declaration whole and names every finding', () => {
  const before = page();
  assert.throws(() => applyOp(before, set(failing)), (error) => {
    assert.equal(error.name, 'OpRefused');
    assert.equal(error.code, 'site-styles');
    assert.equal(error.message, 'Controls in light is 2.99:1 against its background; it needs 3:1');
    assert.deepEqual(error.findings.map(({ code, path }) => [code, path]),
      [['contrast', 'siteStyles.skins[0].pairs[1].light']]);
    return true;
  });
  for (const bad of [{}, { skins: [] }, site({ ...text, kind: 'muted' }), 'dark', 7, undefined]) {
    assert.throws(() => applyOp(before, set(bad)), { name: 'OpRefused', code: 'site-styles' });
  }
  assert.throws(() => applyOp(before, { op: 'set-site-styles' }), { code: 'site-styles' });
  assert.throws(() => applyOp(before, { ...set(passing), section: 'elsewhere' }), { code: 'section' });
  assert.deepEqual(before, page());
});

test('a stored refused declaration can be repaired or taken out, and Undo puts it back exactly', () => {
  const stored = { ...page(), siteStyles: failing }, saved = structuredClone(stored);
  assert.deepEqual(siteStylesFindings(stored).map(({ path }) => path), ['siteStyles.skins[0].pairs[1].light']);
  for (const value of [passing, null]) {
    const { section, inverse } = applyOp(stored, set(value, stored));
    assert.deepEqual(stored, saved);
    assert.deepEqual(section, value === null ? page() : { ...page(), siteStyles: passing });
    assert.deepEqual(inverse, { op: 'restore-site-styles', section: stored.id, siteStyles: failing });
    const undone = applyOp(section, inverse);
    assert.deepEqual(undone.section, saved);
    assert.deepEqual(undone.inverse, set(value, stored), 'redo is the same repair');
    assert.deepEqual(applyOp(undone.section, undone.inverse).section, section);
  }
  // A new failing declaration is still refused, over a refused one too.
  assert.throws(() => applyOp(stored, set(site(control('#999999')), stored)), { code: 'site-styles' });
});

test('restore-site-styles only puts a refused declaration back over a passing one, and only Undo sends it', () => {
  const restore = { op: 'restore-site-styles', section: page().id, siteStyles: failing };
  const repaired = { ...page(), siteStyles: passing };
  assert.deepEqual(applyOp(page(), restore).section, { ...page(), siteStyles: failing });
  assert.throws(() => applyOp({ ...page(), siteStyles: failing }, restore), { code: 'site-styles' });
  assert.throws(() => applyOp(repaired, { ...restore, siteStyles: passing }), { code: 'site-styles' });
  assert.throws(() => checkRemoteOp(restore), { code: 'unsupported-op' });
  const history = editorHistory({ local: () => true, core: () => false });
  assert.throws(() => history.prepare(repaired, [restore]), { code: 'unsupported-op' });
  const session = createSession({ _rev: 'a', type: 'page', sections: [repaired] }, { type: 'page', fields: [] });
  assert.equal(session.applyUserOp(restore, { ifRev: 'a', rev: 'b' }).ok, false);
  assert.deepEqual(session.getSnapshot().doc.sections, [repaired]);
});

test('siteStyles is read once, as data: an accessor is refused unrun and the checked copy is what is stored', () => {
  let reads = 0;
  const flip = { op: 'set-site-styles', section: page().id,
    get siteStyles() { reads += 1; return reads > 1 ? failing : passing; } };
  assert.throws(() => applyOp(page(), flip),
    { code: 'site-styles', message: 'set-site-styles takes siteStyles as data' });
  const inner = { skins: [{ get pairs() { reads += 1; return reads > 1 ? failing.skins[0].pairs : [text]; } }] };
  assert.throws(() => applyOp(page(), set(inner)), { code: 'site-styles' });
  assert.equal(reads, 0);
  const op = set(structuredClone(passing));
  const { section } = applyOp(page(), op);
  op.siteStyles.skins[0].pairs[1].light.fg = '#ffffff';
  assert.deepEqual(section.siteStyles, passing, 'the stored copy is detached from the op');
});

test('an oversized pairs list is refused before anything is copied, as the judge refuses it', () => {
  let reads = 0;
  const pairs = new Array(10_001).fill(text);
  Object.defineProperty(pairs, 0, { get() { reads += 1; return text; }, enumerable: true });
  const big = { skins: [{ pairs: [text] }, { pairs }] };
  const audit = auditSiteStyles(big);
  assert.deepEqual(audit.findings.map(({ code, path }) => [code, path]), [['list-too-long', 'skins[1].pairs']]);
  assert.equal(audit.data, null);
  assert.equal(reads, 0, 'not copied: copying would have met the accessor first');
  assert.deepEqual(validateSiteStyles(big).failures.map(({ code, path }) => [code, path]),
    [['list-too-long', 'skins[1].pairs']]);
  assert.throws(() => applyOp(page(), set(big)), { code: 'site-styles' });
});

test('undo and redo through the history stack, the editor’s apply and section dispatch restore exactly', () => {
  for (const apply of [applyOp, applySectionOp, (s, op) => applyEditorOp(s, op, true)]) {
    const before = page(), saved = structuredClone(before);
    const stack = createStack({ apply });
    const { section } = stack.gesture(before, 'Set site styles', [set(passing)]);
    assert.deepEqual(section.siteStyles, passing);
    const undone = stack.undo(section).section;
    assert.deepEqual(undone, saved);
    assert.deepEqual(stack.redo(undone).section, section);
    assert.throws(() => stack.gesture(section, 'Set site styles', [set(site(text)), set(failing)]),
      { code: 'site-styles' });
    assert.equal(stack.steps().length, 1, 'a refused gesture records nothing');
  }
});

test('the session stores, undoes and redoes a declaration and returns a refusal with its findings', () => {
  const section = page();
  const session = createSession({ _rev: 'a', type: 'page', sections: [section] }, { type: 'page', fields: [] });
  assert.equal(session.applyUserOp({ op: 'set-site-styles', siteStyles: passing }, { ifRev: 'a', rev: 'b' }).ok,
    false, 'a site-wide edit names its section');
  const refused = session.applyUserOp(set(failing), { ifRev: 'a', rev: 'b' });
  assert.deepEqual({ ...refused, findings: refused.findings.map(({ path }) => path) },
    { ok: false, reason: 'invalid-op', code: 'site-styles', findings: ['siteStyles.skins[0].pairs[1].light'] });
  assert.ok(session.applyUserOp(set(passing), { ifRev: 'a', rev: 'b' }).ok);
  assert.deepEqual(session.getSnapshot().doc.sections, [{ ...section, siteStyles: passing }]);
  assert.ok(session.undo({ ifRev: 'b', rev: 'c' }).ok);
  assert.deepEqual(session.getSnapshot().doc.sections, [section]);
  assert.ok(session.redo({ ifRev: 'c', rev: 'd' }).ok);
  assert.deepEqual(session.getSnapshot().doc.sections[0].siteStyles, passing);
});

test('a declaration survives a save, a stored history step and the Core seam as plain JSON', () => {
  const { section, inverse } = applyOp(page(), set(passing));
  const body = readDraftBody(JSON.parse(JSON.stringify({ section })), []);
  assert.equal(body.error, undefined);
  assert.deepEqual(body.section.siteStyles, passing);
  const stored = decodeHistoryOp(JSON.parse(JSON.stringify(encodeHistoryOp(inverse))));
  assert.deepEqual(applyOp(body.section, stored).section, page());
  const op = set(passing);
  assert.deepEqual(fromCoreOp(toCoreOp(op)), op);
});

test('the snapshot forwards site_styles, so the judge grades the same pairs and refuses the failing one', () => {
  const declared = applyOp(page(), set(passing)).section;
  const forwarded = withSiteStyles(clean(), declared);
  assert.deepEqual(forwarded.site_styles, passing);
  assert.equal(judge(forwarded).status, 'pass');
  const rows = judge(forwarded).contrast.filter(({ where }) => where.startsWith('site '));
  assert.equal(rows.length, 4);
  const stored = withSiteStyles(clean(), { ...page(), siteStyles: failing });
  assert.equal(judge(stored).status, 'fail');
  assert.deepEqual(lawsFailed(judge(stored)), ['contrast']);
  const snapshot = clean();
  withSiteStyles(snapshot, declared);
  assert.ok(!Object.hasOwn(snapshot, 'site_styles'), 'the snapshot passed in is unchanged');
  const copy = siteStylesSnapshot(declared);
  copy.site_styles.skins.pop();
  assert.deepEqual(declared.siteStyles, passing, 'the forwarded copy is detached from the section');
});

test('default pages declare no site styles and are checked, judged and published exactly as before', () => {
  for (const section of [page(), startPage()]) {
    assert.ok(!Object.hasOwn(section, 'siteStyles'));
    assert.deepEqual(siteStylesFindings(section), []);
    assert.deepEqual(siteStylesSnapshot(section), {});
    assert.deepEqual(withSiteStyles(clean(), section), clean());
    assert.deepEqual(judge(withSiteStyles(clean(), section)), judge(clean()));
    assert.deepEqual(gate(judge(clean()), section).sent.map(({ name }) => name), ['publish-request']);
  }
});

test('BarkUI-style muted text near 5:1 is refused as text and accepted as large text, only when declared', () => {
  const muted = '#6b6b6b';
  const ratio = contrastRatio(muted, '#ffffff');
  assert.ok(ratio > 5 && ratio < 5.5, String(ratio));
  const pair = (kind) => ({ kind, light: { fg: muted, bg: '#ffffff' }, dark: { fg: '#a3a3a3', bg: '#0a0a0a' } });
  assert.deepEqual(auditSiteStyles(site(pair('normal'))).findings.map(({ path }) => path),
    ['skins[0].pairs[0].light']);
  assert.equal(auditSiteStyles(site(pair('large'))).ok, true);
});

/** The editor's gate on `section` for a check that returned `bundle`. */
function gate(bundle, section) {
  const proof = createProofState(() => {}, () => {});
  proof.setProof(bundle);
  const rev = String(bundle.rev);
  const sent = [];
  const blocker = proof.blocker(rev, true, section);
  const el = { readOnly: false, docId: bundle.doc_id, rev, proofBundle: bundle, getAttribute: () => 'production',
    isProofClean: () => !blocker };
  requestPublish(el, (name, detail) => sent.push({ name, detail }));
  return { blocker, sent };
}

test('Publish request stays shut on a passing check while the section holds a refused declaration', () => {
  const bundle = judge(clean());
  assert.equal(bundle.status, 'pass', 'a host whose check did not grade the site styles');
  const refused = gate(bundle, { ...page(), siteStyles: failing });
  assert.equal(refused.blocker, SITE_STYLES_REFUSED);
  assert.deepEqual(refused.sent, []);
  const malformed = gate(bundle, { ...page(), siteStyles: { skins: [] } });
  assert.equal(malformed.blocker, SITE_STYLES_REFUSED);
  const ok = gate(bundle, applyOp(page(), set(passing)).section);
  assert.equal(ok.blocker, '');
  assert.deepEqual(ok.sent.map(({ name }) => name), ['publish-request']);
  // Unready, unchecked and empty pages keep their own reasons first.
  const proof = createProofState(() => {}, () => {});
  proof.setProof(bundle);
  assert.equal(proof.blocker(String(bundle.rev), false, { ...page(), siteStyles: failing }),
    'Finish the current edit first');
  assert.equal(proof.blocker('other', true, { ...page(), siteStyles: failing }),
    'Waiting for this version to be checked');
});

test('end to end: a stored refused declaration shuts Publish, a repair or removal opens it, Undo and Redo too', () => {
  const bundle = judge(clean());
  const stored = { ...page(), siteStyles: failing };
  for (const value of [passing, null]) {
    assert.equal(gate(bundle, stored).blocker, SITE_STYLES_REFUSED);
    assert.deepEqual(gate(bundle, stored).sent, []);
    const history = editorHistory({ local: () => true, core: () => false });
    const plan = history.prepare(stored, [set(value, stored)]);
    const { section } = history.gesture(stored, 'Fix site styles', plan);
    assert.equal(gate(bundle, section).blocker, '');
    assert.deepEqual(gate(bundle, section).sent.map(({ name }) => name), ['publish-request']);
    assert.deepEqual(judge(withSiteStyles(clean(), section)).status, 'pass');
    const undone = history.undo(section).section;
    assert.deepEqual(undone, stored);
    assert.equal(gate(bundle, undone).blocker, SITE_STYLES_REFUSED);
    const redone = history.redo(undone).section;
    assert.deepEqual(redone, section);
    assert.equal(gate(bundle, redone).blocker, '');
  }
  // The session keeps each version whole: the repair lands, and undo and redo swap the versions back and forth.
  const session = createSession({ _rev: 'a', type: 'page', sections: [stored] }, { type: 'page', fields: [] });
  assert.ok(session.applyUserOp(set(passing, stored), { ifRev: 'a', rev: 'b' }).ok);
  assert.deepEqual(session.getSnapshot().doc.sections[0].siteStyles, passing);
  assert.ok(session.undo({ ifRev: 'b', rev: 'c' }).ok);
  assert.deepEqual(session.getSnapshot().doc.sections, [stored]);
  assert.ok(session.redo({ ifRev: 'c', rev: 'd' }).ok);
  assert.deepEqual(session.getSnapshot().doc.sections[0].siteStyles, passing);
  // Contract 0.2 cannot send the Undo to Core, so there the repair is refused before anything is sent.
  const core = editorHistory({ local: () => false, core: () => true });
  assert.throws(() => core.prepare(stored, [set(passing, stored)]), { code: 'unsupported-op' });
});

/** A controller on `section` for a 0.1 host; `accept` makes it a host that takes ops. */
function editor(section, accept = null) {
  const errors = [], batches = [];
  const ctrl = createController({
    getFrame: () => 'wide', isReadOnly: () => false, onRender: () => {}, onSyncChrome: () => {},
    onSyncSelection: () => {}, onFocusSelected: () => {},
    onEmit: (name, detail) => { if (name === 'error') errors.push(detail); if (name === 'ops') batches.push(detail); },
  });
  if (accept) ctrl.accept = accept;
  ctrl.setSection(section);
  return { ctrl, errors, batches };
}

test('a 0.1 host that takes ops is refused a repair up front, since it would be refused the repair’s Undo', () => {
  const sent = [];
  const accept = (ops) => { sent.push(ops.map(({ op }) => op)); return { rev: `r${sent.length}` }; };
  const stored = { ...page(), siteStyles: failing };
  const host = editor(stored, accept);
  for (const value of [passing, null]) {
    assert.equal(host.ctrl.apply(set(value, stored), 'Fix site styles'), false);
    assert.equal(host.errors.at(-1).code, 'unsupported-op');
    assert.deepEqual(host.ctrl.section, stored);
  }
  assert.deepEqual(sent, [], 'nothing reached the host');
  // A change whose Undo the host can take goes through, and so does that Undo.
  const plain = editor(page(), accept);
  assert.equal(plain.ctrl.apply(set(passing), 'Set site styles'), true);
  assert.deepEqual(plain.ctrl.section.siteStyles, passing);
  assert.equal(plain.ctrl.undo(), true);
  assert.deepEqual(plain.ctrl.section, page());
  assert.deepEqual(sent, [['set-site-styles'], ['set-site-styles']]);
  // An editor that keeps its own draft repairs, undoes and redoes.
  const local = editor(stored);
  assert.equal(local.ctrl.apply(set(passing, stored), 'Fix site styles'), true);
  assert.deepEqual(local.ctrl.section.siteStyles, passing);
  assert.equal(local.ctrl.undo(), true);
  assert.deepEqual(local.ctrl.section, stored);
  assert.equal(local.ctrl.redo(), true);
  assert.deepEqual(local.ctrl.section.siteStyles, passing);
});

test('the session, the controller and the host seam refuse a site-style op before copying it: no accessor runs', () => {
  let reads = 0;
  const count = (value) => () => { reads += 1; return value; };
  const getterOp = Object.defineProperty({ op: 'set-site-styles', section: page().id }, 'siteStyles',
    { get: count(passing), enumerable: true });
  const getterVerb = Object.defineProperty({ section: page().id, siteStyles: passing }, 'op',
    { get: count('set-site-styles'), enumerable: true });
  const pairs = new Array(10_001).fill(text);
  Object.defineProperty(pairs, 0, { get: count(text), enumerable: true });
  const oversized = set({ skins: [{ pairs }] });
  const inner = set({ skins: [Object.defineProperty({}, 'pairs', { get: count([text]), enumerable: true })] });
  for (const op of [getterOp, getterVerb, oversized, inner]) {
    const session = createSession({ _rev: 'a', type: 'page', sections: [page()] }, { type: 'page', fields: [] });
    const result = session.applyUserOp(op, { ifRev: 'a', rev: 'b' });
    assert.equal(result.ok, false);
    assert.ok(['site-styles', 'op'].includes(result.code), result.code);
    assert.equal(session.applyUserOp([op], { ifRev: 'a', rev: 'b' }).ok, false);
    const { ctrl, errors } = editor(page());
    assert.equal(ctrl.apply(op, 'Set site styles'), false);
    assert.equal(errors.length, 1);
    assert.deepEqual(ctrl.section, page());
    for (const send of [checkRemoteOp, toCoreOp, fromCoreOp]) assert.throws(() => send(op), { name: 'OpRefused' });
  }
  assert.equal(reads, 0);
  const listed = editor(page());
  const list = [set(passing)];
  Object.defineProperty(list, 0, { get: count(set(passing)), enumerable: true });
  assert.equal(listed.ctrl.apply(list, 'Set site styles'), false);
  assert.equal(reads, 0);
  const over = auditSiteStyles(oversized.siteStyles).findings.map(({ code, path }) => [code, path]);
  assert.deepEqual(over, [['list-too-long', 'skins[0].pairs']]);
});

test('a verb that is not a string is refused everywhere, never turned into restore-site-styles', () => {
  let calls = 0;
  const verb = { toString: () => { calls += 1; return 'restore-site-styles'; } };
  const sneaky = { op: verb, section: page().id, siteStyles: failing };
  const repaired = { ...page(), siteStyles: passing };
  assert.throws(() => applyOp(repaired, sneaky), { name: 'OpRefused', code: 'op' });
  assert.throws(() => applySectionOp(repaired, sneaky), { name: 'OpRefused' });
  assert.throws(() => applyEditorOp(repaired, sneaky, true), { name: 'OpRefused', code: 'op' });
  assert.throws(() => checkRemoteOp(sneaky), { name: 'OpRefused', code: 'op' });
  assert.throws(() => editorHistory({ local: () => true, core: () => false }).prepare(repaired, [sneaky]),
    { name: 'OpRefused', code: 'op' });
  const session = createSession({ _rev: 'a', type: 'page', sections: [repaired] }, { type: 'page', fields: [] });
  assert.deepEqual(session.applyUserOp(sneaky, { ifRev: 'a', rev: 'b' }), { ok: false, reason: 'invalid-op',
    code: 'op', findings: [] });
  const { ctrl } = editor(repaired);
  assert.equal(ctrl.apply(sneaky, 'Edit'), false);
  assert.deepEqual(ctrl.section, repaired);
  assert.equal(calls, 0, 'the verb was never turned into a string');
});
