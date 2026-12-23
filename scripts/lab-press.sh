# LAB: the same real presses on this head, on this head without the last mend, and on main. Only the first decides.
T=scripts/dev-press-after-field.test.mjs
echo "=== WITH THE MEND"; node --test $T; first=$?
echo "=== WITHOUT THE MEND"; git apply scripts/lab-nomend.diff && node --test $T; echo "exit without the mend: $?"
git apply -R scripts/lab-nomend.diff
echo "=== MAIN ade97fbb"
git fetch -q --depth 1 origin ade97fbb5717aea98936fb4d2f7d45c45790e183 && git worktree add -q --detach ../lab-main FETCH_HEAD \
  && cp $T ../lab-main/$T && ln -s "$PWD/node_modules" ../lab-main/node_modules && (cd ../lab-main && node --test $T)
echo "exit on main: $?"
exit $first
