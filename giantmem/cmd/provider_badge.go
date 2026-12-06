package cmd

import (
	"fmt"
	"io"
	"os"
	"strings"
	"unicode/utf8"
)

const (
	ansiReset        = "\x1b[0m"
	ansiProviderAgy  = "\x1b[38;2;90;169;255m"  // #5aa9ff (matches tmux)
	ansiProviderClau = "\x1b[38;2;232;131;58m"  // #e8833a (matches tmux)
)

func normalizeProvider(p string) string {
	if strings.EqualFold(strings.TrimSpace(p), "agy") {
		return "agy"
	}
	return "claude"
}

func colorEnabled(w io.Writer) bool {
	if os.Getenv("NO_COLOR") != "" {
		return false
	}
	f, ok := w.(*os.File)
	if !ok {
		return false
	}
	fi, err := f.Stat()
	if err != nil {
		return false
	}
	return (fi.Mode() & os.ModeCharDevice) != 0
}

func providerBadge(p string, color bool) string {
	name := normalizeProvider(p)
	if !color {
		return name
	}
	if name == "agy" {
		return ansiProviderAgy + name + ansiReset
	}
	return ansiProviderClau + name + ansiReset
}

func providerTag(p string, color bool) string {
	return "[" + providerBadge(p, color) + "]"
}

func providerForModel(model, account string) string {
	m := strings.ToLower(model)
	a := strings.ToLower(account)
	if a == "agy" || strings.HasPrefix(m, "gemini") {
		return "agy"
	}
	return "claude"
}

func resumeCommand(provider, cwd, sessionID string) string {
	bin := "claude"
	if normalizeProvider(provider) == "agy" {
		bin = "agy"
	}
	if cwd != "" {
		return fmt.Sprintf("cd %s && %s --resume %s", cwd, bin, sessionID)
	}
	return fmt.Sprintf("%s --resume %s", bin, sessionID)
}

func writeAlignedTable(w io.Writer, headers []string, rows [][]string, providerCol int) error {
	color := colorEnabled(w)
	widths := make([]int, len(headers))
	for i, h := range headers {
		widths[i] = utf8.RuneCountInString(h)
	}
	for _, r := range rows {
		for i := 0; i < len(r) && i < len(widths); i++ {
			if n := utf8.RuneCountInString(r[i]); n > widths[i] {
				widths[i] = n
			}
		}
	}
	writeRow := func(cols []string, isHeader bool) error {
		var sb strings.Builder
		for i, val := range cols {
			if i > 0 {
				sb.WriteString("  ")
			}
			rendered := val
			if !isHeader && i == providerCol && val != "" {
				rendered = providerBadge(val, color)
			}
			sb.WriteString(rendered)
			if i < len(cols)-1 {
				pad := widths[i] - utf8.RuneCountInString(val)
				if pad > 0 {
					sb.WriteString(strings.Repeat(" ", pad))
				}
			}
		}
		sb.WriteByte('\n')
		_, err := io.WriteString(w, sb.String())
		return err
	}
	if err := writeRow(headers, true); err != nil {
		return err
	}
	for _, r := range rows {
		if err := writeRow(r, false); err != nil {
			return err
		}
	}
	return nil
}
