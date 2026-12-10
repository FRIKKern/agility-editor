// Every code file in the ratchet's scope stays small: at most ratchet.json's lines, bytes and characters per line,
// all three. Raising a ceiling is a lead decision with its own page.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ratchet, codeFiles } from '../lib/ratchet.mjs';

export default {
  name: 'size',
  budgetMs: 5000,
  plantExpect: [/lines, over/, /test-support\/wide\.mjs:1: .*characters long, over/, /bytes, over/],
  run(root) {
    const r = ratchet(root);
    if (!r) return { inputs: 0, failures: ['ratchet.json is missing'] };
    const { lines: maxLines, bytes: maxBytes, lineChars, scope } = r.size;
    const list = codeFiles(root, scope);
    const failures = [];
    for (const f of list) {
      const buf = readFileSync(join(root, f));
      const text = buf.toString('utf8');
      const lines = text.split('\n');
      const count = text.endsWith('\n') ? lines.length - 1 : lines.length;
      if (count > maxLines) failures.push(`${f}: ${count} lines, over ${maxLines}`);
      if (buf.length > maxBytes) failures.push(`${f}: ${buf.length} bytes, over ${maxBytes}`);
      lines.forEach((l, i) => {
        const n = [...l].length;
        if (n > lineChars) failures.push(`${f}:${i + 1}: ${n} characters long, over ${lineChars}`);
      });
    }
    return { inputs: list.length, failures };
  },
};
