import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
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
test("this repository's workflows pass", async () => {
  const checked = [];
  for (const f of readdirSync('.github/workflows')) {
    assert.deepEqual(lint(readFileSync(`.github/workflows/${f}`, 'utf8')), [], f);
    checked.push(f);
  }
  assert.ok(checked.some((f) => /\.ya?ml$/.test(f)), 'no workflows checked');
  assert.deepEqual(checked.sort(), (await readdir('.github/workflows')).sort());
});

const bad = {
  'an escaped pull_request_target key': [wf({ on: '  "pull_request\\u005ftarget":' }), /unsupported YAML/],
  'a workflow_run trigger': [wf({ on: '  workflow_run:\n    workflows: [x]' }), /trigger workflow_run is not allowed/],
  'an escaped self-hosted label': [wf({ runsOn: '"self\\u002dhosted"' }), /unsupported YAML/],
  'a custom runner label': [wf({ runsOn: '[studio-bb]' }), /not a GitHub-hosted image/],
  'a runner group': [wf({ runsOn: '{ group: studio }' }), /unsupported YAML/],
  'a flow paths filter': [wf({ on: '  push: { branches: [main], paths: [src/**] }' }), /unsupported YAML/],
  'a block paths filter': [wf({ on: "  push:\n    paths: ['src/**']" }), /a paths filter under push/],
  'a github index in a script': [wf({ steps: "      - run: echo ${{ github['head_ref'] }}\n" }), /may reach a script/],
  'toJSON(github) in a script': [
    wf({ steps: "      - run: echo '${{ toJSON(github.event) }}'\n" }),
    /may reach a script/,
  ],
  'a github value in a block script': [
    wf({ steps: '      - run: |\n          echo a\n          echo ${{ github.head_ref }}\n' }),
    /may reach a script/,
  ],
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
  'a flow-mapping job': [wf({ extra: '  b: { runs-on: ubuntu-24.04 }\n' }), /unsupported YAML/],
  'write permissions': [wf({ perms: 'permissions:\n  contents: write\n' }), /top-level permission contents: write/],
  'no permissions block': [wf({ perms: '' }), /no top-level permissions block/],
  'a job with no timeout': [wf({ timeout: '' }), /no timeout-minutes/],
  'a tag-pinned action': [wf().replace(SHA, 'v4'), /not pinned/],
  'a github value passed to a reusable workflow': [
    wf({
      extra: '  call:\n' +
        '    uses: ./.github/workflows/run.yml\n    with:\n' +
        '      run: echo ${{ github.event.pull_request.title }}\n',
    }),
    /with\.run: the expression/,
  ],
  'a timeout over 15 minutes': [wf({ timeout: '    timeout-minutes: 60\n' }), /over the 15-minute cap/],
  'an item that is itself a sequence': [wf({ steps: '      - - x\n' }), /unsupported YAML/],
  'a nested mapping written on one line': [wf({ steps: '      - run: a: b\n' }), /unsupported YAML/],
  'a complex key': [wf({ steps: '      - run: ? b\n' }), /unsupported YAML/],
  'a wide sequence indent': [wf({ steps: '      -   run: x\n' }), /unsupported YAML/],
  'a quoted on key': [wf().replace('\non:', "\n'on':"), /unsupported YAML/],
};
for (const [name, [text, re]] of Object.entries(bad))
  test(`fails on ${name}`, () => {
    const failures = lint(text);
    assert.ok(failures.some((p) => re.test(p)), failures.join('; ') || 'no failures');
  });
