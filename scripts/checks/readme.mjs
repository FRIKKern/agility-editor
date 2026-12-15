// Discovered by scripts/check.mjs in the always-on checks job for both main and PRs.
import { checkReadme } from '../check-readme.mjs';

export default {
  name: 'readme',
  budgetMs: 10000,
  plantExpect: [/missing\.md/, /lost\.png/, /missing heading/, /missing linked/, /dark and light/, /alt text/,
    /invalid XML/,
    /unsafe element script/, /unsafe element foreignObject/, /external URL/, /external reference/, /viewBox/,
    /missing title/, /missing desc/, /reduced-motion/, /positive integer/, /placeholder/, /hero\.svg is stale/],
  run: checkReadme,
};
