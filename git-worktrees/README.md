# worktrees

Per-project git worktree management. One shared core (`worktree-core.sh`) plus a small config file per project (`wt-{name}.sh`) that binds prefix-style shell functions, e.g. `myprjwt`, `myprjwtl`, `myprjwtr`.

## Quick start

```bash
# 1. Clone giant-tooling somewhere, e.g.
git clone <repo-url> ~/dev/giant-tooling

# 2. Bootstrap (add to .bashrc / .zshrc)
source ~/dev/giant-tooling/git-worktrees/worktree-core.sh

# 3. Create a project (pick one)
wt_init                              # wizard for a fresh clone
wt_adopt /path/to/existing/repo      # convert an existing clone in place

# 4. Use the prefix functions the wizard binds
{prefix} <branch>                    # switch to or create a worktree (local branch only)
{prefix} <branch> --push             # ...and push the new branch to origin
{prefix}l                            # list worktrees
{prefix}r <branch>... [-f]           # remove (sweeps .giantmem into live.db, keeps a copy, prunes its claude session dirs after)
{prefix}gc [--dry-run]               # remove Claude-made worktrees that are finished (see below)
wt_removed                           # list workspaces kept from removed worktrees, with sizes
wt_removed rm <name>... | --all      # delete them, after a confirmation
```

