# say <name> <only what to print> <command...>: prints a short log, and remembers a failure. A command that ends in
# error is a failure, whatever it printed.
BAD=0
say() { local name=$1 show=$2; shift 2; echo "== $name"; local out; out=$(mktemp)
  "$@" > "$out" 2>&1; local code=$?; grep -E "$show" "$out" | head -140
  if [ $code != 0 ]; then echo "FAILED $name ($code)"; tail -5 "$out" | cut -c1-300; BAD=1; fi; }
# The unit tests. One of them holds the list of CI jobs, which the lab replaces: that one, by its name, may fail.
units() { echo "== units"; local out; out=$(mktemp)
  node --test --test-reporter=tap "$@" > "$out" 2>&1; local code=$?
  grep -E '^ *not ok|error:|^# (tests|pass|fail)|expected:|actual:|^ *[+-] ' "$out" | grep -v draft-error | head -60
  local n; n=$(grep -E '^ *not ok ' "$out" | grep -vcE ' - every PR and main run the pinned Fluid proof once$')
  if [ "$n" != 0 ] || { [ $code != 0 ] && [ "$(grep -E '^# fail ' "$out")" != '# fail 1' ]; } || ! grep -qE '^# pass [1-9]' "$out"
  then echo "FAILED units ($n)"; BAD=1; fi; }
# New tests on the code from before: they must fail there. red <name> <how many at least> <files...>
red() { local name=$1 least=$2; shift 2; local out n; out=$(mktemp); node --test --test-reporter=tap "$@" > "$out" 2>&1
  echo "== red before: $name"; grep -E '^not ok|^# (pass|fail)' "$out" | cut -c1-200; n=$(grep -cE '^not ok' "$out")
  if [ "$n" -lt "$least" ] || grep -qE 'ERR_MODULE_NOT_FOUND|SyntaxError' "$out"; then echo "FAILED red $name ($n)"; grep -m3 -E 'ERR_|SyntaxError' "$out"; BAD=1; fi; }
done_() { [ $BAD = 0 ] && echo "LAB GREEN" || { echo "LAB RED"; exit 1; }; }
