#!/bin/bash
# __wt_install_deps and the wt_init stack default against stubbed installers; nothing real gets installed.
# shellcheck disable=SC2034  # TI_* are read indirectly by worktree-core.sh
here="$(cd "${BASH_SOURCE[0]%/*}" && pwd)"
tmp=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
fail=0
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; cat "$tmp/log" 2>/dev/null; fail=1; fi; }

git_bin=$(command -v git)
mkdir "$tmp/bin"
for c in pnpm bun yarn npm uv make; do
    printf '#!/bin/sh\necho "%s $* @ $(basename "$PWD")" >>"%s/log"\n' "$c" "$tmp" >"$tmp/bin/$c"
    chmod +x "$tmp/bin/$c"
done
nvm() { echo "nvm $* @ $(basename "$PWD")" >>"$tmp/log"; }

source "$here/worktree-core.sh"
PATH="$tmp/bin:/usr/bin:/bin"

run() {
    local name="$1"; shift
    rm -rf "${tmp:?}/$name" "$tmp/log"
    mkdir "$tmp/$name"
    local f
    for f in "$@"; do touch "$tmp/$name/$f"; done
    __wt_install_deps ti "$tmp/$name" >/dev/null 2>&1
    touch "$tmp/log"
}

TI_PY_FRAMEWORK=""
TI_INSTALL_CMD=""

run pn package.json pnpm-lock.yaml .nvmrc
check "pnpm lock: nvm use then frozen install in the worktree" '[ "$(cat "$tmp/log")" = "nvm use @ pn
pnpm install --frozen-lockfile @ pn" ]'

run np package.json package-lock.json
check "npm lock: npm ci, no nvm without .nvmrc" '[ "$(cat "$tmp/log")" = "npm ci @ np" ]'

run yn package.json yarn.lock
check "yarn lock: frozen yarn install" '[ "$(cat "$tmp/log")" = "yarn install --frozen-lockfile @ yn" ]'

run bn package.json bun.lockb
check "bun lockb: frozen bun install" '[ "$(cat "$tmp/log")" = "bun install --frozen-lockfile @ bn" ]'

run pb package.json pnpm-lock.yaml package-lock.json
check "pnpm lock wins over a stray npm lock" '[ "$(cat "$tmp/log")" = "pnpm install --frozen-lockfile @ pb" ]'

run nolock package.json
check "package.json without a lockfile: nothing runs" '[ ! -s "$tmp/log" ]'

run uvl pyproject.toml uv.lock
check "uv.lock without PY_FRAMEWORK: uv sync" '[ "$(cat "$tmp/log")" = "uv sync @ uvl" ]'

run mixed package.json pnpm-lock.yaml uv.lock
check "pnpm + uv at root: both run" '[ "$(cat "$tmp/log")" = "pnpm install --frozen-lockfile @ mixed
uv sync @ mixed" ]'

run poetry pyproject.toml poetry.lock
check "poetry project: nothing runs" '[ ! -s "$tmp/log" ]'

TI_PY_FRAMEWORK="uv"
run uvpy pyproject.toml
check "PY_FRAMEWORK=uv with pyproject and no lock: uv sync" '[ "$(cat "$tmp/log")" = "uv sync @ uvpy" ]'

run uvts package.json pnpm-lock.yaml
check "PY_FRAMEWORK=uv on a TS root: pnpm only" '[ "$(cat "$tmp/log")" = "pnpm install --frozen-lockfile @ uvts" ]'
TI_PY_FRAMEWORK=""

TI_INSTALL_CMD="make setup && make engine-setup"
run custom package.json pnpm-lock.yaml uv.lock
check "INSTALL_CMD replaces lockfile detection" '[ "$(cat "$tmp/log")" = "make setup @ custom
make engine-setup @ custom" ]'
TI_INSTALL_CMD=":"
run skip package.json pnpm-lock.yaml
check "INSTALL_CMD=: skips install" '[ ! -s "$tmp/log" ]'
TI_INSTALL_CMD=""

rm "$tmp/bin/pnpm"
run nopnpm package.json pnpm-lock.yaml
out=$(__wt_install_deps ti "$tmp/nopnpm" 2>&1)
check "pnpm missing: warns, nothing runs" '[ ! -s "$tmp/log" ] && [[ "$out" == *"pnpm not on PATH"* ]]'

unset -f nvm
run nonvm package.json package-lock.json .nvmrc
check "no nvm in shell: install still runs" '[ "$(cat "$tmp/log")" = "npm ci @ nonvm" ]'

printf '#!/bin/sh\necho "pnpm $* @ $(basename "$PWD")" >>"%s/log"\n' "$tmp" >"$tmp/bin/pnpm"
chmod +x "$tmp/bin/pnpm"
ens="$tmp/ens"
rm -rf "$ens" "$tmp/log"
"$git_bin" init -q "$ens"
echo v1 >"$ens/pnpm-lock.yaml"
wt_ensure_deps ti "$ens" >/dev/null 2>&1
check "ensure: missing node_modules installs once" '[ "$(grep -c "pnpm install" "$tmp/log")" = 1 ]'
check "ensure: stamp lands in the git dir, not the tree" '[ -s "$ens/.git/wt-deps-stamp" ] && [ ! -e "$ens/wt-deps-stamp" ]'
mkdir "$ens/node_modules"
out=$(wt_ensure_deps ti "$ens" 2>&1)
check "ensure: unchanged lockfile with node_modules is current" '[ "$out" = "deps current" ] && [ "$(grep -c "pnpm install" "$tmp/log")" = 1 ]'
echo v2 >"$ens/pnpm-lock.yaml"
wt_ensure_deps ti "$ens" >/dev/null 2>&1
check "ensure: a changed lockfile reinstalls" '[ "$(grep -c "pnpm install" "$tmp/log")" = 2 ]'
rm -rf "$ens/node_modules"
wt_deps_current ti "$ens"
check "current: node_modules gone means not current" '[ $? -ne 0 ]'
rm "$tmp/bin/pnpm"
stamp_before=$(cat "$ens/.git/wt-deps-stamp")
wt_ensure_deps ti "$ens" >/dev/null 2>&1
rc=$?
check "ensure: pnpm missing fails and keeps the old stamp" '[ $rc -ne 0 ] && [ "$(cat "$ens/.git/wt-deps-stamp")" = "$stamp_before" ]'
nolock="$tmp/ens-nolock"
"$git_bin" init -q "$nolock"
echo '{}' >"$nolock/package.json"
out=$(wt_ensure_deps ti "$nolock" 2>&1)
check "ensure: no lockfile is current, nothing runs" '[ "$out" = "deps current" ] && [ ! -e "$nolock/.git/wt-deps-stamp" ]'

wizard() {
    local base="$1"
    mkdir -p "$tmp/wiz"
    cp "$here/worktree-core.sh" "$tmp/wiz/"
    (
        cd "$base" || exit 1
        __WT_CORE_LOADED=""
        source "$tmp/wiz/worktree-core.sh"
        # name, prefix, base, stack, default branches, env files, direnv, archive, pin version, install cmd, ws alias
        printf 'wiz\nwizwt\n\n\n\n\nn\n\nn\nmake setup\n\n' | wt_init >/dev/null 2>&1
    )
}
origin="$tmp/origin"
"$git_bin" init -q -b main "$origin"
echo '{}' >"$origin/package.json"
"$git_bin" -C "$origin" add package.json
"$git_bin" -C "$origin" -c user.email=t@t -c user.name=t commit -q -m init
mkdir "$tmp/wizproj"
"$git_bin" clone -q --bare "$origin" "$tmp/wizproj/.bare"
PATH="$PATH:${git_bin%/*}" wizard "$tmp/wizproj"
conf="$tmp/wiz/wt-wiz.sh"
check "wizard: package.json in .bare defaults stack to node" 'grep -qx "WIZWT_STACK=\"node\"" "$conf"'
check "wizard: install command lands in config" 'grep -qx "WIZWT_INSTALL_CMD=\"make setup\"" "$conf"'
check "wizard: node stack writes no stale install hint" 'grep -qx "WIZWT_PKG_HINT=\"\"" "$conf"'

echo '{"a":1}' >"$tmp/wiz/package.json"
echo x >"$tmp/wiz/.env"
check "bootstrap: a tracked file is kept" '__wt_tracked_file "$origin" "$tmp/wiz/package.json"'
check "bootstrap: an untracked file is copied" '! __wt_tracked_file "$origin" "$tmp/wiz/.env"'

mkdir -p "$tmp/gt/workspace/scripts" "$tmp/feat/.giantmem/features"
echo 'import sys; print(*sys.argv[1:])' >"$tmp/gt/workspace/scripts/feature.py"
new_feature() { GIANT_TOOLING_DIR="$tmp/gt" __wt_create_feature ti "$1" "$tmp/feat" | tail -1; }
check "feature: plain branch keeps its name" '[ "$(new_feature auth)" = "--cwd $tmp/feat new auth --branch=auth --skip-checkout" ]'
check "feature: slashed branch names it by the last segment" '[ "$(new_feature fix/auth)" = "--cwd $tmp/feat new auth --branch=fix/auth --skip-checkout" ]'

exit $fail
