package sessions

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"
	"time"
)

// Turn is one user/assistant turn in a transcript.
type Turn struct {
	Role      string
	Text      string
	ToolUses  []ToolUse
	ToolNames []string
}

// ToolUse is a single tool invocation extracted from an assistant turn.
type ToolUse struct {
	Name  string
	Input map[string]any
}

// Transcript is the parsed transcript of a session.
type Transcript struct {
	SessionID     string
	Provider      string
	Model         string
	Cwd           string
	StartedAt     time.Time
	EndedAt       time.Time
	Turns         []Turn
	FilesTouched  []string
	BashCount     int
	UserMsgs      int
	AssistantMsgs int
}

// Parse streams a JSONL file and returns a Transcript suitable for export.
func Parse(jsonlPath string) (*Transcript, error) {
	f, err := os.Open(jsonlPath)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	t := &Transcript{
		SessionID: SessionIDFromPath(jsonlPath),
		Provider:  "claude",
	}
	if IsAgyPath(jsonlPath) {
		t.Provider = "agy"
	}
	files := map[string]bool{}

	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1024*1024), 16*1024*1024)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" {
			continue
		}
		var msg map[string]any
		if err := json.Unmarshal([]byte(line), &msg); err != nil {
			continue
		}
		if t.Cwd == "" {
			if v, ok := msg["cwd"].(string); ok {
				t.Cwd = v
			}
		}
		ts, _ := msg["timestamp"].(string)
		if ts == "" {
			ts, _ = msg["created_at"].(string)
		}
		if ts != "" {
			if parsed, err := time.Parse(time.RFC3339Nano, ts); err == nil {
				if t.StartedAt.IsZero() {
					t.StartedAt = parsed
				}
				if parsed.After(t.EndedAt) {
					t.EndedAt = parsed
				}
			}
		}
		mtype, _ := msg["type"].(string)
		message, _ := msg["message"].(map[string]any)
		content := message["content"]

		switch mtype {
		case "USER_INPUT":
			t.Provider = "agy"
			raw, _ := msg["content"].(string)
			text := UnwrapUserRequest(raw)
			if text == "" {
				continue
			}
			t.UserMsgs++
			t.Turns = append(t.Turns, Turn{Role: "user", Text: text})
		case "PLANNER_RESPONSE":
			t.Provider = "agy"
			if m, _ := msg["model"].(string); m != "" && m != "<synthetic>" {
				t.Model = m
			}
			text, _ := msg["content"].(string)
			var tools []ToolUse
			if tcs, ok := msg["tool_calls"].([]any); ok {
				for _, item := range tcs {
					tc, ok := item.(map[string]any)
					if !ok {
						continue
					}
					name, _ := tc["name"].(string)
					rawArgs, _ := tc["args"].(map[string]any)
					args := DecodeAgyArgs(rawArgs)
					name, args = NormalizeAgyTool(name, args)
					tools = append(tools, ToolUse{Name: name, Input: args})
					if fp := AgyToolFilePath(name, args); fp != "" {
						files[fp] = true
					}
				}
			}
			if strings.TrimSpace(text) == "" && len(tools) == 0 {
				continue
			}
			t.AssistantMsgs++
			turn := Turn{Role: "assistant", Text: text, ToolUses: tools}
			for _, tu := range tools {
				turn.ToolNames = append(turn.ToolNames, tu.Name)
				if tu.Name == "run_command" {
					t.BashCount++
				}
			}
			t.Turns = append(t.Turns, turn)
		case "human", "user":
			text := combineText(content, true)
			if strings.TrimSpace(text) == "" {
				continue
			}
			t.UserMsgs++
			t.Turns = append(t.Turns, Turn{Role: "user", Text: text})
		case "assistant":
			if m, _ := message["model"].(string); m != "" && m != "<synthetic>" {
				t.Model = m
			}
			text, tools := assistantContent(content, files)
			if strings.TrimSpace(text) == "" && len(tools) == 0 {
				continue
			}
			t.AssistantMsgs++
			turn := Turn{Role: "assistant", Text: text, ToolUses: tools}
			for _, tu := range tools {
				turn.ToolNames = append(turn.ToolNames, tu.Name)
				if tu.Name == "Bash" {
					t.BashCount++
				}
			}
			t.Turns = append(t.Turns, turn)
		}
	}
	for f := range files {
		t.FilesTouched = append(t.FilesTouched, f)
	}
	return t, sc.Err()
}

