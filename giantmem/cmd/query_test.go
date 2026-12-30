package cmd

import (
	"context"
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestQueryFirstFallsThroughToArchives(t *testing.T) {
	old := flagArchiveBase
	flagArchiveBase = t.TempDir()
	t.Cleanup(func() { flagArchiveBase = old })
	for name, ddl := range map[string]string{
		"live.db":     `CREATE TABLE artifacts (id INTEGER)`,
		"archives.db": `CREATE TABLE tool_uses (seq INTEGER); INSERT INTO tool_uses VALUES (7)`,
	} {
		w, err := sql.Open("sqlite", filepath.Join(flagArchiveBase, name))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Exec(ddl); err != nil {
			t.Fatal(err)
		}
		w.Close()
	}
	ctx := context.Background()
	both := []string{"live", "archives"}

	_, rows, _, err := queryFirst(ctx, both, "SELECT seq FROM tool_uses", 10)
	if err != nil || len(rows) != 1 || rows[0]["seq"] != int64(7) {
		t.Fatalf("archives table: %v, %v", rows, err)
	}
	if _, _, _, err := queryFirst(ctx, []string{"live"}, "SELECT seq FROM tool_uses", 10); err == nil {
		t.Error("--db live reached archives.db")
	}
	if _, _, _, err := queryFirst(ctx, both, "SELECT nope FROM artifacts", 10); err == nil || !strings.Contains(err.Error(), "nope") {
		t.Errorf("live.db error was masked: %v", err)
	}
	if _, _, _, err := queryFirst(ctx, both, "DELETE FROM tool_uses", 10); err == nil {
		t.Error("write went through")
	}
}
