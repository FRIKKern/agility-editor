// Read the element graph from one Git object, including when the worktree has ignored build output.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { runInNewContext } from 'node:vm';
import { gzipSync } from 'fflate';
import { rollup } from 'rollup';

const root = new URL('../../', import.meta.url);
const git = (...args) => execFileSync('git', args, { cwd: root });
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sri = (bytes) => 'sha384-' + createHash('sha384').update(bytes).digest('base64');
const describe = (bytes) => ({ sha256: sha256(bytes), bytes: bytes.length });
const script = 'agility.js';
const styles = 'agility.css';
const filename = 'agility.tgz';

export function cleanHead() {
  const sha = git('rev-parse', '--verify', 'HEAD^{commit}').toString().trim();
  if (git('status', '--porcelain', '--untracked-files=no').length) throw new Error('Commit tracked changes first');
  return sha;
}

async function bundleElement(blob) {
  const bundle = await rollup({
    input: 'src/element/bp-agility.js',
    preserveEntrySignatures: false,
    onwarn(warning) { throw new Error(warning.message); },
    plugins: [{
      name: 'git-source',
      resolveId(spec, importer) {
        if (!importer) return spec;
        const path = posix.join(posix.dirname(importer), spec);
        if (!/^\.{1,2}\//.test(spec) || !path.startsWith('src/')) throw new Error(`Unexpected import: ${spec}`);
        return path;
      },
      load(id) { return blob(id).toString('utf8'); },
    }],
  });
  try {
    const { output } = await bundle.generate({ format: 'iife' });
    if (output.length !== 1 || output[0].imports.length || output[0].dynamicImports.length) {
      throw new Error('Expected one self-contained element script');
    }
    return output[0].code;
  } finally {
    await bundle.close();
  }
}

// Older elements reflect arbitrary contract strings. Only advertise 0.2 with explicit support in the built element.
function contractsFor(code) {
  const elements = new Map();
  const customElements = { get: elements.get.bind(elements), define: elements.set.bind(elements) };
  runInNewContext(code, { HTMLElement: class { addEventListener() {} }, customElements, structuredClone });
  const Element = elements.get('bp-agility');
  if (!Element) throw new Error('Bundle did not register bp-agility');
  const el = new Element();
  el.getAttribute = () => null;
  if (el.contract !== '0.1' || el.supported === false) throw new Error('Missing contract 0.1');
  el.getAttribute = (name) => name === 'contract' ? '0.2' : null;
  return el.supported === true ? ['0.1', '0.2'] : ['0.1'];
}

// Flat regular files only. USTAR headers use epoch time, uid/gid zero, no owner names and mode 0644.
function archive(entries) {
  const blocks = [];
  for (const [name, bytes] of entries) {
    const header = Buffer.alloc(512);
    const octal = (offset, length, value) => header.write(value.toString(8).padStart(length - 1, '0'), offset);
    header.write(name);
    octal(100, 8, 0o644);
    octal(108, 8, 0);
    octal(116, 8, 0);
    octal(124, 12, bytes.length);
    octal(136, 12, 0);
    header.fill(32, 148, 156);
    header.write('0', 156);
    header.write('ustar', 257);
    header.write('00', 263);
    octal(148, 7, header.reduce((sum, byte) => sum + byte, 0));
    header[154] = 0;
    blocks.push(header, bytes, Buffer.alloc((512 - bytes.length % 512) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  // Pinned JS compressor so OS and system zlib versions do not affect the digest.
  return Buffer.from(gzipSync(Buffer.concat(blocks), { mtime: 0, level: 9 }));
}

export async function buildEmbed(sha) {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Expected a full Git commit SHA');
  const blob = (path) => git('cat-file', 'blob', `${sha}:${path}`);
  const code = await bundleElement(blob);
  const payload = {
    LICENSE: blob('LICENSE'),
    NOTICE: blob('NOTICE'),
    [styles]: blob('src/chrome/layout.css'),
    [script]: Buffer.from(code),
  };
  const entries = Object.keys(payload).sort().map((name) => [name, payload[name]]);
  const tarball = archive(entries);
  const source = {
    repo: 'FRIKKern/agility-editor',
    sha,
    buildCommand: 'npm run pack:embed -- --out dist/agility',
    contracts: contractsFor(code),
    license: JSON.parse(blob('package.json').toString()).license,
    script, styles,
    tarball: { filename, ...describe(tarball) },
    integrity: { script: sri(payload[script]), styles: sri(payload[styles]) },
    files: Object.fromEntries(entries.map(([name, bytes]) => [name, describe(bytes)])),
  };
  const manifest = Buffer.from(JSON.stringify(source, null, 2) + '\n');
  const files = { ...payload, [filename]: tarball, 'SOURCE.json': manifest };
  const sums = Object.keys(files).sort().map((name) => `${sha256(files[name])}  ${name}\n`).join('');
  return { ...files, SHA256SUMS: Buffer.from(sums) };
}
