import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { resolvePlaces } from '../../src/canvas/frames.js';
import { proofIssueList } from '../../src/core/proof-issues.js';
import { createM1Page } from '../../src/model/m1-page.js';
import { LARGE_LAW, largeTextFindings, withLargeText } from './large-text.mjs';

const section = createM1Page();
const GAP = 16;

/** A synthetic 200 % measurement at one width: the frame's tracks, and each block's cell as `placed` places it. */
function measured(width, frame, placed = frame, root = 32) {
  const cols = frame === 'wide' ? 24 : 8;
  const track = (width - 16 - GAP * (cols - 1)) / cols;
  const places = resolvePlaces(section, placed);
  const boxes = section.blocks.map(({ id }) => {
    const [, left, , right] = places[id].area;
    const cell = track * (right - left) + GAP * (right - left - 1);
    return { block: id, x: 8 + (left - 1) * (track + GAP), y: 0, w: cell - 26, h: 100, content_w: cell - 26,
      content_h: 100, cell_w: cell };
  });
  return { viewport: { w: width, h: 900 }, scroll_w: width, root_px: root, boxes, sections: {},
    columns: { [section.id]: { tracks: Array(cols).fill(track), gap: GAP } } };
}
const snapshot = (at960, at1544) => ({ frames: { large: { 960: at960, 1544: at1544 } } });

test('blocks in their frame columns at 200 % text are no finding; the law passes and the bundle is unchanged', () => {
  const findings = largeTextFindings(snapshot(measured(960, 'compact'), measured(1544, 'wide')), section);
  deepEqual(findings, []);
  const bundle = withLargeText({ status: 'pass', laws: [] }, findings);
  deepEqual(bundle, { status: 'pass', laws: [{ id: LARGE_LAW, status: 'pass', measured: 0, threshold: 0 }] });
});

test("Compact's places in Wide's 24 columns (#541) squeeze the heading and paragraph, and block publishing", () => {
  const findings = largeTextFindings(snapshot(measured(960, 'compact'), measured(1544, 'wide', 'compact')), section);
  deepEqual(findings.map(({ kind, blockId, widths }) => [kind, blockId, widths]),
    [['squeezed', 'h1', [1544]], ['squeezed', 'p1', [1544]]]);
  const [{ drawn, span }] = findings;
  equal(drawn < span * 0.9, true, `${drawn} of ${span}`);
  const bundle = withLargeText({ status: 'pass', laws: [] }, findings);
  equal(bundle.status, 'fail');
  deepEqual(bundle.laws, [{ id: LARGE_LAW, status: 'fail', measured: 2, threshold: 0 }]);
  const [heading] = proofIssueList(bundle.laws, findings, section.blocks);
  equal(heading.blockId, 'h1');
  equal(heading.text, `Heading “Hero” is squeezed to ${drawn} of its ${span} px at 200 % text, 1544 px wide. `
    + 'Readers who enlarge their text get a narrow strip.');
});

test('words past their block, sideways scroll and a cell under one column are found; a text size that did not take '
  + 'is not a pass', () => {
  const wide = measured(1544, 'wide');
  wide.boxes[0].content_w = wide.boxes[0].w + 40;
  const compact = measured(960, 'compact');
  compact.scroll_w = 1000;
  compact.boxes[3].w = 1000;
  compact.boxes[3].cell_w = 20;
  const kinds = largeTextFindings(snapshot(compact, wide), section).map(({ kind, blockId }) => `${kind} ${blockId}`);
  deepEqual(kinds, ['sideways a1', 'squeezed a1', 'clipped h1']);
  const unset = largeTextFindings(snapshot(measured(960, 'compact', 'compact', 16), wide), section);
  deepEqual(unset.map(({ kind, widths }) => [kind, widths]), [['unmeasured', [960]], ['clipped', [1544]]]);
  deepEqual(largeTextFindings({}, section).map(({ kind, widths }) => [kind, widths]), [['unmeasured', [960, 1544]]]);
  const note = { block: 'live-empty', x: 0, y: 0, w: 900, h: 100, content_w: 900, content_h: 100, cell_w: 900 };
  const empty = (width) => ({ viewport: { w: width, h: 900 }, scroll_w: width, root_px: 32, boxes: [note],
    sections: {}, columns: {} });
  deepEqual(largeTextFindings(snapshot(empty(960), empty(1544)), section), [], 'the empty page has no columns to fill');
  const text = proofIssueList([{ id: LARGE_LAW, status: 'fail', measured: 1 }], [unset[0]], section.blocks);
  deepEqual(text, [{ text: 'The page couldn’t be measured at 200 % text, 960 px wide, so the check can’t vouch for '
    + 'it. Check the page again.', name: '' }]);
});
