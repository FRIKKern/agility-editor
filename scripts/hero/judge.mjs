import { TICK } from '../lib/stitches.mjs';
import { T, box, glyph, group, rect, repeat, show, text, track } from './drawing.mjs';

const shield = ['....####....', '..########..', '##........##', '##........##', '##.....#..##',
  '##....##..##', '##.#.##...##', '.#.###....#.', '.##.#....##.', '..##....##..', '...##..##...', '....####....'];
const arc = ['..####..', '.######.', '##....##', '......##', '........', '........', '........', '........'];

// A single slot in the ledger. Switch the waiting square to a turning quarter, then sew a check
// from left to right in 2 px columns. Every glyph has the same 16 px cell.
function check(x, y, start, done) {
  const spinner = track([[0, 'transform:rotate(0deg)'],
    [start, 'transform:rotate(0deg)', `steps(${Math.ceil((done - start) * 7)},end)`],
    [done, `transform:rotate(${Math.ceil((done - start) * 7) * 90}deg)`]], glyph(arc, -8, -8, 'ink'));
  const stitch = repeat(7, (col) => {
    const slice = TICK.map((row) => row[col]);
    return show(done + col * .036, T.reset, glyph(slice, x - 7 + col * 2, y - 6, 'ok'));
  });
  return show(0, start, box(x - 7, y - 7, 14, 14, 'paper', 'faint'))
    + show(start, done, group(x, y, spinner)) + stitch
    + show(T.reset, T.end, box(x - 7, y - 7, 14, 14, 'paper', 'faint'));
}

// Two pinned arrangements of the same image, title, paragraph and action.
function thumbnail(x, y, phone) {
  const w = phone ? 50 : 122, h = phone ? 86 : 72;
  const banner = phone ? 36 : 38;
  const frame = box(x + 2, y + 2, w, h, 'line') + box(x, y, w, h, 'paper', 'edge');
  const art = `<svg x="${x + 6}" y="${y + 6}" width="${w - 12}" height="${banner}" `
    + 'viewBox="52 7 200 80" preserveAspectRatio="xMidYMid slice"><use href="#garden"/></svg>';
  const title = rect(x + 6, y + 50, phone ? 26 : 42, 4, 'ink');
  const copy = rect(x + 6, y + 58, phone ? 38 : 62, 2, 'faint')
    + (phone ? rect(x + 6, y + 62, 32, 2, 'faint') : '');
  const action = phone ? rect(x + 6, y + 70, 24, 8, 'ink') : rect(x + 86, y + 50, 30, 10, 'ink');
  return frame + art + title + copy + action;
}

function seal() {
  const blank = box(566, 428, 228, 42, 'soft', 'line');
  const waiting = blank + text(680, 454, 'Ready to check', 15, 550, 'muted', 'middle');
  const working = blank + text(680, 454, 'Checking page', 15, 550, 'ink', 'middle');
  const signed = box(566, 428, 228, 42, 'stamp') + glyph(TICK, 608, 440, 'paper', 3)
    + text(640, 455, 'Proof signed', 16, 650, 'paper');
  return show(0, T.check, waiting) + show(T.check, T.sign, working)
    + show(T.sign, T.reset, track([[0, 'transform:translateY(6px)'],
      [T.sign, 'transform:translateY(6px)', 'steps(3,end)'], [T.sign + .15, 'transform:translateY(0px)']], signed))
    + show(T.reset, T.end, waiting);
}

export function judge() {
  const widths = [320, 480, 768, 1280, 1440];
  const ruler = widths.map((width, i) => {
    const x = 584 + 48 * i;
    return text(x, 234, width, 12, 550, 'muted', 'middle')
      + check(x, 254, T.widths[i - 1] ?? T.check, T.widths[i]);
  }).join('');
  const row = (y, label, begin, end) => check(576, y, begin, end) + text(598, y + 5, label, 15);
  return glyph(shield, 566, 30) + text(598, 47, 'Judge', 16, 680)
    + box(676, 28, 118, 28, 'soft', 'line') + text(735, 46, 'Contract B 0.2', 12, 550, 'ink', 'middle')
    + text(566, 105, 'Canvas vs. live', 16, 650) + text(794, 104, '5 widths', 12, 500, 'muted', 'end')
    + thumbnail(580, 132, false) + thumbnail(728, 118, true) + ruler
    + rect(566, 276, 228, 1, 'line')
    + row(298, 'Layout', T.widths[4], T.drift)
    + show(T.drift, T.reset, text(794, 303, '0 px drift', 15, 650, 'stamp', 'end'))
    + row(330, 'Reading order', T.drift, T.order) + row(362, 'Contrast', T.order, T.contrast)
    + rect(566, 382, 228, 1, 'line') + text(566, 405, 'CI', 12, 650, 'muted')
    + glyph(TICK, 598, 395, 'ok') + text(622, 406, '393/393 sections', 15, 600) + seal();
}
