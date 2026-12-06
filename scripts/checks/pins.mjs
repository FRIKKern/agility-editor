// Every dependency is pinned: an exact version, or an https tarball whose lock entry carries an integrity hash.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const EXACT = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const KINDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

export default {
  name: 'pins',
  budgetMs: 2000,
  emptyOk: 'a package with no dependencies has nothing to pin',
  plantExpect: [/is not an exact version or a hashed tarball/, /lock's root entry does not match package.json/],
  run(root) {
    const failures = [];
    const pkgFile = join(root, 'package.json');
    if (!existsSync(pkgFile)) return { inputs: 0, failures: ['package.json is missing'] };
    const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
    const lockFile = join(root, 'package-lock.json');
    const lock = existsSync(lockFile) ? JSON.parse(readFileSync(lockFile, 'utf8')) : null;
    let inputs = 0;
    const rootEntry = lock?.packages?.[''] || {};
    for (const kind of KINDS) {
      const want = JSON.stringify(Object.entries(pkg[kind] || {}).sort());
      const got = JSON.stringify(Object.entries(rootEntry[kind] || {}).sort());
      if (lock && want !== got) {
        failures.push(`${kind}: the lock's root entry does not match package.json (npm install --package-lock-only)`);
      }
    }
    for (const kind of KINDS) for (const [name, v] of Object.entries(pkg[kind] || {})) {
      inputs++;
      if (EXACT.test(v)) {
        const got = lock?.packages?.[`node_modules/${name}`];
        if (!lock) failures.push(`${name}: package-lock.json is missing`);
        else if (!got || got.version !== v || !got.integrity) {
          failures.push(`${name}@${v}: lock entry missing, different or without integrity`);
        }
      } else if (/^https:\/\/.+\.tgz$/.test(v)) {
        const got = lock?.packages?.[`node_modules/${name}`];
        if (!got?.integrity) failures.push(`${name}: tarball URL without an integrity hash in package-lock.json`);
      } else failures.push(`${name}: "${v}" is not an exact version or a hashed tarball`);
    }
    return { inputs, failures };
  },
};
