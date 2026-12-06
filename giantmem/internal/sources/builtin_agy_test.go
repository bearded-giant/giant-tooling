package sources

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	"github.com/bearded-giant/giant-tooling/giantmem/internal/db"
)

func TestAgyJSONLSource(t *testing.T) {
	tmp := t.TempDir()
	agyDir := filepath.Join(tmp, "antigravity-cli")
	convID := "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
	tdir := filepath.Join(agyDir, "brain", convID, ".system_generated", "logs")
	if err := os.MkdirAll(tdir, 0o755); err != nil {
		t.Fatal(err)
	}
	repoDir := filepath.Join(tmp, "dev", "demo-repo")
	if err := os.MkdirAll(repoDir, 0o755); err != nil {
		t.Fatal(err)
	}
	transcript := filepath.Join(tdir, "transcript.jsonl")
	body := `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-12-05T20:00:00Z","content":"<USER_REQUEST>\nHello agy\n</USER_REQUEST>"}
{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-05T20:00:02Z","model":"gemini-4-neon-high","input_tokens":1200,"cache_read_tokens":300,"output_tokens":90,"content":"Hi there","tool_calls":[{"name":"run_command","args":{"CommandLine":"\"echo ok\""}}]}
{"step_index":2,"source":"MODEL","type":"GENERIC","status":"DONE","created_at":"2026-12-05T20:00:03Z","content":"ok"}
`
	if err := os.WriteFile(transcript, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}

	sumDBPath := filepath.Join(agyDir, "conversation_summaries.db")
	sdb, err := sql.Open("sqlite", sumDBPath)
	if err != nil {
		t.Fatal(err)
	}
	_, err = sdb.Exec(`CREATE TABLE conversation_summaries (
		conversation_id TEXT PRIMARY KEY,
		title TEXT NOT NULL DEFAULT "",
		workspace_uris TEXT NOT NULL DEFAULT "[]",
		parent_conversation_id TEXT NOT NULL DEFAULT "",
		nesting_depth INTEGER NOT NULL DEFAULT 0
	)`)
	if err != nil {
		t.Fatal(err)
	}
	uris := `["file://` + repoDir + `","file:///var/folders/tmp/foo"]`
	_, err = sdb.Exec(`INSERT INTO conversation_summaries (conversation_id, title, workspace_uris) VALUES (?, ?, ?)`,
		convID, "Demo Agy Session", uris)
	if err != nil {
		t.Fatal(err)
	}
	sdb.Close()

	adb, err := db.Open(filepath.Join(tmp, "archives.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer adb.Close()

	src := &agyJSONLSource{cfg: SourceConfig{Name: "agy-jsonl", Kind: "builtin", Enabled: true}}
	st, err := Run(context.Background(), adb, src, EmitOptions{
		ArchiveBase: tmp,
		AgyDir:      agyDir,
		DB:          adb,
		Force:       true,
	})
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	if st.Count != 1 || st.Errs != 0 {
		t.Fatalf("stats = %+v, want count=1 errs=0", st)
	}

	var provider, model, topic, cwd, project string
	if err := adb.QueryRow(`SELECT provider, COALESCE(model,''), COALESCE(topic,''), COALESCE(cwd,''), project
		FROM documents WHERE session_id = ? AND source_type = 'session'`, convID).Scan(&provider, &model, &topic, &cwd, &project); err != nil {
		t.Fatalf("query doc: %v", err)
	}
	if provider != "agy" || model != "gemini-4-neon-high" || topic != "Demo Agy Session" || cwd != repoDir || project != "demo-repo" {
		t.Errorf("got provider=%q model=%q topic=%q cwd=%q project=%q", provider, model, topic, cwd, project)
	}

	var toolCount, usageCount int
	_ = adb.QueryRow(`SELECT COUNT(*) FROM tool_uses WHERE session_id = ?`, convID).Scan(&toolCount)
	_ = adb.QueryRow(`SELECT COUNT(*) FROM usage WHERE session_id = ? AND org = 'agy'`, convID).Scan(&usageCount)
	if toolCount != 1 || usageCount != 1 {
		t.Errorf("toolCount=%d usageCount=%d, want 1 and 1", toolCount, usageCount)
	}
}
