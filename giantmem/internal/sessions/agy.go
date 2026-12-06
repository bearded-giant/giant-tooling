package sessions

import (
	"encoding/json"
	"path/filepath"
	"regexp"
	"strings"
)

var (
	userRequestTagRe = regexp.MustCompile(`(?s)<USER_REQUEST>\s*(.*?)\s*</USER_REQUEST>`)
	agyResultHeadRe  = regexp.MustCompile(`(?m)^(?:Created At|Completed At): [^\n]*\n?`)
)

func SessionIDFromPath(p string) string {
	clean := filepath.ToSlash(filepath.Clean(p))
	parts := strings.Split(clean, "/")
	base := filepath.Base(clean)
	stem := strings.TrimSuffix(base, ".jsonl")
	if stem == "transcript" || stem == "transcript_full" {
		// ~/.gemini/antigravity-cli/brain/<cid>/.system_generated/logs/transcript.jsonl
		if n := len(parts); n >= 4 && parts[n-2] == "logs" && parts[n-3] == ".system_generated" {
			return parts[n-4]
		}
		// bundles/<slug>/<sid>/(claude|agy)/transcript.jsonl
		if n := len(parts); n >= 3 && (parts[n-2] == "claude" || parts[n-2] == "agy") {
			return parts[n-3]
		}
	}
	return stem
}

func IsAgyPath(p string) bool {
	clean := filepath.ToSlash(p)
	return strings.Contains(clean, "/antigravity-cli/brain/") || strings.HasSuffix(clean, "/agy/transcript.jsonl")
}

func UnwrapUserRequest(s string) string {
	if m := userRequestTagRe.FindStringSubmatch(s); m != nil {
		return strings.TrimSpace(m[1])
	}
	return strings.TrimSpace(s)
}

func StripAgyResultHeader(s string) string {
	return strings.TrimSpace(agyResultHeadRe.ReplaceAllString(s, ""))
}

// antigravity encodes each tool arg value as a JSON string inside args (e.g. "Path": "\"/foo\"").
func DecodeAgyArgs(raw map[string]any) map[string]any {
	if len(raw) == 0 {
		return map[string]any{}
	}
	out := make(map[string]any, len(raw))
	for k, v := range raw {
		s, ok := v.(string)
		if !ok {
			out[k] = v
			continue
		}
		var decoded any
		if json.Unmarshal([]byte(s), &decoded) == nil {
			out[k] = decoded
		} else {
			out[k] = s
		}
	}
	return out
}

// NormalizeAgyTool maps call_mcp_tool into Claude's mcp__<server>__<tool> shape so MCP aggregation and links align.
func NormalizeAgyTool(name string, args map[string]any) (string, map[string]any) {
	if name == "call_mcp_tool" {
		server, _ := args["ServerName"].(string)
		tool, _ := args["ToolName"].(string)
		if server != "" && tool != "" {
			inner, _ := args["Arguments"].(map[string]any)
			if inner == nil {
				inner = map[string]any{}
			}
			return "mcp__" + server + "__" + tool, inner
		}
	}
	return name, args
}

func AgyToolFilePath(name string, args map[string]any) string {
	switch name {
	case "read_file", "write_file", "edit_file":
		if p, _ := args["Path"].(string); p != "" {
			return p
		}
	}
	return ""
}
