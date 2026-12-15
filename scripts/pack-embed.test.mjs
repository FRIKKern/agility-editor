import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { BpAgility } from '../src/element/embed-harness.mjs';
import { buildEmbed } from './lib/embed-package.mjs';
import { verifyEmbed, writeEmbed } from './pack-embed.mjs';

const payload = ['LICENSE', 'NOTICE', 'agility.css', 'agility.js'];
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const integrity = (bytes) => 'sha384-' + createHash('sha384').update(bytes).digest('base64');
const describe = (bytes) => ({ sha256: hash(bytes), bytes: bytes.length });

// Inspect the actual compressed bytes independently of the writer, including padding and end markers.
function checkTarball(read) {
  const gz = read('agility.tgz');
  assert.equal(gz.readUInt32LE(4), 0);
  const tar = gunzipSync(gz);
  let offset = 0;
  for (const name of payload) {
    const header = tar.subarray(offset, offset + 512);
    const number = (start, width) => parseInt(header.toString('ascii', start, start + width), 8);
    assert.equal(header.toString('ascii', 0, header.indexOf(0)), name);
    assert.equal(header.toString('ascii', 257, 263), 'ustar\0');
    assert.equal(header[156], 48);
    assert.equal(number(100, 8), 0o644);
    for (const start of [108, 116, 136]) assert.equal(number(start, start === 136 ? 12 : 8), 0);
    const checksum = number(148, 8);
    assert.equal(Buffer.from(header).fill(32, 148, 156).reduce((sum, byte) => sum + byte, 0), checksum);
    const size = number(124, 12);
    offset += 512;
    assert.deepEqual(tar.subarray(offset, offset + size), read(name));
    const padded = Math.ceil(size / 512) * 512;
    assert.deepEqual(tar.subarray(offset + size, offset + padded), Buffer.alloc(padded - size));
    offset += padded;
  }
  assert.deepEqual(tar.subarray(offset), Buffer.alloc(1024));
}

function checkManifest(read, sha) {
  const source = JSON.parse(read('SOURCE.json').toString());
  assert.equal(source.repo, 'FRIKKern/agility-editor');
  assert.equal(source.sha, sha);
  assert.match(source.sha, /^[a-f0-9]{40}$/);
  assert.equal(source.buildCommand, 'npm run pack:embed -- --out dist/agility');
  assert.equal(source.license, 'Apache-2.0');
  const element = new BpAgility();
  element.contract = '0.2';
  const supports02 = 'supported' in element && element.supported;
  assert.deepEqual(source.contracts, supports02 ? ['0.1', '0.2'] : ['0.1']);
  assert.equal(source.script, 'agility.js');
  assert.equal(source.styles, 'agility.css');
  assert.deepEqual(source.integrity, {
    script: integrity(read(source.script)), styles: integrity(read(source.styles)),
  });
  assert.deepEqual(source.tarball, { filename: 'agility.tgz', ...describe(read('agility.tgz')) });
  assert.deepEqual(Object.keys(source.files), payload);
  for (const name of payload) {
    assert.ok(read(name).length);
    assert.deepEqual(source.files[name], describe(read(name)));
  }
  const names = [...payload, 'SOURCE.json', 'agility.tgz'].sort();
  assert.equal(read('SHA256SUMS').toString(), names.map((name) => `${hash(read(name))}  ${name}\n`).join(''));
}

test('pack and verify the pinned embed', async (t) => {
  const temp = mkdtempSync(join(realpathSync(tmpdir()), 'agility-embed-'));
  try {
    const first = join(temp, 'first'), second = join(temp, 'second');
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: new URL('..', import.meta.url) }).toString().trim();
    const read = (name) => readFileSync(join(first, name));
    const write = (name, bytes) => writeFileSync(join(first, name), bytes);
    writeEmbed(first, await buildEmbed(sha));
    const expected = await buildEmbed(sha);
    writeEmbed(second, expected);
    await t.test('two builds match byte for byte, with normalized tar metadata, SRI and checksums', () => {
      verifyEmbed(first, expected);
      assert.equal(hash(read('agility.tgz')), hash(readFileSync(join(second, 'agility.tgz'))));
      assert.deepEqual(read('agility.tgz'), readFileSync(join(second, 'agility.tgz')));
      checkTarball(read);
      checkManifest(read, sha);
    });

    for (const name of [...payload, 'agility.tgz', 'SHA256SUMS']) {
      await t.test(`reject a single changed byte in ${name}`, () => {
        const bytes = read(name);
        bytes[0] ^= 1;
        write(name, bytes);
        assert.throws(() => verifyEmbed(first, expected), { message: `${name} differs from pinned build` });
        write(name, expected[name]);
      });
    }
    for (const field of ['sha', 'integrity', 'files']) {
      await t.test(`reject altered SOURCE.json ${field} even with a fresh checksum`, () => {
        const source = JSON.parse(read('SOURCE.json').toString());
        if (field === 'sha') source.sha = '0'.repeat(40);
        if (field === 'integrity') source.integrity.styles = source.integrity.script;
        if (field === 'files') delete source.files.NOTICE;
        const original = hash(read('SOURCE.json'));
        write('SOURCE.json', JSON.stringify(source, null, 2) + '\n');
        write('SHA256SUMS', read('SHA256SUMS').toString().replace(original, hash(read('SOURCE.json'))));
        assert.throws(() => verifyEmbed(first, expected), /SOURCE.json differs/);
        write('SOURCE.json', expected['SOURCE.json']);
        write('SHA256SUMS', expected.SHA256SUMS);
      });
    }
    await t.test('reject extra, missing or linked files and refuse unsafe output paths', () => {
      write('extra', 'extra');
      assert.throws(() => verifyEmbed(first, expected), /Unexpected entry: extra/);
      unlinkSync(join(first, 'extra'));
      unlinkSync(join(first, 'NOTICE'));
      assert.throws(() => verifyEmbed(first, expected), /Missing file: NOTICE/);
      symlinkSync(join(second, 'NOTICE'), join(first, 'NOTICE'));
      assert.throws(() => verifyEmbed(first, expected), /Unexpected entry: NOTICE/);
      const link = join(temp, 'link');
      symlinkSync(second, link);
      assert.throws(() => writeEmbed(link, expected), /symlink/);
      assert.throws(() => writeEmbed(join(link, 'subdir'), expected), /symlink/);
      assert.throws(() => verifyEmbed(link, expected), /symlink/);
      assert.throws(() => writeEmbed(second, expected), /must be empty/);
      assert.deepEqual(readdirSync(second).sort(), Object.keys(expected).sort());
      verifyEmbed(second, expected);
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
