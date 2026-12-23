export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
for i in 1 2 3 4 5; do node scripts/text-owner.mjs --only '^(Compact is pressed with an empty form|an agent changes another paragraph while a text is open that nobody writes in)' | grep -E '^(pass|RED|[0-9]+ of)|TEXT-OWNER'; done
T=scripts/dev-inspector-reach.test.mjs; N="Apply returns focus"
run() { node --test --test-reporter=tap --test-name-pattern="$N" "$1" 2>&1 | grep -E '^(not )?ok |error:' | sed "s/^/APPLY $2: /"; }
for i in 1 2 3; do run $T "as it is now"; done
# Frames that come late, as on a busy machine. OLD: without the wait. BARE: OLD, and the panel never goes away.
SLOW='s#^  return tab;#  await tab.evaluate("(() => { const raf = requestAnimationFrame; window.requestAnimationFrame = (run) => setTimeout(() => raf(run), 250); })()");\n  return tab;#'
sed -e "$SLOW" $T > scripts/dev-reach-slow.test.mjs
grep -v 'evaluate(PAINT)' scripts/dev-reach-slow.test.mjs > scripts/dev-reach-old.test.mjs
for i in 1 2; do run scripts/dev-reach-slow.test.mjs "slow frames, with the wait"; run scripts/dev-reach-old.test.mjs "slow frames, OLD"; done
sed -i 's#^  mountPanelAway(ctx);##' src/element/palette-say.js; grep -c mountPanelAway src/element/palette-say.js
for i in 1 2; do run scripts/dev-reach-old.test.mjs "slow frames, BARE"; done
true
