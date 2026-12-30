# CLAUDE.md

Guidance for AI coding assistants (Claude Code, Cursor, Aider, etc.) working in this repository. `AGENTS.md` is a symlink to this file for cross-tool support.

## Overview

giant-tooling is a collection of shell and Python utilities for Claude Code development workflows. Three subsystems:

1. **workspace/** -- `.giantmem/` directory lifecycle, feature tracking
2. **git-worktrees/** -- worktree helper generator that creates per-project shell functions
3. **giantmem/** -- Go CLI: live.db index, FTS5 + vector search, sessions, feature and workspace lifecycle, MCP server

All scripts use only Python stdlib (no pip dependencies). Shell scripts target bash.

## Architecture

### Workspace System

`workspace-lib.sh` is the core library. It provides shell functions (`workspace_init`, `workspace_bootstrap`, `workspace_migrate`, `workspace_migrate_dir`, etc.) that manage `.giantmem/` directories in any project. The Claude Code session hooks that call it live in the claude-code-config repo (`hooks/workspace_session_hook.py` runs `workspace_init` on SessionStart and injects WORKSPACE.md plus the active plan; `hooks/workspace_session_end.py` writes the session file, index line, and WORKSPACE.md tables on SessionEnd). Nothing in this repo is wired as a hook.

`list-features.sh` renders a formatted table from `.giantmem/features/features.json` (read-only; `--all` includes archived).

`workspace-migrate-features.py` converts legacy `.giantmem/plans/` files into the `.giantmem/features/{name}/` structure with `spec.md`, `facts.md`, and `meta.json`.

**Auto-migration:** `workspace_migrate_dir()` detects legacy `scratch/` directories and migrates them: moves to `.giantmem/`, creates a backward-compat symlink (`scratch -> .giantmem`), and updates `.gitignore`. This runs automatically on `workspace_bootstrap` and `workspace_init`.

### Worktree Library

`worktree-core.sh` is the shared library. Two entry points create projects:

- `wt_init` -- wizard that prompts for project name, prefix, base dir, stack, default branches, env files, etc. Writes a `wt-{name}.sh` config file beside core, sources it, calls `wt_register {prefix}` to bind the prefix shell functions. Use this for greenfield projects (clone fresh from URL or repo path you haven't touched).
- `wt_adopt [path]` -- converts an existing non-bare repo into the layout in place. Moves `<repo>/.git` to `<repo>-wt/.bare`, moves the working tree to `<repo>-wt/<branch>/`, manually wires worktree metadata so WIP and untracked files survive. Errors on already-bare repos, detached HEAD, submodules, linked worktrees, or pre-existing target. Run `wt_init` after to bind prefix functions; the wizard detects existing `.bare` and tells you to skip the `{prefix}_init` step.

`wt_register {prefix}` (called from generated configs) binds the per-project shell functions: `{prefix}` (switch/create worktree), `{prefix}l` (list), `{prefix}a` (add), `{prefix}r` (remove; `.giantmem/` swept into `live.db` and moved to `~/giantmem_removed/`, which `wt_removed` lists and `wt_removed rm <name>... | --all` empties; test: `git-worktrees/test-remove.sh`), `{prefix}gc` (remove Claude-made worktrees whose MR/PR merged or whose feature closed, kept while an open feature has `- [ ]` tasks left; `wt_gc` runs it for every project; test: `git-worktrees/test-gc.sh`), `{prefix}p`/`{prefix}pr` (pull), `{prefix}f` (fetch), `{prefix}c` (copy bootstrap files), `{prefix}prune`, `{prefix}repair`, `{prefix}sl`/`{prefix}sb`/`{prefix}so` (workspace archive ops), `{prefix}_init` (bare clone, no-op if `.bare` exists). Worktree create installs deps from root lockfiles (`__wt_install_deps`: frozen pnpm/bun/yarn/npm after `nvm use`, `uv sync`; `{PREFIX}_INSTALL_CMD` replaces detection; test: `git-worktrees/test-install.sh`), followed by `workspace_init` and `feature.py new <branch>` so every non-base worktree starts with a feature named after its branch.

Generated configs source `worktree-core.sh` via the relative path `${BASH_SOURCE[0]%/*}/worktree-core.sh`. To keep configs in a separate dir (e.g. private dotfiles), symlink `worktree-core.sh` into that dir; configs sourced through the symlink resolve `${BASH_SOURCE[0]}` to the symlink path, so the wizard writes new configs there rather than in this repo.

### Giantmem Data Flow

Single source of truth is `~/giantmem_archive/live.db` (SQLite). Two tables matter:

- `live_docs` — every file under any `.giantmem/`. Written by three paths:
  1. PostToolUse hook (`~/dev/claude-code-config/hooks/live_index.py`) on Claude Write/Edit/MultiEdit
  2. Daemon startup backfill via `internal/backfill` (catches out-of-band edits — vim, git, scripts)
  3. `giantmem db index backfill` CLI (manual)
- `artifacts` — typed projection derived from `live_docs` by the daemon reconciler (fsnotify on `live.db`, debounced 1s).

Claude session JSONLs live in `~/giantmem_archive/archives.db.documents` (source_type='session'), populated by `~/.claude/hooks/session_end_ingest.py` plus a 5-min launchd sweep (`giantmem/launchd/com.bryan.giantmem-session-sweep.plist`).

Session ingest also fills `tool_uses` (every tool call, main thread + subagents, FTS-searchable), `session_links` (artifacts, vault notes, handoffs, doit items, MRs), and `usage` (one row per assistant message: org from the transcript's `credential_org` line, model, token buckets; subagent rows take the parent thread's org). The `usage_daily` view prices those rows per local day, account, and model from `usage_prices` (built-in list, then `prices.toml` under the archive base that `giantmem usage prices --fetch` writes from Anthropic's pricing page and the `price-sync` launchd agent refreshes weekly, then `[usage.prices]` overrides; a dated id like `claude-haiku-4-5-20251001` prices as its base model) and `usage_orgs` (`[usage.orgs]` in config.toml); `giantmem usage` prints it. Subagent transcripts land as source_type='subagent'; archived session working files from `bundles/` land as source_type='bundle' (repo copies in a scratchpad subdir are skipped). The GUI writes one table itself, `starred_tool_uses`, keyed by (session_id, agent_id, seq) so stars survive re-ingest; kept snippets go to `$GIANTMEM_ARCHIVE_BASE/snippets/`, outside both DBs.

`giantmem session card <id>...` prints sessions as JSON rows (`internal/hub/card.go`) for the hosted session cards. `hooks/session_cards.py` in claude-code-config pushes them and the `giantmem-web` repo stores them, so a renamed or dropped field needs the same change in both. The rows leave the machine: never add a prompt, transcript text or tool output.

Archiving is a live.db-verified delete, not a snapshot: `giantmem feature archive` (per-feature) and `giantmem workspace archive` (full wipe + reinit) verify every file is captured in `live.db` before removing the dir — rows are kept and stay searchable. No filesystem copy is made and no DB ingest happens. `giantmem workspace restore <old-worktree-path> [--feature <name>]` writes archived rows back to disk (missing files only). Pre-existing snapshot dirs under `~/giantmem_archive/{project}/{timestamp}/` are browsable via `giantmem archive list|open|dedup`; `archives.db` source_type='workspace' rows are no longer produced. `giantmem archive run`/`archive feature` remain as deprecated aliases.

## Key Paths and Environment

- `$GIANT_TOOLING_DIR` -- root of this repo (defaults to `$HOME/dev/giant-tooling`)
- `$GIANTMEM_ARCHIVE_BASE` -- archive location (defaults to `$HOME/giantmem_archive`)
- `worktree-core.sh` lives in `git-worktrees/`. Per-project `wt-{name}.sh` configs land beside it by default, or in a separate dir if a user symlinks `worktree-core.sh` there.

## Conventions

- Shell scripts use `set -euo pipefail`
- Python scripts use `#!/usr/bin/env python3` and stdlib only
- Comments are lowercase
- No external Python packages
