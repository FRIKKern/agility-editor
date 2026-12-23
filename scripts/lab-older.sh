# LAB: the new near tests over the code before them. For reading: red is what is wanted here.
older() {
  git fetch -q --depth 1 origin "$2" && git checkout -q FETCH_HEAD -- src
  echo "=== $1"; node --test --test-reporter=tap $3 | grep -E '^(not ok|ok) |^# (pass|fail)'
  git checkout -q HEAD -- src
}
older "MAIN ade97fbb, a click and a step" ade97fbb5717aea98936fb4d2f7d45c45790e183 test/step-under-press.test.mjs
older "MAIN ade97fbb, a field and a step" ade97fbb5717aea98936fb4d2f7d45c45790e183 test/field-under-press.test.mjs
exit 0
