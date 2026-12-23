# LAB, never merge: the same pictures before, with messages on a line of their own (a), and in the row (b).
set -u
root=$PWD
for v in base:$LAB_BASE a:$LAB_A; do
  git fetch -q --depth 1 origin "${v#*:}" && git worktree add -q --detach "../${v%%:*}" "${v#*:}" || exit 1
  ln -s "$root/node_modules" "../${v%%:*}/node_modules"; cp scripts/lab-row.mjs "../${v%%:*}/scripts/"
done
export LAB_PHOTO=$root/scripts/lab-photo.jpg CI=1
fc-list | grep -i liberation | head -2
pack() { tar czf "$root/$1.tgz" -C "$root/out" "$1"; ls -la "$root/$1.tgz"; echo "PACK BEGIN $1"; base64 -w 4000 "$root/$1.tgz" | sed 's/^/P:/'; echo "PACK END $1"; }
go() { node --test --test-reporter=spec scripts/lab-row.mjs; }
LAB_WIDTHS=1440,390,768,1024 LAB_OUT=$root/out/b go; s=$?; pack b
(cd ../a && LAB_WIDTHS=768,1024 LAB_LIGHT=1 LAB_OUT=$root/out/a go); pack a
(cd ../base && LAB_WIDTHS=1440,390,768 LAB_BEFORE=1 LAB_OUT=$root/out/before go); pack before
exit $s
