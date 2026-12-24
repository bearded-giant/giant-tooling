package cmd

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"
	"text/tabwriter"

	"github.com/bearded-giant/giant-tooling/giantmem/internal/db"
	"github.com/bearded-giant/giant-tooling/giantmem/internal/hub"
	"github.com/bearded-giant/giant-tooling/giantmem/internal/output"
	"github.com/spf13/cobra"
)

func openArchiveSession(prefix string) (*sql.DB, sessRow, error) {
	a, err := db.Open(archiveDBPath())
	if err != nil {
		return nil, sessRow{}, err
	}
	r, err := lookupSession(a, prefix)
	if err != nil {
		a.Close()
		return nil, sessRow{}, err
	}
	return a, r, nil
}

var (
	hubTool    string
	hubAgent   string
	hubErrors  bool
	hubKind    string
	hubProject string
	hubLimit   int
	hubLinks   bool
	hubStarred bool
	hubProv    string
	hubFull    bool
)

var sessToolsCmd = &cobra.Command{
	Use:   "tools <id-prefix>",
	Short: "List a session's tool calls, subagents included",
	Args:  cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		a, r, err := openArchiveSession(args[0])
		if err != nil {
			return err
		}
		defer a.Close()
		hits, err := hub.QueryToolUses(a, hub.ToolQuery{SessionID: r.ID, Tool: hubTool, Agent: hubAgent, Errors: hubErrors, WithIO: hubFull})
		if err != nil {
			return err
		}
		if sessJSON {
			return output.JSON(hits)
		}
		printToolUses(hits, false)
		return nil
	},
}

var sessFilesCmd = &cobra.Command{
	Use:   "files <id-prefix>",
	Short: "List a session's archived working files (scratchpad, task output, subagents, workflows)",
	Args:  cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		a, r, err := openArchiveSession(args[0])
		if err != nil {
			return err
		}
		a.Close()
		m, err := hub.LoadBundle(archiveBasePath(), r.ID)
		if err != nil {
			return err
		}
		if hubKind != "" {
			var keep []hub.BundleFile
			for _, f := range m.Files {
				if f.Kind == hubKind {
					keep = append(keep, f)
				}
			}
			m.Files = keep
		}
		if sessJSON {
			return output.JSON(m)
		}
		fmt.Printf("bundle  %s\n", m.Dir)
		if m.FirstPrompt != "" {
			fmt.Printf("prompt  %s\n", m.FirstPrompt)
		}
		fmt.Printf("link    %s\n", m.Link)
		fmt.Println()
		w := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
		fmt.Fprintln(w, "KIND\tSIZE\tPATH"+linkHeader())
		for _, f := range m.Files {
			fmt.Fprintf(w, "%s\t%d\t%s%s\n", f.Kind, f.Size, f.AbsPath, linkCell(f.Link))
		}
		return w.Flush()
	},
}

var sessLinksCmd = &cobra.Command{
	Use:   "links <id-prefix>",
	Short: "List what a session produced: artifacts, vault notes, handoffs, doit items, MRs",
	Args:  cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		a, r, err := openArchiveSession(args[0])
		if err != nil {
			return err
		}
		defer a.Close()
		links, err := hub.QueryLinks(a, r.ID)
		if err != nil {
			return err
		}
		if sessJSON {
			return output.JSON(links)
		}
		w := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
		fmt.Fprintln(w, "KIND\tLABEL\tTARGET")
		for _, l := range links {
			fmt.Fprintf(w, "%s\t%s\t%s\n", l.Kind, l.Label, l.Target)
		}
		return w.Flush()
	},
}

var sessCardCmd = &cobra.Command{
	Use:   "card <id>...",
	Short: "Print sessions as JSON card rows: where, when, summary, links; never a prompt",
	Args:  cobra.MinimumNArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		a, err := db.Open(archiveDBPath())
		if err != nil {
			return err
		}
		defer a.Close()
		live, err := db.Open(liveDBPath())
		if err != nil {
			return err
		}
		defer live.Close()
		cards, err := hub.Cards(a, live, archiveBasePath(), args)
		if err != nil {
			return err
		}
		for i, c := range cards {
			cards[i].Resume = resumeCommand(c.Provider, c.Cwd, c.SessionID)
		}
		return output.JSON(cards)
	},
}

var toolsCmd = &cobra.Command{
	Use:   "tools",
	Short: "Search tool calls across every session and subagent",
}

var toolsFindCmd = &cobra.Command{
	Use:   "find [query]",
	Short: "FTS5 search over tool names, summaries, and inputs (e.g. Bash commands)",
	RunE: func(cmd *cobra.Command, args []string) error {
		if len(args) == 0 && !hubStarred {
			return fmt.Errorf("pass a query or --starred")
		}
		a, err := db.Open(archiveDBPath())
		if err != nil {
			return err
		}
		defer a.Close()
		hits, err := hub.QueryToolUses(a, hub.ToolQuery{
			Match:    strings.Join(args, " "),
			Tool:     hubTool,
			Project:  hubProject,
			Provider: hubProv,
			Errors:   hubErrors,
			Starred:  hubStarred,
			Limit:    hubLimit,
			WithIO:   hubFull,
		})
		if err != nil {
			return err
		}
		if sessJSON {
			return output.JSON(hits)
		}
		printToolUses(hits, true)
		return nil
	},
}

