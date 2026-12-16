// scripts/gen.mjs draws the adaptive roadmap and both README themes from docs/roadmap.json.
// A met criterion needs a proof file. The docs-gen check compares all three pictures byte for byte.
//   node scripts/roadmap.mjs      write docs/brand/roadmap.svg
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DOG, HURDLE, TICK, stitches, word } from './lib/stitches.mjs';

export const DATA = 'docs/roadmap.json';
export const PICTURE = 'docs/brand/roadmap.svg';

/** The milestones with their counts and states, and every problem with the data. @param {string} root */
export function readRoadmap(root) {
  const problems = [];
  const file = join(root, DATA);
  const raw = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const list = Array.isArray(raw.milestones) ? raw.milestones : [];
  if (!list.length) problems.push(`${DATA}: no milestones`);
  const milestones = list.map((m, i) => {
    if (m.id !== `M${i}`) problems.push(`${DATA}: milestone ${i + 1} is ${m.id}, want M${i}`);
    if (!m.name) problems.push(`${DATA}: ${m.id} has no name`);
    const criteria = Array.isArray(m.criteria) ? m.criteria : [];
    if (!criteria.length) problems.push(`${DATA}: ${m.id} has no criteria`);
    for (const c of criteria) {
      if (typeof c.met !== 'boolean') problems.push(`${DATA}: ${m.id}: "${c.text}" has no met true or false`);
      if (c.met && !(typeof c.proof === 'string' && existsSync(join(root, c.proof))))
        problems.push(`${DATA}: ${m.id}: "${c.text}" is met without a proof file in this repo`);
      if (c.met && c.waits) problems.push(`${DATA}: ${m.id}: "${c.text}" is met but still waits`);
    }
    const met = criteria.filter((c) => c.met === true).length;
    const waits = criteria.filter((c) => !c.met && c.waits);
    return { id: m.id, name: String(m.name ?? ''), total: criteria.length, met, waits, criteria };
  });
  const current = milestones.findIndex((m) => m.met < m.total);
  milestones.forEach((m, i) => {
    m.state = m.total && m.met === m.total ? 'done' : i === current || m.met ? 'moving' : 'not started';
  });
  return { milestones, current, problems };
}

const W = 1000, H = 390, TRACK = 178, STEP = 142, X0 = 72, CARD = 132, TOP = 222;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const x = (i) => X0 + STEP * i;

/** A box with knit (stepped) corners, outlined `t` units thick, as path data. */
function knitBox(x0, y0, w, h, t) {
  const ring = (a, b, c, d, s) => `M${a + s} ${b}h${c - 2 * s}v${s}h${s}v${d - 2 * s}h-${s}v${s}h-${c - 2 * s}`
    + `v-${s}h-${s}v-${d - 2 * s}h${s}z`;
  return ring(x0, y0, w, h, 2 * t) + ring(x0 + t, y0 + t, w - 2 * t, h - 2 * t, 2 * t);
}
/** A filled box with knit corners. */
const knitFill = (x0, y0, w, h, s) =>
  `M${x0 + s} ${y0}h${w - 2 * s}v${s}h${s}v${h - 2 * s}h-${s}v${s}h-${w - 2 * s}v-${s}h-${s}v-${h - 2 * s}h${s}z`;

/** The name broken into lines of at most `n` characters. @param {string} s @param {number} n */
function wrap(s, n) {
  const lines = [''];
  for (const w of s.split(' ')) {
    const last = lines[lines.length - 1];
    if (last && (last + ' ' + w).length > n) lines.push(w);
    else lines[lines.length - 1] = last ? `${last} ${w}` : w;
  }
  return lines;
}

/** The ids of the milestones in `state`, unbroken runs as one range: "M4 to M6", "M4 and M6", "M2, and M4 to M6".
 * @param {{ id: string, state: string }[]} ms @param {string} state */
function ids(ms, state) {
  /** @type {string[][]} */
  const runs = [];
  ms.forEach((m, i) => {
    if (m.state !== state) return;
    if (i && ms[i - 1].state === state) runs[runs.length - 1][1] = m.id;
    else runs.push([m.id, m.id]);
  });
  const words = runs.map(([a, b]) => (a === b ? a : `${a} to ${b}`));
  if (words.length < 2) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')}${words.length > 2 ? ',' : ''} and ${words.at(-1)}`;
}

/** The summary in words, for the title and description. */
export function summary(r) {
  const { milestones: ms, current } = r;
  const done = ms.filter((m) => m.state === 'done').length;
  const parts = [`${done} of ${ms.length} milestones done.`];
  for (const m of ms.filter((m) => m.state === 'moving')) {
    const waits = m.waits.length ? `; waiting on ${m.waits.map((c) => `${c.waits} (${c.text})`).join(', ')}` : '';
    parts.push(`${m.id}, ${m.name}, is moving: ${m.met} of ${m.total} criteria met${waits}.`);
  }
  const later = ids(ms, 'not started');
  if (later) parts.push(`${later} not started.`);
  if (current >= 0) parts.push(`The dog jumps at ${ms[current].id}.`);
  return parts.join(' ');
}

