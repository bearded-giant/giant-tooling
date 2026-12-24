package hub

import (
	"database/sql"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/bearded-giant/giant-tooling/giantmem/internal/db"
)

func cardFixture(t *testing.T) (archive, live *sql.DB, base string) {
	t.Helper()
	archive, base, _ = fixture(t)
	live, err := db.Open(filepath.Join(base, "live.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { live.Close() })
	return archive, live, base
}

func addSession(t *testing.T, d *sql.DB, id, cwd, stamp, path string) {
	t.Helper()
	if _, err := d.Exec(`INSERT INTO documents (project, timestamp, source_type, filepath, filename, session_id, cwd, indexed_at)
          VALUES ('raw-project', ?, 'session', ?, 'x.jsonl', ?, ?, datetime('now'))`, stamp, path, id, cwd); err != nil {
		t.Fatal(err)
	}
}

func addFile(t *testing.T, d *sql.DB, name, id, summary string) {
	t.Helper()
	body := "# Session\n\n## Summary\n" + summary + "\n\n## Final report\n## Outcomes\n- from the report\n\n## User Prompts\n- secret prompt\n\n## Metadata\n- Session ID: " + id
	if _, err := d.Exec(`INSERT INTO live_docs (path, project, mtime, ingested_at, content) VALUES (?, 'p', 0, '', ?)`,
		"/r/.giantmem/history/sessions/"+name, body); err != nil {
		t.Fatal(err)
	}
}

func one(t *testing.T, archive, live *sql.DB, base, id string) Card {
	t.Helper()
	got, err := Cards(archive, live, base, []string{id})
	if err != nil || len(got) != 1 {
		t.Fatalf("cards = %+v, %v", got, err)
	}
	return got[0]
}

func TestCardProjectAndWorktree(t *testing.T) {
	archive, live, base := cardFixture(t)
	for cwd, want := range map[string][2]string{
		"/dev/ai/ai-reports-wt/slack":         {"ai-reports", "slack"},
		"/dev/ai/ai-reports-wt/slack/apps/x":  {"ai-reports", "slack"},
		"/dev/remi/.claude/worktrees/agent-1": {"remi", "agent-1"},
		"/dev/lua/do-it.nvim":                 {"raw-project", ""},
		"":                                    {"raw-project", ""},
	} {
		id := "id-" + strings.ReplaceAll(cwd, "/", "-")
		addSession(t, archive, id, cwd, "20261015_080000", id)
		if c := one(t, archive, live, base, id); c.Project != want[0] || c.Worktree != want[1] {
			t.Errorf("%q = %q, %q", cwd, c.Project, c.Worktree)
		}
	}
}

func TestCardTimesAndBranch(t *testing.T) {
	archive, live, base := cardFixture(t)
	const id = "aaaaaaaa-0000-0000-0000-000000000001"
	addSession(t, archive, id, "/dev/x", "20261015_080000", "old")
	addSession(t, archive, id, "/dev/x-wt/y", "20261016_090000", "new")
	c := one(t, archive, live, base, id)
	last := time.Date(2026, 10, 16, 9, 0, 0, 0, time.Local).UTC().Format(time.RFC3339)
	if c.Worktree != "y" || c.LastTS != last || c.FirstTS != last || c.Branch != "" {
		t.Fatalf("no bundle: %+v", c)
	}
	if _, err := archive.Exec(`INSERT INTO tool_uses (session_id, agent_id, project, seq, ts, tool, summary, input, is_error, result_head)
          VALUES (?, '', 'p', 0, '2026-10-15T07:30:00Z', 'Bash', '', '', 0, '')`, id); err != nil {
		t.Fatal(err)
	}
	if c = one(t, archive, live, base, id); c.FirstTS != "2026-10-15T07:30:00Z" {
		t.Fatalf("first turn still running: %+v", c)
	}
	manifest := filepath.Join(base, "bundles", "s", id, "bundle.json")
	mustWrite(t, manifest, `{"branch":"main","started":"2026-10-15T07:00:00Z"}`)
	if c = one(t, archive, live, base, id); c.Branch != "main" || c.FirstTS != "2026-10-15T07:00:00Z" {
		t.Fatalf("bundle: %+v", c)
	}
	mustWrite(t, manifest, `{"branch":"HEAD"}`)
	if c = one(t, archive, live, base, id); c.Branch != "" || c.FirstTS != "2026-10-15T07:30:00Z" {
		t.Fatalf("detached: %+v", c)
	}
}

func TestCardSummary(t *testing.T) {
	archive, live, base := cardFixture(t)
	const id = "bbbbbbbb-0000-0000-0000-000000000001"
	addSession(t, archive, id, "/dev/x", "20261015_080000", "b")
	if c := one(t, archive, live, base, id); c.Summary != "" || c.Topic != "" {
		t.Fatalf("no file: %+v", c)
	}
	addFile(t, live, "20261019_000000_bbbbbbbb.md", "bbbbbbbb-9999-0000-0000-000000000002", "Topic: other\nBrief: Another session.")
	if c := one(t, archive, live, base, id); c.Summary != "" || c.Topic != "" {
		t.Fatalf("same first 8 characters: %+v", c)
	}
	addFile(t, live, "20261015_000000_bbbbbbbb.md", id, "Topic: cards\nBrief: Built it.\n\n## Outcomes\n- one\n- two")
	if c := one(t, archive, live, base, id); c.Topic != "cards" || c.Summary != "Built it.\n- one\n- two" {
		t.Fatalf("summary: %+v", c)
	}
	addFile(t, live, "20261016_000000_bbbbbbbb.md", id, "Topic: pending\nBrief: pending")
	if c := one(t, archive, live, base, id); c.Topic != "cards" || c.Summary != "Built it.\n- one\n- two" {
		t.Fatalf("resumed, brief pending: %+v", c)
	}
	addFile(t, live, "20261017_000000_bbbbbbbb.md", id, "Topic: later\nBrief: Then more.")
	if c := one(t, archive, live, base, id); c.Topic != "later" || c.Summary != "Then more." {
		t.Fatalf("two files: %+v", c)
	}
	if _, err := archive.Exec(`INSERT INTO session_topic_overrides VALUES (?, 'pinned', '')`, id); err != nil {
		t.Fatal(err)
	}
	if c := one(t, archive, live, base, id); c.Topic != "pinned" {
		t.Fatalf("pinned: %+v", c)
	}
}

func TestCardLinksUnknownAndPrompt(t *testing.T) {
	archive, live, base := cardFixture(t)
	if _, err := archive.Exec(`INSERT INTO session_links (session_id, kind, target) VALUES (?, 'mr_ref', 'https://x/9')`, sid); err != nil {
		t.Fatal(err)
	}
	addFile(t, live, "20261015_000000_11111111.md", sid, "Topic: pending\nBrief: pending")
	got, err := Cards(archive, live, base, []string{"unknown", sid})
	if err != nil || len(got) != 1 || len(got[0].Links) != 1 || got[0].Links[0].Kind != "mr" {
		t.Fatalf("cards = %+v, %v", got, err)
	}
	raw, _ := json.Marshal(got)
	for _, private := range []string{"churn bug", "secret prompt", "from the report"} {
		if strings.Contains(string(raw), private) {
			t.Fatalf("%q left the machine: %s", private, raw)
		}
	}
	none, err := Cards(archive, live, base, []string{"unknown"})
	if raw, _ := json.Marshal(none); err != nil || string(raw) != "[]" {
		t.Fatalf("none = %s, %v", raw, err)
	}
}
