#!/bin/bash
# __wt_remove against a throwaway bare layout; giantmem is stubbed so nothing leaves the temp dir.
# shellcheck disable=SC2034  # TRM_* is read indirectly by worktree-core.sh
here="$(cd "${BASH_SOURCE[0]%/*}" && pwd)"
tmp=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
unset TMUX CLAUDECODE
export WT_REMOVED_DIR="$tmp/removed"
fail=0
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fail=1; fi; }

git init -q -b main "$tmp/origin"
printf '.giantmem/\n.env\n' >"$tmp/origin/.gitignore"
git -C "$tmp/origin" add .
git -C "$tmp/origin" commit -q -m init
mkdir "$tmp/proj"
git clone -q --bare "$tmp/origin" "$tmp/proj/.bare"

source "$here/worktree-core.sh"
TRM_BASE="$tmp/proj"
TRM_DEFAULT_BRANCHES="main"
wt_register trm
sweep_rc=0
giantmem() { [ "$1 $2" = "db index" ] && return $sweep_rc; return 0; }

add() {
    git -C "$tmp/proj/.bare" worktree add -q -b "$1" "$tmp/proj/$1" main
    mkdir "$tmp/proj/$1/.giantmem"
    head -c 100000 /dev/zero >"$tmp/proj/$1/.giantmem/shot.png"
    echo x >"$tmp/proj/$1/.env"
}
for w in clean dirty locked sweep one two front fix/k; do add "$w"; done
echo x >"$tmp/proj/dirty/new.txt"
git -C "$tmp/proj/.bare" worktree lock "$tmp/proj/locked"
mkdir "$tmp/proj/plain"
cd "$tmp" || exit 1
[ -d "$tmp/proj/fix/k/.git" ] || [ -f "$tmp/proj/fix/k/.git" ] || { echo "FAIL fixture"; exit 1; }
shot() { ls "$tmp/removed/proj/$1"-*/shot.png >/dev/null 2>&1; }

trmr clean <<<y >/dev/null
check "clean, ignored files present: removed without force" '[ ! -d "$tmp/proj/clean" ]'
check "file the sweep skips is kept" 'shot clean'

out=$(trmr dirty <<<y)
check "dirty: kept, .giantmem intact" '[ -f "$tmp/proj/dirty/.giantmem/shot.png" ]'
check "dirty: names the file and force" 'grep -q "new.txt" <<<"$out" && grep -q -- "--force" <<<"$out"'
trmr dirty -f >/dev/null
check "dirty with force: removed, workspace kept" '[ ! -d "$tmp/proj/dirty" ] && shot dirty'

out=$(trmr clean <<<y); rc=$?
check "already gone: says so, no force hint, rc 0" '[ $rc -eq 0 ] && grep -q "already removed" <<<"$out" && ! grep -q -- "--force" <<<"$out"'

trmr locked <<<y >/dev/null 2>&1
check "git refuses after the move: .giantmem put back" '[ -f "$tmp/proj/locked/.giantmem/shot.png" ]'

sweep_rc=1; trmr sweep <<<y >/dev/null; sweep_rc=0
check "sweep fails: nothing removed" '[ -f "$tmp/proj/sweep/.giantmem/shot.png" ]'

trmr one two <<<$'y\ny' >/dev/null
check "two names: both removed" '[ ! -d "$tmp/proj/one" ] && [ ! -d "$tmp/proj/two" ]'
trmr -f front >/dev/null 2>&1
check "force before the name" '[ ! -d "$tmp/proj/front" ]'
trmr fix/k <<<y >/dev/null
check "slashed branch: removed, workspace kept" '[ ! -d "$tmp/proj/fix/k" ] && shot fix-k'
trmr plain <<<y >/dev/null 2>&1; rc=$?
check "plain directory: refused, left" '[ $rc -eq 1 ] && [ -d "$tmp/proj/plain" ]'

list=$(wt_removed)
check "wt_removed: lists every kept workspace and a total" '[ "$(grep -c " proj/" <<<"$list")" -eq 6 ] && grep -q "total, 6 kept" <<<"$list"'
one=$(basename "$tmp"/removed/proj/one-*)
wt_removed rm "proj/$one" <<<n >/dev/null
check "wt_removed rm: no answer of y, nothing deleted" '[ -d "$tmp/removed/proj/$one" ]'
wt_removed rm "proj/$one" <<<y >/dev/null
check "wt_removed rm <name>: only that one deleted" '[ ! -d "$tmp/removed/proj/$one" ] && shot two'
mkdir -p "$tmp/outside/x"
wt_removed rm ../outside/x <<<y >/dev/null; rc=$?
check "wt_removed rm: a path off the list is refused" '[ $rc -eq 1 ] && [ -d "$tmp/outside/x" ]'
wt_removed rm <<<y >/dev/null; rc=$?
check "wt_removed rm: no name deletes nothing" '[ $rc -eq 1 ] && shot two'
wt_removed rm --all <<<y >/dev/null
check "wt_removed rm --all: empty, folder itself stays" '[ -d "$tmp/removed" ] && [ -z "$(ls -A "$tmp/removed")" ]'
check "wt_removed: says so when nothing is kept" 'wt_removed | grep -q "Nothing kept"'

exit $fail
