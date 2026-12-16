// M6.3 "On a fixed set of briefs zero invariant-breaking proposals reach a human" and M6.4 "Declarative third-party
// compositions pass admission", judged from outside src/ on fixed synthetic sets (judge/lib/m6-briefs.mjs and
// judge/lib/m6-compositions.mjs).
//   M6.3  Every brief goes through the core gate (gateProposal) and the element's door (<bp-agility>.reviewProposal).
//         A breaking brief is refused at both, is never announced as bp-agility:proposal, and applies nothing. A valid
//         brief is announced once, its review and event payload are deep-frozen, and accepting it applies exactly the
//         reviewed section, which holds seam 1. A review replayed on another canvas, after a reload, on another
//         document or after an edit applies nothing.
//   M6.4  Every valid composition passes admission by both doors and lands as a valid section through
//         instantiateTemplate. Every hostile one is refused with the rule it breaks, under every option a caller might
//         pass to skip a rule; only admission's own output is a composition, and admission exports no other door.
// Every count has a floor, so a set that shrinks to nothing, or a door that refuses everything, fails (Z8).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gateProposal } from '../src/core/agent-proposal.js';
import { admitBlockTemplate, COMPOSITIONS } from '../src/core/block-template-catalog.js';
import { TYPES } from '../src/core/block-findings.js';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { admitComposition, isAdmittedComposition } from '../src/core/composition-admission.js';
import { createM1Page } from '../src/model/m1-page.js';
import { validateSection } from '../src/model/place.js';
import * as briefs from './lib/m6-briefs.mjs';
import * as compositions from './lib/m6-compositions.mjs';
import { DOC, REPLAYS, assertDeepFrozen, assertUnpolluted, canvas, draft, refusal } from './lib/m6-doors.mjs';

const fence = { rev: '0', docId: DOC };

test('M6.3: no invariant-breaking brief reaches the person, at the gate or at the element', () => {
  assert.ok(briefs.BREAKING.length >= 40, `${briefs.BREAKING.length} breaking briefs, floor 40`);
  const c = canvas();
  const before = structuredClone(c.el.section);
  let refused = 0;
  /** @type {Set<string>} */ const codes = new Set();
  for (const [task, expect, proposal] of briefs.BREAKING) {
    const gate = gateProposal(createM1Page(), proposal, fence);
    assert.equal(gate.ok, false, `${task}: the gate refuses it`);
    assert.ok(refusal(gate).includes(expect), `${task}: ${expect}, got ${JSON.stringify(gate)}`);
    const door = c.el.reviewProposal(proposal);
    assert.equal(door.ok, false, `${task}: the element refuses it`);
    assert.ok(refusal(door).includes(expect), `${task}: ${expect} at the element, got ${JSON.stringify(door)}`);
    for (const finding of door.ok || door.reason !== 'invalid-proposal' ? [] : door.findings)
      assert.deepEqual(Object.keys(finding).sort(), ['code', 'message', 'path'], task);
    assert.deepEqual(c.el.section, before, `${task}: nothing is written`);
    codes.add(expect);
    refused++;
  }
  assert.equal(refused, briefs.BREAKING.length);
  assert.deepEqual(c.shown, [], `0 of ${refused} breaking briefs were shown to the person`);
  assert.deepEqual(c.accepted, [], '0 applied');
  assert.deepEqual(c.details('ops'), []);
  assert.ok(codes.size >= 25, `${codes.size} distinct rules broken, floor 25`);
  assert.equal(briefs.getterReads(), 0, 'no getter ran');
  assertUnpolluted();
});

