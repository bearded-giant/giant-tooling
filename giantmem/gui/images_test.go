package main

import (
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"testing"
)

func TestImageHandler(t *testing.T) {
	dir := t.TempDir()
	png := filepath.Join(dir, "shot.png")
	if err := os.WriteFile(png, []byte("png-bytes"), 0o644); err != nil {
		t.Fatal(err)
	}
	notes := filepath.Join(dir, "notes.md")
	if err := os.WriteFile(notes, []byte("secret"), 0o644); err != nil {
		t.Fatal(err)
	}
	jsonl := filepath.Join(dir, "s.jsonl")
	line := `{"type":"user","message":{"content":[{"type":"image","source":{"type":"base64","media_type":"image/jpeg","data":"` +
		base64.StdEncoding.EncodeToString([]byte("jpeg-bytes")) + `"}}]}}` + "\n"
	if err := os.WriteFile(jsonl, []byte(line), 0o644); err != nil {
		t.Fatal(err)
	}
	spa := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("<html>")) })
	h := imageMiddleware(spa)
	get := func(q url.Values) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/session-image?"+q.Encode(), nil))
		return rec
	}
	other := httptest.NewRecorder()
	h.ServeHTTP(other, httptest.NewRequest(http.MethodGet, "/index.html", nil))
	if other.Body.String() != "<html>" {
		t.Fatalf("other paths must reach the asset chain, got %q", other.Body)
	}
	cases := []struct {
		name string
		q    url.Values
		code int
		body string
		mt   string
	}{
		{"image file", url.Values{"path": {png}}, 200, "png-bytes", "image/png"},
		{"transcript block", url.Values{"path": {jsonl}, "index": {"0"}}, 200, "jpeg-bytes", "image/jpeg"},
		{"non-image file", url.Values{"path": {notes}}, 400, "", ""},
		{"index into non-transcript", url.Values{"path": {notes}, "index": {"0"}}, 400, "", ""},
		{"relative path", url.Values{"path": {"shot.png"}}, 400, "", ""},
		{"missing block", url.Values{"path": {jsonl}, "index": {"3"}}, 404, "", ""},
	}
	for _, c := range cases {
		rec := get(c.q)
		if rec.Code != c.code {
			t.Fatalf("%s: code %d, want %d (%s)", c.name, rec.Code, c.code, rec.Body)
		}
		if c.code == 200 && (rec.Body.String() != c.body || rec.Header().Get("Content-Type") != c.mt) {
			t.Fatalf("%s: got %q %q", c.name, rec.Body, rec.Header().Get("Content-Type"))
		}
	}
}
