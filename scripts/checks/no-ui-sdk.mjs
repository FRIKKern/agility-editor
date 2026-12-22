// UI SDK is reached only through BarkUI (decision 0002): no file outside node_modules imports its packages. The editor
// imports @barkpark/barkui instead. BarkUI has no file that registers its parts. Two files do it for a host with a
// bundler. They name what BarkUI's part.json names, and test/sdk-parts.test.mjs holds them to that.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { files } from '../lib/files.mjs';

const THROUGH_BARKUI = new Set(['scripts/lib/sdk-parts.mjs', 'scripts/lib/sdk-parts.css']);
const UI_SDK = new RegExp(['@ui', '-sdk/'].join(''));

export default {
  name: 'no-ui-sdk',
  budgetMs: 5000,
  plantExpect: [/imports UI SDK directly/],
  run(root) {
    const list = files(root).filter((p) => /\.(m?js|css|html|json)$/.test(p) && !/^package(-lock)?\.json$/.test(p)
      && !THROUGH_BARKUI.has(p));
    const failures = [];
    for (const f of list) {
      if (UI_SDK.test(readFileSync(join(root, f), 'utf8'))) failures.push(`${f}: imports UI SDK directly`);
    }
    return { inputs: list.length, failures };
  },
};