func combineText(content any, skipReminders bool) string {
	switch c := content.(type) {
	case string:
		return c
	case []any:
		var parts []string
		for _, item := range c {
			switch b := item.(type) {
			case string:
				parts = append(parts, b)
			case map[string]any:
				if t, _ := b["type"].(string); t == "text" {
					txt, _ := b["text"].(string)
					if skipReminders && strings.Contains(txt, "<system-reminder>") {
						continue
					}
					parts = append(parts, txt)
				}
			}
		}
		return strings.Join(parts, "\n")
	}
	return ""
}

func assistantContent(content any, filesTouched map[string]bool) (string, []ToolUse) {
	arr, ok := content.([]any)
	if !ok {
		if s, ok := content.(string); ok {
			return s, nil
		}
		return "", nil
	}
	var parts []string
	var tools []ToolUse
	for _, item := range arr {
		b, ok := item.(map[string]any)
		if !ok {
			continue
		}
		switch b["type"] {
		case "text":
			if t, _ := b["text"].(string); t != "" {
				parts = append(parts, t)
			}
		case "tool_use":
			name, _ := b["name"].(string)
			input, _ := b["input"].(map[string]any)
			if input == nil {
				input = map[string]any{}
			}
			tools = append(tools, ToolUse{Name: name, Input: input})
			switch name {
			case "Read", "Write", "Edit":
				if fp, _ := input["file_path"].(string); fp != "" {
					filesTouched[fp] = true
				}
			}
		}
	}
	return strings.Join(parts, "\n"), tools
}

// Markdown writes a clean markdown transcript to w.
func Markdown(w io.Writer, t *Transcript, withTools bool) {
	fmt.Fprintf(w, "# session %s\n\n", t.SessionID)
	if t.Provider != "" {
		fmt.Fprintf(w, "- provider: %s\n", t.Provider)
	}
	if t.Model != "" {
		fmt.Fprintf(w, "- model: `%s`\n", t.Model)
	}
	if t.Cwd != "" {
		fmt.Fprintf(w, "- cwd: `%s`\n", t.Cwd)
	}
	if !t.StartedAt.IsZero() {
		fmt.Fprintf(w, "- started: %s\n", t.StartedAt.Format(time.RFC3339))
	}
	if !t.EndedAt.IsZero() {
		fmt.Fprintf(w, "- ended: %s\n", t.EndedAt.Format(time.RFC3339))
		dur := t.EndedAt.Sub(t.StartedAt)
		if dur > 0 {
			fmt.Fprintf(w, "- duration: %s\n", dur.Round(time.Second))
		}
	}
	fmt.Fprintf(w, "- turns: %d user, %d assistant\n", t.UserMsgs, t.AssistantMsgs)
	if t.BashCount > 0 {
		fmt.Fprintf(w, "- bash invocations: %d\n", t.BashCount)
	}
	if len(t.FilesTouched) > 0 {
		fmt.Fprintf(w, "- files touched: %d\n", len(t.FilesTouched))
	}
	fmt.Fprintln(w)
	fmt.Fprintln(w, "---")
	fmt.Fprintln(w)

	for _, turn := range t.Turns {
		role := "## user"
		if turn.Role == "assistant" {
			role = "## assistant"
		}
		fmt.Fprintln(w, role)
		fmt.Fprintln(w)
		if turn.Text != "" {
			fmt.Fprintln(w, strings.TrimSpace(turn.Text))
			fmt.Fprintln(w)
		}
		if withTools && len(turn.ToolUses) > 0 {
			fmt.Fprintln(w, "<details><summary>tools: "+strings.Join(turn.ToolNames, ", ")+"</summary>")
			fmt.Fprintln(w)
			for _, tu := range turn.ToolUses {
				fmt.Fprintf(w, "- **%s**", tu.Name)
				if tu.Name == "Bash" || tu.Name == "run_command" {
					cmd, _ := tu.Input["command"].(string)
					if cmd == "" {
						cmd, _ = tu.Input["CommandLine"].(string)
					}
					if cmd != "" {
						fmt.Fprintf(w, ": `%s`", oneLine(cmd, 120))
					}
				} else if fp, _ := tu.Input["file_path"].(string); fp != "" {
					fmt.Fprintf(w, ": `%s`", fp)
				} else if fp, _ := tu.Input["Path"].(string); fp != "" {
					fmt.Fprintf(w, ": `%s`", fp)
				}
				fmt.Fprintln(w)
			}
			fmt.Fprintln(w)
			fmt.Fprintln(w, "</details>")
			fmt.Fprintln(w)
		}
	}
}

func oneLine(s string, max int) string {
	s = strings.ReplaceAll(s, "\n", " ")
	s = strings.ReplaceAll(s, "  ", " ")
	if len(s) > max {
		s = s[:max] + "…"
	}
	return s
}
