// The page judge: a separate grader that proves a page holds before it may
// publish. judge(snapshot) is pure: it reads a recorded measurement (boxes per
// frame and width, content sizes, sections, headings, colour pairs; no browser)
// and returns a proof bundle shaped by proof-bundle.schema.json. Live measurements
// use frames. The matching canvas measurements use canvas_frames. A snapshot that
// declares site_styles has every declared pair graded too (lib/site-styles.mjs).
//
// CLI: node judge.mjs [mutations-dir] checks the seeded faults: clean/ must
// pass, every other folder must fail exactly the law it is named after, and a
// folder with no mutations exits 1.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { contrastRatio, hexColour } from './lib/colour.mjs';
import { verifyParity } from './lib/parity.mjs';
import { validateSiteStyles } from './lib/site-styles.mjs';

export { contrastRatio, hexColour };

export const JUDGE_VERSION = '0.1.0';
export const LAWS = [
  'clipped-text', 'overlap', 'horizontal-scroll', 'skipped-heading-level', 'contrast',
  'focal-outside-crop', 'missing-alt', 'empty-heading', 'reading-order', 'box-outside-section', 'incomplete',
];
const NARROW = 320;

const inside = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const contains = (r, b) => b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h;
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const isText = (b) => b.kind === 'heading' || b.kind === 'text';

export function judge(snapshot, { now = snapshot.measured_at } = {}) {
  const blocks = new Map(snapshot.blocks.map((b) => [b.id, b]));
  const pinnedTo = (a, b) => (blocks.get(a)?.pinned_with ?? []).includes(b);
  const pinned = (a, b) => pinnedTo(a, b) || pinnedTo(b, a);
  const count = Object.fromEntries(LAWS.map((id) => [id, 0]));
  const parity = verifyParity(snapshot.canvas_frames, snapshot.frames);
  if (!parity.complete) count.incomplete += 1;
  const boxes = {};
  let narrowSeen = false;

  for (const [frame, widths] of Object.entries(snapshot.frames ?? {})) {
    boxes[frame] = {};
    for (const [width, m] of Object.entries(widths ?? {})) {
      if (!m) continue;
      boxes[frame][width] = (m.boxes ?? []).map(({ block, x, y, w, h }) => ({ block, x, y, w, h }));
      if (Number(width) === NARROW) narrowSeen = true;
      // Sideways scroll at any measured width fails, not only at the narrow one.
      if (!Number.isFinite(m.scroll_w)) count.incomplete += 1;
      else if (m.scroll_w > Number(width)) count['horizontal-scroll'] += 1;
      if (!Array.isArray(m.boxes) || !m.boxes.length || !m.sections) count.incomplete += 1;
      const here = new Set((m.boxes ?? []).map((b) => b.block));
      for (const b of snapshot.blocks) if (!here.has(b.id)) count.incomplete += 1;
      (m.boxes ?? []).forEach((box, i) => {
        const measured = ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(box[k])) && box.w >= 0 && box.h >= 0;
        if (!measured || !blocks.has(box.block)) count.incomplete += 1;
        const block = blocks.get(box.block) ?? {};
        if (isText(block) && !(Number.isFinite(box.content_w) && Number.isFinite(box.content_h))) count.incomplete += 1;
        if (block.focal && !box.crop) count.incomplete += 1;
        if (box.content_w > box.w || box.content_h > box.h) count['clipped-text'] += 1;
        const section = m.sections?.[block.section];
        if (!section || !contains(section, box)) count['box-outside-section'] += 1;
        if (block.focal && box.crop && !inside(block.focal, box.crop)) count['focal-outside-crop'] += 1;
        for (const other of (m.boxes ?? []).slice(i + 1)) {
          if (!pinned(box.block, other.block) && overlaps(box, other)) count.overlap += 1;
        }
      });
    }
  }
  const colors = snapshot.colors ?? [];
  const textBlocks = snapshot.blocks.filter(isText);
  const colorBlocks = new Set(colors.map(({ where }) => where));
  for (const block of textBlocks) if (!colorBlocks.has(block.id)) count.incomplete += 1;
  if (!colors.length && !textBlocks.length) count.incomplete += 1;
  // No 320 px measurement means the narrow law was never checked: that fails.
  if (!narrowSeen) count['horizontal-scroll'] += 1;

  const headings = snapshot.blocks.filter((b) => b.kind === 'heading');
  let previous = 0;
  for (const h of headings) {
    if (!Number.isInteger(h.level) || h.level < 1 || h.level > 6) { count.incomplete += 1; continue; }
    if (h.level > previous + 1) count['skipped-heading-level'] += 1;
    if (!/[\p{L}\p{N}]/u.test(String(h.text ?? ''))) count['empty-heading'] += 1;
    previous = h.level;
  }
  for (const b of snapshot.blocks) {
    const hasAlt = /[\p{L}\p{N}]/u.test(String(b.alt ?? ''));
    if (b.kind === 'image' && b.decorative !== true && !hasAlt) count['missing-alt'] += 1;
  }
  const reading = snapshot.reading_order ?? [];
  const order = snapshot.blocks.map((b) => b.id);
  if (reading.length !== order.length || reading.some((id, i) => id !== order[i])) count['reading-order'] += 1;

  // The owner's bar is AAA: 7:1 for text, 4.5:1 for large text, unless a pair names its own (higher) bar.
  const contrast = colors.flatMap(({ fg, bg, where, large, min: own }) => {
    if (!hexColour(fg) || !hexColour(bg)) { count.incomplete += 1; return []; }
    const ratio = contrastRatio(fg, bg);
    const min = Math.max(own ?? 0, large ? 4.5 : 7);
    if (ratio < min) count.contrast += 1;
    return [{ fg, bg, ratio: Math.round(ratio * 100) / 100, min, where: String(where ?? '') }];
  });
  // Site styles refuse failing pairs: a declared pair below its floor in either scheme fails contrast, and a
  // declaration the judge cannot grade is incomplete. A snapshot that declares no site styles is judged as before.
  // Each graded pair is listed, its ratio rounded down so a refused pair never reads as reaching its floor.
  if (Object.hasOwn(snapshot, 'site_styles')) {
    const site = validateSiteStyles(snapshot.site_styles);
    for (const { code } of site.failures) count[code === 'contrast' ? 'contrast' : 'incomplete'] += 1;
    for (const { path, fg, bg, ratio, min } of site.pairs) {
      if (ratio !== null) contrast.push({ fg, bg, ratio: Math.floor(ratio * 100) / 100, min, where: `site ${path}` });
    }
  }

  const laws = LAWS.map((id) => ({ id, status: count[id] ? 'fail' : 'pass', measured: count[id], threshold: 0 }));
  return {
    doc_id: snapshot.doc_id,
    rev: snapshot.rev,
    judge_version: JUDGE_VERSION,
    judged_at: now,
    status: parity.status === 'pass' && laws.every((l) => l.status === 'pass') ? 'pass' : 'fail',
    laws,
    boxes,
    outline: headings.filter((h) => Number.isInteger(h.level))
      .map((h) => ({ level: h.level, text: String(h.text ?? '').trim() })),
    reading_order: reading,
    contrast,
    stress: snapshot.stress ?? [],
    diffs: parity.diffs,
  };
}

