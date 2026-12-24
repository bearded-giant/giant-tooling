package hub

import (
	"database/sql"
	"errors"
	"path"
	"regexp"
	"sort"
	"strings"
	"time"
)

type Card struct {
	SessionID string `json:"session_id"`
	Provider  string `json:"provider"`
	Project   string `json:"project"`
	Worktree  string `json:"worktree"`
	Branch    string `json:"branch"`
	Topic     string `json:"topic"`
	Summary   string `json:"summary"`
	Links     []Link `json:"links"`
	Resume    string `json:"resume"`
	FirstTS   string `json:"first_ts"`
	LastTS    string `json:"last_ts"`
	Cwd       string `json:"-"`
}

var worktreeCwd = regexp.MustCompile(`([^/]+)(?:-wt|/\.claude/worktrees)/([^/]+)`)

// Cards never reads a prompt: its rows leave the machine.
func Cards(archive, live *sql.DB, archiveBase string, ids []string) ([]Card, error) {
	files, err := sessionFiles(live)
	if err != nil {
		return nil, err
	}
	out := []Card{}
	for _, id := range ids {
		c, err := card(archive, live, archiveBase, files, id)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, nil
}

func card(archive, live *sql.DB, archiveBase string, files map[string][]string, id string) (Card, error) {
	c := Card{SessionID: id, Links: []Link{}}
	var stamp, pinned string
	err := archive.QueryRow(`
        SELECT COALESCE(d.provider,'claude'), d.project, COALESCE(d.cwd,''), d.timestamp, COALESCE(o.topic,'')
          FROM documents d
          LEFT JOIN session_topic_overrides o ON o.session_id = d.session_id
         WHERE d.source_type = 'session' AND d.session_id = ?
         ORDER BY d.timestamp DESC LIMIT 1`, id).Scan(&c.Provider, &c.Project, &c.Cwd, &stamp, &pinned)
	if err != nil {
		return c, err
	}
	if m := worktreeCwd.FindStringSubmatch(c.Cwd); m != nil {
		c.Project, c.Worktree = m[1], m[2]
	}
	last, err := time.ParseInLocation("20060102_150405", stamp, time.Local)
	if err != nil {
		return c, err
	}
	c.LastTS = last.UTC().Format(time.RFC3339)
	// a session has no bundle until its first turn ends
	if err := archive.QueryRow(`SELECT COALESCE(MIN(ts), ?) FROM tool_uses WHERE session_id = ? AND ts <> ''`, c.LastTS, id).Scan(&c.FirstTS); err != nil {
		return c, err
	}
	if b, err := LoadBundle(archiveBase, id); err == nil {
		if b.Started != "" {
			c.FirstTS = b.Started
		}
		if b.Branch != "HEAD" {
			c.Branch = b.Branch
		}
	}
	if c.Topic, c.Summary, err = sessionSummary(live, files[short(id)], id); err != nil {
		return c, err
	}
	if pinned != "" {
		c.Topic = pinned
	}
	links, err := QueryLinks(archive, id)
	if err != nil {
		return c, err
	}
	for _, l := range links {
		if l.Kind != "mr_ref" {
			c.Links = append(c.Links, l)
		}
	}
	return c, nil
}

func short(id string) string {
	return id[:min(8, len(id))]
}

func sessionFiles(live *sql.DB) (map[string][]string, error) {
	rows, err := live.Query(`SELECT path FROM live_docs WHERE path LIKE '%/history/sessions/%.md'`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]string{}
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, err
		}
		name := strings.TrimSuffix(path.Base(p), ".md")
		key := name[strings.LastIndex(name, "_")+1:]
		out[key] = append(out[key], p)
	}
	return out, rows.Err()
}

// a resumed session has one file per exit, and the newest waits for its brief
func sessionSummary(live *sql.DB, paths []string, id string) (topic, summary string, err error) {
	sort.Slice(paths, func(i, j int) bool { return path.Base(paths[i]) > path.Base(paths[j]) })
	for _, p := range paths {
		var body string
		if err := live.QueryRow(`SELECT content FROM live_docs WHERE path = ?`, p).Scan(&body); err != nil {
			return "", "", err
		}
		if !strings.Contains(body+"\n", "\n- Session ID: "+id+"\n") {
			continue
		}
		t, s := parseSessionFile(body)
		if topic == "" {
			topic = t
		}
		if s != "" {
			return topic, s, nil
		}
	}
	return topic, "", nil
}

func parseSessionFile(body string) (topic, summary string) {
	var lines []string
	section := ""
	for _, line := range strings.Split(body, "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "## ") {
			// the sections below hold the final report and the prompts
			if line != "## Summary" && line != "## Outcomes" {
				if section != "" {
					break
				}
				continue
			}
			section = line
			continue
		}
		switch {
		case section == "## Summary" && strings.HasPrefix(line, "Topic: "):
			topic = known(strings.TrimPrefix(line, "Topic: "))
		case section == "## Summary" && strings.HasPrefix(line, "Brief: "):
			if brief := known(strings.TrimPrefix(line, "Brief: ")); brief != "" {
				lines = append(lines, brief)
			}
		case section == "## Outcomes" && strings.HasPrefix(line, "- "):
			lines = append(lines, line)
		}
	}
	return topic, strings.Join(lines, "\n")
}

func known(s string) string {
	if s = strings.TrimSpace(s); s == "pending" {
		return ""
	}
	return s
}
