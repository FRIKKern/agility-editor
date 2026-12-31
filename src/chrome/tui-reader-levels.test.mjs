// What a Terminal reader gets for heading levels and a video: each level its own mark under its words, so a jump
// from level 2 to 4 shows, and a video left out, as Email and /live leave it out, with the difference said once.
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import * as parity from './surface-parity-checks.js';
import { project } from './tui-project.js';

const heading = (/** @type {number} */ level) => ({ id: `h${level}`, type: 'heading', text: `Level ${level}`, level });
const page = (/** @type {any[]} */ blocks) => ({ ...createM1Page(), blocks });
/** @param {string} frame */
const rows = (frame) => frame.split('\n').filter((row) => /^[│┃]/u.test(row)).map((row) => row.slice(1, -1).trim());

test('each heading level draws its own mark at 80 columns, and the frame passes its own check', () => {
  const { panes, blocks, plan } = project(page([1, 2, 3, 4, 5, 6].map(heading)), { cols: 80 }, undefined);
  const frame = renderTuiFrame(panes, { cols: 80, focusId: plan.focusOrder[0] });
  const marks = rows(frame).filter((row) => /^(.)\1{6}$/u.test(row));
  deepEqual(marks, ['═══════', '───────', '┄┄┄┄┄┄┄', '·······', '~~~~~~~', '^^^^^^^']);
  deepEqual(new Set(marks.map(([mark]) => mark)).size, 6, 'no two levels share a mark');
  ok(frame.split('\n').every((row) => [...row].length <= 80));
  deepEqual(validateTuiFrame(frame, 80, { blocks, focusId: plan.focusOrder[0] }), []);
});

test('a video is left out of Terminal, as Email and /live leave it out, and the differences say so once', () => {
  const section = page([{ id: 'intro', type: 'paragraph', text: 'Before the clip.' },
    { id: 'clip', type: 'video', src: 'https://example.test/clip.mp4', title: 'Tour' }]);
  const { panes } = project(section, { cols: 80 }, undefined);
  deepEqual(panes.map(({ id }) => id), ['intro']);
  const shown = rows(renderTuiFrame(panes, { cols: 80 }));
  ok(!shown.some((row) => /Media unavailable|Video|Tour|figure:/u.test(row)), shown.join(' | '));
  const { tui, email } = parity.createSurfaceParity(section)(80);
  deepEqual(tui.differences, [{ blockId: 'clip', message: parity.VIDEO_LEFT_OUT }]);
  deepEqual(parity.VIDEO_LEFT_OUT, 'Left out: a terminal can’t play a video.');
  deepEqual(email.differences.map(({ blockId }) => blockId), ['clip'], 'Email says it leaves the video out too');
});
