import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import pin from '../../fe/fluid-pin.json' with { type: 'json' };
import { auditFluidImport, importFluidSection } from '../../src/ops/import-fe.js';

const PUBLIC = 'https://github.com/FRIKKern/fluid-editor.git';

function grid({ area: [rowStart, left, rowEnd, right], z }, columns) {
  const colStart = Math.max(1, left - 1);
  const colEnd = Math.min(columns + 1, right - 1);
  return { rowStart, colStart, rowEnd, colEnd, z };
}

function content(block, htmlToBlocks) {
  if (block.html) {
    const parts = htmlToBlocks(block.html, block.id);
    const text = parts.map((part) => part.inline.map((run) => run.value).join('')).join('\n');
    return parts[0].type === 'heading' ? { type: 'heading', heading: text } : { type: 'paragraph', text };
  }
  if (block.type === 'button') return { type: 'button', label: block.label };
  return { type: 'placeholder', text: block.type ?? 'Block' };
}

export function importGrid(source, allowEmpty, htmlToBlocks) {
  const blocks = source.blocks.map((block) => ({
    id: block.id, ...content(block, htmlToBlocks),
    wide: grid(block.layout.desktop, 24), compact: grid(block.layout.mobile, 8),
  }));
  const width = source.bgWidth === undefined ? {} : { bgWidth: source.bgWidth };
  const section = importFluidSection({ id: source.id, blocks, ...width }, { allowEmpty });
  equal(section.id, source.id);
  deepEqual(section.blocks.map(({ id }) => id).sort(), source.blocks.map(({ id }) => id).sort());
  deepEqual(auditFluidImport(section, { allowEmpty }), { ok: true, findings: [] });
  return section;
}

async function registry(root) {
  const { parseSectionCss } = await import(pathToFileURL(join(root, 'scripts/lib/parse.mjs')).href);
  const { htmlToBlocks } = await import(pathToFileURL(join(root, 'scripts/place-import.mjs')).href);
  const { DEMO } = await import(pathToFileURL(join(root, 'app/src/demo-data.js')).href);
  const fixtures = join(root, 'fixtures');
  const index = JSON.parse(readFileSync(join(fixtures, 'index.json'), 'utf8'));
  ok(Array.isArray(index) && index.length >= 385, 'incomplete Fluid capture index');
  ok(Array.isArray(DEMO.sections) && DEMO.sections.length >= 8, 'incomplete Fluid demo');
  const sections = index.map(({ file, sectionId, sha256 }) => {
    const css = readFileSync(join(fixtures, file), 'utf8');
    equal(createHash('sha256').update(css).digest('hex'), sha256);
    const source = parseSectionCss(css);
    equal(source.id, sectionId);
    const placements = css.match(/grid-area:\s*[\d/]+;/g) ?? [];
    equal(source.blocks.length * 2, placements.length, 'one placement per block per frame');
    return importGrid(source, placements.length === 0, htmlToBlocks);
  });
  for (const source of DEMO.sections) sections.push(importGrid(source, false, htmlToBlocks));
  equal(sections.length, index.length + DEMO.sections.length);
  ok(sections.reduce((total, section) => total + section.blocks.length, 0) >= 1565, 'incomplete Fluid blocks');
  return sections;
}

export async function fluidSections() {
  match(pin.sha, /^[a-f0-9]{40}$/);
  const local = process.env.FLUID_EDITOR_DIR;
  const root = local === undefined ? mkdtempSync(join(tmpdir(), 'agility-fluid-')) : realpathSync(local);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', timeout: 90000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
  try {
    if (local === undefined) {
      git('init', '-q');
      git('-c', 'credential.helper=', 'fetch', '--depth', '1', PUBLIC, pin.sha);
      git('checkout', '-q', 'FETCH_HEAD');
    }
    equal(realpathSync(git('rev-parse', '--show-toplevel')), realpathSync(root), 'expected a Fluid repository root');
    equal(git('rev-parse', 'HEAD'), pin.sha, 'Fluid checkout does not match the pin');
    equal(git('status', '--porcelain'), '', 'Fluid checkout must be clean');
    return await registry(root);
  } finally {
    if (local === undefined) rmSync(root, { recursive: true, force: true });
  }
}