After step 2, `wt_init`, `wt_adopt`, and `wt_projects` exist in every shell. Run `wt_init` once per project. The wizard writes a `wt-{name}.sh` config file beside `worktree-core.sh`. To keep configs in a separate (e.g. private) dir, see [Install](#install) below.

## Philosophy

The whole thing is opinionated and bespoke. A few load-bearing choices that drive everything else:

The bare repo lives at `{base}/.bare` and worktrees are siblings, not children. This keeps the canonical git data in one fixed spot and lets each branch have its own checkout dir without the usual nested-`.git` confusion. Cost: the layout is non-standard, so `cd repo && git status` only works inside a worktree.

Per-project prefix functions (`cwt`, `awt`, etc.) are how you actually use this. `wt_register` binds twenty-odd functions per prefix using `eval`, then your muscle memory does the rest. Two-key moves replace ten-key git invocations. The wizard exists because writing a config by hand is friction nobody needs.

Worktrees are throwaway. Spin one up for a feature, do the work, kill the worktree when done, never touch git directly. Before removal, `.giantmem/` is swept into the giantmem `live.db` (via `giantmem db index backfill --workspace`), so context survives in the searchable DB even after the worktree dir is gone. `giantmem workspace restore <old-worktree-path>` writes it back to disk once you recreate the worktree.

A new worktree comes up with its dependencies installed. Setup runs after the checkout exists, so it just looks at the lockfiles in the worktree root: `pnpm-lock.yaml`, `bun.lock`/`bun.lockb`, `yarn.lock` or `package-lock.json` gets a frozen install (with `nvm use` first when there's an `.nvmrc`), and `uv.lock` gets `uv sync`. A repo with both gets both. No per-stack config needed, and a Python project that moves to TS just works. Only the root counts, so a repo whose real setup lives elsewhere (a Python app nested in a TS monorepo, a registry token wrapper) sets `{PREFIX}_INSTALL_CMD` in its config, like `make setup && make engine-setup`; that replaces lockfile detection, and `:` turns installs off. Deps then have to keep up with the lockfiles after pulls, rebases and carries: `wt_ensure_deps <prefix> <dir>` installs only when `node_modules` or `.venv` is missing or a lockfile, `.nvmrc` or the install config changed since its last good install (a hash kept in the worktree's git dir as `wt-deps-stamp`), and returns non-zero when the install warned, so callers can report it. `wt_deps_current <prefix> <dir>` is the check alone. Test: `test-install.sh`.

Because a worktree usually maps one-to-one to a feature, creating one runs the same `feature.py new` that Claude's `/new-feature` uses, so the `.giantmem/features/<name>/` folder (proposal, tasks, facts, notes, specs) is scaffolded before you start. The name is the last segment of the branch, so `fix/auth` gets a feature called `auth`. Base branches (main/master/develop/stage) are skipped.

`wt_init` is for greenfield (clone fresh). `wt_adopt` is for "I already have a working clone with WIP I don't want to lose" -- it converts the existing repo in place, preserving uncommitted/untracked files. The two flows exist because the cost of getting either one wrong is real lost work, and most "convert to worktree" advice on the internet drops your WIP on the floor.

`worktree-core.sh` is bash-only, no external deps, no config files outside of the per-project shell scripts it generates. You can read the whole thing in one sitting. If something breaks, the call graph is small and obvious.

## Files

| File | Purpose |
|------|---------|
| `worktree-core.sh` | Shared library. Defines `wt_init`, `wt_adopt`, `wt_register`, `wt_rename_prefix`, plus all `__wt_*` helpers used by per-project prefixes. |
| `wt-{name}.sh` | Per-project config (one file per project). Sets env vars (base dir, stack, default branches, etc.) and calls `wt_register {prefix}` to bind shell functions. Source it from your shell rc, or auto-load via your dotfiles. |

## Layout

Each project lives in its own base directory with a bare repo and worktree siblings:

```
~/dev/{name}-wt/
  .bare/              git bare repo (origin lives here)
  main/               worktree for main branch
  feature-x/          worktree for feature branch
  wt-bootstrap/       shared files copied into new worktrees (.env, etc.)
```

## Two ways to start a project

### 1. Greenfield: `wt_init` then `{prefix}_init`

Use this when starting from scratch with a remote URL or a repo path you haven't touched yet.

```bash
wt_init
# Wizard prompts: project name, prefix, base dir, stack,
# default branch order, env files, archive name, version file, etc.
# Creates wt-{name}.sh and sources it.

{prefix}_init git@github.com:org/repo.git
# Clones bare into $base/.bare, fetches, creates first worktree
# at $base/{default-branch}/.
```

### 2. Adopt: `wt_adopt` then `wt_init`

Use this when you already have a working clone with WIP, untracked files, or local-only branches you want to keep. Converts the existing repo in place.

```bash
cd ~/dev/myrepo
wt_adopt
# Confirms, then:
#   moves .git -> ~/dev/myrepo-wt/.bare (sets core.bare=true)
#   moves working tree -> ~/dev/myrepo-wt/{current-branch}/
#   wires worktree metadata manually so WIP/untracked survive
# Original ~/dev/myrepo is gone after this.

wt_init
# Wizard. Set base dir to ~/dev/myrepo-wt when prompted.
# Detects existing .bare and tells you to SKIP {prefix}_init.
# Stack defaults to node when the repo has a root package.json.
```

`wt_adopt` errors out on: not a git repo, already bare, detached HEAD, submodules present (unsupported), linked worktree (`.git` is a file), or target `{name}-wt` already exists.

## Generated commands per prefix

After `wt_register {prefix}` runs (from a sourced `wt-*.sh`), these functions exist:

| Command | What |
|---------|------|
| `{prefix} <branch>` | switch to worktree, or create if missing (add `--push`/`-p` to push the new branch to origin; default is local-only). Inside tmux, create also prompts to rename the current window, default `{branch} wt` |
| `{prefix}l` | list worktrees |
| `{prefix}b` | list branches |
| `{prefix}s` | status across worktrees |
| `{prefix}a <branch> [base] [--push]` | add worktree explicitly (local-only unless `--push`/`-p`) |
| `{prefix}r <branch>... [-f]` | remove one or more worktrees. One with uncommitted files is refused and lists them; `-f` discards them and skips the confirmation. `.giantmem/` is swept into `live.db`, then moved to `~/giantmem_removed/<project>/<branch>-<timestamp>/` (`WT_REMOVED_DIR` overrides), since the sweep skips binaries and big files. Nothing prunes that folder: `wt_removed` lists what is in it, `wt_removed rm` deletes. Afterwards it ingests session transcripts and deletes the worktree's `~/.claude/projects` dirs with `giantmem session prune-orphans --under`; `WT_KEEP_CLAUDE_SESSIONS=1` skips that, for a machine that only mirrors `~/.claude/projects`. Test: `test-remove.sh` |
| `{prefix}gc [--dry-run]` | remove Claude-made worktrees that are finished; see [Claude-made worktrees](#claude-made-worktrees) |
| `{prefix}rn <old> <new>` | rename worktree |
| `{prefix}p` / `{prefix}pr` | pull / pull --rebase |
| `{prefix}f` | fetch |
| `{prefix}c <src> <dst>` | copy bootstrap files between worktrees |
| `{prefix}bs` | sweep the current worktree's `.giantmem/` into `live.db` |
| `{prefix}prune` | git worktree prune |
| `{prefix}repair` | git worktree repair |
| `{prefix}sl` / `{prefix}sb` / `{prefix}so` | list live_docs rows for this project / sweep workspace into live.db / no-op (snapshot dirs deprecated) |
| `{prefix}_init <src>` | bare clone init (no-op if `.bare` exists) |

Workspace aliases (when `WS_BASE` set in config): `{ws}`, `{ws}sync`, `{ws}complete`.

`wt_projects` lists all registered prefixes with their base dirs and archive names.

### Claude-made worktrees

When a worktree gets created from a Claude Code shell (`CLAUDECODE` is set), setup drops a `claude-created` marker into the worktree's git admin dir (`.bare/worktrees/<name>/`), so it never shows up in the checkout. Worktrees the harness makes under `.claude/worktrees/` count as Claude-made too, except tidelock runs (`tidelock/*` branches), which `tidelock archive` owns.

`{prefix}gc` removes a Claude-made worktree once it's finished: its MR/PR merged with the local tip as the merged head (checked with `gh` for GitHub origins, `glab` otherwise), or its feature (`.giantmem/features/<name>/meta.json`) is `complete` or `abandoned`. It leaves the worktree alone when it has uncommitted changes outside `.giantmem/`, when any process has its cwd inside it (a shell, an editor, a live Claude session), or when any feature in its `.giantmem/features/` that isn't `complete` or `abandoned` still has an open `- [ ]` task in `tasks.md` (the seeded `- [ ] 1.1 ...` placeholder doesn't count). That last one covers a feature that ships as several PRs from one worktree: the first merge isn't the end of it, and its docs live only there. Removal goes through `{prefix}r`, so `.giantmem/` gets swept into `live.db` and kept in `~/giantmem_removed/` (harness worktrees under `.claude/worktrees/` are only swept). A merged branch is deleted after; a branch whose feature closed without a merge stays. Worktrees you make yourself never carry the marker, so gc never touches them. `wt_gc [--dry-run]` runs it for every registered project. Two gc runs on the same repo never overlap: the second one sees `.bare/wt-gc.lock` and skips, and a lock older than 10 minutes counts as stale.

### Renaming a prefix

Picked a prefix you regret? `wt_rename_prefix <old> <new>` rewrites the `wt-{name}.sh` config that registers `<old>`: the prefix comment, the `FOO_*` vars, the `wt_register` line, and the workspace alias when it was the derived default (a hand-picked alias is left alone). It refuses if `<new>` is already registered by another config. The config file keeps its name, since that tracks the project, not the prefix.

It looks for configs in `$WT_CONFIG_DIR`, then beside `worktree-core.sh`, then `~/dotfiles/shell/scripts/worktrees`. Set `WT_CONFIG_DIR` if yours live somewhere else. Shells you already have open keep the old functions until you restart them.

Same thing from the CLI, which is handy when nothing is sourced yet:

```
giantmem worktree rename-prefix remcp mcpwt
```

## Install

1. Clone this repo (or pin its path via `$GIANT_TOOLING_DIR`).
2. Source `git-worktrees/worktree-core.sh` from your shell rc. After this `wt_init`, `wt_adopt`, `wt_projects`, and `wt_rename_prefix` are available globally.
3. Source any `wt-{name}.sh` configs you have, or set up auto-loading from a dir of your choice.

Configs source `worktree-core.sh` via `${BASH_SOURCE[0]%/*}/worktree-core.sh`, so keep them beside core.sh or symlink core.sh into your config dir. The symlink trick lets you keep configs in private dotfiles while pulling core from this repo: `ln -s /path/to/giant-tooling/git-worktrees/worktree-core.sh ~/dotfiles/worktrees/worktree-core.sh`. When the wizard runs through that symlink, `${BASH_SOURCE[0]}` resolves to the symlink path, so new configs land in the dotfiles dir, not in this repo.
