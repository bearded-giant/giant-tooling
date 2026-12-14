package archiver

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/bearded-giant/giant-tooling/giantmem/internal/db"
)

type RestoreResult struct {
	Written []string
	Skipped []string
}

func Restore(archiveBase, src, dest, feature string, dryRun bool) (RestoreResult, error) {
	var res RestoreResult
	src, err := filepath.Abs(src)
	if err != nil {
		return res, err
	}
	if dest == "" {
		dest = src
	} else if dest, err = filepath.Abs(dest); err != nil {
		return res, err
	}
	if !dirExists(dest) {
		return res, fmt.Errorf("%s does not exist: recreate the worktree first", dest)
	}

	srcWS := filepath.Join(src, ".giantmem")
	prefix := srcWS + string(filepath.Separator)
	if feature != "" {
		prefix = filepath.Join(srcWS, "features", feature) + string(filepath.Separator)
	}
	d, err := db.Open(filepath.Join(archiveBase, "live.db"))
	if err != nil {
		return res, err
	}
	defer d.Close()

	rows, err := d.Query(
		`SELECT path, content, mtime FROM live_docs WHERE substr(path, 1, length(?)) = ? ORDER BY path`,
		prefix, prefix,
	)
	if err != nil {
		return res, err
	}
	defer rows.Close()

	destWS := filepath.Join(dest, ".giantmem")
	for rows.Next() {
		var p, content string
		var mtime int64
		if err := rows.Scan(&p, &content, &mtime); err != nil {
			return res, err
		}
		rel, rerr := filepath.Rel(srcWS, p)
		if rerr != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			continue
		}
		out := filepath.Join(destWS, rel)
		if _, serr := os.Lstat(out); serr == nil {
			res.Skipped = append(res.Skipped, out)
			continue
		}
		res.Written = append(res.Written, out)
		if dryRun {
			continue
		}
		if err := os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
			return res, err
		}
		if err := os.WriteFile(out, []byte(content), 0o644); err != nil {
			return res, err
		}
		t := time.Unix(mtime, 0)
		_ = os.Chtimes(out, t, t)
	}
	return res, rows.Err()
}