test('M6.3: every valid brief reaches the person once, frozen, and applies as the section reviewed', () => {
  assert.ok(briefs.VALID.length >= 20, `${briefs.VALID.length} valid briefs, floor 20`);
  /** @type {Set<string>} */ const verbs = new Set();
  let applied = 0, frozen = 0;
  for (const [task, proposal] of briefs.VALID) {
    assert.equal(gateProposal(createM1Page(), proposal, fence).ok, true, `${task}: the gate admits it`);
    const c = canvas();
    const before = structuredClone(c.el.section);
    const result = c.el.reviewProposal(proposal);
    assert.equal(result.ok, true, `${task}: ${JSON.stringify(result)}`);
    if (!result.ok) continue;
    assert.equal(c.shown.length, 1, `${task}: announced once`);
    const [shown] = c.shown;
    assert.notEqual(shown, result.review, `${task}: listeners get their own copy`);
    assert.deepEqual(shown, result.review, task);
    frozen += assertDeepFrozen(shown, `${task}: event`) + assertDeepFrozen(result.review, `${task}: review`);
    assert.deepEqual(validateSection(shown.section), [], `${task}: the reviewed section holds seam 1`);
    assert.equal(shown.actor, briefs.AGENT);
    assert.equal(shown.docId, 'drafts.home');
    for (const op of shown.ops) assert.deepEqual([op.section, op.ifRev], ['s1', '0'], `${task}: ops are fenced`);
    assert.deepEqual(c.el.section, before, `${task}: showing writes nothing`);
    assert.deepEqual(c.details('ops'), []);
    for (const op of shown.ops) verbs.add(op.op);

    assert.equal(c.el.apply(shown.ops, shown.label), true, `${task}: the person accepts it`);
    assert.deepEqual(c.el.section, shown.section, `${task}: exactly the reviewed section`);
    assert.deepEqual(validateSection(c.el.section), [], `${task}: the stored section holds seam 1`);
    assert.equal(c.accepted.length, 1, task);
    assert.equal(c.details('ops').length, 1, task);
    applied++;
  }
  assert.equal(applied, briefs.VALID.length, `${applied} of ${briefs.VALID.length} valid briefs applied`);
  assert.ok(verbs.size >= 8, `${[...verbs]}: every verb an agent may propose is exercised`);
  assert.ok(frozen >= briefs.VALID.length * 20, `${frozen} frozen objects checked`);
  assertUnpolluted();
});

test('M6.3: a prototype-named block id is stored as data and changes no prototype', () => {
  const task = 'Add a block whose id is a prototype name';
  const [, proposal] = briefs.VALID.find(([name]) => name === task) ?? assert.fail(task);
  const c = canvas();
  const result = c.el.reviewProposal(proposal);
  assert.equal(result.ok, true);
  assert.equal(c.el.apply(c.shown[0].ops, c.shown[0].label), true);
  const block = c.el.section.blocks.find((/** @type {any} */ b) => b.id === '__proto__');
  assert.ok(block && Object.getPrototypeOf(block) === Object.prototype && Object.hasOwn(block, 'text'));
  assertUnpolluted();
});

test('M6.3: a review replayed elsewhere, after a reload, on another document or after an edit applies nothing', () => {
  let refusals = 0;
  for (const [task, proposal] of briefs.VALID) {
    for (const [label, after] of REPLAYS) {
      const c = canvas();
      assert.equal(c.el.reviewProposal(proposal).ok, true, `${task}: reviewed`);
      const [review] = c.shown;
      const target = after(c);
      const accepted = target.accepted.length, before = structuredClone(target.el.section);
      for (const ops of [review.ops, [...review.ops], review.ops[0]])
        assert.equal(target.el.apply(ops, review.label), false, `${task}, ${label}: refused`);
      assert.equal(target.accepted.length, accepted, `${task}, ${label}: nothing accepted`);
      assert.deepEqual(target.el.section, before, `${task}, ${label}: nothing written`);
      const errors = target.details('error').map(({ code }) => code);
      assert.deepEqual(errors, ['stale-rev', 'stale-rev', 'stale-rev'], `${task}, ${label}: each try says why`);
      refusals++;
    }
  }
  assert.equal(refusals, briefs.VALID.length * REPLAYS.length);
});

test('M6.3: a read-only canvas announces nothing', () => {
  const c = canvas({ readonly: '' });
  for (const [, proposal] of briefs.VALID)
    assert.deepEqual(c.el.reviewProposal(proposal), { ok: false, reason: 'readonly' });
  assert.deepEqual(c.shown, []);
});

