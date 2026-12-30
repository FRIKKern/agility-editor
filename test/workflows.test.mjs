import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { lint } from '../scripts/checks/workflows.mjs';

const SHA = '1'.repeat(40);
const wf = ({ on = '  push:\n    branches: [main]', perms = 'permissions:\n  contents: read\n', runsOn = 'ubuntu-24.04',
  timeout = '    timeout-minutes: 5\n', steps = '      - run: echo "$REF"\n', extra = '' } = {}) => `name: t
on:
${on}
${perms}jobs:
  a:
    runs-on: ${runsOn}
${timeout}    env:
      REF: \${{ github.ref }}
    steps:
      - uses: actions/checkout@${SHA} # v4
${steps}${extra}`;

test('a safe workflow passes', () => assert.deepEqual(lint(wf()), []));
test("this repository's workflows pass", () => {
  for (const f of readdirSync('.github/workflows')) {
    assert.deepEqual(lint(readFileSync(`.github/workflows/${f}`, 'utf8')), [], f);
  }
});

// What the check's own plant (scripts/checks/workflows/plant) does not have.
const bad = {
  'an escaped pull_request_target key': [wf({ on: '  "pull_request\\u005ftarget":' }), /unsupported YAML/],
  'a workflow_run trigger': [wf({ on: '  workflow_run:\n    workflows: [x]' }), /trigger workflow_run is not allowed/],
  'a run value on the next line': [
    wf({ steps: '      - run:\n          echo ${{ github.head_ref }}\n' }),
    /unsupported YAML/,
  ],
  'a plain multi-line run': [
    wf({ steps: '      - run: echo a\n          ${{ github.head_ref }}\n' }),
    /unsupported YAML/,
  ],
  'a flow-mapping step': [wf({ steps: '      - { run: "echo x" }\n' }), /unsupported YAML/],
  'a github value in a with: input': [
    wf({
      steps: `      - uses: actions/github-script@${SHA}\n` +
        `        with:\n          script: x("\${{ github.event.comment.body }}")\n`,
    }),
    /may reach a script/,
  ],
  'write permissions': [wf({ perms: 'permissions:\n  contents: write\n' }), /top-level permission contents: write/],
};
for (const [name, [text, re]] of Object.entries(bad))
  test(`fails on ${name}`, () => {
    const failures = lint(text);
    assert.ok(failures.some((p) => re.test(p)), failures.join('; ') || 'no failures');
  });
