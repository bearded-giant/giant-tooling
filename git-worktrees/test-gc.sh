#!/bin/bash
# wt_gc against a throwaway bare layout; glab and giantmem are stubbed so nothing leaves the temp dir.
# shellcheck disable=SC2034  # TGC_* and CLAUDECODE are read indirectly by worktree-core.sh
here="$(cd "${BASH_SOURCE[0]%/*}" && pwd)"
tmp=$(cd "$(mktemp -d)" && pwd -P)
holder=""
trap '[ -n "$holder" ] && kill "$holder" 2>/dev/null; rm -rf "$tmp"' EXIT
unset TMUX CLAUDECODE
export WT_REMOVED_DIR="$tmp/removed"
fail=0
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fail=1; fi; }

git init -q -b main "$tmp/origin"
git -C "$tmp/origin" commit -q --allow-empty -m init
mkdir "$tmp/proj"
git clone -q --bare "$tmp/origin" "$tmp/proj/.bare"

source "$here/worktree-core.sh"
TGC_BASE="$tmp/proj"
TGC_DEFAULT_BRANCHES="main"
wt_register tgc

workspace_init() { mkdir -p "$1/.giantmem"; }
__wt_create_feature() { :; }
giantmem() { :; }
merged_json=""
glab() { cat >/dev/null; printf '%s' "$merged_json"; }

add() {
    (if [ -n "${2:-}" ]; then CLAUDECODE=1; fi; tgca "$1" main <<<y >/dev/null 2>&1)
    git -C "$tmp/proj/$1" commit -q --allow-empty -m "$1"
}
add a claude
add b claude
add c
add d claude
add e claude
add f claude
add h claude
add i claude
add j claude
add fix/k claude
for h in agent-x tidelock-x; do
    br=$([ "$h" = agent-x ] && echo g || echo tidelock/x)
    git -C "$tmp/proj/.bare" worktree add -q -b "$br" ".claude/worktrees/$h" main
    git -C "$tmp/proj/.bare/.claude/worktrees/$h" commit -q --allow-empty -m "$h"
done

check "marker written only from a claude shell" '[ -f "$tmp/proj/.bare/worktrees/a/claude-created" ] && [ ! -f "$tmp/proj/.bare/worktrees/c/claude-created" ]'

tip() { git -C "$1" rev-parse HEAD; }
merged_json="[{\"sha\":\"$(tip "$tmp/proj/j")\"},{\"sha\":\"$(tip "$tmp/proj/h")\"},{\"sha\":\"$(tip "$tmp/proj/i")\"},{\"sha\":\"$(tip "$tmp/proj/a")\"},{\"sha\":\"$(tip "$tmp/proj/c")\"},{\"sha\":\"$(tip "$tmp/proj/d")\"},{\"sha\":\"$(tip "$tmp/proj/e")\"},{\"sha\":\"$(tip "$tmp/proj/.bare/.claude/worktrees/agent-x")\"},{\"sha\":\"$(tip "$tmp/proj/.bare/.claude/worktrees/tidelock-x")\"}]"
echo dirty >"$tmp/proj/e/file.txt"
mkdir -p "$tmp/proj/f/.giantmem/features/f"
printf '{\n  "name": "f",\n  "status": "complete"\n}\n' >"$tmp/proj/f/.giantmem/features/f/meta.json"
# h: multi-PR feature under another name (worktree switched branch), tasks left after this merge
mkdir -p "$tmp/proj/h/.giantmem/features/plan-h" "$tmp/proj/h/.giantmem/features/h"
printf '{\n  "name": "plan-h",\n  "status": "in_progress"\n}\n' >"$tmp/proj/h/.giantmem/features/plan-h/meta.json"
printf '## 1. first pr\n\n- [x] 1.1 ship\n\n## 2. second pr\n\n  - [ ] 2.1 build\n' >"$tmp/proj/h/.giantmem/features/plan-h/tasks.md"
printf '{\n  "name": "h",\n  "status": "complete"\n}\n' >"$tmp/proj/h/.giantmem/features/h/meta.json"
printf -- '- [ ] 1.1 left behind\n' >"$tmp/proj/h/.giantmem/features/h/tasks.md"
# i: auto-seeded feature, tasks.md still the template
mkdir -p "$tmp/proj/i/.giantmem/features/i"
printf '{\n  "name": "i",\n  "status": "in_progress"\n}\n' >"$tmp/proj/i/.giantmem/features/i/meta.json"
printf '## 1. {Section}\n\n- [ ] 1.1 ...\n' >"$tmp/proj/i/.giantmem/features/i/tasks.md"
# fix/k: slashed branch, its feature is named for the last segment
mkdir -p "$tmp/proj/fix/k/.giantmem/features/k"
printf '{\n  "name": "k",\n  "status": "complete"\n}\n' >"$tmp/proj/fix/k/.giantmem/features/k/meta.json"
# j: no feature, worktree tasks file with an open line
mkdir -p "$tmp/proj/j/.giantmem"
printf -- '- [x] 1.1 shipped (sha abc1234)\n- [ ] 1.2 follow-up\n' >"$tmp/proj/j/.giantmem/tasks.md"
(cd "$tmp/proj/d" && exec sleep 60) &
holder=$!
sleep 1

cd "$tmp" || exit 1
mkdir "$tmp/proj/.bare/wt-gc.lock"
locked=$(tgcgc)
check "live lock: concurrent run skips" 'grep -q "gc already running" <<<"$locked" && [ -d "$tmp/proj/a" ]'
touch -t 202001010000 "$tmp/proj/.bare/wt-gc.lock"
dry=$(tgcgc --dry-run)
check "stale lock: taken over and released" '[ ! -d "$tmp/proj/.bare/wt-gc.lock" ] && grep -q "would remove" <<<"$dry"'
check "dry run removes nothing" '[ -d "$tmp/proj/a" ] && [ -d "$tmp/proj/f" ]'
check "dry run names a, f, agent worktree" 'grep -q "a: would remove (merged)" <<<"$dry" && grep -q "f: would remove (feature complete)" <<<"$dry" && grep -q "g: would remove (merged)" <<<"$dry"'

out=$(tgcgc)
echo "$out" | sed 's/^/     /'
check "merged + marked: worktree and branch gone" '[ ! -d "$tmp/proj/a" ] && ! git -C "$tmp/proj/.bare" rev-parse -q --verify refs/heads/a >/dev/null'
check "not merged, no feature: kept" '[ -d "$tmp/proj/b" ]'
check "unmarked: kept" '[ -d "$tmp/proj/c" ]'
check "in use: kept" '[ -d "$tmp/proj/d" ] && grep -q "d: keep, in use" <<<"$out"'
check "dirty: kept" '[ -d "$tmp/proj/e" ] && grep -q "e: keep, uncommitted" <<<"$out"'
check "feature complete: worktree gone, branch kept" '[ ! -d "$tmp/proj/f" ] && git -C "$tmp/proj/.bare" rev-parse -q --verify refs/heads/f >/dev/null'
check "slashed branch, feature complete: worktree gone" '[ ! -d "$tmp/proj/fix/k" ]'
check "merged, open feature with tasks left: kept" '[ -d "$tmp/proj/h" ] && grep -q "h: keep, feature plan-h has open tasks" <<<"$out"'
check "merged, seeded feature only: removed" '[ ! -d "$tmp/proj/i" ]'
check "merged, open worktree tasks: kept" '[ -d "$tmp/proj/j" ] && grep -q "j: keep, worktree tasks.md has open tasks" <<<"$out"'
check "harness agent worktree: removed" '[ ! -d "$tmp/proj/.bare/.claude/worktrees/agent-x" ]'
check "tidelock run: kept" '[ -d "$tmp/proj/.bare/.claude/worktrees/tidelock-x" ]'

exit $fail
