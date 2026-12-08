package cmd

import (
	"bytes"
	"strings"
	"testing"

	"github.com/bearded-giant/giant-tooling/giantmem/internal/hub"
)

func TestPrintToolUsesFullShowsInputAndResult(t *testing.T) {
	var buf bytes.Buffer
	printToolUsesFull(&buf, []hub.ToolUse{
		{
			SessionID:  "sess-1",
			Project:    "proj",
			Seq:        27,
			Tool:       "AskUserQuestion",
			Input:      `{"questions":[{"options":[{"label":"Expected range","description":"formal"}]}]}`,
			ResultHead: "answered\n=\"Expected range\"",
			Link:       "giantmem://tool/sess-1/main/27",
		},
		{SessionID: "sess-2", AgentID: "a1", Seq: 3, Tool: "Bash", Input: "not json", IsError: true},
	})
	out := buf.String()
	for _, want := range []string{
		"sess-1  proj  main  #27  AskUserQuestion",
		"giantmem://tool/sess-1/main/27",
		`"label": "Expected range"`,
		`"description": "formal"`,
		"result:\n  answered\n  =\"Expected range\"",
		"sess-2    a1  #3  Bash    [error]",
		"input:\n  not json",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("missing %q in:\n%s", want, out)
		}
	}
}