const PALETTE = {
  light: 'svg{--paper:#faf8f4;--ink:#1c1917;--soft:#61584f;--faint:#a3998e;--rose:#e5577a}',
  dark: 'svg{--paper:#141210;--ink:#f3eee4;--soft:#a69e94;--faint:#675f57;--rose:#e5577a}',
  auto: `
svg{--paper:#ffffff;--ink:#09090b;--soft:#3f3f46;--faint:#8a8a94;--rose:#e5577a}
@media (prefers-color-scheme: dark){svg{--paper:#09090b;--ink:#f2f2f2;--soft:#b4b4bc;--faint:#6e6e78}}`,
};

const STYLE = `
.p{fill:var(--paper)}.i{fill:var(--ink)}.s{fill:var(--soft)}.f{fill:var(--faint)}.r{fill:var(--rose)}
text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;fill:var(--ink)}
.pulse{transform-box:fill-box;transform-origin:center;animation:pulse 2.4s steps(6,end) infinite}
@keyframes pulse{0%{transform:scale(1);opacity:.7}100%{transform:scale(1.7);opacity:0}}
.fa{animation:fa .5s steps(1,end) infinite}.fb{opacity:0;animation:fb .5s steps(1,end) infinite}
@keyframes fa{0%{opacity:1}50%{opacity:0}}@keyframes fb{0%{opacity:0}50%{opacity:1}}
@media (prefers-reduced-motion: reduce){.pulse,.fa,.fb{animation:none}.pulse{opacity:.5}.fb{opacity:0}}
`;

function card(m, i) {
  const cx = x(i), x0 = cx - CARD / 2, y0 = TOP, h = 150, now = m.state === 'moving';
  const ink = m.state === 'not started' ? 'f' : 'i';
  const out = [`<path class="${ink}" fill-rule="evenodd" d="${knitBox(x0, y0, CARD, h, now ? 3 : 2)}"/>`];
  out.push(`<path class="i" d="${stitches(word(m.id), x0 + 12, y0 + 14, 2)}"/>`);
  out.push(`<text x="${x0 + CARD - 12}" y="${y0 + 30}" font-size="13" text-anchor="end" class="s">${m.state}</text>`);
  wrap(m.name, 14).slice(0, 2).forEach((l, k) => out.push(
    `<text x="${x0 + 12}" y="${y0 + 60 + k * 18}" font-size="14" font-weight="700">${esc(l)}</text>`));
  let boxes = '', rings = '';
  m.criteria.forEach((c, k) => {
    const bx = x0 + 12 + k * 12, by = y0 + 92;
    if (c.met) boxes += `M${bx} ${by}h8v8h-8z`;
    else rings += `M${bx} ${by}h8v8h-8zM${bx + 2} ${by + 2}v4h4v-4z`;
  });
  if (boxes) out.push(`<path class="i" d="${boxes}"/>`);
  if (rings) out.push(`<path class="f" fill-rule="evenodd" d="${rings}"/>`);
  out.push(`<text x="${x0 + 12}" y="${y0 + 122}" font-size="13" class="s">${m.met} of ${m.total} met</text>`);
  if (m.waits.length) out.push(`<text x="${x0 + 12}" y="${y0 + 139}" font-size="13" class="s">`
    + `waits on ${esc([...new Set(m.waits.map((c) => c.waits))].join(', '))}</text>`);
  return `<g data-milestone="${m.id}">${out.join('')}</g>`;
}

function node(m, i) {
  const cx = x(i), s = 26, n0 = cx - s / 2, y0 = TRACK - s / 2;
  if (m.state === 'done') return `<path class="i" d="${knitFill(n0, y0, s, s, 3)}"/>`
    + `<path class="p" d="${stitches(TICK, cx - 7, TRACK - 6, 2)}"/>`;
  const ring = (cls, t, d = 0) =>
    `<path class="${cls}" fill-rule="evenodd" d="${knitBox(n0 - d, y0 - d, s + 2 * d, s + 2 * d, t)}"/>`;
  const fill = `<path class="p" d="${knitFill(n0, y0, s, s, 3)}"/>`;
  const dot = `<path class="i" d="M${cx - 4} ${TRACK - 4}h8v8h-8z"/>`;
  if (m.state === 'moving') return ring('r pulse', 3, 4) + fill + ring('i', 3) + dot;
  return fill + ring('f', 2);
}

