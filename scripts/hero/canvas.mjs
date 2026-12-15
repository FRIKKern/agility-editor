import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DOG } from '../lib/stitches.mjs';
import { T, box, columns, glide, glyph, group, move, path, rect, repeat, show, text, track } from './drawing.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

// Reuse the garden's stitches. Maske walks to the flower, sniffs it and wags at the seal. The scene is
// also the proof thumbnails' source. Namespace every paint server so the automatic theme can carry both.
export function garden(theme) {
  const art = readFileSync(new URL(`../../docs/brand/park-${theme}.svg`, import.meta.url), 'utf8');
  const dom = new JSDOM(art, { contentType: 'image/svg+xml' });
  const doc = dom.window.document;
  const scene = doc.querySelector('g[clip-path="url(#park)"]');
  scene.querySelectorAll('.motion,.walker,.maske').forEach((node) => node.remove());
  const pose = (name) => doc.getElementById(`maske-${name}`).innerHTML;
  const start = T.check + .36, stop = start + 3.6;
  const walk = ['a', 'b', 'c', 'd'].map((letter, i) => {
    const times = [[0, 'opacity:0']];
    for (let j = i; j < 36; j += 4) {
      times.push([start + j / 10, 'opacity:1'], [start + (j + 1) / 10, 'opacity:0']);
    }
    return track(times, pose(`stride-${letter}`));
  }).join('');
  const dog = show(0, start, pose('stand')) + walk + show(stop, stop + .6, pose('stand'))
    + show(stop + .6, stop + 1.46, pose('sniff')) + show(stop + 1.46, T.sign, pose('sit'))
    + show(T.sign, T.sign + .22, pose('wag')) + show(T.sign + .22, T.sign + .42, pose('sit'))
    + show(T.sign + .42, T.sign + .64, pose('wag')) + show(T.sign + .64, T.reset, pose('sit'))
    + show(T.reset, T.end, pose('stand'));
  const route = track([[0, move(76)], [start, move(76), 'steps(90,end)'], [stop, move(166)],
    [T.reset, move(76)]], dog);
  const background = scene.innerHTML.replaceAll('id="', `id="${theme}-`).replaceAll('url(#', `url(#${theme}-`);
  dom.window.close();
  const themed = (body) => `<g class="${theme}">${body}</g>`;
  return { background: themed(background), maske: themed(group(0, 66, route)) };
}

const monitor = ['#########', '#.......#', '#.......#', '#.......#', '#.......#', '#########', '....#....',
  '..#####..'];
const phone = ['######', '#....#', '#....#', '#....#', '#....#', '#....#', '#.##.#', '######'];
const plus = ['...#...', '...#...', '...#...', '#######', '...#...', '...#...', '...#...'];
const arrow = ['....#...', '.....#..', '......#.', '########', '......#.', '.....#..', '....#...'];

function tools() {
  return glyph(DOG, 34, 35, 'ink', 1) + rect(61, 41, 2, 2, 'rose') + text(74, 47, 'Agility', 16, 680)
    + rect(148, 30, 1, 24, 'line') + text(170, 47, 'Web', 14, 650) + rect(168, 67, 34, 3, 'ink')
    + text(224, 47, 'Email', 14, 500, 'muted') + text(282, 47, 'Terminal', 14, 500, 'muted')
    + box(404, 24, 114, 36, 'ink')
    + show(T.check - .16, T.check, box(404, 24, 114, 36, 'muted'))
    + text(461, 47, 'Check page', 14, 620, 'paper', 'middle')
    + box(38, 84, 88, 30, 'soft', 'edge') + glyph(monitor, 50, 91) + text(76, 104, 'Wide', 14, 600)
    + glyph(phone, 146, 91, 'muted') + text(166, 104, 'Phone', 14, 500, 'muted')
    + glyph(plus, 428, 92) + text(452, 104, 'Add block', 14, 550);
}

function key(x, name, w, label, times) {
  const state = (down) => {
    const bg = down ? 'ink' : 'paper', fg = down ? 'paper' : 'ink';
    return box(x, 436, w, 28, bg, down ? 'ink' : 'edge') + text(x + w / 2, 455, name, 14, 600, fg, 'middle')
      + box(x + w + 4, 436, 32, 28, bg, down ? 'ink' : 'edge') + glyph(arrow, x + w + 12, 443, fg);
  };
  const points = [[0, move(0)]];
  for (const at of times) points.push([at - .06, move(0, 2)], [at + .28, move(0)]);
  return box(x, 438, w, 28, 'edge') + box(x + w + 4, 438, 32, 28, 'edge')
    + track(points, state(false) + times.map((at) => show(at - .06, at + .28, state(true))).join(''))
    + text(x + w + 46, 455, label);
}

