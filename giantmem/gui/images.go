package main

import (
	"net/http"
	"path/filepath"
	"strconv"

	"github.com/bearded-giant/giant-tooling/giantmem/internal/hub"
)

// middleware, not a fallback Handler: in dev, vite answers unknown paths with index.html first
func imageMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/session-image" {
			serveImage(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// the webview cannot read local files itself
func serveImage(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	p := q.Get("path")
	if !filepath.IsAbs(p) {
		http.Error(w, "path must be absolute", http.StatusBadRequest)
		return
	}
	if !q.Has("index") {
		if hub.ImageMediaType(p) == "" {
			http.Error(w, "not an image", http.StatusBadRequest)
			return
		}
		http.ServeFile(w, r, p)
		return
	}
	n, err := strconv.Atoi(q.Get("index"))
	if err != nil || filepath.Ext(p) != ".jsonl" {
		http.Error(w, "bad transcript image ref", http.StatusBadRequest)
		return
	}
	body, mt, err := hub.TranscriptImage(p, n)
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", mt)
	_, _ = w.Write(body)
}
