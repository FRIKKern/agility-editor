# LAB, never merge: the same pictures before and after, as one packed text at the end of the log.
set -u
root=$PWD
git fetch -q --depth 1 origin "$LAB_BASE" && git worktree add -q --detach ../base "$LAB_BASE" || exit 1
ln -s "$root/node_modules" ../base/node_modules
cp scripts/lab-row.mjs ../base/scripts/
export LAB_PHOTO=$root/scripts/lab-photo.jpg CI=1
fc-list | grep -i liberation | head -3
LAB_OUT=$root/out/after node --test --test-reporter=spec scripts/lab-row.mjs; s=$?
[ "${LAB_ONLY_AFTER:-}" = 1 ] || (cd ../base && LAB_BEFORE=1 LAB_OUT=$root/out/before node --test --test-reporter=spec scripts/lab-row.mjs)
tar czf out.tgz out; ls -la out.tgz
echo "PACK BEGIN"; base64 -w 4000 out.tgz | sed 's/^/P:/'; echo "PACK END"
exit $s