/** The track between milestone i and i + 1: solid ink as far as milestone i's criteria are met, stitches beyond. */
function track(m, i) {
  const a = x(i) + 17, b = x(i + 1) - 17, solid = Math.round(((b - a) * m.met) / (m.total || 1));
  let d = solid ? `M${a} ${TRACK - 2}h${solid}v4h-${solid}z` : '', f = '';
  for (let p = a + solid + 4; p + 6 <= b; p += 12) f += `M${p} ${TRACK - 2}h6v4h-6z`;
  return (d ? `<path class="i" d="${d}"/>` : '') + (f ? `<path class="f" d="${f}"/>` : '');
}

// Reuse the house mark's sprint, jump and reduced-motion pose without its square background.
function readmeDog(left) {
  const mark = readFileSync(new URL('../docs/brand/mark.svg', import.meta.url), 'utf8');
  const style = mark.match(/<style>[\s\S]*?<\/style>/)?.[0];
  const frames = mark.match(/<g class="f\d+">[\s\S]*?<\/g>/g);
  if (!style || frames?.length !== 17) throw new Error('Expected the animation and 17 frames in mark.svg');
  const art = frames.join('\n').replaceAll('#f3eee4', 'var(--ink)').replaceAll('#b89c94', 'var(--soft)');
  return `<g aria-hidden="true" transform="translate(${left} ${TRACK - 108}) scale(3)">${style}\n${art}</g>`;
}

/** The dog advances along the track as criteria are met. */
function dog(r, theme) {
  if (r.current < 0) return '';
  const m = r.milestones[r.current], s = 3, w = (theme === 'auto' ? DOG[0].length : 35) * s;
  const nose = x(r.current) + 17 + Math.round(((STEP - 34) * m.met) / (m.total || 1));
  const left = Math.min(W - 8 - w, Math.max(8, nose - w)), top = TRACK - 2 - 18 * s;
  if (theme !== 'auto') return readmeDog(left);
  const frame = (dy, cls) => `<g class="${cls}"><path class="i" d="${stitches(DOG, left, top + dy, s)}"/>`
    + `<path class="r" d="${stitches(DOG, left, top + dy, s, 'o')}"/></g>`;
  return `<path class="i" d="${stitches(HURDLE, left + 3 * s, top + 11 * s, s)}"/>` + frame(0, 'fa') + frame(-s, 'fb');
}

/** The picture. @param {string} root @param {keyof typeof PALETTE} [theme] */
export function roadmap(root, theme = 'auto') {
  const r = readRoadmap(root);
  if (r.problems.length) throw new Error(r.problems.join('; '));
  const ms = r.milestones, done = ms.filter((m) => m.state === 'done').length;
  const met = ms.reduce((n, m) => n + m.met, 0), all = ms.reduce((n, m) => n + m.total, 0);
  const counts = ms.map((m) => `${m.id} ${m.met}/${m.total}`).join(' · ');
  // README images share an 830 px viewport. Keep the original stitch coordinates inside it.
  const readme = theme !== 'auto';
  const viewport = readme ? '0 0 830 324' : `0 0 ${W} ${H}`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${viewport}"`
      + ` shape-rendering="crispEdges" role="img" aria-labelledby="t d">`,
    `<title id="t">Agility roadmap</title>`,
    `<desc id="d">${esc(summary(r))} ${counts} · ${met}/${all} criteria met.</desc>`,
    ...(readme ? [`<svg viewBox="0 0 ${W} ${H}">`] : []),
    `<style>${PALETTE[theme]}${STYLE}</style>`,
    `<path class="p" d="${knitFill(0, 0, W, H, 4)}"/>`,
    `<path class="i" fill-rule="evenodd" d="${knitBox(0, 0, W, H, 2)}"/>`,
    `<text x="40" y="58" font-size="28" font-weight="700">Roadmap</text>`,
    `<text x="40" y="86" font-size="15" class="s">Drawn from docs/roadmap.json:`
      + ' a criterion counts only with its proof.</text>',
    `<text x="${W - 40}" y="58" font-size="28" font-weight="700" text-anchor="end">${done} of ${ms.length}</text>`,
    `<text x="${W - 40}" y="86" font-size="15" class="s" text-anchor="end">milestones done</text>`,
    `<text x="${W - 210}" y="58" font-size="28" font-weight="700" text-anchor="end">${met} of ${all}</text>`,
    `<text x="${W - 210}" y="86" font-size="15" class="s" text-anchor="end">criteria met</text>`,
    ...ms.slice(0, -1).map(track),
    ...ms.map(node),
    dog(r, theme),
    ...ms.map(card),
    ...(readme ? ['</svg>'] : []),
    '</svg>',
    '',
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  writeFileSync(join(root, PICTURE), roadmap(root));
  console.log(`roadmap: wrote ${PICTURE}`);
}
