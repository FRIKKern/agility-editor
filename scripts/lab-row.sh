# LAB, never merge: the same pictures before, with messages on a line of their own (a), and in the row (b).
# LAB_PART=main: the widths most people have. LAB_PART=between: where a and b differ.
set -u
root=$PWD
for v in before:$LAB_BASE a:$LAB_A; do
  git fetch -q --depth 1 origin "${v#*:}" && git worktree add -q --detach "../${v%%:*}" "${v#*:}" || exit 1
  cp -al node_modules "../${v%%:*}/node_modules" && cp scripts/lab-row.mjs "../${v%%:*}/scripts/" || exit 1
done
export LAB_PHOTO="$root/scripts/lab-photo.jpg" CI=1
fc-list | grep -i liberation | head -2
bad=0
# shoot <version> <folder> <widths> [<more settings>]: the pictures, then all of them in the log.
shoot() {
  name=$1 dir=$2 widths=$3; shift 3
  (cd "$dir" && env LAB_WIDTHS="$widths" LAB_OUT="$root/out/$name" "$@" node --test --test-reporter=spec scripts/lab-row.mjs) || bad=1
  tar czf "$root/$name.tgz" -C "$root/out" "$name"; ls -la "$root/$name.tgz"
  echo "PACK BEGIN $name"; base64 -w 4000 "$root/$name.tgz" | sed 's/^/P:/'; echo "PACK END $name"
}
if [ "$LAB_PART" = main ]; then
  shoot b . 1440,390
  shoot before ../before 1440,390 LAB_BEFORE=1
else
  shoot b . 1024,768
  shoot a ../a 1440,1024,768 LAB_LIGHT=1
  shoot before ../before 1024,768 LAB_BEFORE=1
fi
exit $bad
