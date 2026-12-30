// M3 "Site styles refuse failing pairs", in real Chrome on the dev server's own editor page, Check page and /live page.
// A declaration with every kind exactly at its floor, in light and dark (text 7:1, large text 4.5:1, controls and
// focus rings 3:1), is taken by set-site-styles, passes the judge on the measured page and opens Publish request. One
// step under any floor, in either scheme, is refused by set-site-styles with its words, and nothing is saved.
// A failing declaration stored from elsewhere is failed by the judge on contrast alone and keeps Publish request shut
// after a clean Check page; a repair opens it, Undo shuts it and Redo opens it.
// The rules are proved without a browser in test/site-styles-src.test.mjs and judge/lib/site-styles-judge.test.mjs.
// Without Chrome this fails ("no Chrome found"): it never skips.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { chromeUp, profileDir } from '../../scripts/lib/chrome.mjs';
import { SITE_STYLES_REFUSED } from '../../src/element/proof.js';
import { auditSiteStyles } from '../../src/model/site-styles.js';
import { checkPublishWall } from '../lib/publish-wall.mjs';
import { FAILING, PASSING } from './m3-site-styles-cases.mjs';
import { withSiteStylesEditor } from './m3-site-styles.mjs';

const failed = (bundle) => bundle.laws.filter(({ status }) => status === 'fail').map(({ id }) => id);
const siteRows = (bundle) => bundle.contrast.filter(({ where }) => where.startsWith('site '));
const wallOf = (bundle) => checkPublishWall({ bundle, docId: bundle.doc_id, rev: bundle.rev });
const pairCount = (site) => site.skins.reduce((n, { pairs }) => n + 2 * pairs.length, 0);

/** The judge on a stored failing declaration: contrast fails on that pair alone, under its floor. */
function assertJudgeRefuses(bundle, { name, path, min }) {
  assert.equal(bundle.status, 'fail', name);
  assert.deepEqual(failed(bundle), ['contrast'], name);
  assert.equal(bundle.laws.find(({ id }) => id === 'contrast').measured, 1, `${name}: one pair fails`);
  const under = siteRows(bundle).filter(({ ratio, min: floor }) => ratio < floor);
  assert.deepEqual(under.map(({ where, min: floor }) => [where, floor]), [[`site ${path}`, min]], name);
}

/** A clean Check page on the version the editor shows, and what Publish request says. */
async function checked(editor) {
  const shown = await editor.check();
  assert.match(shown.state, /^Clean/, 'Check page passes the page itself');
  assert.equal(shown.proof, shown.rev, 'the result is for this version');
  assert.ok(shown.publish.length >= 1, 'a Publish request shows');
  return shown;
}
const assertOpen = (shown) => assert.deepEqual(shown.publish.map(({ disabled, title }) => [disabled, title]),
  shown.publish.map(() => [false, '']), 'Publish request is open');
const assertShut = (shown) => assert.deepEqual(shown.publish.map(({ disabled, title }) => [disabled, title]),
  shown.publish.map(() => [true, SITE_STYLES_REFUSED]), 'Publish request stays shut on the site styles');

/** The judge passes a page whose stored declaration passes, grading every declared pair, and the wall opens. */
function assertJudgePasses(judged, siteStyles) {
  const { graded, plain, forwarded } = judged;
  assert.deepEqual(forwarded.site_styles, siteStyles, 'withSiteStyles forwards the stored declaration');
  assert.equal(plain.status, 'pass', 'the page itself passes');
  assert.equal(graded.status, 'pass');
  assert.deepEqual(failed(graded), []);
  const rows = siteRows(graded);
  assert.equal(rows.length, pairCount(siteStyles), 'every declared pair is graded, in light and in dark');
  assert.ok(rows.every(({ ratio, min }) => ratio >= min), JSON.stringify(rows));
  assert.equal(wallOf(graded).allowed, true);
}