// The image starts two tracks to the left of the title and two tracks short. Crop at the right handle,
// keeping the same focal point in view. The guide spans the gap down to the matching edge of the text.
function figure(maske) {
  const handle = (x, y) => rect(x - 5, y - 5, 10, 10, 'focus') + rect(x - 3, y - 3, 6, 6, 'paper');
  const edge = (x) => rect(x - 1, 166, 2, 160, 'focus') + handle(x, 166) + handle(x, 326)
    + rect(x - 3, 236, 6, 20, 'focus') + rect(x - 1, 238, 2, 16, 'paper');
  const crop = columns(T.resize, (id) => `<rect class="${id}" x="-2" y="166" width="400" height="160"/>`);
  const art = `<clipPath id="image">${crop}</clipPath><g clip-path="url(#image)">`
    + '<svg x="38" y="166" width="400" height="160" viewBox="52 7 200 80">'
    + `<use href="#garden"/>${maske}</svg></g>`;
  const bar = rect(38, 165, 320, 2, 'focus') + rect(38, 325, 320, 2, 'focus');
  const right = columns(T.resize, edge(398));
  const badge = box(38, 130, 136, 24, 'ink') + text(48, 147, 'Image', 14, 600, 'paper')
    + rect(100, 135, 1, 14, 'faint') + text(108, 146, 'doc.hero', 12, 500, 'paper');
  const gap = (n) => text(478, 146, `${n} px`, 12, 650, n ? 'muted' : 'focus', 'end');
  const measure = show(0, T.move[0], gap(80)) + show(T.move[0] + .2, T.move[1], gap(60))
    + show(T.move[1] + .2, T.resize[0], gap(40)) + show(T.resize[0] + .2, T.resize[1], gap(20))
    + show(T.resize[1] + .2, T.reset, gap(0)) + show(T.reset + .26, T.end, gap(80));
  const under = box(78, 328, 400, 60, 'paper');
  const guides = show(T.move[1] + .2, T.reset, rect(77, 331, 2, 52, 'focus'))
    + show(T.resize[1] + .2, T.reset, rect(477, 331, 2, 52, 'focus'));
  return under + guides + text(410, 146, 'Right gap', 12, 500, 'muted', 'end') + measure
    + columns(T.move, badge + art + bar + columns(T.resize, group(40, 0, bar))
      + edge(38) + right);
}

function pointer() {
  const tip = ['##...........', '###..........', '#..#.........', '#...#........', '#....#.......',
    '#.....#......', '#......#.....', '#.......#....', '#........#...', '#.........#..', '#.....######.',
    '#..##..#.....', '#.#.#..#.....', '##...#..#....', '.....#..#....', '......##.....'];
  const fill = path('M2 4v21l6 -6h11zM8 18l5 12 3 -1 -5 -11z', 'paper');
  const pts = [[0, move(352, 288)], [5.8, move(352, 288), glide], [6.08, move(394, 144), glide],
    [6.36, move(496, 48)], [6.9, move(496, 48), glide], [7.18, move(530, 100)]];
  return show(5.8, 7.18, track(pts, fill + glyph(tip, 0, 0)));
}

export function canvas(maske) {
  return tools() + rect(15, 124, 529, 288, 'soft') + box(28, 124, 500, 276, 'paper', 'line')
    + repeat(25, (i) => rect(38 + i * 20, 156, 1, 232, 'grid'))
    + figure(maske) + text(90, 354, 'Kyoto in bloom', 16, 690)
    + text(90, 378, 'A walk beneath the cherry trees.', 14, 450)
    + box(342, 344, 124, 36, 'ink') + text(354, 367, 'Plan a visit', 14, 560, 'paper')
    + glyph(arrow, 438, 355, 'paper') + rect(15, 412, 529, 1, 'line')
    + key(38, 'Alt', 40, 'Move', T.move) + key(190, 'Shift', 52, 'Resize', T.resize)
    + text(518, 454, '24 columns', 12, 550, 'muted', 'end') + pointer();
}
