# giantmem usage

Daily-driver cheat sheet for the `giantmem` CLI. One binary, one verb tree, `--help` at every level.

Binary: `~/.local/bin/giantmem`. Source: `~/dev/giant-tooling/giantmem/`.

## Install / update

| Command | Effect |
|---------|--------|
| `cd giantmem && make install` (from the repo root) | rebuild the CLI and copy to `~/.local/bin/giantmem` |
| `cd giantmem/gui && make install-dev` (from the repo root) | rebuild the GUI and rsync into `/Applications/giantmem.app`; `reinstall-dev` also relaunches it |
| `giantmem version` | show build info |
| `giantmem completion bash > ~/.bash_completion.d/giantmem` | shell completion (bash) |
| `giantmem completion zsh > ~/.zfunc/_giantmem` | shell completion (zsh) |

## Discoverability

`giantmem --help` lists subcommands, grouped: Core Workflow / Search & Recall / Infrastructure / Plumbing. Every subcommand supports `-h`. `giantmem session --help`, `giantmem feature --help`, `giantmem db --help`. No need to memorize anything past `giantmem`.

## Interactive menu

Run `giantmem` with no command in a terminal and you get a prompt-driven menu instead of help. Every entry calls the same MCP tools Claude uses, in-process, so what you see is what a session sees. Type to filter any list, Enter picks, Esc goes back one level, ctrl+c quits. Long output (artifact bodies, session reports, query results, bundle files) goes through `$PAGER`, defaulting to `less -FRX`. When stdin or stdout isn't a terminal, `giantmem` prints help like it always did, so scripts don't notice.

| Menu entry | What it does | Tools behind it |
|------------|--------------|-----------------|
| Find artifacts | filter by body text, pick one, read it; scoped to the current repo when you're inside a workspace | `find_artifact`, `get_artifact` |
| Search everything | FTS5 over workspaces, sessions, and domain docs | `search_archive` |
| Sessions | recent sessions, then a summary with the resume line, the session's bundle files, or its tool calls | `list_sessions`, `get_session_summary`, `get_session_bundle`, `find_tool_uses` |
| Tool calls | search past tool calls across sessions | `find_tool_uses` |
| MRs and PRs | MRs sessions opened or touched; picking one loads live status | `find_mr` |
| Features | the current workspace's features, plus new, next, start, pause, complete, reopen, abandon, archive (abandon and archive ask first) | `feature` |
| Recent writes | `.giantmem/` writes from the last 48 hours, opened in the pager | `recent_writes` |
| Reindex artifacts | rebuild `artifacts.json` and reconcile the artifacts table | `reindex_artifacts` |
| Query a database | read-only SQL against `live.db` or `archives.db`, printed as a table | `query_db` |

## Search (the main event)

`giantmem find <query>` runs an FTS5 query across **live workspaces** (`live.db`) and **archived docs + Claude session transcripts** (`archives.db`), then merges and ranks the results.

| Command | What it does |
|---------|--------------|
| `giantmem find "jwt"` | search everything |
| `giantmem find "hub and spoke" -p chat-orchestrator` | filter by project (LIKE) |
| `giantmem find "auth" -t plans` | filter by `dir_type` (plans, research, reviews, ...) |
| `giantmem find "x" -f better-search` | filter by active feature name |
| `giantmem find "x" --live` | only live workspaces |
| `giantmem find "x" --archive` | only archives |
| `giantmem find "x" -s session` | only Claude session transcripts |
| `giantmem find "x" -l` | only "latest" archive per project |
| `giantmem find "x" -n 50` | limit to 50 results (default 20) |
| `giantmem find "x" --full` | include FTS snippet under each hit |
| `giantmem find "x" --paths` | print absolute paths only (great for piping) |
| `giantmem find "x" --json` | JSON output |
| `giantmem find "x" --paths \| xargs $EDITOR` | open all hits in editor |
| `giantmem find "x" -s session --tool Write,Edit` | session matches restricted to Claude tool calls of those names |
| `giantmem find "x" -s session --tool Write,Edit,MultiEdit --ext md` | filter further to file_paths ending in `.md` |
| `giantmem find "hub-and-spoke" -s session` | hyphenated / punctuation queries auto-quoted for FTS5 |
| `giantmem find '"exact phrase here"' -s session` | wrap in double-quotes for literal substring matching |

`dir_type` values: `plans`, `context`, `research`, `reviews`, `filebox`, `history`, `prompts`, `features`, `domains`, `root`.

### Typed artifacts and published pages

`giantmem artifact list|search` filter on the artifact `type`, which is the badge the GUI shows. A writer's frontmatter `type:` wins over the path; `grill-run`, `grill-final`, and `findings` fold into `review`, `mr-description` into `mr`, `brief` into `prompt`, and `reference`, `report`, and `rca` into `research`.

| type | what lands there |
|------|------------------|
| `proposal`, `design`, `tasks`, `facts`, `notes`, `plan`, `delta-spec`, `source-spec` | the feature lifecycle docs |
| `research`, `pattern`, `domain` | research dirs (`research/`, `*-research/`), `context/*.md`, `domains/*.json` |
| `review` | `reviews/`, `grill/` |
| `handoff`, `mr`, `diagram` | `handoff.md`, `mr-description*.md` or `mr-descriptions/`, any `*.mmd` |
| `run`, `filebox`, `prompt` | workflow output (`runs/`, `swarm*/`), drop-box files, `prompts/` |
| `history`, `workspace`, `file` | session summaries, `WORKSPACE.md`, everything else |

