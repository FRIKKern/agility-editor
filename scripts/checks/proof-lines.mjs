// Every line that scripts/text-owner-proof.mjs changes stands in exactly one place in the files a browser gets, and
// every case it names is there. The proof takes seven minutes in Chrome and no CI job runs it, so a line that has moved
// would go unseen. This check opens no page: whether a case then turns red is still for the proof to say.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { files } from '../lib/files.mjs';

const LIST = 'test-support/text-owner-proofs.mjs';

export default {
  name: 'proof-lines',
  budgetMs: 5000,
  plantExpect: [/"gone\(\);" is not in one\.js/, /"twice\(\);" stands 2 times in one\.js/,
    /"one\(\);" stands 2 times in two\.js/, /there is no case "a case with another name"/],
  /** @param {string} root */
  async run(root) {
    if (!existsSync(join(root, LIST))) return { inputs: 0, failures: [] };
    const { CASES, PROOFS } = await import(pathToFileURL(join(root, LIST)).href);
    const served = files(root).filter((file) => /^(src|examples)\/.+\.js$/.test(file))
      .map((file) => ({ file: `/${file}`, code: readFileSync(join(root, file), 'utf8') }));
    const failures = new Set();
    for (const { name, broken } of PROOFS) {
      if (!CASES.has(name)) failures.add(`${LIST}: there is no case ${JSON.stringify(name)}`);
      for (const [file, find] of broken.files ?? []) {
        // As the server in front of the page picks the file: by the end of its address.
        const times = served.filter((each) => each.file.endsWith(`/${file}`))
          .reduce((sum, { code }) => sum + code.split(find).length - 1, 0);
        const what = `${name}: ${JSON.stringify(find)}`;
        if (!times) failures.add(`${what} is not in ${file}, so the proof breaks nothing`);
        if (times > 1) failures.add(`${what} stands ${times} times in ${file}, so it isn't clear what is broken`);
      }
    }
    return { inputs: PROOFS.length, failures: [...failures] };
  },
};
