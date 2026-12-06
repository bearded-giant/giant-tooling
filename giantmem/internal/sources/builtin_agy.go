package sources

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/bearded-giant/giant-tooling/giantmem/internal/ingest"
)

func init() {
	Register("agy-jsonl", func(cfg SourceConfig) Source {
		return &agyJSONLSource{cfg: cfg}
	})
}

type agyJSONLSource struct {
	cfg SourceConfig
}

type agySummary struct {
	Title        string
	Cwd          string
	ParentID     string
	NestingDepth int
}

func (s *agyJSONLSource) Name() string  { return "agy-jsonl" }
func (s *agyJSONLSource) Kind() string  { return "builtin" }
func (s *agyJSONLSource) Enabled() bool { return s.cfg.Enabled }

func (s *agyJSONLSource) Emit(ctx context.Context, opts EmitOptions) (<-chan Doc, <-chan error) {
	docCh := make(chan Doc, 16)
	errCh := make(chan error, 4)

	go func() {
		defer close(docCh)
		defer close(errCh)
		if opts.AgyDir == "" {
			return
		}
		brainDir := filepath.Join(opts.AgyDir, "brain")
		entries, err := os.ReadDir(brainDir)
		if err != nil {
			return
		}

		summaries := loadAgySummaries(filepath.Join(opts.AgyDir, "conversation_summaries.db"))

		existing := map[string]time.Time{}
		if !opts.Force && opts.DB != nil {
			rows, err := opts.DB.Query("SELECT filepath, indexed_at FROM documents WHERE source_type IN ('session', 'subagent') AND provider = 'agy'")
			if err == nil {
				for rows.Next() {
					var fp, ia string
					if err := rows.Scan(&fp, &ia); err == nil {
						if t, err := time.Parse(time.DateTime, ia); err == nil {
							existing[fp] = t
						}
					}
				}
				rows.Close()
			}
		}

		for _, e := range entries {
			if !e.IsDir() {
				continue
			}
			convID := e.Name()
			p := filepath.Join(brainDir, convID, ".system_generated", "logs", "transcript.jsonl")
			mtime, mErr := ingest.FileMtime(p)
			if mErr != nil {
				continue
			}

			meta := summaries[convID]
			cwd := meta.Cwd
			projectName := "antigravity"
			if cwd != "" {
				projectName = ingest.ProjectFromCwd(cwd, archiveBase())
			}
			if opts.Project != "" && !strings.Contains(strings.ToLower(projectName), strings.ToLower(opts.Project)) {
				continue
			}
			if !opts.Force {
				if t, ok := existing[p]; ok && !mtime.After(t) {
					continue
				}
			}

			extract, eErr := ingest.ExtractSessionText(p)
			if eErr != nil || extract == nil {
				continue
			}
			if cwd == "" && extract.Cwd != "" {
				cwd = extract.Cwd
				projectName = ingest.ProjectFromCwd(cwd, archiveBase())
			}

			topic := ingest.LookupTopicOverride(opts.DB, convID)
			if topic == "" && strings.TrimSpace(meta.Title) != "" {
				topic = strings.TrimSpace(meta.Title)
			}
			if topic == "" {
				topic = ingest.DetectTopic(extract.Text)
			}

			doc := Doc{
				Filepath:   p,
				Project:    projectName,
				SourceType: "session",
				Timestamp:  mtime.Format("20060102_150405"),
				SessionID:  convID,
				Topic:      topic,
				Cwd:        cwd,
				Provider:   "agy",
				Model:      extract.Model,
				Content:    extract.Text,
			}
			if meta.ParentID != "" {
				doc.SourceType = "subagent"
				doc.SessionID = meta.ParentID
				doc.Metadata = map[string]string{"agent_id": convID}
			}

			select {
			case docCh <- doc:
			case <-ctx.Done():
				return
			}
		}
	}()
	return docCh, errCh
}

func loadAgySummaries(dbPath string) map[string]agySummary {
	out := map[string]agySummary{}
	if _, err := os.Stat(dbPath); err != nil {
		return out
	}
	conn, err := sql.Open("sqlite", "file:"+dbPath+"?mode=ro&_pragma=query_only(1)&_pragma=busy_timeout(5000)")
	if err != nil {
		return out
	}
	defer conn.Close()
	rows, err := conn.Query(`SELECT conversation_id, COALESCE(title,''), COALESCE(workspace_uris,''), COALESCE(parent_conversation_id,''), COALESCE(nesting_depth,0) FROM conversation_summaries`)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id, title, uris, parent string
		var depth int
		if rows.Scan(&id, &title, &uris, &parent, &depth) != nil {
			continue
		}
		out[id] = agySummary{
			Title:        title,
			Cwd:          pickWorkspaceURI(uris),
			ParentID:     parent,
			NestingDepth: depth,
		}
	}
	return out
}

func pickWorkspaceURI(rawJSON string) string {
	var uris []string
	if err := json.Unmarshal([]byte(rawJSON), &uris); err != nil || len(uris) == 0 {
		return ""
	}
	var fallback string
	for _, raw := range uris {
		p := uriToPath(raw)
		if p == "" {
			continue
		}
		if fallback == "" {
			fallback = p
		}
		if isEphemeralWorkspace(p) {
			continue
		}
		return p
	}
	return fallback
}

func uriToPath(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	if strings.HasPrefix(raw, "file://") {
		if u, err := url.Parse(raw); err == nil && u.Path != "" {
			return filepath.Clean(u.Path)
		}
		return filepath.Clean(strings.TrimPrefix(raw, "file://"))
	}
	return filepath.Clean(raw)
}

func isEphemeralWorkspace(p string) bool {
	s := filepath.ToSlash(p)
	return strings.HasPrefix(s, "/var/folders/") ||
		strings.HasPrefix(s, "/tmp/") ||
		strings.HasPrefix(s, "/private/tmp/") ||
		strings.Contains(s, "/.tidelock/providers/")
}
