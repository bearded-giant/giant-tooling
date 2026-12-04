package hub

import (
	"bufio"
	"bytes"
	"crypto/sha1"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

type Image struct {
	Source    string `json:"source"`
	AgentID   string `json:"agent_id,omitempty"`
	Tool      string `json:"tool,omitempty"`
	TS        string `json:"ts,omitempty"`
	File      string `json:"file,omitempty"`
	Path      string `json:"path"`
	Index     int    `json:"index"`
	MediaType string `json:"media_type"`
	Size      int64  `json:"size"`
}

var imageTypes = map[string]string{
	".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
}

func ImageMediaType(path string) string {
	return imageTypes[strings.ToLower(filepath.Ext(path))]
}

type imageBlock struct {
	Type      string          `json:"type"`
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	ToolUseID string          `json:"tool_use_id"`
	Content   json.RawMessage `json:"content"`
	Source    struct {
		Type      string `json:"type"`
		MediaType string `json:"media_type"`
		Data      string `json:"data"`
	} `json:"source"`
}

var (
	toolUseMark = []byte(`"tool_use"`)
	imageMark   = []byte(`"image"`)
)

func walkImages(path string, fn func(n int, img Image, data string) bool) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	// screenshot lines run to megabytes, past any bufio.Scanner cap worth setting
	r := bufio.NewReaderSize(f, 1<<20)
	tools := map[string]string{}
	n := 0
	emit := func(b imageBlock, tool, ts string) bool {
		if b.Source.Type != "base64" || b.Source.Data == "" {
			return true
		}
		img := Image{Tool: tool, TS: ts, Path: path, Index: n, MediaType: b.Source.MediaType}
		n++
		return fn(img.Index, img, b.Source.Data)
	}
	for {
		line, err := r.ReadBytes('\n')
		if bytes.Contains(line, toolUseMark) || bytes.Contains(line, imageMark) {
			var rec struct {
				Timestamp string `json:"timestamp"`
				Message   struct {
					Content json.RawMessage `json:"content"`
				} `json:"message"`
			}
			var blocks []imageBlock
			if json.Unmarshal(line, &rec) == nil && json.Unmarshal(rec.Message.Content, &blocks) == nil {
				for _, b := range blocks {
					switch b.Type {
					case "tool_use":
						tools[b.ID] = b.Name
					case "image":
						if !emit(b, "", rec.Timestamp) {
							return nil
						}
					case "tool_result":
						var inner []imageBlock
						if json.Unmarshal(b.Content, &inner) != nil {
							continue
						}
						for _, ib := range inner {
							if ib.Type == "image" && !emit(ib, tools[b.ToolUseID], rec.Timestamp) {
								return nil
							}
						}
					}
				}
			}
		}
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
	}
}

func TranscriptImage(path string, index int) ([]byte, string, error) {
	var (
		raw []byte
		mt  string
		err error
	)
	found := false
	werr := walkImages(path, func(n int, img Image, data string) bool {
		if n != index {
			return true
		}
		found, mt = true, img.MediaType
		raw, err = base64.StdEncoding.DecodeString(data)
		return false
	})
	if werr != nil {
		return nil, "", werr
	}
	if !found {
		return nil, "", fmt.Errorf("no image %d in %s", index, path)
	}
	return raw, mt, err
}

func agentTranscripts(d *sql.DB, archiveBase, sessionID string) map[string]string {
	out := map[string]string{}
	id := func(p string) string {
		return strings.TrimSuffix(strings.TrimPrefix(filepath.Base(p), "agent-"), ".jsonl")
	}
	if d != nil {
		if rows, err := d.Query(`SELECT filepath FROM documents WHERE source_type = 'subagent' AND session_id = ?`, sessionID); err == nil {
			for rows.Next() {
				var p string
				if rows.Scan(&p) == nil {
					if _, err := os.Stat(p); err == nil {
						out[id(p)] = p
					}
				}
			}
			rows.Close()
		}
	}
	if dir := bundleDir(archiveBase, sessionID); dir != "" {
		matches, _ := filepath.Glob(filepath.Join(dir, "claude", "subagents", "agent-*.jsonl"))
		for _, p := range matches {
			if _, ok := out[id(p)]; !ok {
				out[id(p)] = p
			}
		}
	}
	return out
}

func SessionImages(d *sql.DB, archiveBase, transcript, sessionID string) ([]Image, error) {
	seen := map[[sha1.Size]byte]bool{}
	sizes := map[int64]bool{}
	out := []Image{}
	scan := func(source, agent, path string) error {
		err := walkImages(path, func(_ int, img Image, data string) bool {
			raw, err := base64.StdEncoding.DecodeString(data)
			if err != nil {
				return true
			}
			h := sha1.Sum(raw)
			if seen[h] {
				return true
			}
			seen[h], sizes[int64(len(raw))] = true, true
			img.Source, img.AgentID, img.Size = source, agent, int64(len(raw))
			out = append(out, img)
			return true
		})
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	if transcript != "" {
		if err := scan("transcript", "", transcript); err != nil {
			return nil, err
		}
	}
	agents := agentTranscripts(d, archiveBase, sessionID)
	ids := make([]string, 0, len(agents))
	for id := range agents {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		if err := scan("agent", id, agents[id]); err != nil {
			return nil, err
		}
	}
	if b, err := LoadBundle(archiveBase, sessionID); err == nil {
		for _, f := range b.Files {
			mt := ImageMediaType(f.Path)
			if mt == "" {
				continue
			}
			// claude code also writes pasted images and spilled tool results to disk; show each picture once
			if sizes[f.Size] {
				if raw, err := os.ReadFile(f.AbsPath); err == nil && seen[sha1.Sum(raw)] {
					continue
				}
			}
			out = append(out, Image{Source: "file", File: f.Path, Path: f.AbsPath, MediaType: mt, Size: f.Size})
		}
	}
	return out, nil
}
