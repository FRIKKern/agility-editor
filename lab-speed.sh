# LAT-1 at 4x CPU on main, drop-where-shown and safe-moves, ten runs each, in turn: at most one late move over the ten.
. ./lab-run.sh; set +e
for p in main:b2fe7886d609cc809789bce828c0fa45505e3fc6 drop:660b146e7f1101de56d95ab0f18fb12bea4555f3; do git fetch -q --depth 1 origin ${p#*:}; git worktree add -q --detach /tmp/${p%%:*} ${p#*:}; cp -r node_modules /tmp/${p%%:*}/; cp lat.test.mjs speed.test.mjs /tmp/${p%%:*}/scripts/; done
cp lat.test.mjs speed.test.mjs scripts/; ln -s $PWD /tmp/safe; : > /tmp/late
for i in 1 2 3 4 5 6 7 8 9 10; do for w in main drop safe; do cd /tmp/$w; say "$w $i" 'LAT|not ok|error:' node --test --test-reporter=tap scripts/lat.test.mjs | tee -a /tmp/late; grep -q "FAILED $w $i " /tmp/late && BAD=1; done; done
for w in main drop safe; do n=$(awk -v w="== $w " 'index($0,"== ")==1{on=index($0,w)==1} on' /tmp/late | grep -c 'LAT {'); l=$(awk -v w="== $w " 'index($0,"== ")==1{on=index($0,w)==1} on' /tmp/late | grep -o '"move":\[[^]]*\]' | grep -oE '[0-9]+' | wc -l); echo "LATE $w: $l late moves in $n runs"; [ "$n" = 10 ] || BAD=1; [ "$w" = main ] || [ "$l" -le 1 ] || BAD=1; done
for w in drop safe; do cd /tmp/$w; say "speed $w" 'SPEED|not ok|error:' node --test --test-reporter=tap scripts/speed.test.mjs; done
done_