| Command | What it does |
|---------|--------------|
| `giantmem artifact search "auth" -t review` | hybrid search, reviews only |
| `giantmem artifact search "auth" --exclude-type history` | drop session summaries (the GUI's history toggle) |
| `giantmem published --since 2d` | claude.ai and artifacts-hub pages, vault notes, and vault handoffs sessions produced, newest first |
| `giantmem published metric hoisting -t claude-artifact,vault` | words match title, path, project, and vault note bodies |
| `giantmem published --json` | same rows the GUI's published bucket shows |

A vault note that no longer exists on disk prints `(missing)`.

`source` values: `workspace`, `session`, `domain`. (`live` is a separate db — use `--live` flag, not `-s live`.)

## Sessions: find buried conversations and resume them

The whole point of session search: stop hunting through `~/.claude/projects/**` by hand.

| Command | What it does |
|---------|--------------|
| `giantmem session list` | most recent sessions across all projects |
| `giantmem session list -p chat-orchestrator -n 30` | recent sessions for a project (LIKE match) |
| `giantmem session find "hub and spoke"` | FTS5 over session transcripts |
| `giantmem session show <id-prefix>` | metadata: project, cwd, topic, jsonl path |
| `giantmem session report <id-prefix>` | the last end-of-turn report as plain text, i.e. what the terminal showed before you exited (alias `summary`; pipe it to `pbcopy` or `glow`) |
| `giantmem session report <id-prefix> -n 3` | the last 3 reports, newest first, each under a `── <time> · <prompt>` header (`--all` for every one) |
| `giantmem session resume <id-prefix>` | chdir to recorded cwd, then `exec claude --resume <uuid>` |
| `giantmem session tools <id-prefix>` | every tool call the session made, subagents included, in order (`--tool Bash`, `--agent main`, `--errors`, `--links` for a `giantmem://` column, `--full` for each call's input and result head) |
| `giantmem session files <id-prefix>` | the session's archived working files with absolute paths (`--kind script`, `--links`) |
| `giantmem session links <id-prefix>` | what it produced: claude.ai artifacts, vault notes, handoffs, doit items, MRs |
| `giantmem session card <id>...` | sessions as JSON card rows: project, worktree, branch, topic, summary (brief plus outcomes), links, resume command, times. Takes full ids, leaves out unknown ones, never prints a prompt |
| `giantmem session stats --since 7d` | per project: sessions, p50/p95/avg active time, p50 span. Active time sums the gaps between main-thread tool calls, each capped at 15 min, so a session resumed days later counts the work, not the days |
| `giantmem session stats -p remi --sessions` | one row per session (`--idle 30m` changes the cap, `--json`) |
| `giantmem session prune-orphans` | list `~/.claude/projects` dirs whose every recorded cwd is gone (merged feature, pruned worktree, deleted/renamed repo) |
| `giantmem session prune-orphans --delete` | remove them (y/N prompt; add `--yes` to skip). A dir keeps if any one session points at a live cwd; dirs with no recorded cwd are never touched |
| `giantmem session prune-orphans --under <path> --delete --yes` | the same, limited to dirs whose every recorded cwd is that path or below it; the worktree remove function runs it for the worktree it removed. Files under a dir's `memory/` are kept, the dir is emptied around them |

`<id-prefix>` is any unique prefix of the session UUID (e.g. `40503b40`). Ambiguous prefixes print all candidates and exit.

A report is the model's last text in a turn: the wrap-up with the open edges and what got done. If a Stop hook blocks a report and the model rewrites it, only the rewrite counts. The last turn is often a small follow-up ("save that to the vault"), so `-n 2` is usually where the real summary sits. A session that only ran `/clear` and `/exit` has no reports, so `report` exits 1 and names the session the `/clear` came from, which is the sibling transcript written at the moment of the clear.

If the recorded cwd no longer exists (e.g. you converted a regular repo to a bare-with-worktrees layout), `giantmem session resume` falls back to `<cwd>-wt/main` then `<cwd>-wt/master` automatically.

## Query the databases

`giantmem query` opens `live.db` or `archives.db` in [cellar](https://github.com/bearded-giant/cellar): schema tree, results grid, SQL editor. Pass SQL and it prints the rows instead. Everything is read-only, so writes error out.

| Command | What it does |
|---------|--------------|
| `giantmem query` | pick a database, browse it in cellar |
| `giantmem query --db archives` | skip the picker |
| `giantmem query --schema` | every table in both databases with its columns |
| `giantmem query --schema tool_uses` | one table's columns and types |
| `giantmem query "select type, count(*) n from artifacts group by 1"` | run one statement, print a table; runs on `live.db`, or on `archives.db` when `live.db` lacks the table |
| `giantmem query --json "select ts, input from tool_uses limit 5"` | rows as JSON with cells unclipped (the table view cuts them at 80 characters) |

Some queries to start from:

```bash
# cost per day and account
giantmem query "select day, account, round(sum(cost_usd),2) usd from usage_daily group by 1,2 order by 1 desc limit 14"

# open MRs giantmem has seen
giantmem query "select url, title from mr_state where state = 'open' order by checked_at desc"

# latest failed Bash calls
giantmem query "select ts, summary from tool_uses where tool = 'Bash' and is_error = 1 order by ts desc limit 20"

# full input of a session's calls, by session id prefix
giantmem query --json "select seq, ts, input from tool_uses where session_id like '<id-prefix>%' order by seq"

# docs per project
giantmem query "select project, count(*) n from live_docs group by 1 order by 2 desc"
```

One statement sees one database, so a join has to stay inside `live.db` or `archives.db`. Quote the SQL in double quotes and string values in single quotes.

Output stops at 200 rows; `-n` raises it. Browsing needs a cellar with `--connect`, and it saves `giantmem-live` / `giantmem-archives` as read-only connections in cellar's own list.

## Tool calls and working files

Claude's scratchpad and background task output live under `/private/tmp`, which macOS clears. The claude-code-config `session_bundle` hook copies them, plus subagent transcripts, workflow scripts, and the transcript itself, into `$GIANTMEM_ARCHIVE_BASE/bundles/<slug>/<session>/` with a `bundle.json` manifest. Ingest then indexes three things: every tool call (main thread and subagents) into `tool_uses`, what each session produced into `session_links`, and the bundle's scripts, patches, drafts, and logs as `bundle` docs that `giantmem find` searches like anything else. A scratchpad subdir holding a copied repo (a `go.mod`, `package.json`, `pyproject.toml`, or `Cargo.toml` beside a `.gitignore`) is archived but not indexed, so code searches land on the real repo. The GUI's **keep as snippet** copies a bundle file into `$GIANTMEM_ARCHIVE_BASE/snippets/` and logs its source link in `snippets/sources.tsv`. That folder stays local on purpose, since session scripts can hold tokens.

| Command | What it does |
|---------|--------------|
| `giantmem tools find "jq splunk"` | FTS5 over tool names, one-line summaries, and inputs across every session, best match first |
| `giantmem tools find "glab mr" --tool Bash -p auth` | narrow by tool (SQL LIKE) and project |
| `giantmem tools find splunk --tool 'mcp__%' --errors` | only calls that came back as errors |
| `giantmem tools find "glab mr" --links` | add a `giantmem://tool/...` column that opens each call in the GUI |
| `giantmem tools find '"expected range"' --tool AskUserQuestion --full` | print each call's full input and result head instead of the table: every option with its description, and the answer picked (`--json` adds `input` and `result_head`; MCP `find_tool_uses` takes `full: true`) |
| `giantmem tools stats --since 7d --by-server` | rank tool calls by name with share and error rate; MCP tools fold to one row per server |
| `giantmem tools stats -p remi --agent main` | one project's main-thread mix (`--session <id>` for one session, `--tool 'mcp__%'`, `--json`) |
| `giantmem usage --since 7d` | tokens and API list-price cost per local day, account, and model with a running total per pair (`--until`, `--account rc-inc`, `--model 'claude-opus%'`, `--json`); `[usage.orgs]` in config.toml labels org uuids, `[usage.prices.<model>]` overrides the built-in and fetched prices; the same numbers are the `usage_daily` view for `query_db` |
| `giantmem usage prices --fetch` | download Anthropic's pricing page into `prices.toml` under the archive base and print the per-model USD per MTok the ledger prices with (`--json`); without `--fetch` prints the current table; the `price-sync` launchd agent runs the fetch weekly |
| `giantmem tools find --starred` | the calls you starred in the GUI, newest first (add a query to narrow them) |
| `giantmem find "churn baseline" -s bundle` | search the archived scripts and drafts themselves |

Set `[sessions] vault_root` in `config.toml` (or export `OBSIDIAN_VAULT`) so notes written into your vault show up as `vault` links. The MCP server exposes the same data as `find_tool_uses` and `get_session_bundle`. JSON output from both, and from `--json` on the CLI, carries a `link` on every tool call, bundle file, and bundle, so a handoff or doit item can point straight at it.

## MRs and PRs

Work spans repos and worktrees, so an MR is easy to lose: which session opened it, where that session ran, and where its branch is checked out now. Claude Code writes a `pr-link` record into the transcript whenever a session creates, updates, or pushes to an MR or PR. Ingest turns each one into an `mr` link with a role: `opened` when the session ran `glab mr create` or `gh pr create` and got that URL back, `touched` otherwise. A create call with no `pr-link` (older transcripts) still counts as `opened`. A URL that only shows up in some tool output (`glab mr list`, a pasted link) becomes an `mr_ref` link instead, so it never passes for an MR the session worked on.

Repos share MR numbers (`recharge-auth!62` and `investigator-agent!62` can both exist), so refs always carry the repo.

| Command | What it does |
|---------|--------------|
| `giantmem mr whose recharge-auth!63` | the opener session, every session that touched it, each one's launch dir (plus where its shell was, when that differs), a resume line, the source branch, and local worktrees on that branch |
| `giantmem mr whose '!62'` | a bare number lists every repo with that MR number instead of guessing |
| `giantmem mr whose <url>` / `repo#N` | full URL, or a GitHub PR |
| `giantmem mr list` | open MRs/PRs that sessions linked in the last 30 days: state, title, branch, opener, dir, URL |
| `giantmem mr list -p recharge-auth --since 7d` | narrow to a repo name or session project; `--since ''` for all time |
| `giantmem mr list --all` | include merged and closed |
| `giantmem mr list --json` / `--no-status` | JSON (with checkouts), or skip the live read and use cached state |

State comes from `glab api` or `gh api` at read time, with the same verdicts as the claude-code-config statusline (`conflicts`, `pipe:failed`, `rebase`, `pipe:running`, `approval`, `threads`, `GREEN`, ...). Results land in the `mr_state` table. Merged and closed MRs are served from there and never fetched again. In the table, `*` marks a cached state and `!` a failed read. An opener shown as `~sid` means no create call was seen, so it is the first session that touched the MR. Checkouts come from `git worktree list` in every repo a session ran in whose origin matches the MR's project.

## Recent (cross-repo pickup)

`giantmem recent` ranks live workspaces by mtime. Built for jumping back into the doc/repo you last touched in another tmux pane without copying paths around. Pairs with the `/recent-docs` slash command (loads doc + auto-pairs the repo).

| Command | What it does |
|---------|--------------|
| `giantmem recent docs` | recent `.giantmem/*.md` docs across all live projects |
| `giantmem recent docs -t research,plans` | filter by `dir_type` (CSV) |
| `giantmem recent docs --exclude-current` | drop docs from current repo |
| `giantmem recent docs --since 7d -n 15` | window + limit |
| `giantmem recent docs --paths` | absolute paths only (one per line, pipe-friendly) |
| `giantmem recent docs --json` | structured (used by slash commands) |
| `giantmem recent docs -i` | interactive fzf picker w/ preview; selection → `pbcopy` + stdout |
| `giantmem recent repos` | recently active repos (any layout — bare worktrees AND plain repos) |
| `giantmem recent repos --exclude-current --json -n 10` | typical slash-command call |

Repos derive from `live_docs.worktree_path` grouped by `MAX(mtime)`, so anything with a recent `.giantmem` write shows up regardless of git layout.

### Ignore globs

`recent docs` honors a user-config ignore list at `~/.config/giantmem/config.toml` (or `$XDG_CONFIG_HOME/giantmem/config.toml`):

```toml
[recent]
# replaces defaults
ignore_docs = ["*/features/_index.md", "*notes.md"]
# OR adds to defaults
append_ignore_docs = ["*notes.md"]
```

Pattern semantics:
- no `/` in pattern → basename glob via `filepath.Match` (e.g. `*notes.md`)
- has `/` → tail-segment glob (e.g. `*/features/_index.md` matches anywhere in the path)

Built-in defaults: `*/features/_index.md`. Use `append_ignore_docs` to add without losing the default.

## Stats

| Command | What it shows |
|---------|---------------|
| `giantmem stats` | counts grouped by project / source_type / dir_type, plus a total |

## Archiving (reset / cleanup)

Archiving verbs live on the nouns they act on: `feature archive` and `workspace archive`. Neither takes a filesystem snapshot — files are verified as captured in `live.db` (the durable archive) before the dir is removed. Rows stay searchable forever.

| Command | What it does |
|---------|--------------|
| `giantmem feature archive` | archive every status=complete or status=abandoned feature: verify files in live.db, rm feature dir, set status=archived |
| `giantmem feature archive <name> [--force]` | archive one feature by name; `--force` allows any other status |
| `giantmem feature archive --dry-run` | preview |
| `giantmem workspace archive [src]` | wipe the entire `.giantmem/` after verifying live.db capture, re-init fresh workspace |
| `giantmem workspace archive --no-reinit` | same, skip re-init (used by `giantmem worktree remove`) |
| `giantmem workspace restore <old-worktree-path> [--to <dir>] [--feature <name>] [--dry-run]` | write the rows recorded under `<old-worktree-path>/.giantmem/` back to disk; missing files only, never overwrites. Rows outlive deleted or renamed docs, so those come back too: dry-run first |

`giantmem archive run` / `giantmem archive feature` still work as deprecated aliases.

## Archive browsing (cold snapshots)

The `archive` group is a read-only browser of pre-existing snapshot dirs under `~/giantmem_archive/`.

| Command | What it does |
|---------|--------------|
| `giantmem archive list` | list archived projects with archive counts |
| `giantmem archive list <project>` | list timestamps for a project, marking `latest` |
| `giantmem archive open <project> [ts]` | open archive in Finder; defaults to `latest` |
| `giantmem archive dedup <project> [--dry-run]` | move older duplicate files (same relative path) into `<project>/_review/` for batch deletion |
| `giantmem archive stale --days N --root PATH...` | scan roots (default `~/dev`) for live `.giantmem/` dirs whose newest md is older than N days |

## Project management

List and remove projects from the live index. GUI equivalent: right-click a project anywhere one is listed — tree sidebar, sessions-tab project facet, activity list — → Delete. The confirm modal has an "also delete archived history" toggle (defaults on from the sessions tab, since that list is archive-backed; off elsewhere).

Sessions-tab facet names are canonical (`cc-wt-stage`), often with no live-index rows; deleting those needs the archive purge to have any effect.

| Command | What it does |
|---------|--------------|
| `giantmem project list` | every live-index project: doc/artifact/archive counts, gone flag (worktrees missing on disk), worktree path |
| `giantmem project list --gone` | only projects whose worktrees no longer exist |
| `giantmem project list --json` | JSON output |
| `giantmem project delete <name>` | remove from live index (live_docs + fts, artifacts, embeddings, access rows) with y/N prompt; archives.db untouched |
| `giantmem project delete <name> --yes` | skip the prompt |
| `giantmem project delete <name> --purge-archive` | also drop the project's archives.db documents |

## Worktree helpers

`giantmem worktree` covers the bare-with-worktrees layout (`~/dev/foo-wt/.bare` + `~/dev/foo-wt/main`).

| Command | What it does |
|---------|--------------|
| `giantmem worktree list` | from inside any worktree, list all worktrees + branch + HEAD + `.giantmem` status |
| `giantmem worktree list <bare-dir>` | run from anywhere; `<bare-dir>` is the worktree parent |
| `giantmem worktree remove <path>` | auto-archive `.giantmem` (unless `--keep`), then `git worktree remove` |
| `giantmem worktree remove <path> --force` | proceed even if archive fails; pass `--force` to git |
| `giantmem worktree remove <path> --dry-run` | print planned actions only |

This is the autoarchive entry point: deleting a worktree no longer leaves `.giantmem` behind to lose track of, and never blocks search because the archive is captured before the worktree disappears.

## Workspace lifecycle

| Command | What it does |
|---------|--------------|
| `giantmem workspace status` | show workspace status |
| `giantmem workspace bootstrap` | smart init/migrate/sync |
| `giantmem workspace migrate` | move loose `.giantmem/` files into the right subdirs |
| `giantmem workspace note "..."` | add a session note |
| `giantmem workspace complete` | mark workspace complete |
| `giantmem workspace sync` | refresh git log |
| `giantmem workspace archive [src] [--dry-run] [--no-reinit]` | wipe entire `.giantmem/` after live.db verify, re-init (see Archiving) |
| `giantmem workspace restore <old-worktree-path> [--to <dir>] [--feature <name>] [--dry-run]` | write a removed worktree's `.giantmem/` back from live.db (see Archiving) |
| `giantmem workspace gitlog` | update `git-log.md` |
| `giantmem workspace init [dir] [name]` | initialize `.giantmem/` |

The old `workspace features` / `workspace *-feature` verbs are deprecated aliases for the `feature` group below.

## Feature lifecycle

| Command | What it does |
|---------|--------------|
| `giantmem feature list [--status X]` | feature table from `features.json`, in_progress first |
| `giantmem feature new <name> [flags]` | create a feature (proposal/tasks/facts/notes); wraps `feature.py new`, same as `/new-feature` |
| `giantmem feature start [name] [flags]` | promote a pending feature to in_progress |
| `giantmem feature pause [name] [flags]` | pause the active (or named) feature |
| `giantmem feature reopen <name> [flags]` | reopen a paused/completed feature |
| `giantmem feature next [name]` | print the next ready task for the active (or named) feature |
| `giantmem feature facts <name>` | print a feature's `facts.md`; partial names match, ambiguous ones list the candidates |
| `giantmem feature complete [name] [flags]` | mark the active (or named) feature complete (merges delta-specs) |
| `giantmem feature abandon [name] [flags]` | drop a feature you're not going to build: status `abandoned`, no spec merge, then archives it |
| `giantmem feature archive [name]` | archive complete/abandoned feature(s) — see Archiving above |

`complete` works from any status except `archived` — a half-drafted `pending` feature can be closed out without walking it through `start` first.

`abandon` is the escape hatch for a feature that got framed and then dropped. It stamps `status: abandoned` + `lifecycle: deprecated` on the proposal, appends an `## Abandoned` section with `--reason`, skips the delta-spec merge entirely (nothing gets promoted into a source-spec), and then chains into `giantmem feature archive` so the dir goes away while every doc stays searchable in `live.db` (CLI, MCP, GUI). Pass `--no-archive` to keep the dir on disk.

The six lifecycle verbs are thin wrappers over `feature.py` — the same tool Claude's `/new-feature`, `/start-feature`, `/pause-feature`, `/reopen-feature`, `/complete-feature` commands call. They exist so you can flip a feature's state from the shell without going through the LLM. `start`/`pause`/`reopen`/`complete`/`abandon` take an optional name; omit it and they act on the active (in_progress) feature. All of them flip status across `features.json`, `meta.json`, `proposal.md` frontmatter, and `_index.md`.

Flag examples:

```bash
# create
giantmem feature new oauth-ttl
giantmem feature new oauth-ttl --branch=feat/oauth --base=stage
giantmem feature new oauth-ttl --builds-on=session-store       # dependency link
giantmem feature new oauth-ttl --discovery="token expiry bug"  # seeds a pending stub
giantmem feature new oauth-ttl --skip-checkout                 # don't touch git (already on branch)
giantmem feature new oauth-ttl --paired                        # only for the cc-wt <-> frontend-wt map

# start a pending feature
giantmem feature start oauth-ttl --base=main --branch=feat/oauth
giantmem feature start oauth-ttl --skip-checkout

# pause (--note = resumption note, --paused-state = snapshot; both default to placeholders)
giantmem feature pause                                         # infer active
giantmem feature pause oauth-ttl --note="waiting on API key rotation"

# reopen
giantmem feature reopen oauth-ttl --skip-checkout

# complete (merges delta-specs into source-specs by default)
giantmem feature complete                                      # infer active
giantmem feature complete oauth-ttl --quick                    # skip delta-spec merge
giantmem feature complete oauth-ttl --no-merge                 # same, keep specs unmerged
giantmem feature complete oauth-ttl --reason="shipped in v3.2" # merge-commit reason

# archive completed work
giantmem feature archive                                       # all complete/abandoned features
giantmem feature archive oauth-ttl --dry-run
```

`--branch`/`--base` default sensibly: base resolves origin/HEAD then develop → stage → main → master, and branch defaults to the current HEAD (or the feature name when HEAD is the base). `--skip-checkout` matters most from the worktree-create prompt, where you're already on the branch; from a plain repo shell, omit it and the tool does the checkout for you.

## Index management (`giantmem db`)

You should rarely need this; the live indexing hook handles ongoing writes and the daemon backfills at startup. Plumbing lives under `giantmem db` (old top-level paths still work as hidden aliases). Use these for one-off fixups.

| Command | What it does |
|---------|--------------|
| `giantmem db index init` | ensure both DB schemas (idempotent; safe to re-run) |
| `giantmem db index migrate --dry-run` | preview project consolidations (`foo` → `foo-wt`) |
| `giantmem db index migrate` | apply consolidation |
| `giantmem db index sessions` | backfill `cwd` on session rows from JSONL files |
| `giantmem db index backfill` | crawl `.giantmem/` trees on disk, upsert into live.db |
| `giantmem db index live` | rescan `~/dev` for `.giantmem/**/*.md` and rebuild live.db |
| `giantmem db index live <root>...` | rescan only the given roots |
| `giantmem db ingest` | full re-index of archives.db across all enabled sources |
| `giantmem db ingest -p foo` | re-index a single project |
| `giantmem db ingest -s claude-jsonl` | run only the named source (repeatable / comma-separated) |
| `giantmem db ingest --sessions-only` | shortcut for `-s claude-jsonl,session-bundle` |
| `giantmem db ingest --workspaces-only` | shortcut for `-s workspace-md,domain-json` |
| `giantmem db ingest --force` | force full session re-ingest, ignoring mtime |

`db` also holds the rest of the plumbing: `db embed`, `db backup`, `db access`, `db tail`, `db watch` — same flags as their old top-level forms.

Sources are configured at `~/.config/giantmem/sources.toml`. Without that file the builtins (`workspace-md`, `claude-jsonl`, `domain-json`, `memory-md`, `session-bundle`) are used. `claude-jsonl` also indexes subagent transcripts (as `source_type='subagent'`) and fills `tool_uses`, `session_links`, and `usage`. Add an `[[source]]` block with `kind = "external"`, `ingest_cmd = "..."`, and a `mapping` table to plug in any subprocess that emits JSONL on stdout — see `PLAN-2.md` §12.

## Daemon mode

`giantmemd` is a long-running RPC server. When it's reachable, `giantmem find` calls it over a unix socket instead of opening sqlite from scratch each time.

| Command | What it does |
|---------|--------------|
| `giantmem daemon start` | spawn detached daemon, write pidfile + log under `~/.cache/giantmem/` |
| `giantmem daemon stop` | SIGTERM the running daemon, wait for socket to close |
| `giantmem daemon restart` | stop then start |
| `giantmem daemon status` | print uptime, RSS, request count, schema versions |
| `giantmem daemon health --benchmark` | JSON health + p50/p99 over 200 calls |
| `giantmem daemon install` | macOS: write `~/Library/LaunchAgents/com.giantmem.daemon.plist` and load it |
| `giantmem daemon uninstall` | unload + remove the LaunchAgent |
| `giantmem daemon serve` | foreground mode (used by launchd / `start`) |

Find auto-routes through the daemon when its socket is alive. Pass `--no-daemon` (or set `GIANTMEM_NO_DAEMON=1`) to bypass. Schema migrations are detected at request time: the daemon returns a "schema migration pending; restart giantmemd" error until you `daemon restart`.

## Backup

| Command | What it does |
|---------|--------------|
| `giantmem db backup init [remote-url]` | initialize `~/giantmem_archive_backup` (clones a remote, or creates an empty repo). `--force` removes existing dir |
| `giantmem db backup push` | copy `archives.db` (and `live.db` if present) into the backup repo, commit, push (skips push if no remote) |
| `giantmem db backup push --no-push --message "..."` | commit only, with custom message |
| `giantmem db backup status` | show last commit, dirty state, configured remotes |
| `giantmem db backup --dir <path>` | use a different backup directory |

Pair with `/schedule` to snapshot weekly.

## Prune

`live.db` grows with every ingested doc, and a couple of throwaway worktrees can dominate it. Pruning lifts the rows you no longer want out of the live index into a standalone gpg-encrypted sqlite archive that lands next to your db backups (`GIANTMEM_BACKUP_DEST`), then deletes them.

The GUI is the friendly front door: hit `prune` in the status bar, pick an age span and the repos you want gone off proportional size bars, dry-run it, then confirm. Same thing from the shell:

| Command | What it does |
|---------|--------------|
| `scripts/giantmem-db-prune.sh --stats` | size by repo and month, so you can see where the bytes actually are |
| `scripts/giantmem-db-prune.sh --repo monster-history-wt` | dry run: what would be archived |
| `scripts/giantmem-db-prune.sh --repo monster-history-wt --yes` | export, encrypt, publish, delete, then VACUUM |
| `scripts/giantmem-db-prune.sh --older-than 90d --yes` | age-only prune across every repo |
| `--older-than 30d --repo frost-wt` | both filters, ANDed |
| `--no-vacuum` | skip the rewrite; freed pages get reused by new docs instead |
| `scripts/giantmem-db-prune.sh --vacuum-only` | no selection, no deletes: checkpoint the WAL and reclaim free pages |

VACUUM needs an exclusive lock, and giantmemd holds live.db open for its whole life, so a reclaim from inside a normal session usually loses the race and gets skipped (the prune itself still succeeds — the skip is a warning, not a failure). The GUI's `Reclaim space` button bounces the daemon for you; from the shell, stop the writers first:

```bash
launchctl unload ~/Library/LaunchAgents/com.bryan.giantmem-*.plist
pkill -x Giantmem; giantmem daemon stop
scripts/giantmem-db-prune.sh --vacuum-only
```

### Why the index grows

Two forces. First, size ceilings on what gets indexed: markdown gets 1MB, everything else 64KB, because tool output under `.giantmem/` (json/graphql/tsv dumps, filebox mirrors) carries most of the bytes and almost none of the meaning. Raise either with `GIANTMEM_MAX_DOC_BYTES` / `GIANTMEM_MAX_DATA_BYTES`.

Second, nothing deletes rows whose files vanished, and that's on purpose — `giantmem archive --all` wipes a `.giantmem/` dir only after confirming its files are in live.db, so those orphan rows are the archive of wiped workspaces. Prune is the only correct reaper: it writes the encrypted copy first, then deletes. Expect most of a mature index to be orphans; check with `--stats` before deciding what to keep.

Nothing mutates without `--yes`. Rows go only after the ciphertext exists and passes `integrity_check`, and each run writes its own timestamped archive, so restores stay granular:

```bash
gpg --decrypt live-prune-<stamp>.db.gpg > restore.db
sqlite3 live.db "ATTACH 'restore.db' AS r; INSERT OR IGNORE INTO live_docs SELECT * FROM r.live_docs;"
```

## Session export / diff

| Command | What it does |
|---------|--------------|
| `giantmem session export <id>` | clean markdown transcript on stdout |
| `giantmem session export <id> -o session.md` | write to file |
| `giantmem session export <id> --tools=false` | omit collapsed tool-call blocks |
| `giantmem session diff <a> <b>` | compare two sessions: msg counts, bash counts, file sets |
| `giantmem session diff <a> <b> --json` | structured output for scripts |

## Plan aggregation

| Command | What it does |
|---------|--------------|
| `giantmem plan list` | tail every `plans/current.md` across all live worktrees, newest first |
| `giantmem plan list -p chat-orch` | filter by project (LIKE) |
| `giantmem plan list -n 10` | tail 10 lines per plan (0 = full) |
| `giantmem plan list --root ~/work` | scan an additional root |

## Activity timeline

| Command | What it does |
|---------|--------------|
| `giantmem timeline` | last 14 days, all projects, sessions+archives |
| `giantmem timeline -d 30 -p chat-orch -s session` | filtered window |

Bars: `·` 0, `▁` 1-2, `▂` 3-5, `▃` 6-9, `▅` 10-19, `█` 20+.

## Recency filter

| Flag | Description |
|------|-------------|
| `giantmem find <q> --since 7d` | only docs/sessions newer than 7 days |
| `giantmem find <q> --since 2h` | last 2 hours |
| `giantmem find <q> --until 1d` | only older than 1 day |
| `giantmem find <q> --since 2026-04-20T00:00:00Z` | RFC3339 timestamp |

Duration units: `s`, `m`, `h`, `d`, `w`. Combinations like `2h30m` work too.

## Interactive search

Interactive is the **default** when stdout is a TTY. Each match is expanded to a per-line hit via ripgrep, fed into fzf with a context-aware preview pane.

| Flag | Description |
|------|-------------|
| `giantmem find <q>` | fzf picker over per-match line snippets (default on TTY) |
| `giantmem find <q> -o` | open selection in `$EDITOR` at the matched line on Enter |
| `giantmem find <q> -i` | force script mode (plain text), even on a TTY |
| `giantmem find <q> --tool Write,Edit` | session-only filter — keep only matches on lines where Claude used these tool names |
| `giantmem find <q> \| ...` | piped → script mode auto-detected (no `-i` needed) |

What the panes show:

- **Left (list)**: `[score] project/timestamp source :line  [role] excerpt ⟨ToolName file_or_command⟩` for `.jsonl` session matches; raw line text for everything else.
- **Right (preview)**: for `.jsonl`, ±2 surrounding lines with role + content + decoded tool calls (Write/Edit show file path + content excerpt; Bash shows the command; Grep/Glob show the pattern). For other files, `bat` with `--highlight-line` and ±12/+50 context.
- Enter without `-o` → prints `path:line` (pipeable).
- Enter with `-o` → opens `$EDITOR +N path` (or `code -g path:N` when `$EDITOR` looks like VS Code / Cursor).

External tool deps (all installable via `brew install fzf ripgrep bat jq`):

| Tool | Required for | Fallback |
|------|--------------|----------|
| `fzf` | interactive picker | hard requirement (errors out) |
| `rg` (ripgrep) | per-line match expansion + `--tool` filter | falls back to file-level picker |
| `bat` | preview for non-jsonl hits | plain awk window with `▶` line marker |
| `jq` | (legacy fallback only — preview now renders in Go) | no longer required |

Tool filter notes:

- Match is case-insensitive. Names match Claude Code's tool catalog (below).
- `--tool` triggers per-line expansion in **script mode** too — output becomes `path:line  [role] excerpt ⟨tool ...⟩` per row, suitable for `xargs`/`awk`.
- `Edit` ≠ `Write`. Files Claude already touched come through as `Edit`. New files come through as `Write`. When unsure, pass both: `--tool Write,Edit` (add `MultiEdit` for batched edits).
- `Read` is hidden by default in session match output (list + preview). Pass `--include-read` to bring it back, or just include `Read` in your `--tool` list — that's interpreted as an explicit opt-in. Lines whose only content was a Read call are dropped entirely; lines with text + Read keep the text and strip the Read render.

### Tool catalog

| Category | Tool names | Notes |
|----------|------------|-------|
| File mutation | `Write`, `Edit`, `MultiEdit`, `NotebookEdit` | the 95% case for "find sessions where Claude wrote a file"; `MultiEdit` is rare (batched non-overlapping edits to one file) |
| File read | `Read` | **hidden by default** because Claude reads files constantly. Pass `--include-read` to see them, or include `Read` in `--tool` (auto-overrides). |
| Search | `Grep`, `Glob`, `LS` | input has `pattern` / `path`; renders as `⟨Grep /pattern/⟩` |
| Shell | `Bash`, `BashOutput`, `KillShell` | `Bash` input has `command`; renders as `⟨Bash $ cmd⟩` |
| Web | `WebFetch`, `WebSearch` | input has `url` or `query` |
| Agent / planning | `Agent` (Task), `TaskCreate`, `TaskUpdate`, `TaskList`, `TaskGet`, `TaskOutput`, `TaskStop`, `ExitPlanMode`, `AskUserQuestion` | sub-agent dispatch + plan mode controls |
| Skills / MCP | `Skill`, `mcp__<server>__<tool>`, `ToolSearch` | MCP tool names are namespaced (e.g. `mcp__plugin_kai_sourcebot__grep`); pass the full name |
| Misc | `ScheduleWakeup`, `Monitor`, `PushNotification`, `RemoteTrigger`, `EnterPlanMode`, `EnterWorktree`, `ExitWorktree`, `CronCreate`, `CronList`, `CronDelete` | rarely useful for content search |

For "Claude wrote/edited a markdown file mentioning X":

```
giantmem find "X" -s session --tool Write,Edit,MultiEdit --ext md
```

### File-extension filter (`--ext`)

| Flag | Description |
|------|-------------|
| `--ext md` | only matches where a `tool_use.input.file_path` ends in `.md` |
| `--ext md,go,py` | any of the listed extensions (case-insensitive, leading dot optional) |

Composes with `--tool` via AND — line must satisfy both filters. Useful for narrowing to docs (`md`), code (`go,py,ts`), config (`yml,toml`), tests (`py` then grep further), etc. Independent of `--tool`, but typically paired since `--ext` only meaningfully applies to file-touching tools.

## Live tail

| Command | What it does |
|---------|--------------|
| `giantmem db tail` | stream new live workspace writes as the hook indexes them |
| `giantmem db tail -p chat-orch` | filter by project (LIKE) |
| `giantmem db tail -f better-search` | filter by active feature |
| `giantmem db tail --since 10m` | start from 10 minutes ago instead of "now" |
| `giantmem db tail --interval 500ms` | poll faster |

## Quick capture

| Command | What it does |
|---------|--------------|
| `giantmem capture "idea: ..."` | append timestamped block to active feature's `notes.md` (or `.giantmem/notes.md` if none) |
| `echo "..." \| giantmem capture` | reads from stdin |
| `giantmem capture -f better-search "spec: ..."` | force a specific feature |
| `giantmem capture -g "global note"` | force `.giantmem/notes.md` |

## Statusline snapshot

| Command | What it does |
|---------|--------------|
| `giantmem status` | human-readable snapshot for the current dir |
| `giantmem status --json` | JSON for scripts |
| `giantmem status --json --write-cache <path>` | atomically write JSON to a path; used by the statusline (cached 30s, fired in background) |
| `giantmem status --stale-days 30` | also count workspaces with no `.md` edit in 30 days (same `~/dev` depth-4 scope backfill indexes) |

The Claude Code statusline (`~/.claude/hooks/statusline.js`) consumes the cached JSON to render: active feature name and live-docs-today count.

## Health audit

`giantmem doctor` walks the system and reports issues across worktrees, workspaces, archives, hooks, and DBs.

| Command | What it does |
|---------|--------------|
| `giantmem doctor` | full audit grouped by severity (errors, warnings, info). Non-zero exit if any error. |
| `giantmem doctor --json` | machine-readable findings + summary |
| `giantmem doctor --root PATH` | scan additional roots (default `~/dev`) |
| `giantmem doctor --stale-days 14` | adjust staleness threshold |
| `giantmem doctor --fix` | apply fixers for findings (rebind broken latest, ingest drifted projects, prune dead worktrees, etc.) |
| `giantmem doctor --fix --auto` | also auto-archive orphan `.giantmem/` dirs without prompting |
| `giantmem doctor --fix --fix-categories=symlink,drift` | restrict fixers to listed categories |
| `giantmem doctor --fix --fix-dry-run` | preview fix actions without changing anything |

## Per-workspace ignore

Drop a `.giantmem-ignore` at the root of any workspace (sibling to `.giantmem/`) to silence doctor for that dir. Directives:

- `# stale-ok` — workspace is intentionally inactive
- `# orphan-ok` — `.giantmem/` without `.git` ancestor is intentional

Global file at `~/.config/giantmem/global-ignore` applies system-wide.

## Resolved configuration

| Command | What it does |
|---------|--------------|
| `giantmem config` | show binary version, paths, db sizes/schemas, hook + MCP wiring, library locations |
| `giantmem config --json` | structured output for scripts |

## Shell completion

Generate completion scripts:

```
giantmem completion bash > ~/.bash_completion.d/giantmem
giantmem completion zsh > ~/.zfunc/_giantmem
```

Once installed, `--project` and `--feature` flags complete from indexed values; session id-prefixes complete from recent sessions; archive subcommand args complete from project dir names.

## Shell init: install

| Command | What it does |
|---------|--------------|
| `giantmem worktree shell-init` | print the snippet (source + `gj()`) |
| `giantmem worktree shell-init --install` | append/update sentinel-bracketed block in `~/.bashrc` or `~/.zshrc` (auto-detected) |
| `giantmem worktree shell-init --install --target ~/.zshrc` | force a specific target |
| `giantmem worktree shell-init --install --dry-run` | preview the change |

Categories detected: orphan worktrees, orphan `.giantmem/` dirs, broken `latest` symlinks, archives.db drift (project on disk but not indexed), stale workspaces, missing `live_index.py` hook entry, missing or stale `giantmem-search` MCP entry, DB integrity errors.

## SessionStart prime

Claude is auto-primed with workspace context on every session start. `~/.claude/hooks/session_prime.py` calls `giantmem prime --json` for the project dir and injects a `<system-reminder>` containing: active feature, recent live writes, recent sessions, history tail. Visible to Claude only.

| Command | What it does |
|---------|--------------|
| `giantmem prime` | preview the primer in plain text |
| `giantmem prime --json` | JSON form (used by the hook) |
| `giantmem prime <path>` | prime for a path other than `cwd` |
| `giantmem prime --mrs 8 --mr-days 30` | cap the open-MR block: at most N MRs that this project's sessions linked in the last N days |

The primer also lists open MRs that this project's sessions opened or touched. It reads their state live under a 3 second deadline and falls back to the cached state, which the block marks as cached.

## Fuzzy worktree jump

| Command | What it does |
|---------|--------------|
| `giantmem cd <pattern>` | print best-match worktree path |
| `gj <pattern>` | shell wrapper that cd's to the printed path (defined by `giantmem worktree shell-init`) |
| `giantmem cd --refresh` | rebuild the worktree cache (`~/.cache/giantmem/worktrees.json`, auto-rebuilt every 6h) |
| `giantmem cd --no-fzf` | print all matches instead of opening fzf |

Match priority: exact basename, project, branch, then substring of `project/branch`, branch, project, basename in that order.

## MCP server

`giantmem mcp serve` is the stdio MCP server wired into `~/.claude/settings.json` as `giantmem-search`. Its lookup tools let a Claude session find prior docs, prior conversations, and current workspace state, and its ops tools run the routine giantmem chores (reindex, stale sweeps, feature lifecycle) without a session shelling out to the CLI or a script.

### Wiring

```jsonc
// ~/.claude/settings.json
{
  "mcpServers": {
    "giantmem-search": {
      "command": "giantmem",
      "args": ["mcp", "serve"]
    }
  }
}
```

`giantmem doctor --fix` will install or repair this entry automatically.

### Tools

| Tool | Purpose |
|------|---------|
| `search_archive` | FTS5 over archived workspaces + Claude session JSONL + domain knowledge. **Per-line decoded results** when `tool_filter` or `ext_filter` set. |
| `list_sessions` | recent Claude sessions, newest first |
| `find_tool_uses` | search past tool calls (Bash commands, MCP calls, edits) across sessions and subagents |
| `get_session_bundle` | a session's archived working files with absolute paths, plus its artifacts, vault notes, handoffs, doit items, and MRs |
| `find_mr` | the session and worktree behind an MR/PR (`ref`: URL, `repo!N`, `repo#N`, bare `!N`), or a list of open ones (`project`, `since`, `include_closed`); `live` defaults to true |
| `get_session_summary` | metadata for one session by id-prefix, plus `last_report` (the final end-of-turn report text), or `cleared_from` when the session is a `/clear` stub |
| `recent_writes` | live `.giantmem/*.md` writes in a time window (`24h`, `7d`, ...) |
| `feature_status` | `features.json` per project |
| `workspace_tree` | `.giantmem/` dir-type counts (from live.db or on-disk) |
| `find_artifact` | typed artifacts filtered by type, status, feature, domain, repo, branch, scope, lifecycle, date, and optional body text; `semantic` turns on hybrid scoring |
| `get_artifact` | full frontmatter and body of one artifact by id |
| `find_entity` | a file-level entity from `.giantmem/domains/*.json` plus every artifact that mentions its path |
| `list_features_with_artifacts` | artifacts grouped by feature across one or all repos |
| `get_stats` | artifact counts by type, status, lifecycle, and repo, plus recent access |
| `query_db` | one SQL statement against `live.db` (default) or `archives.db`, rows back as JSON; the connection is read-only, so writes error out |
| `reindex_artifacts` | rebuild a workspace's `artifacts.json` and reconcile the `artifacts` table; same as `giantmem artifact reindex` |
| `stale_artifacts` | `giantmem artifact stale`: `days` (default 30, `0` = tier policy), `all_repos`, `scope`, `lifecycle`, and `apply` to deprecate idle candidates |
| `orphan_artifacts` | artifact-shaped files with no frontmatter; same as `giantmem artifact orphans` |
| `feature` | one feature lifecycle `action` (new, start, pause, reopen, complete, abandon, next, facts, list, archive, move) with that verb's flags; same as `giantmem feature <action>` |

The ops tools (`reindex_artifacts`, `stale_artifacts`, `orphan_artifacts`, `feature`) take an optional `cwd` naming the worktree to act on; without it they use the directory the server started in, which is the session's launch directory. Each call runs the giantmem binary in a child process and returns its output.

### `search_archive` parameters

| Param | Type | Notes |
|-------|------|-------|
| `query` | string, required | plain text auto-quoted (handles `hub-and-spoke`); FTS5 syntax (`AND`, `OR`, `NOT`, `"phrase"`, `prefix*`) passes through; wrap your own `"exact phrase"` for literal substring |
| `project` | string | LIKE filter — `chat-orchestrator` matches `dev/ai/chat-orchestrator` |
| `source_type` | string | `workspace` / `session` / `domain` |
| `topic` | string | session topic (`auth`, `api`, `bug`, `feature`, ...) |
| `tool_filter` | string | comma-separated Claude tool names (`Write,Edit,MultiEdit`); session-only; **triggers per-line expansion** |
| `ext_filter` | string | comma-separated file extensions (`md,go`); session-only; composes with `tool_filter` via AND; **triggers per-line expansion** |
| `include_read` | bool | surface `Read` tool calls (hidden by default); auto-enabled when `Read` is in `tool_filter` |
| `limit` | number | max results, default 10, cap 100 |

### Result shapes

**Default (file-level)** — when no per-line filter is set:

```json
{
  "results": [
    {
      "filepath": "...",
      "project": "dev/ai/chat-orchestrator",
      "source_type": "session",
      "session_id": "40503b40-...",
      "timestamp": "20260425_162607",
      "score": 4.67,
      "snippet": "...>>>hub-and-spoke<<<..."
    }
  ],
  "total": 1
}
```

**Per-line (decoded)** — when `tool_filter` or `ext_filter` is set; session hits get expanded via ripgrep, decoded, filtered:

```json
{
  "per_line": true,
  "applied_filters": {"tools": ["Write","Edit","MultiEdit"], "exts": ["md"], "include_read": false},
  "sanitized_query": "\"hub-and-spoke\"",
  "results": [
    {
      "filepath": ".../40503b40-....jsonl",
      "project": "dev/ai/chat-orchestrator",
      "session_id": "40503b40-...",
      "timestamp": "20260425_162607",
      "line": 481,
      "role": "assistant",
      "tools": ["Edit"],
      "files": ["/Users/bryan/dev/.../customcheckout_service_auth_unify_design.md"],
      "excerpt": "[assistant]  ⟨Edit /Users/.../design.md⟩"
    }
  ],
  "total": 1
}
```

### Common call patterns

| Goal | Args |
|------|------|
| "Find any older doc mentioning hub-and-spoke" | `{"query": "hub-and-spoke"}` |
| "Sessions in chat-orchestrator that touched JWT" | `{"query": "JWT", "project": "chat-orchestrator", "source_type": "session"}` |
| "What .md did Claude author about X" | `{"query": "X", "source_type": "session", "tool_filter": "Write,Edit,MultiEdit", "ext_filter": "md"}` |
| "What Bash commands related to migrations ran" | `{"query": "migration", "source_type": "session", "tool_filter": "Bash"}` |
| "Recent live workspace writes" | (use `recent_writes` instead — it's the right tool) |

### Tips for Claude callers

- Default to no `tool_filter` / `ext_filter` for breadth, narrow only when first-pass results are noisy.
- `Read` is hidden by default — most matches inside Read tool inputs are file-content noise. Pass `include_read: true` only when you specifically need to know what Claude opened.
- `limit` returns up to 100. Per-line expansion can produce many rows per file — increase `limit` if filters are tight.
- Lookup tools and `query_db` are read-only and idempotent, so retry and parallelize freely. `feature` changes workspace state (and `new`/`start`/`reopen` switch git branches unless `skip_checkout`), so don't fire two at the same worktree at once.

## Live indexing hook

`giantmem` ships with a Claude Code `PostToolUse` hook (`~/.claude/hooks/live_index.py`, matcher `Write|Edit|MultiEdit`). On every Claude `Write`/`Edit` of an `.md` file under a `.giantmem/` directory, it upserts a row into `live.db` capturing project, worktree path, feature (active `in_progress`), `dir_type`, session id, git sha, mtime, and content.

Outside `.giantmem/`, the hook returns immediately (a few ms). Files larger than 5 MB are truncated.

After installing or updating the hook, restart Claude Code so it re-reads `settings.json`. To catch up on docs already on disk, run `giantmem db index live ~/dev` once.

## Project naming rules

`giantmem` uses a worktree-aware project detector with a `-wt` consolidation rule.

| Layout | Project name |
|--------|--------------|
| Regular repo at `~/dev/foo` | `foo` |
| Regular repo `~/dev/foo` AND `~/giantmem_archive/foo-wt/` exists | `foo-wt` (consolidated) |
| Bare-with-worktrees `~/dev/foo-wt/main` | `foo-wt` |

Claude session transcripts take their name from the `cwd` recorded in the transcript, run through the same detector, so `~/dev/claude-code-config` is `claude-code-config` rather than a guess from the hyphenated projects-dir slug. A worktree session is `foo-wt-main` so the sessions view still splits by worktree; a removed worktree resolves from the `-wt` segment of its path. Only a transcript with no `cwd` falls back to the slug.

`giantmem db index migrate` rewrites old `documents.project` values from `foo` to `foo-wt` whenever both buckets exist. Pre-existing `dev/ai/chat-orchestrator` session rows still match `giantmem session list -p chat-orchestrator` because `-p` is a `LIKE` filter.

## Storage layout

```
~/giantmem_archive/
  archives.db    # immutable historical: archived workspace docs, sessions, domains
  live.db        # hot, gitignored: live_docs (.giantmem/**/*.md), artifacts
  {project}/{timestamp}/...   # archived .giantmem trees
```

`archives.db` is meant to be backupable (push to a private repo, sync to cloud).
`live.db` is rebuilt on demand from disk via `giantmem db index live`, so losing it is recoverable.

## Common workflows

1. "Where did I write that hub-and-spoke architecture doc?"
   ```
   giantmem find "hub and spoke" -p chat-orchestrator
   ```

2. "Resume the session I was in last Wednesday."
   ```
   giantmem session list -p chat-orchestrator -n 20
   giantmem session resume <id-prefix>
   ```

3. "Open every plan doc that mentions JWT."
   ```
   giantmem find "jwt" -t plans --paths | xargs $EDITOR
   ```

4. "Show what's been indexed for this repo."
   ```
   giantmem stats | grep my-project
   ```

5. "I just wrote some docs. Make sure they're searchable."
   ```
   giantmem db index live $(pwd)
   ```

6. "Search transcripts for a specific debugging incident."
   ```
   giantmem session find "deadlock connection pool"
   ```

7. "What tables and columns are in there, and how do I query them?"
   ```
   giantmem query --schema
   giantmem query --schema tool_uses
   giantmem query            # or browse them in cellar
   ```

## Config

| Env | Default | Effect |
|-----|---------|--------|
| `GIANTMEM_ARCHIVE_BASE` | `~/giantmem_archive` | both DBs and the archive tree live here |
| `--archive-base <path>` | flag form of the above | overrides per command |

## Troubleshooting

The hook isn't firing on writes. Restart Claude Code so it re-reads `~/.claude/settings.json`. Confirm with `tail -f` on the DB modtime: `stat -f %Sm ~/giantmem_archive/live.db` should change after each Claude `Write` to a `.giantmem/**/*.md` file. Force a manual fire:
```
echo '{"tool_name":"Write","tool_input":{"file_path":"<abspath>"},"cwd":"<repo>"}' | python3 ~/.claude/hooks/live_index.py
```

Find returns nothing. Check the right DB exists: `ls -la ~/giantmem_archive/{archives,live}.db`. Run `giantmem stats` to confirm rows. For live rows specifically: `giantmem query "select count(*) from live_docs"`. If empty, run `giantmem db index live ~/dev`.

`giantmem session resume` says cwd is missing. The recorded cwd was deleted (likely a bare-repo migration). The CLI tries `<cwd>-wt/main` and `<cwd>-wt/master` automatically; if neither exists, fix the path manually or update the row's `cwd`.

`giantmem db index migrate` lists nothing. No project pairs need consolidating. Sanity check: `giantmem query -n 5000 "select distinct project from documents order by project"`.

