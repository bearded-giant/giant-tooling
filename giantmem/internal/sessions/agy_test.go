package sessions

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeAgyTranscript(t *testing.T, convID string, lines ...string) string {
	t.Helper()
	dir := filepath.Join(t.TempDir(), ".gemini", "antigravity-cli", "brain", convID, ".system_generated", "logs")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(dir, "transcript.jsonl")
	if err := os.WriteFile(p, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestAgyParsers(t *testing.T) {
	const cid = "d28d5fb4-02a6-4b19-9e36-368206578981"
	p := writeAgyTranscript(t, cid,
		`{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-12-05T19:57:50Z","content":"<USER_REQUEST>\nFix the statusline hook\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: 2026-12-05\n</ADDITIONAL_METADATA>"}`,
		`{"step_index":1,"source":"SYSTEM_SDK","type":"SYSTEM_MESSAGE","status":"DONE","created_at":"2026-12-05T19:57:51Z","content":"<SYSTEM_MESSAGE>hook noise</SYSTEM_MESSAGE>"}`,
		`{"step_index":2,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-05T19:57:52Z","model":"gemini-4-neon-high","input_tokens":40000,"cache_read_tokens":12000,"output_tokens":500,"thinking":"Inspect statusline.js","content":"Reading the hook first.","tool_calls":[{"name":"read_file","args":{"Path":"\"/repo/hooks/statusline.js\"","StartLine":"1"}},{"name":"run_command","args":{"CommandLine":"\"gh pr create --fill\"","toolSummary":"\"Open PR\""}},{"name":"write_file","args":{"Path":"\"/vault/areas/cc/handoffs/main.md\"","Content":"\"hi\""}},{"name":"call_mcp_tool","args":{"ServerName":"\"doit\"","ToolName":"\"add_todo\"","Arguments":"{\"text\":\"check\"}"}}]}`,
		`{"step_index":3,"source":"MODEL","type":"GENERIC","status":"DONE","created_at":"2026-12-05T19:57:53Z","content":"Created At: 2026-12-05T19:57:52-05:00\nCompleted At: 2026-12-05T19:57:53-05:00\nline 1 of file"}`,
		`{"step_index":4,"source":"MODEL","type":"GENERIC","status":"DONE","created_at":"2026-12-05T19:57:54Z","content":"Created At: 2026-12-05T19:57:53-05:00\nCompleted At: 2026-12-05T19:57:54-05:00\nhttps://github.com/org/repo/pull/42"}`,
		`{"step_index":5,"source":"MODEL","type":"GENERIC","status":"ERROR","created_at":"2026-12-05T19:57:55Z","content":"permission denied"}`,
		`{"step_index":6,"source":"MODEL","type":"GENERIC","status":"DONE","created_at":"2026-12-05T19:57:56Z","content":"Added todo: check [id:todo-99]"}`,
		`{"step_index":7,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-05T19:58:00Z","model":"gemini-4-neon-high","input_tokens":10000,"cache_read_tokens":40000,"output_tokens":200,"content":"Done: fixed statusline and opened PR #42."}`,
	)

	if got := SessionIDFromPath(p); got != cid {
		t.Fatalf("SessionIDFromPath = %q, want %q", got, cid)
	}
	if !IsAgyPath(p) {
		t.Fatal("IsAgyPath = false, want true")
	}

	// Parse (export)
	tr, err := Parse(p)
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	if tr.Provider != "agy" || tr.Model != "gemini-4-neon-high" || tr.SessionID != cid {
		t.Errorf("Transcript header = %+v", tr)
	}
	if tr.UserMsgs != 1 || tr.AssistantMsgs != 2 || tr.BashCount != 1 {
		t.Errorf("counts = user:%d asst:%d bash:%d", tr.UserMsgs, tr.AssistantMsgs, tr.BashCount)
	}
	if tr.Turns[0].Text != "Fix the statusline hook" {
		t.Errorf("user turn = %q", tr.Turns[0].Text)
	}
	if len(tr.FilesTouched) != 2 {
		t.Errorf("files touched = %v", tr.FilesTouched)
	}

	// Tool calls + links
	calls, links, err := ExtractToolCalls(p, "/vault")
	if err != nil {
		t.Fatalf("ExtractToolCalls: %v", err)
	}
	if len(calls) != 4 {
		t.Fatalf("got %d calls, want 4", len(calls))
	}
	if calls[0].Tool != "read_file" || calls[0].Summary != "/repo/hooks/statusline.js" || calls[0].ResultHead != "line 1 of file" {
		t.Errorf("call[0] = %+v", calls[0])
	}
	if calls[1].Tool != "run_command" || calls[1].Summary != "gh pr create --fill" || calls[1].IsError {
		t.Errorf("call[1] = %+v", calls[1])
	}
	if calls[2].Tool != "write_file" || !calls[2].IsError || calls[2].ResultHead != "permission denied" {
		t.Errorf("call[2] = %+v", calls[2])
	}
	if calls[3].Tool != "mcp__doit__add_todo" {
		t.Errorf("call[3].Tool = %q, want mcp__doit__add_todo", calls[3].Tool)
	}
	kinds := map[string]string{}
	for _, l := range links {
		kinds[l.Kind] = l.Target
	}
	if kinds["handoff"] != "/vault/areas/cc/handoffs/main.md" || kinds["mr"] != "https://github.com/org/repo/pull/42" || kinds["doit"] != "todo-99" {
		t.Errorf("links = %+v", links)
	}

	// Usage
	usages, err := ExtractUsage(p)
	if err != nil {
		t.Fatalf("ExtractUsage: %v", err)
	}
	if len(usages) != 2 {
		t.Fatalf("got %d usages, want 2", len(usages))
	}
	if usages[0].Org != "agy" || usages[0].Model != "gemini-4-neon-high" || usages[0].Input != 40000 || usages[0].CacheRead != 12000 || usages[0].Output != 500 {
		t.Errorf("usage[0] = %+v", usages[0])
	}
	if usages[0].MessageID != "agy:"+cid+":2" {
		t.Errorf("usage[0].MessageID = %q", usages[0].MessageID)
	}

	// Reports + FirstPrompt
	if fp := FirstPrompt(p); fp != "Fix the statusline hook" {
		t.Errorf("FirstPrompt = %q", fp)
	}
	reps, err := Reports(p)
	if err != nil {
		t.Fatalf("Reports: %v", err)
	}
	if len(reps) != 1 || reps[0].Text != "Done: fixed statusline and opened PR #42." || reps[0].Prompt != "Fix the statusline hook" {
		t.Errorf("Reports = %+v", reps)
	}
}