test('Site styles refuse failing pairs in Chrome: the editor, Check page, the judge and Publish request', async (t) => {
  let owned;
  try {
    owned = await withSiteStylesEditor(async (editor) => {
      await editor.store(undefined);
      let { shown } = await editor.open();
      assert.equal(Object.hasOwn(shown.section, 'siteStyles'), false, 'the start page declares none');

      await t.test('a declaration at every floor is taken, passes the judge and opens Publish request', async () => {
        const before = (await editor.draft()).rev;
        const set = await editor.set(PASSING);
        assert.deepEqual([set.ok, set.errors], [true, []]);
        assert.notEqual(set.stored.rev, before, 'the edit is saved');
        assert.deepEqual(set.stored.section.siteStyles, PASSING, 'stored exactly');
        assert.deepEqual(set.shown.section.siteStyles, PASSING, 'the editor holds it');
        assertOpen(await checked(editor));
        const judged = await editor.judged();
        assert.deepEqual(judged.plain.laws, await editor.proofLaws(), 'measured as Check page measured it');
        assertJudgePasses(judged, PASSING);
        const rows = siteRows(judged.graded);
        assert.deepEqual(rows.slice(0, 8).map(({ min }) => min), [7, 7, 4.5, 4.5, 3, 3, 3, 3], 'each kind’s floor');
        assert.match((await editor.publish()).next, /ready to publish/);
      });

      await t.test('set-site-styles refuses each pair one step under its floor, in light and in dark', async () => {
        const before = await editor.draft();
        for (const { name, siteStyles, path, min, ratio, words, scheme } of FAILING) {
          assert.ok(ratio < min, `${name}: ${ratio} is under ${min}`);
          const [finding, ...more] = auditSiteStyles(siteStyles).findings;
          assert.deepEqual(more, [], name);
          assert.deepEqual([finding.code, finding.path, finding.min], ['contrast', path, min], name);
          const message = `${words} in ${scheme} is ${finding.ratio}:1 against its background; it needs ${min}:1`;
          assert.equal(finding.message, message);
          const set = await editor.set(siteStyles);
          assert.deepEqual([set.ok, set.errors], [false, [{ code: 'site-styles', message }]], name);
          assert.equal(set.shown.said, message, `${name}: the editor says why`);
          assert.deepEqual(set.stored, before, `${name}: nothing is saved`);
          assert.deepEqual(set.shown.section, before.section, `${name}: the editor keeps the passing declaration`);
        }
      });

      const [fix, value] = /** @type {const} */ (['repaired', PASSING]);
      await t.test(`a stored failing declaration shuts Publish request; ${fix}, it opens; Undo shuts, Redo opens`,
        async () => {
          const failing = FAILING[2];
          await editor.store(failing.siteStyles);
          const { shown: opened } = await editor.open();
          assert.deepEqual(opened.section.siteStyles, failing.siteStyles, 'the editor holds the stored one');
          const shut = await checked(editor);
          assertShut(shut);
          assert.deepEqual(await editor.pressShut(), shut, 'pressing a shut Publish request does nothing');
          assertJudgeRefuses((await editor.judged()).graded, failing);

          const set = await editor.set(value);
          assert.deepEqual([set.ok, set.errors], [true, []], fix);
          assert.deepEqual(set.stored.section.siteStyles, value, fix);
          assertOpen(await checked(editor));
          assertJudgePasses(await editor.judged(), value);
          assert.match((await editor.publish()).next, /ready to publish/);

          const undone = await editor.step('Undo');
          assert.deepEqual(undone.stored.section.siteStyles, failing.siteStyles, 'Undo puts it back exactly');
          assertShut(await checked(editor));
          assertJudgeRefuses((await editor.judged()).graded, failing);

          const redone = await editor.step('Redo');
          assert.deepEqual(redone.stored.section, set.stored.section, 'Redo repeats the fix exactly');
          assertOpen(await checked(editor));
          assert.equal((await editor.judged()).graded.status, 'pass');
          assert.match((await editor.publish()).next, /ready to publish/);
        });
    });
  } finally {
    if (owned) {
      assert.throws(() => process.kill(owned.pid, 0), { code: 'ESRCH' }, 'the owned Chrome is gone');
      assert.equal(await chromeUp(owned.port), false);
      assert.equal(existsSync(profileDir(owned.port)), false, 'its profile is gone');
    }
  }
});
