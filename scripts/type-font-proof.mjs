// Pass the Linux TrueType and macOS Fonts roots. Re-read the exact advances, compare the portable
// GPOS/kern reference and extend its Unicode floor to all 6,040 samples. Browser CI owns layout and STRESS-1.
import { equal, ok } from 'node:assert/strict';
import { brotliCompressSync } from 'node:zlib';
import { faces, fallbacks } from '../test-support/type-faces.mjs';
import { verify } from '../test-support/type-law.mjs';
import { extract } from '../test-support/type-metrics.mjs';
import { units } from '../test-support/type-units.mjs';

const [linux, mac, option] = process.argv.slice(2);
ok(linux && mac, 'supply the Linux TrueType and macOS Fonts roots');
const files = [...faces(linux, mac)], stack = fallbacks(linux, mac);
const bytes = extract(files, stack);
if (option === '--extract') {
  console.log(brotliCompressSync(bytes).toString('base64').match(/.{1,116}/g).join('\n'));
} else {
  equal(option, undefined);
  ok(bytes.equals(units), 'font-file reference has changed');
  for (const { name, optical, style, typical, max } of verify(files, stack, true)) {
    console.log([name, optical || '', style, typical + '/' + max].filter(Boolean).join(' '));
  }
}
