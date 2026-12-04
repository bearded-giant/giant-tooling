package hub

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
)

func imgBlock(data []byte) map[string]any {
	return map[string]any{"type": "image", "source": map[string]any{
		"type": "base64", "media_type": "image/png", "data": base64.StdEncoding.EncodeToString(data),
	}}
}

func jsonl(t *testing.T, recs ...map[string]any) string {
	t.Helper()
	var lines []string
	for _, r := range recs {
		b, err := json.Marshal(r)
		if err != nil {
			t.Fatal(err)
		}
		lines = append(lines, string(b))
	}
	return strings.Join(lines, "\n") + "\n"
}

func msg(typ, ts string, content ...map[string]any) map[string]any {
	return map[string]any{"type": typ, "timestamp": ts, "message": map[string]any{"content": content}}
}

func TestSessionImages(t *testing.T) {
	base := t.TempDir()
	shotA, pastedB, agentC, fileD := []byte("shot-a"), []byte("pasted-b"), []byte("agent-c"), []byte("file-d")
	transcript := filepath.Join(base, "projects", "-slug", sid+".jsonl")
	mustWrite(t, transcript, jsonl(t,
		msg("assistant", "2026-12-01T10:00:00Z", map[string]any{"type": "tool_use", "id": "t1", "name": "mcp__chrome__screenshot"}),
		msg("user", "2026-12-01T10:00:01Z", map[string]any{"type": "tool_result", "tool_use_id": "t1", "content": []any{
			map[string]any{"type": "text", "text": "captured"}, imgBlock(shotA),
		}}),
		msg("user", "2026-12-01T10:01:00Z", imgBlock(pastedB), map[string]any{"type": "text", "text": "look"}),
		msg("user", "2026-12-01T10:02:00Z", imgBlock(shotA)),
		msg("user", "2026-12-01T10:03:00Z", map[string]any{"type": "image", "source": map[string]any{"type": "url", "url": "https://x/y.png"}}),
	))
	bdir := filepath.Join(base, "bundles", "-slug", sid)
	mustWrite(t, filepath.Join(bdir, "claude", "subagents", "agent-x1.jsonl"), jsonl(t,
		msg("user", "2026-12-01T10:05:00Z", imgBlock(agentC)),
	))
	files := map[string][]byte{"images/1.png": pastedB, "scratchpad/shots/d.png": fileD, "scratchpad/notes.md": []byte("n")}
	var man []map[string]any
	for rel, body := range files {
		mustWrite(t, filepath.Join(bdir, rel), string(body))
		man = append(man, map[string]any{"path": rel, "size": len(body), "kind": "other"})
	}
	raw, _ := json.Marshal(map[string]any{"session_id": sid, "files": man})
	mustWrite(t, filepath.Join(bdir, "bundle.json"), string(raw))

	got, err := SessionImages(nil, base, transcript, sid)
	if err != nil {
		t.Fatal(err)
	}
	type row struct{ source, agent, tool, file string }
	var rows []row
	for _, g := range got {
		rows = append(rows, row{g.Source, g.AgentID, g.Tool, g.File})
	}
	want := []row{
		{"transcript", "", "mcp__chrome__screenshot", ""},
		{"transcript", "", "", ""},
		{"agent", "x1", "", ""},
		{"file", "", "", "scratchpad/shots/d.png"},
	}
	if len(rows) != len(want) {
		t.Fatalf("got %+v, want %+v", rows, want)
	}
	for i := range want {
		if rows[i] != want[i] {
			t.Fatalf("row %d: got %+v, want %+v", i, rows[i], want[i])
		}
	}
	if got[1].Index != 1 || got[1].TS != "2026-12-01T10:01:00Z" || got[1].Size != int64(len(pastedB)) {
		t.Fatalf("pasted image meta: %+v", got[1])
	}

	body, mt, err := TranscriptImage(transcript, 1)
	if err != nil || mt != "image/png" || !bytes.Equal(body, pastedB) {
		t.Fatalf("TranscriptImage(1) = %q %q %v", body, mt, err)
	}
	if _, _, err := TranscriptImage(transcript, 9); err == nil {
		t.Fatal("index past the last image should error")
	}
	if ImageMediaType("a/B.JPG") != "image/jpeg" || ImageMediaType("a/b.md") != "" {
		t.Fatal("media type by extension")
	}
}
