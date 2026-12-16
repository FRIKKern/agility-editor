// The judge grades a snapshot's declared site styles with the site-style law (site-styles.mjs): a failing pair fails
// contrast, an ungradable or malformed declaration is incomplete, and the publish wall refuses either bundle.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, loadSnapshot } from '../judge.mjs';
import { checkPublishWall } from './publish-wall.mjs';

const clean = () => loadSnapshot(new URL('../mutations/clean/snapshot.json', import.meta.url).pathname);
const pair = (kind, light = ['#0a0a0a', '#ffffff'], dark = ['#ffffff', '#0a0a0a']) =>
  ({ kind, light: { fg: light[0], bg: light[1] }, dark: { fg: dark[0], bg: dark[1] } });
const passing = () => [pair('normal'), pair('large'), pair('ui'), pair('ring')];
const styled = (...skins) => ({ ...clean(), site_styles: { skins: skins.map((pairs) => ({ pairs })) } });
const failed = (bundle) => bundle.laws.filter(({ status }) => status === 'fail').map(({ id }) => id);
const wall = (bundle) => checkPublishWall({ bundle, docId: bundle.doc_id, rev: bundle.rev });

// Each floor's lightest grey that holds on white and darkest that holds on black, and the next step that does not.
const FLOORS = [
  { kind: 'normal', min: 7, light: ['#595959', '#5a5a5a'], dark: ['#959595', '#949494'] },
  { kind: 'large', min: 4.5, light: ['#767676', '#777777'], dark: ['#757575', '#747474'] },
  { kind: 'ui', min: 3, light: ['#949494', '#959595'], dark: ['#5a5a5a', '#595959'] },
  { kind: 'ring', min: 3, light: ['#949494', '#959595'], dark: ['#5a5a5a', '#595959'] },
];

test('a snapshot without site styles is judged exactly as before', () => {
  const bundle = judge(clean());
  assert.equal(bundle.status, 'pass');
  assert.ok(bundle.contrast.every(({ where }) => !where.startsWith('site ')));
});

test('passing site styles keep the page publishable and are listed as contrast evidence', () => {
  const bundle = judge(styled(passing(), [pair('normal', ['#ffffff', '#14532d'], ['#bbf7d0', '#14532d'])]));
  assert.equal(bundle.status, 'pass');
  assert.deepEqual(failed(bundle), []);
  const site = bundle.contrast.filter(({ where }) => where.startsWith('site '));
  assert.equal(site.length, 10);
  assert.deepEqual(site.slice(0, 2).map(({ where, min }) => [where, min]),
    [['site skins[0].pairs[0].light', 7], ['site skins[0].pairs[0].dark', 7]]);
  assert.equal(wall(bundle).allowed, true);
});

test('every floor holds at its boundary and refuses the next step, in light and in dark', () => {
  for (const { kind, min, light, dark } of FLOORS) {
    const holds = judge(styled([pair(kind, [light[0], '#ffffff'], [dark[0], '#000000'])]));
    assert.equal(holds.status, 'pass', `${kind} at its floor`);
    for (const scheme of ['light', 'dark']) {
      const colours = { light: [light[0], '#ffffff'], dark: [dark[0], '#000000'] };
      colours[scheme] = scheme === 'light' ? [light[1], '#ffffff'] : [dark[1], '#000000'];
      const bundle = judge(styled(passing(), [pair(kind, colours.light, colours.dark)]));
      assert.equal(bundle.status, 'fail', `${kind} ${scheme}`);
      assert.deepEqual(failed(bundle), ['contrast']);
      assert.equal(bundle.laws.find(({ id }) => id === 'contrast').measured, 1);
      const row = bundle.contrast.find(({ where }) => where === `site skins[1].pairs[0].${scheme}`);
      assert.equal(row.min, min);
      assert.ok(row.ratio < min, `${kind} ${scheme}: ${row.ratio} under ${min}`);
      const refused = wall(bundle);
      assert.equal(refused.allowed, false);
      assert.equal(refused.code, 'law-failed');
    }
  }
});

test('each failing pair is counted, and a pair cannot lower its own floor', () => {
  const both = pair('normal', ['#5a5a5a', '#ffffff'], ['#949494', '#000000']);
  assert.equal(judge(styled([both])).laws.find(({ id }) => id === 'contrast').measured, 2);
  const lowered = judge(styled([{ ...pair('normal', ['#5a5a5a', '#ffffff']), min: 3 }]));
  assert.deepEqual(failed(lowered), ['contrast']);
  const raised = judge(styled([{ ...pair('ui', ['#595959', '#ffffff']), min: 7.01 }]));
  assert.deepEqual(failed(raised), ['contrast']);
  assert.equal(raised.contrast.find(({ where }) => where.startsWith('site ')).min, 7.01);
});

test('site styles the judge cannot grade are incomplete and refused', () => {
  for (const site_styles of [
    null, {}, { skins: [] }, { skins: [{ pairs: [] }] }, { skins: [{ pairs: [{ ...pair('normal'), kind: 'body' }] }] },
    { skins: [{ pairs: [pair('ring', ['var(--ui-ring)', '#ffffff'])] }] },
    { skins: [{ pairs: [pair('normal', ['#00000080', '#ffffff'])] }] },
    { skins: [{ pairs: [{ kind: 'normal', light: { fg: '#000000', bg: '#ffffff' } }] }] },
  ]) {
    const bundle = judge({ ...clean(), site_styles });
    assert.deepEqual(failed(bundle), ['incomplete'], JSON.stringify(site_styles));
    assert.equal(bundle.status, 'fail');
    assert.equal(wall(bundle).allowed, false);
  }
});
