// Run with the unpacked Linux TrueType and macOS system font directories as the two arguments. No install,
// browser, remote lookup or font substitution. Use "-" to measure one platform. Both roots give 50 rows.
// The desktop reference checks only the invitation and printable pairs. Browser CI owns shaping and STRESS-1.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { faces } from '../test-support/type-faces.mjs';
import { probe } from '../test-support/type-proof.mjs';
import { readable } from '../test-support/type-wrap.mjs';

const roots = process.argv.slice(2).map(path => path === '-' ? '' : path);
equal(roots.length, 2, 'supply the Linux TrueType and macOS Fonts roots');
const rows = [...faces(roots[0], roots[1])].map(probe);
equal(rows.length, (roots[0] ? 25 : 0) + (roots[1] ? 25 : 0));
ok(rows.length);
const failures = [];
console.log('Face / style | preferred ch | effective ch | target median/max | actual median/max | pair max');
for (const { name, style, optical, preferred, effective, target, actual, pairs } of rows) {
  const label = [name, optical || '', style].filter(Boolean).join(' ');
  const lengths = row => row.typical + '/' + row.max;
  console.log([label, preferred, effective, lengths(target), lengths(actual), pairs.max].join(' | '));
  if (actual.shortest60 > actual.cap) {
    console.log('  No whole-word line reaches 60. Needs at least ' + actual.shortest60.toFixed(1)
      + ' font units, has ' + actual.cap.toFixed(1));
  }
  if (!readable(target)) failures.push(label + ' preferred ' + lengths(target));
  if (!readable(actual)) failures.push(label + ' effective ' + lengths(actual));
  if (pairs.max > 80) failures.push(label + ' ' + pairs.worst + ' fits ' + pairs.max);
}
deepEqual(failures, [], 'TYPE-1 font-file failures');
