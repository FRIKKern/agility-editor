# LAT-1 at 4x CPU on main, on drop-where-shown and on safe-moves, ten runs each, in turn; then the work in one pointer move.
for p in main:b2fe7886d609cc809789bce828c0fa45505e3fc6 drop:53aa9ef861b339db8cbf9fa46baed8687bf3eaef; do git fetch -q --depth 1 origin ${p#*:}; git worktree add -q --detach /tmp/${p%%:*} ${p#*:}; cp -r node_modules /tmp/${p%%:*}/; cp lat.test.mjs speed.test.mjs /tmp/${p%%:*}/scripts/; done
cp lat.test.mjs speed.test.mjs scripts/; ln -s $PWD /tmp/safe
R="--test --test-reporter=tap"
for i in 1 2 3 4 5 6 7 8 9 10; do for w in main drop safe; do (cd /tmp/$w && node $R scripts/lat.test.mjs | grep -E 'LAT|not ok|error:' | sed "s/^/$w /") || true; done; done
for w in drop safe; do echo "== $w"; (cd /tmp/$w && node $R scripts/speed.test.mjs | grep -E "SPEED|not ok|error:") || true; done
