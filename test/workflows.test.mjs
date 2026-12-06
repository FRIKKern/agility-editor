import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { lint } from '../scripts/checks/workflows.mjs';

const ok = `name: ok
on:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  a:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    env:
      REF: \${{ github.ref }}
    steps:
      - uses: actions/checkout@${'1'.repeat(40)}
      - run: echo "$REF"
`;

test('a safe workflow passes', () => assert.deepEqual(lint(ok), []));
test('this repository\'s workflows pass', () => {
  for (const f of readdirSync('.github/workflows')) assert.deepEqual(lint(readFileSync(`.github/workflows/${f}`, 'utf8')), [], f);
});
const cases = {
  'a github expression in a multi-line script': [ok.replace('echo "$REF"', '|\n          echo ${{ github.head_ref }}'), /github expression in a run script/],
  'a self-hosted runner in a list': [ok.replace('runs-on: ubuntu-24.04', 'runs-on:\n      - self-hosted'), /self-hosted/],
  'jobs indented 4 spaces': [ok.replace(/\n {2}a:/, '\n    a:'), /indented exactly 2 spaces/],
  'an inline on:': [ok.replace(/on:\n {2}push:\n {4}branches: \[main\]/, "'on': { push: { paths: [x] } }"), /bare block key/],
  'paths under push': [ok.replace('branches: [main]', "branches: [main]\n    paths: ['src/**']"), /paths filter/],
  'a workflow_run trigger': [ok.replace('push:', 'workflow_run:'), /workflow_run/],
  'a job with no timeout': [ok.replace('    timeout-minutes: 5\n', ''), /no timeout-minutes/],
  'a github expression on a one-line run': [ok.replace('echo "$REF"', 'echo ${{ github.event.issue.title }}'), /github expression in a run script/],
  'a tag-pinned action': [ok.replace('1'.repeat(40), 'v4'), /not pinned/],
};
for (const [name, [text, re]] of Object.entries(cases)) test(`fails on ${name}`, () => assert.ok(lint(text).some((p) => re.test(p)), lint(text).join('; ')));