func printToolUsesFull(w io.Writer, hits []hub.ToolUse) {
	for i, h := range hits {
		if i > 0 {
			fmt.Fprintln(w)
		}
		agent := "main"
		if h.AgentID != "" {
			agent = h.AgentID
		}
		head := fmt.Sprintf("%s  %s  %s  #%d  %s  %s", h.SessionID, h.Project, agent, h.Seq, h.Tool, h.TS)
		if h.IsError {
			head += "  [error]"
		}
		if h.Starred {
			head += "  [*]"
		}
		fmt.Fprintln(w, head)
		fmt.Fprintln(w, h.Link)
		var pretty bytes.Buffer
		if json.Indent(&pretty, []byte(h.Input), "  ", "  ") == nil {
			fmt.Fprintf(w, "input:\n  %s\n", pretty.String())
		} else {
			fmt.Fprintf(w, "input:\n  %s\n", h.Input)
		}
		fmt.Fprintf(w, "result:\n  %s\n", strings.ReplaceAll(h.ResultHead, "\n", "\n  "))
	}
}

func printToolUses(hits []hub.ToolUse, withSession bool) {
	if hubFull {
		printToolUsesFull(os.Stdout, hits)
		return
	}
	if withSession {
		headers := []string{"SESSION", "PROVIDER", "PROJECT", "AGENT", "TOOL", "SUMMARY"}
		if hubLinks {
			headers = append(headers, "LINK")
		}
		rows := make([][]string, 0, len(hits))
		for _, h := range hits {
			agent := "main"
			if h.AgentID != "" {
				agent = h.AgentID
				if len(agent) > 10 {
					agent = agent[:10]
				}
			}
			summary := h.Summary
			if h.IsError {
				summary = "[error] " + summary
			}
			if h.Starred {
				summary = "[*] " + summary
			}
			if len(summary) > 140 {
				summary = summary[:140] + "..."
			}
			sid := h.SessionID
			if len(sid) > 8 {
				sid = sid[:8]
			}
			r := []string{sid, normalizeProvider(h.Provider), h.Project, agent, h.Tool, summary}
			if hubLinks {
				r = append(r, h.Link)
			}
			rows = append(rows, r)
		}
		_ = writeAlignedTable(os.Stdout, headers, rows, 1)
		return
	}
	w := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	fmt.Fprintln(w, "SEQ\tAGENT\tTOOL\tSUMMARY"+linkHeader())
	for _, h := range hits {
		agent := "main"
		if h.AgentID != "" {
			agent = h.AgentID
			if len(agent) > 10 {
				agent = agent[:10]
			}
		}
		summary := h.Summary
		if h.IsError {
			summary = "[error] " + summary
		}
		if h.Starred {
			summary = "[*] " + summary
		}
		if len(summary) > 140 {
			summary = summary[:140] + "..."
		}
		fmt.Fprintf(w, "%d\t%s\t%s\t%s%s\n", h.Seq, agent, h.Tool, summary, linkCell(h.Link))
	}
	w.Flush()
}

func linkHeader() string {
	if hubLinks {
		return "\tLINK"
	}
	return ""
}

func linkCell(link string) string {
	if hubLinks {
		return "\t" + link
	}
	return ""
}

func init() {
	sessToolsCmd.Flags().StringVar(&hubTool, "tool", "", "only this tool (SQL LIKE, e.g. Bash or mcp__doit__%)")
	sessToolsCmd.Flags().StringVar(&hubAgent, "agent", "", "main = main thread only, or one subagent id")
	sessToolsCmd.Flags().BoolVar(&hubErrors, "errors", false, "only calls whose result was an error")
	sessToolsCmd.Flags().BoolVar(&sessJSON, "json", false, "emit JSON")
	sessToolsCmd.Flags().BoolVar(&hubLinks, "links", false, "add a giantmem:// link column")
	sessToolsCmd.Flags().BoolVar(&hubFull, "full", false, "print each call's full input and result head")
	sessFilesCmd.Flags().StringVar(&hubKind, "kind", "", "only this kind: script, patch, doc, data, log, workflow, transcript")
	sessFilesCmd.Flags().BoolVar(&sessJSON, "json", false, "emit JSON")
	sessFilesCmd.Flags().BoolVar(&hubLinks, "links", false, "add a giantmem:// link column")
	sessLinksCmd.Flags().BoolVar(&sessJSON, "json", false, "emit JSON")
	toolsFindCmd.Flags().StringVar(&hubTool, "tool", "", "only this tool (SQL LIKE)")
	toolsFindCmd.Flags().StringVarP(&hubProject, "project", "p", "", "project substring")
	toolsFindCmd.Flags().StringVar(&hubProv, "provider", "", "filter by provider (claude|agy)")
	toolsFindCmd.Flags().BoolVar(&hubErrors, "errors", false, "only calls whose result was an error")
	toolsFindCmd.Flags().IntVarP(&hubLimit, "limit", "n", 30, "max rows")
	toolsFindCmd.Flags().BoolVar(&sessJSON, "json", false, "emit JSON")
	toolsFindCmd.Flags().BoolVar(&hubLinks, "links", false, "add a giantmem:// link column")
	toolsFindCmd.Flags().BoolVar(&hubStarred, "starred", false, "only calls starred in the GUI (query optional)")
	toolsFindCmd.Flags().BoolVar(&hubFull, "full", false, "print each call's full input and result head")
	sessionCmd.AddCommand(sessToolsCmd, sessFilesCmd, sessLinksCmd, sessCardCmd)
	toolsCmd.AddCommand(toolsFindCmd)
	rootCmd.AddCommand(toolsCmd)
}
