# LAT-1 at 4x CPU on main, drop-where-shown and safe-moves, ten runs each, in turn: at most three late moves more than main, the level that was accepted.
. ./lab-run.sh; set +e
for p in main:b2fe7886d609cc809789bce828c0fa45505e3fc6 drop:d0fd901e688f269feac7917b301bb925ce56e3ab; do git fetch -q --depth 1 origin ${p#*:}; git worktree add -q --detach /tmp/${p%%:*} ${p#*:}; cp -r node_modules /tmp/${p%%:*}/; cp lat.test.mjs speed.test.mjs /tmp/${p%%:*}/scripts/; cp test-support/drops.mjs /tmp/${p%%:*}/test-support/; done
cp lat.test.mjs speed.test.mjs scripts/; ln -s $PWD /tmp/safe; : > /tmp/late
for i in 1 2 3 4 5 6 7 8 9 10; do for w in main drop safe; do cd /tmp/$w; say "$w $i" 'LAT|not ok|error:' node --test --test-reporter=tap scripts/lat.test.mjs | tee -a /tmp/late; grep -q "FAILED $w $i " /tmp/late && BAD=1; done; done
for w in main drop safe; do n=$(awk -v w="== $w " 'index($0,"== ")==1{on=index($0,w)==1} on' /tmp/late | grep -c 'LAT {'); l=$(awk -v w="== $w " 'index($0,"== ")==1{on=index($0,w)==1} on' /tmp/late | grep -o '"move":\[[^]]*\]' | grep -oE '[0-9]+' | wc -l); echo "LATE $w: $l late moves in $n runs"; [ "$n" = 10 ] || BAD=1; [ "$w" = main ] && base=$l; [ "$l" -le $((base + 3)) ] || BAD=1; done
cd /tmp/main; SPEED_OUT=/tmp/speed-main.json say 'speed main, to compare with' 'SPEED|not ok|error:' node --test --test-reporter=tap scripts/speed.test.mjs
for w in drop safe; do cd /tmp/$w; SPEED_MAIN=/tmp/speed-main.json say "speed $w" 'SPEED|not ok|error:' node --test --test-reporter=tap scripts/speed.test.mjs; done
done_
