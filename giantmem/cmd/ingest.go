package cmd

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/bearded-giant/giant-tooling/giantmem/internal/db"
	"github.com/bearded-giant/giant-tooling/giantmem/internal/sources"
	"github.com/bearded-giant/giant-tooling/giantmem/internal/usage"
	"github.com/spf13/cobra"
)

var (
	ingestProject        string
	ingestSessionsOnly   bool
	ingestWorkspacesOnly bool
	ingestForce          bool
	ingestSourceFilter   []string
)

var ingestCmd = &cobra.Command{
	Use:   "ingest",
	Short: "Re-index Claude and Antigravity session JSONLs into archives.db (workspace pass is legacy)",
	Long: `Primarily ingests Claude session JSONLs from ~/.claude/projects/ and
Antigravity session JSONLs from ~/.gemini/antigravity-cli/brain/ into
archives.db. A launchd agent (giantmem/launchd/...session-sweep.plist) runs
this every 5 min by default.

Sources are configured at ~/.config/giantmem/sources.toml. The default
builtins are 'workspace-md', 'claude-jsonl', 'agy-jsonl', 'domain-json',
'memory-md', and 'session-bundle'.
workspace-md/domain-json are LEGACY — live.db is now the authoritative
store for .giantmem/ content (see 'giantmem index backfill'). Run them only
to populate archives.db.documents source_type='workspace' for back-compat
search; the daemon does not depend on them. memory-md ingests
~/.claude/projects/*/memory/*.md as source_type='memory' so harness memory is
durable in archives.db (the SessionStart hook runs it detached).

--source can be repeated to limit the run to specific sources.
--sessions-only / --workspaces-only translate to source filters.`,
	RunE: func(cmd *cobra.Command, args []string) error {
		home, _ := os.UserHomeDir()
		d, err := db.Open(archiveDBPath())
		if err != nil {
			return err
		}
		defer d.Close()

		uc := loadUserConfig().Usage
		if err := usage.Sync(d, effectivePrices(uc), uc.Orgs); err != nil {
			return err
		}

		cfg, err := sources.LoadConfig(sources.DefaultConfigPath())
		if err != nil {
			return err
		}
		reg, err := sources.NewRegistry(cfg)
		if err != nil {
			return err
		}

		filter := ingestSourceFilter
		if ingestSessionsOnly {
			filter = append(filter, "claude-jsonl", "agy-jsonl", "session-bundle")
		}
		if ingestWorkspacesOnly {
			filter = append(filter, "workspace-md", "domain-json")
		}

		opts := sources.EmitOptions{
			ArchiveBase:    archiveBasePath(),
			ClaudeProjects: filepath.Join(home, ".claude", "projects"),
			AgyDir:         filepath.Join(home, ".gemini", "antigravity-cli"),
			Project:        ingestProject,
			Force:          ingestForce,
			DB:             d,
			VaultRoot:      vaultRoot(home),
		}

		// rebuild non-session scope when running workspace builtins fresh:
		// matches legacy behavior of dropping then re-inserting.
		runners := reg.Filter(filter)
		if shouldDropWorkspace(runners) {
			if err := dropNonSessionRows(d, ingestProject); err != nil {
				return err
			}
		}
		ctx := context.Background()
		perSource := map[string]sources.Stats{}
		for _, src := range runners {
			st, rerr := sources.Run(ctx, d, src, opts)
			if rerr != nil {
				return rerr
			}
			perSource[src.Name()] = st
		}

		printIngestStats(perSource)
		return nil
	},
}

// shouldDropWorkspace returns true when a non-incremental builtin (workspace
// or domain) is going to run and we need to clear the scope first.
func shouldDropWorkspace(runners []sources.Source) bool {
	for _, s := range runners {
		switch s.Name() {
		case "workspace-md", "domain-json":
			return true
		}
	}
	return false
}

func dropNonSessionRows(d *sql.DB, project string) error {
	var cond string
	var args []any
	if project != "" {
		cond = "project = ? AND source_type != 'session'"
		args = []any{project}
	} else {
		cond = "source_type != 'session'"
	}
	rows, err := d.Query("SELECT id FROM documents WHERE "+cond, args...)
	if err != nil {
		return err
	}
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	rows.Close()
	tx, err := d.Begin()
	if err != nil {
		return err
	}
	for _, id := range ids {
		if _, err := tx.Exec("DELETE FROM documents_fts WHERE rowid = ?", id); err != nil {
			tx.Rollback()
			return err
		}
		if _, err := tx.Exec("DELETE FROM documents WHERE id = ?", id); err != nil {
			tx.Rollback()
			return err
		}
	}
	return tx.Commit()
}

// vaultRoot resolves the notes vault: OBSIDIAN_VAULT, else [sessions] vault_root.
func vaultRoot(home string) string {
	v := os.Getenv("OBSIDIAN_VAULT")
	if v == "" {
		v = loadUserConfig().Sessions.VaultRoot
	}
	if strings.HasPrefix(v, "~/") {
		v = filepath.Join(home, v[2:])
	}
	return v
}

func printIngestStats(perSource map[string]sources.Stats) {
	var names []string
	for n := range perSource {
		names = append(names, n)
	}
	sort.Strings(names)
	var totalCount, totalErr int
	for _, n := range names {
		st := perSource[n]
		fmt.Printf("  %-16s %5d docs", n, st.Count)
		if st.Errs > 0 {
			fmt.Printf("  (%d errors)", st.Errs)
		}
		fmt.Println()
		totalCount += st.Count
		totalErr += st.Errs
	}
	fmt.Printf("indexed %d total docs into %s\n", totalCount, archiveDBPath())
	if totalErr > 0 {
		fmt.Printf("skipped %d files (read errors or bad input)\n", totalErr)
	}
}

func init() {
	ingestCmd.Flags().StringVarP(&ingestProject, "project", "p", "", "ingest only this project")
	ingestCmd.Flags().BoolVar(&ingestSessionsOnly, "sessions-only", false, "only index Claude + Antigravity session transcripts and session bundles (alias for --source claude-jsonl,agy-jsonl,session-bundle)")
	ingestCmd.Flags().BoolVar(&ingestWorkspacesOnly, "workspaces-only", false, "only index workspace archives (alias for --source workspace-md,domain-json)")
	ingestCmd.Flags().BoolVar(&ingestForce, "force", false, "force full re-index (ignore mtime)")
	ingestCmd.Flags().StringSliceVarP(&ingestSourceFilter, "source", "s", nil, "comma-separated source names to run (default: all enabled)")
	rootCmd.AddCommand(ingestCmd)
}
