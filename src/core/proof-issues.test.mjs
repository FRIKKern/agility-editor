import { deepEqual, doesNotMatch, equal, ok } from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { judge, LAWS, loadSnapshot } from '../../judge/judge.mjs';
import { proofFindings } from './proof-findings.js';
import { blockedSummary, proofIssueList, proofIssues } from './proof-issues.js';

const fail = (id, measured = 1) => ({ id, status: 'fail', measured, threshold: 0 });
const MUTATIONS = new URL('../../judge/mutations/', import.meta.url);
/** The judge's snapshot blocks, as the draft blocks they were measured from. */
const draft = (measured) => measured.blocks.map(({ id, kind, level, text, alt }) => kind === 'heading'
  ? { id, type: 'heading', heading: text, level }
  : kind === 'image' ? { id, type: 'figure', alt, caption: 'Six covers' } : { id, type: 'paragraph', text });
// "overlap" and "contrast" are words too; a raw id is hyphenated, or a law id with its count: "overlap (1)".
const rawIds = new RegExp(`${LAWS.filter((id) => id.includes('-')).join('|')}|\\b(${LAWS.join('|')}) \\(\\d`);

test('a skipped level names the heading, both levels and what readers lose, and fixes the Level', () => {
  const blocks = [{ id: 'a', type: 'heading', heading: 'Spring list', level: 1 },
    { id: 'b', type: 'heading', heading: 'Harbour notes', level: 3 }];
  const findings = [{ law: 'skipped-heading-level', blockId: 'b', widths: [], level: 3, previous: 1 }];
  deepEqual(proofIssueList([fail('skipped-heading-level')], findings, blocks), [{
    text: 'Heading “Harbour notes” skips from level 1 to 3. Readers using headings to navigate lose a level.',
    blockId: 'b', name: 'Harbour notes', type: 'heading', fix: 'level',
  }]);
  const first = [{ law: 'skipped-heading-level', blockId: 'b', widths: [], level: 3, previous: 0 }];
  equal(proofIssueList([fail('skipped-heading-level')], first, blocks)[0].text,
    'Heading “Harbour notes” starts at level 3, with no level 1 heading above it. '
    + 'Readers using headings to navigate miss the main heading.');
});

test('every seeded fault reads as plain sentences, and each named block gets its fixing field', () => {
  const fixes = { 'missing-alt': 'alt', 'empty-heading': 'heading', 'skipped-heading-level': 'level',
    'clipped-text': 'text' };
  for (const name of readdirSync(MUTATIONS).filter((entry) => entry !== 'clean')) {
    const measured = loadSnapshot(new URL(`${name}/snapshot.json`, MUTATIONS).pathname);
    const issues = proofIssueList(judge(measured).laws, proofFindings(measured), draft(measured));
    ok(issues.length, name);
    for (const { text, blockId, fix } of issues) {
      ok(!rawIds.test(text), `${name}: no law id in "${text}"`);
      ok(/^[A-Z].*\.$/.test(text), `${name}: one plain sentence or two: "${text}"`);
      if (name !== 'incomplete' && name !== 'horizontal-scroll') ok(blockId, `${name}: names a block`);
      equal(fix, fixes[name], `${name}: fixing field`);
    }
  }
});

test('the measured blocks are named by their words, and each width is said once', () => {
  const blocks = [{ id: 'p', type: 'paragraph', text: 'Six new books this spring.' },
    { id: 'img', type: 'figure', caption: '' }];
  const findings = [{ law: 'clipped-text', blockId: 'p', widths: [320, 390, 1280] },
    { law: 'overlap', blockId: 'p', widths: [320], other: 'img' }, { law: 'missing-alt', blockId: 'img', widths: [] }];
  deepEqual(proofIssueList([fail('clipped-text', 3), fail('overlap'), fail('missing-alt')], findings, blocks)
    .map(({ text }) => text), [
    'The words in Paragraph “Six new books this spring” are cut off at 320, 390 and 1280 px wide. '
      + 'Shorten them or give the block more room.',
    'Paragraph “Six new books this spring” overlaps an image at 320 px wide. One hides part of the other.',
    'An image has no alt text. Screen readers have nothing to say for it.',
  ]);
});

test('a failed law with no named block, or one the table does not know, still reads plainly', () => {
  for (const id of LAWS) {
    const [issue, ...rest] = proofIssueList([fail(id)], [], []);
    deepEqual(rest, [], id);
    ok(!rawIds.test(issue.text) && !issue.text.includes('failed.'), `${id}: ${issue.text}`);
    equal(issue.blockId, undefined, id);
  }
  deepEqual(proofIssueList([fail('new-law')], [], []),
    [{ text: 'A check on the live page failed. Check the page again.', name: '' }]);
  deepEqual(proofIssueList([{ id: 'contrast', status: 'pass', measured: 0 }], [], []), []);
});

const welcome = { id: 'h1', type: 'heading', heading: 'Welcome', level: 1 };
const mismatch = { law: 'incomplete', reason: 'text-mismatch', blockId: 'h1', widths: [320, 480] };

test('a text mismatch names the block whose layout could not be compared', () => {
  deepEqual(proofIssueList([fail('incomplete')], [mismatch], [welcome]), [{
    text: 'Heading “Welcome” shows different words in the editor and on the live page, '
      + 'so its layout couldn’t be compared.',
    blockId: 'h1', name: 'Welcome', type: 'heading',
  }]);
});

test('a text mismatch never asks the author to check the page again', () => {
  const issues = proofIssueList([fail('incomplete')], [mismatch], [welcome]);
  equal(issues.length, 1);
  doesNotMatch(issues[0].text, /check the page again/i);
});

test('a measurement timeout explains the wait and offers a retry', () => {
  const finding = { law: 'incomplete', reason: 'timeout', widths: [320, 480] };
  deepEqual(proofIssueList([fail('incomplete')], [finding], []), [{
    text: 'The layout check took too long. Check the page again.', name: '',
  }]);
});

test('an unknown measurement failure still offers a retry when other widths have a named mismatch', () => {
  const finding = { law: 'incomplete', reason: 'unknown', widths: [768, 1280, 1440] };
  const issues = proofIssueList([fail('incomplete')], [mismatch, finding], [welcome]);
  equal(issues.length, 2);
  deepEqual(issues[1], {
    text: 'Part of the page couldn’t be measured, so the check can’t vouch for it. Check the page again.', name: '',
  });
});

test('the summary counts issues that need a fix, never warnings', () => {
  equal(blockedSummary(1), '1 issue needs a fix before this page can publish.');
  equal(blockedSummary(2), '2 issues need a fix before this page can publish.');
  ok(!/warning/i.test(blockedSummary(0)));
  deepEqual(proofIssues([fail('overlap', 2), { id: 'contrast', status: 'pass', measured: 0 }]),
    { failed: [fail('overlap', 2)], count: 2 });
});

test('every issue sentence uses curly apostrophes, as the rest of Proof does', () => {
  const blocks = [{ id: 'a', type: 'paragraph', text: 'Harbour notes' }];
  const texts = ['contrast', 'horizontal-scroll', 'reading-order', 'incomplete'].flatMap((law) => [
    ...proofIssueList([fail(law)], [], blocks),
    ...proofIssueList([fail(law)], [{ law, blockId: 'a', widths: [320] }], blocks),
  ].map(({ text }) => text));
  equal(texts.length, 8);
  deepEqual(texts.filter((text) => text.includes("'")), []);
});
