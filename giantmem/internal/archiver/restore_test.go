package archiver

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/bearded-giant/giant-tooling/giantmem/internal/backfill"
	"github.com/bearded-giant/giant-tooling/giantmem/internal/db"
)

func indexed(t *testing.T, base, ws string) {
	t.Helper()
	d, err := db.Open(filepath.Join(base, "live.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if _, err := backfill.RunOnWorkspace(d, base, ws); err != nil {
		t.Fatal(err)
	}
}

func TestRestore_WritesMissingKeepsExisting(t *testing.T) {
	base := liveBase(t)
	root := t.TempDir()
	old := filepath.Join(root, "wt")
	ws := filepath.Join(old, ".giantmem")
	write(t, filepath.Join(ws, "features", "foo", "proposal.md"), "# foo proposal")
	write(t, filepath.Join(ws, "features", "foo", "specs", "api", "spec.md"), "foo spec")
	write(t, filepath.Join(ws, "features", "bar", "tasks.md"), "- [ ] bar task")
	// same-prefix sibling worktree must not leak in
	write(t, filepath.Join(root, "wt2", ".giantmem", "features", "zed", "tasks.md"), "zed")
	indexed(t, base, ws)
	indexed(t, base, filepath.Join(root, "wt2", ".giantmem"))
	stamp, _ := os.Stat(filepath.Join(ws, "features", "foo", "proposal.md"))
	if err := os.RemoveAll(ws); err != nil {
		t.Fatal(err)
	}

	write(t, filepath.Join(ws, "features", "bar", "tasks.md"), "- [x] newer on disk")

	dry, err := Restore(base, old, "", "", true)
	if err != nil {
		t.Fatal(err)
	}
	if len(dry.Written) != 2 || len(dry.Skipped) != 1 {
		t.Fatalf("dry run = %+v, want 2 written 1 skipped", dry)
	}
	if _, err := os.Stat(filepath.Join(ws, "features", "foo")); !os.IsNotExist(err) {
		t.Fatalf("dry run wrote files")
	}

	res, err := Restore(base, old, "", "", false)
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Written) != 2 {
		t.Fatalf("written = %v, want 2", res.Written)
	}
	got, _ := os.ReadFile(filepath.Join(ws, "features", "foo", "specs", "api", "spec.md"))
	if string(got) != "foo spec" {
		t.Errorf("spec = %q", got)
	}
	kept, _ := os.ReadFile(filepath.Join(ws, "features", "bar", "tasks.md"))
	if string(kept) != "- [x] newer on disk" {
		t.Errorf("existing file overwritten: %q", kept)
	}
	info, _ := os.Stat(filepath.Join(ws, "features", "foo", "proposal.md"))
	if info.ModTime().Unix() != stamp.ModTime().Unix() {
		t.Errorf("mtime = %v, want %v", info.ModTime(), stamp.ModTime())
	}
	if _, err := os.Stat(filepath.Join(ws, "features", "zed")); !os.IsNotExist(err) {
		t.Errorf("sibling worktree's docs restored here")
	}
}

func TestRestore_FeatureAndDest(t *testing.T) {
	base := liveBase(t)
	root := t.TempDir()
	old := filepath.Join(root, "wt")
	ws := filepath.Join(old, ".giantmem")
	write(t, filepath.Join(ws, "features", "foo", "proposal.md"), "foo")
	write(t, filepath.Join(ws, "features", "foobar", "proposal.md"), "foobar")
	indexed(t, base, ws)
	if err := os.RemoveAll(old); err != nil {
		t.Fatal(err)
	}

	if _, err := Restore(base, old, filepath.Join(root, "missing"), "", false); err == nil {
		t.Fatal("want error for missing dest")
	}

	dest := filepath.Join(root, "new")
	if err := os.MkdirAll(dest, 0o755); err != nil {
		t.Fatal(err)
	}
	res, err := Restore(base, old, dest, "foo", false)
	if err != nil {
		t.Fatal(err)
	}
	want := filepath.Join(dest, ".giantmem", "features", "foo", "proposal.md")
	if len(res.Written) != 1 || res.Written[0] != want {
		t.Fatalf("written = %v, want [%s]", res.Written, want)
	}
}
