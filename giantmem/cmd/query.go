package cmd

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/spf13/cobra"
)

var (
	queryDB     string
	queryJSON   bool
	querySchema bool
	queryLimit  int
)

var queryCmd = &cobra.Command{
	Use:   "query [sql | --schema [table]]",
	Short: "Read-only SQL on live.db and archives.db: browse in cellar, or one statement to a table or JSON",
	Long: `With no SQL, opens the database in cellar (schema tree, results grid, SQL editor),
read-only. With SQL, runs that one statement and prints the rows.

Without --db, SQL runs on live.db, or on archives.db when live.db lacks the table;
--schema covers both. Table output clips long cells; --json prints them whole.

Examples:
  giantmem query                                   # pick a database, browse it in cellar
  giantmem query --db archives                     # straight into archives.db
  giantmem query --schema                          # every table and its columns
  giantmem query --schema tool_uses                # one table, with column types
  giantmem query "select type, count(*) n from artifacts group by 1"
  giantmem query --json "select ts, input from tool_uses limit 5"`,
	Args: cobra.MaximumNArgs(1),
	RunE: runQuery,
}

func init() {
	queryCmd.Flags().StringVar(&queryDB, "db", "", "live or archives")
	queryCmd.Flags().BoolVar(&queryJSON, "json", false, "JSON output, cells unclipped")
	queryCmd.Flags().BoolVar(&querySchema, "schema", false, "list tables and columns, or one table's columns")
	queryCmd.Flags().IntVarP(&queryLimit, "limit", "n", 200, "max rows")
	_ = queryCmd.RegisterFlagCompletionFunc("db", cobra.FixedCompletions([]string{"live", "archives"}, cobra.ShellCompDirectiveNoFileComp))
	rootCmd.AddCommand(queryCmd)
}

func runQuery(cmd *cobra.Command, args []string) error {
	dbs := []string{"live", "archives"}
	switch queryDB {
	case "":
	case "live", "archives":
		dbs = []string{queryDB}
	default:
		return fmt.Errorf("--db %q: want live or archives", queryDB)
	}
	if queryLimit < 1 {
		return errors.New("--limit must be at least 1")
	}
	cmd.SilenceUsage = true
	arg := ""
	if len(args) == 1 {
		arg = strings.TrimSpace(args[0])
	}
	if querySchema {
		return printSchema(cmd.Context(), dbs, arg)
	}
	if arg != "" {
		cols, rows, truncated, err := queryFirst(cmd.Context(), dbs, arg, queryLimit)
		if err != nil {
			return err
		}
		if truncated {
			fmt.Fprintf(os.Stderr, "(first %d rows, raise with --limit)\n", queryLimit)
		}
		return printRows(cols, rows)
	}
	if !isInteractive() {
		return errors.New("no SQL given, and cellar needs a terminal")
	}
	name := dbs[0]
	if len(dbs) > 1 {
		u := &ui{ctx: cmd.Context(), keymap: newKeyMap()}
		i, err := u.choose("Which database?", dbLabels)
		if errors.Is(err, errBack) || errors.Is(err, errQuit) {
			return nil
		}
		if err != nil {
			return err
		}
		name = dbs[i]
	}
	return openCellar(cmd.Context(), name)
}

func queryDBPath(name string) string {
	if name == "archives" {
		return archiveDBPath()
	}
	return liveDBPath()
}

func queryFirst(ctx context.Context, dbs []string, query string, limit int) (cols []string, rows []map[string]any, truncated bool, err error) {
	for _, name := range dbs {
		cols, rows, truncated, err = queryReadOnly(ctx, queryDBPath(name), query, limit)
		if err == nil || !strings.Contains(err.Error(), "no such table") {
			return cols, rows, truncated, err
		}
	}
	return nil, nil, false, fmt.Errorf("%w (giantmem query --schema lists them)", err)
}

func printSchema(ctx context.Context, dbs []string, table string) error {
	cols := []string{"db", "table", "columns"}
	query := `SELECT t.name AS "table", (SELECT group_concat(name, ', ') FROM pragma_table_info(t.name)) AS columns
		FROM pragma_table_list t WHERE t.type != 'shadow' AND t.name NOT LIKE 'sqlite\_%' ESCAPE '\' ORDER BY 1`
	if table != "" {
		cols = []string{"db", "column", "type"}
		query = `SELECT name AS "column", type FROM pragma_table_info('` + strings.ReplaceAll(table, "'", "''") + `')`
	}
	out := []map[string]any{}
	for _, name := range dbs {
		_, rows, _, err := queryReadOnly(ctx, queryDBPath(name), query, 5000)
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		for _, r := range rows {
			r["db"] = name
			out = append(out, r)
		}
	}
	if table != "" && len(out) == 0 {
		return fmt.Errorf("no table %q (giantmem query --schema lists them)", table)
	}
	if queryJSON || table != "" {
		return printRows(cols, out)
	}
	for _, r := range out {
		fmt.Printf("%s.%s\n    %s\n", r["db"], r["table"], r["columns"])
	}
	return nil
}

func printRows(cols []string, rows []map[string]any) error {
	if queryJSON {
		return jsonStdout(rows)
	}
	fmt.Print(renderTable(cols, rows))
	return nil
}

func openCellar(ctx context.Context, name string) error {
	bin, err := exec.LookPath("cellar")
	if err != nil {
		return errors.New("cellar not found in PATH (github.com/bearded-giant/cellar, make install); pass SQL to query without it")
	}
	path, err := filepath.Abs(queryDBPath(name))
	if err != nil {
		return err
	}
	if _, err := os.Stat(path); err != nil {
		return err
	}
	conn := "giantmem-" + name
	add := exec.CommandContext(ctx, bin, "--add-connection", "--name", conn, "--url", "sqlite://"+path, "--read-only")
	if out, err := add.CombinedOutput(); err != nil {
		return fmt.Errorf("cellar --add-connection: %w: %s", err, strings.TrimSpace(string(out)))
	}
	c := exec.CommandContext(ctx, bin, "--connect", conn)
	// a repo's .cellar.toml replaces the connection list, so start outside any repo
	c.Dir = filepath.Dir(path)
	c.Stdin, c.Stdout, c.Stderr = os.Stdin, os.Stdout, os.Stderr
	return c.Run()
}