function snapshotField(snapshot, path) {
  const keys = path.split('.');
  const key = keys.pop();
  // Dotted paths may address JSON array elements. Array length is outside the snapshot data.
  const hasField = (node, field) => node !== null && typeof node === 'object'
    && Object.prototype.propertyIsEnumerable.call(node, field);
  const parent = keys.reduce((node, field) => hasField(node, field) ? node[field] : undefined, snapshot);
  return hasField(parent, key) ? { parent, key } : null;
}

const isLeaf = (value) => value === null || ['string', 'number', 'boolean'].includes(typeof value);

// A mutation file names its base snapshot ("extends") and the fields it sets
// ("set", dotted paths), so the seeded fault is its only difference from clean.
export function loadSnapshot(file) {
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  if (!raw.extends) return raw;
  const snapshot = loadSnapshot(join(dirname(file), raw.extends));
  for (const [path, value] of Object.entries(raw.set ?? {})) {
    const field = snapshotField(snapshot, path);
    if (!field) throw new Error(`${file}: ${path} is not in the base snapshot`);
    field.parent[field.key] = value;
  }
  return { ...snapshot, doc_id: raw.doc_id ?? snapshot.doc_id };
}

export function checkMutations(dir) {
  const names = existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()
    : [];
  const cleanFile = join(dir, 'clean', 'snapshot.json');
  const clean = existsSync(cleanFile) ? loadSnapshot(cleanFile) : undefined;
  const problems = [];
  if (!names.includes('clean')) problems.push('no clean/ snapshot');
  if (!names.some((n) => n !== 'clean')) problems.push('no mutations');
  for (const law of LAWS) if (!names.includes(law)) problems.push(`${law}: no seeded fault for this law`);
  for (const name of names) {
    if (name !== 'clean' && !LAWS.includes(name)) problems.push(`${name}: not a law`);
    const file = join(dir, name, 'snapshot.json');
    if (!existsSync(file)) { problems.push(`${name}: no snapshot.json`); continue; }
    if (name !== 'clean') {
      const raw = JSON.parse(readFileSync(file, 'utf8'));
      const paths = Object.keys(raw.set ?? {});
      if (raw.extends !== '../clean/snapshot.json' || paths.length !== 1) {
        problems.push(`${name}: a mutation must extend clean and set exactly one path, its fault`);
      } else {
        const [path] = paths;
        const field = snapshotField(clean, path);
        const value = field?.parent[field.key];
        if (!isLeaf(value) || !isLeaf(raw.set[path])) {
          problems.push(`${name}: a mutation must set one leaf value`);
          continue;
        }
      }
    }
    const bundle = judge(name === 'clean' ? clean : loadSnapshot(file));
    const failed = bundle.laws.filter((l) => l.status === 'fail').map((l) => l.id);
    const held = name === 'clean' ? bundle.status === 'pass' : failed.join() === name;
    if (!held) problems.push(`${name}: failed [${failed.join(', ')}]`);
  }
  return { names, problems };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { names, problems } = checkMutations(process.argv[2] ?? join(import.meta.dirname, 'mutations'));
  for (const p of problems) console.error(`judge: ${p}`);
  if (!problems.length) console.log(`judge: ${names.length} snapshots held`);
  process.exit(problems.length ? 1 : 0);
}