test('M6.4: declarative third-party compositions pass admission and land as valid sections', () => {
  assert.ok(compositions.VALID.length >= 8, `${compositions.VALID.length} compositions, floor 8`);
  /** @type {Set<string>} */ const types = new Set();
  let landed = 0;
  for (const input of compositions.VALID) {
    const own = structuredClone(input);
    for (const result of [admitComposition(structuredClone(input)), admitBlockTemplate(own)]) {
      assert.equal(result.ok, true, `${input.id}: ${JSON.stringify(result)}`);
      if (!result.ok) continue;
      const { composition } = result;
      assert.ok(isAdmittedComposition(composition), input.id);
      assertDeepFrozen(composition, input.id);
      assert.deepEqual(composition.stems, input.members.map(({ key }) => `${input.id}-${key}`));
      const plan = instantiateTemplate(composition, draft());
      assert.deepEqual(validateSection(plan.state.section), [], `${input.id} lands valid`);
      assert.equal(plan.blockIds.length, input.members.length);
      const added = plan.state.section.blocks.filter((/** @type {any} */ b) => plan.blockIds.includes(b.id));
      assert.deepEqual(added.map((/** @type {any} */ b) => b.type), input.members.map(({ block }) => block.type));
      for (const { type } of added) types.add(type);
      landed++;
    }
    own.members[0].block.type = 'html';
    own.title = 'Changed after admission';
    assert.equal(admitBlockTemplate(input).ok, true, `${input.id}: the admitted copy is not the caller's object`);
  }
  assert.equal(landed, compositions.VALID.length * 2);
  assert.deepEqual([...types].sort(), [...TYPES].sort(), 'every catalogue block type lands');
});

test('M6.4: hostile compositions are refused with the rule they break, and nothing in them runs', () => {
  assert.ok(compositions.HOSTILE.length >= 30, `${compositions.HOSTILE.length} hostile compositions, floor 30`);
  let refused = 0;
  for (const [label, expect, input] of compositions.HOSTILE) {
    const doors = [admitBlockTemplate(input), ...expect === 'id-taken' ? [] : [admitComposition(input)]];
    for (const result of doors) {
      assert.equal(result.ok, false, label);
      if (result.ok) continue;
      assert.equal(result.reason, 'invalid-composition', label);
      assert.deepEqual(refusal(result).filter((code) => code === expect), [expect], `${label}: ${expect}`);
      for (const f of result.findings) assert.match(f.path, /^composition/, label);
      assert.equal(isAdmittedComposition(result), false);
      refused++;
    }
    assert.equal(isAdmittedComposition(input), false, label);
  }
  assert.ok(refused >= compositions.HOSTILE.length * 2 - 1, `${refused} refusals`);
  assert.equal(compositions.getterReads(), 0, 'no getter ran');
  assertUnpolluted();
});

test('M6.4: no option skips a rule, and no caller can make a composition without admission', async () => {
  assert.ok(compositions.BYPASS.length >= 8, `${compositions.BYPASS.length} bypass options, floor 8`);
  let held = 0;
  for (const options of compositions.BYPASS) {
    for (const [label, expect, input] of compositions.HOSTILE) {
      if (expect === 'id-taken') continue;
      const result = admitComposition(input, /** @type {any} */ (options));
      assert.ok(refusal(result).includes(expect), `${label} under ${JSON.stringify(options)}`);
      held++;
    }
  }
  assert.ok(held >= compositions.BYPASS.length * 30, `${held} refusals held under bypass options`);
  const admitted = admitComposition(structuredClone(compositions.VALID[0]));
  assert.ok(admitted.ok);
  const real = admitted.composition;
  const lookAlikes = [structuredClone(real), { ...real }, Object.create(real), new Proxy(real, {}),
    Object.freeze(JSON.parse(JSON.stringify(real)))];
  for (const fake of lookAlikes) {
    assert.equal(isAdmittedComposition(fake), false);
    assert.throws(() => instantiateTemplate(/** @type {any} */ (fake), draft()), { code: 'template' });
  }
  assert.equal(isAdmittedComposition(real), true);
  const module = await import('../src/core/composition-admission.js');
  assert.deepEqual(Object.keys(module).sort(), ['admitComposition', 'isAdmittedComposition'], 'no other door');
  assert.ok(COMPOSITIONS.length > 0 && COMPOSITIONS.every(isAdmittedComposition), 'built-ins come through it too');
});
