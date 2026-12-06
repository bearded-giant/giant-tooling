package db

import (
	"database/sql"
	"fmt"
	"os"
)

// Migration is one schema step. Apply must be idempotent enough to be re-run
// from a partial state (use IF NOT EXISTS, etc.) but each migration runs in a
// transaction so partial failures roll back.
type Migration struct {
	Version int
	Name    string
	Apply   func(*sql.Tx) error
}

// archiveMigrations is the canonical list for archives.db.
var archiveMigrations = []Migration{
	{
		Version: 1,
		Name:    "initial documents + fts",
		Apply: func(tx *sql.Tx) error {
			_, err := tx.Exec(`
                CREATE TABLE IF NOT EXISTS documents (
                    id INTEGER PRIMARY KEY,
                    project TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    source_type TEXT NOT NULL DEFAULT 'workspace',
                    dir_type TEXT,
                    filepath TEXT NOT NULL UNIQUE,
                    filename TEXT NOT NULL,
                    is_latest INTEGER DEFAULT 0,
                    session_id TEXT,
                    topic TEXT,
                    indexed_at TEXT NOT NULL
                );
                CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
                    content, tokenize='porter unicode61'
                );
            `)
			return err
		},
	},
	{
		Version: 2,
		Name:    "add cwd column",
		Apply: func(tx *sql.Tx) error {
			cols, err := txTableColumns(tx, "documents")
			if err != nil {
				return err
			}
			if _, has := cols["cwd"]; has {
				return nil
			}
			_, err = tx.Exec(`ALTER TABLE documents ADD COLUMN cwd TEXT`)
			return err
		},
	},
	{
		Version: 3,
		Name:    "add canonical_project column",
		Apply: func(tx *sql.Tx) error {
			cols, err := txTableColumns(tx, "documents")
			if err != nil {
				return err
			}
			if _, has := cols["canonical_project"]; has {
				return nil
			}
			_, err = tx.Exec(`ALTER TABLE documents ADD COLUMN canonical_project TEXT`)
			if err != nil {
				return err
			}
			_, err = tx.Exec(`CREATE INDEX IF NOT EXISTS idx_documents_canonical ON documents(canonical_project)`)
			return err
		},
	},
	{
		Version: 4,
		Name:    "session_topic_overrides",
		Apply: func(tx *sql.Tx) error {
			_, err := tx.Exec(`
                CREATE TABLE IF NOT EXISTS session_topic_overrides (
                    session_id TEXT PRIMARY KEY,
                    topic TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
            `)
			return err
		},
	},
	{
		Version: 5,
		Name:    "tool_uses + session_links",
		Apply: func(tx *sql.Tx) error {
			stmts := []string{
				// agent_id '' is the main thread; a subagent's calls carry its agent id
				`CREATE TABLE IF NOT EXISTS tool_uses (
                    id INTEGER PRIMARY KEY,
                    session_id TEXT NOT NULL,
                    agent_id TEXT NOT NULL DEFAULT '',
                    project TEXT NOT NULL,
                    seq INTEGER NOT NULL,
                    ts TEXT,
                    tool TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    input TEXT NOT NULL,
                    is_error INTEGER NOT NULL DEFAULT 0,
                    result_head TEXT
                )`,
				`CREATE INDEX IF NOT EXISTS idx_tool_uses_session ON tool_uses(session_id, agent_id, seq)`,
				`CREATE INDEX IF NOT EXISTS idx_tool_uses_tool ON tool_uses(tool)`,
				`CREATE VIRTUAL TABLE IF NOT EXISTS tool_uses_fts USING fts5(
                    tool, summary, input,
                    tokenize='porter unicode61',
                    content='tool_uses', content_rowid='id'
                )`,
				`CREATE TRIGGER IF NOT EXISTS tool_uses_ai AFTER INSERT ON tool_uses BEGIN
                    INSERT INTO tool_uses_fts(rowid, tool, summary, input)
                    VALUES (new.id, new.tool, new.summary, new.input);
                END`,
				`CREATE TRIGGER IF NOT EXISTS tool_uses_ad AFTER DELETE ON tool_uses BEGIN
                    INSERT INTO tool_uses_fts(tool_uses_fts, rowid, tool, summary, input)
                    VALUES ('delete', old.id, old.tool, old.summary, old.input);
                END`,
				`CREATE TABLE IF NOT EXISTS session_links (
                    session_id TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    target TEXT NOT NULL,
                    label TEXT,
                    ts TEXT,
                    PRIMARY KEY (session_id, kind, target)
                )`,
			}
			for _, s := range stmts {
				if _, err := tx.Exec(s); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		Version: 6,
		Name:    "starred_tool_uses",
		Apply: func(tx *sql.Tx) error {
			// keyed by position, not tool_uses.id: ingest deletes and reinserts a transcript's calls
			_, err := tx.Exec(`CREATE TABLE IF NOT EXISTS starred_tool_uses (
                    session_id TEXT NOT NULL,
                    agent_id TEXT NOT NULL DEFAULT '',
                    seq INTEGER NOT NULL,
                    starred_at TEXT NOT NULL,
                    PRIMARY KEY (session_id, agent_id, seq)
                )`)
			return err
		},
	},
	{
		Version: 7,
		Name:    "mr links: role + cwd, mr_state",
		Apply: func(tx *sql.Tx) error {
			cols, err := txTableColumns(tx, "session_links")
			if err != nil {
				return err
			}
			for _, c := range []string{"role", "cwd"} {
				if _, has := cols[c]; !has {
					if _, err := tx.Exec(`ALTER TABLE session_links ADD COLUMN ` + c + ` TEXT`); err != nil {
						return err
					}
				}
			}
			stmts := []string{
				// old 'mr' rows were every URL a tool result mentioned; keep them as mentions, re-ingest rebuilds 'mr'
				`UPDATE session_links SET kind = 'mr_ref' WHERE kind = 'mr' AND role IS NULL`,
				`CREATE INDEX IF NOT EXISTS idx_session_links_kind ON session_links(kind, target)`,
				`CREATE TABLE IF NOT EXISTS mr_state (
                    url TEXT PRIMARY KEY,
                    title TEXT,
                    state TEXT NOT NULL,
                    verdict TEXT,
                    level TEXT,
                    source_branch TEXT,
                    checked_at TEXT NOT NULL
                )`,
			}
			for _, s := range stmts {
				if _, err := tx.Exec(s); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		Version: 8,
		Name:    "usage: tokens per message, prices, org labels, usage_daily view",
		Apply: func(tx *sql.Tx) error {
			stmts := []string{
				// message_id is the API message id: a forked transcript repeats its parent's messages
				`CREATE TABLE IF NOT EXISTS usage (
                    message_id TEXT PRIMARY KEY,
                    session_id TEXT NOT NULL,
                    agent_id TEXT NOT NULL DEFAULT '',
                    ts TEXT NOT NULL,
                    day TEXT NOT NULL,
                    org TEXT NOT NULL DEFAULT '',
                    model TEXT NOT NULL,
                    input INTEGER NOT NULL DEFAULT 0,
                    cache_5m INTEGER NOT NULL DEFAULT 0,
                    cache_1h INTEGER NOT NULL DEFAULT 0,
                    cache_read INTEGER NOT NULL DEFAULT 0,
                    output INTEGER NOT NULL DEFAULT 0
                )`,
				`CREATE INDEX IF NOT EXISTS idx_usage_session ON usage(session_id, agent_id)`,
				`CREATE INDEX IF NOT EXISTS idx_usage_day ON usage(day, org, model)`,
				`CREATE TABLE IF NOT EXISTS usage_prices (
                    model TEXT PRIMARY KEY,
                    input REAL NOT NULL,
                    cache_5m REAL NOT NULL,
                    cache_1h REAL NOT NULL,
                    cache_read REAL NOT NULL,
                    output REAL NOT NULL
                )`,
				`CREATE TABLE IF NOT EXISTS usage_orgs (
                    org TEXT PRIMARY KEY,
                    label TEXT NOT NULL
                )`,
				`CREATE VIEW IF NOT EXISTS usage_daily AS
                    SELECT u.day, COALESCE(o.label, u.org) AS account, u.model,
                        COUNT(*) AS messages,
                        SUM(u.input) AS input, SUM(u.cache_5m) AS cache_5m, SUM(u.cache_1h) AS cache_1h,
                        SUM(u.cache_read) AS cache_read, SUM(u.output) AS output,
                        ROUND((SUM(u.input) * COALESCE(p.input, 0) + SUM(u.cache_5m) * COALESCE(p.cache_5m, 0)
                            + SUM(u.cache_1h) * COALESCE(p.cache_1h, 0) + SUM(u.cache_read) * COALESCE(p.cache_read, 0)
                            + SUM(u.output) * COALESCE(p.output, 0)) / 1000000.0, 2) AS cost_usd
                    FROM usage u
                    LEFT JOIN usage_orgs o ON o.org = u.org
                    LEFT JOIN usage_prices p ON p.model = u.model
                    GROUP BY u.day, account, u.model`,
			}
			for _, s := range stmts {
				if _, err := tx.Exec(s); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		Version: 9,
		Name:    "usage_daily: a dated model id prices as its base model",
		Apply: func(tx *sql.Tx) error {
			stmts := []string{
				`DROP VIEW IF EXISTS usage_daily`,
				`CREATE VIEW usage_daily AS
                    SELECT u.day, COALESCE(o.label, u.org) AS account, u.model,
                        COUNT(*) AS messages,
                        SUM(u.input) AS input, SUM(u.cache_5m) AS cache_5m, SUM(u.cache_1h) AS cache_1h,
                        SUM(u.cache_read) AS cache_read, SUM(u.output) AS output,
                        ROUND((SUM(u.input) * COALESCE(p.input, 0) + SUM(u.cache_5m) * COALESCE(p.cache_5m, 0)
                            + SUM(u.cache_1h) * COALESCE(p.cache_1h, 0) + SUM(u.cache_read) * COALESCE(p.cache_read, 0)
                            + SUM(u.output) * COALESCE(p.output, 0)) / 1000000.0, 2) AS cost_usd
                    FROM usage u
                    LEFT JOIN usage_orgs o ON o.org = u.org
                    LEFT JOIN usage_prices p ON p.model = CASE
                        WHEN u.model GLOB '*-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' THEN substr(u.model, 1, length(u.model) - 9)
                        ELSE u.model END
                    GROUP BY u.day, account, u.model`,
			}
			for _, s := range stmts {
				if _, err := tx.Exec(s); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		Version: 10,
		Name:    "documents: session index for the mr link join",
		Apply: func(tx *sql.Tx) error {
			// without it mrs.Find scans documents once per mr link (~10s), past session_prime's 8s timeout
			_, err := tx.Exec(`CREATE INDEX IF NOT EXISTS idx_documents_session ON documents(session_id, source_type)`)
			return err
		},
	},
	{
		Version: 11,
		Name:    "documents: provider and model provenance",
		Apply: func(tx *sql.Tx) error {
			cols, err := txTableColumns(tx, "documents")
			if err != nil {
				return err
			}
			if _, has := cols["provider"]; !has {
				if _, err := tx.Exec(`ALTER TABLE documents ADD COLUMN provider TEXT NOT NULL DEFAULT 'claude'`); err != nil {
					return err
				}
			}
			if _, has := cols["model"]; !has {
				if _, err := tx.Exec(`ALTER TABLE documents ADD COLUMN model TEXT`); err != nil {
					return err
				}
			}
			_, err = tx.Exec(`CREATE INDEX IF NOT EXISTS idx_documents_provider ON documents(provider)`)
			return err
		},
	},
}

// liveMigrations is the canonical list for live.db.
var liveMigrations = []Migration{
	{
		Version: 1,
		Name:    "initial live_docs + fts + active_sessions",
		Apply: func(tx *sql.Tx) error {
			stmts := []string{
				`CREATE TABLE IF NOT EXISTS live_docs (
                    path TEXT PRIMARY KEY,
                    project TEXT NOT NULL,
                    worktree_path TEXT,
                    feature TEXT,
                    dir_type TEXT,
                    session_id TEXT,
                    git_sha TEXT,
                    mtime INTEGER NOT NULL,
                    ingested_at TEXT NOT NULL,
                    content TEXT NOT NULL
                )`,
				`CREATE INDEX IF NOT EXISTS idx_live_project ON live_docs(project)`,
				`CREATE INDEX IF NOT EXISTS idx_live_session ON live_docs(session_id)`,
				`CREATE INDEX IF NOT EXISTS idx_live_feature ON live_docs(feature)`,
				`CREATE VIRTUAL TABLE IF NOT EXISTS live_docs_fts USING fts5(
                    path, project, feature, dir_type, content,
                    tokenize='porter unicode61',
                    content='live_docs', content_rowid='rowid'
                )`,
				`CREATE TRIGGER IF NOT EXISTS live_docs_ai AFTER INSERT ON live_docs BEGIN
                    INSERT INTO live_docs_fts(rowid, path, project, feature, dir_type, content)
                    VALUES (new.rowid, new.path, new.project, COALESCE(new.feature,''), COALESCE(new.dir_type,''), new.content);
                END`,
				`CREATE TRIGGER IF NOT EXISTS live_docs_ad AFTER DELETE ON live_docs BEGIN
                    INSERT INTO live_docs_fts(live_docs_fts, rowid, path, project, feature, dir_type, content)
                    VALUES ('delete', old.rowid, old.path, old.project, COALESCE(old.feature,''), COALESCE(old.dir_type,''), old.content);
                END`,
				`CREATE TRIGGER IF NOT EXISTS live_docs_au AFTER UPDATE ON live_docs BEGIN
                    INSERT INTO live_docs_fts(live_docs_fts, rowid, path, project, feature, dir_type, content)
                    VALUES ('delete', old.rowid, old.path, old.project, COALESCE(old.feature,''), COALESCE(old.dir_type,''), old.content);
                    INSERT INTO live_docs_fts(rowid, path, project, feature, dir_type, content)
                    VALUES (new.rowid, new.path, new.project, COALESCE(new.feature,''), COALESCE(new.dir_type,''), new.content);
                END`,
				`CREATE TABLE IF NOT EXISTS active_sessions (
                    id TEXT PRIMARY KEY,
                    jsonl_path TEXT,
                    project TEXT,
                    worktree_path TEXT,
                    branch TEXT,
                    cwd TEXT,
                    started_at TEXT,
                    last_seen TEXT
                )`,
			}
			for _, s := range stmts {
				if _, err := tx.Exec(s); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		Version: 2,
		Name:    "add canonical_project column",
		Apply: func(tx *sql.Tx) error {
			cols, err := txTableColumns(tx, "live_docs")
			if err != nil {
				return err
			}
			if _, has := cols["canonical_project"]; has {
				return nil
			}
			_, err = tx.Exec(`ALTER TABLE live_docs ADD COLUMN canonical_project TEXT`)
			if err != nil {
				return err
			}
			_, err = tx.Exec(`CREATE INDEX IF NOT EXISTS idx_live_canonical ON live_docs(canonical_project)`)
			return err
		},
	},
	{
		Version: 3,
		Name:    "scoped-memory: scopes + artifact_access",
		Apply: func(tx *sql.Tx) error {
			stmts := []string{
				`CREATE TABLE IF NOT EXISTS scopes (
                    scope_id TEXT PRIMARY KEY,
                    description TEXT,
                    tags TEXT,
                    repos TEXT,
                    updated_at TEXT
                )`,
				`CREATE TABLE IF NOT EXISTS artifact_access (
                    id INTEGER PRIMARY KEY,
                    artifact_id TEXT NOT NULL,
                    query TEXT,
                    rank INTEGER,
                    accessed_at TEXT NOT NULL
                )`,
				`CREATE INDEX IF NOT EXISTS idx_artifact_access_id ON artifact_access(artifact_id)`,
				`CREATE INDEX IF NOT EXISTS idx_artifact_access_ts ON artifact_access(accessed_at)`,
			}
			for _, s := range stmts {
				if _, err := tx.Exec(s); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		Version: 4,
		Name:    "scoped-memory: artifact_embeddings vec0 + meta",
		Apply: func(tx *sql.Tx) error {
			dim := embeddingDimFromEnv()
			stmts := []string{
				`CREATE VIRTUAL TABLE IF NOT EXISTS artifact_embeddings USING vec0(
                    embedding FLOAT[` + dim + `]
                )`,
				`CREATE TABLE IF NOT EXISTS artifact_embedding_meta (
                    artifact_id TEXT PRIMARY KEY,
                    rowid INTEGER NOT NULL,
                    body_hash TEXT NOT NULL,
                    dim INTEGER NOT NULL,
                    model TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )`,
				`CREATE INDEX IF NOT EXISTS idx_artifact_embedding_meta_rowid ON artifact_embedding_meta(rowid)`,
			}
			for _, s := range stmts {
				if _, err := tx.Exec(s); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		Version: 5,
		Name:    "artifacts projection table",
		Apply: func(tx *sql.Tx) error {
			stmts := []string{
				`CREATE TABLE IF NOT EXISTS artifacts (
                    id         TEXT PRIMARY KEY,
                    type       TEXT,
                    feature    TEXT,
                    domain     TEXT,
                    name       TEXT,
                    status     TEXT,
                    lifecycle  TEXT,
                    scope      TEXT,
                    repo       TEXT,
                    branch     TEXT,
                    path       TEXT,
                    worktree   TEXT,
                    size       INTEGER,
                    created    TEXT,
                    updated    TEXT,
                    has_front  INTEGER,
                    indexed_at TEXT
                )`,
				`CREATE INDEX IF NOT EXISTS idx_art_type      ON artifacts(type)`,
				`CREATE INDEX IF NOT EXISTS idx_art_status    ON artifacts(status)`,
				`CREATE INDEX IF NOT EXISTS idx_art_lifecycle ON artifacts(lifecycle)`,
				`CREATE INDEX IF NOT EXISTS idx_art_scope     ON artifacts(scope)`,
				`CREATE INDEX IF NOT EXISTS idx_art_repo      ON artifacts(repo)`,
				`CREATE INDEX IF NOT EXISTS idx_art_feature   ON artifacts(feature)`,
			}
			for _, s := range stmts {
				if _, err := tx.Exec(s); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		Version: 6,
		Name:    "artifacts: notion mirror columns",
		Apply: func(tx *sql.Tx) error {
			for _, s := range []string{
				`ALTER TABLE artifacts ADD COLUMN notion TEXT`,
				`ALTER TABLE artifacts ADD COLUMN notion_synced TEXT`,
			} {
				if _, err := tx.Exec(s); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		Version: 7,
		Name:    "live_docs: prune index (canonical_project, mtime)",
		Apply: func(tx *sql.Tx) error {
			// composite so the prune planner's per-repo age-band counts are
			// index-only: grouping by canonical_project alone forces a row
			// lookup per doc, and touching content at all costs ~30s on a 13G db.
			_, err := tx.Exec(`CREATE INDEX IF NOT EXISTS idx_live_prune ON live_docs(canonical_project, mtime)`)
			return err
		},
	},
	{
		Version: 8,
		Name:    "artifact_embedding_meta: one row per chunk (artifact_id, ord)",
		Apply: func(tx *sql.Tx) error {
			// existing vectors are whole-doc heads; drop them so the reconciler
			// re-embeds every artifact as chunks
			stmts := []string{
				`DROP TABLE IF EXISTS artifact_embedding_meta`,
				`CREATE TABLE artifact_embedding_meta (
                    artifact_id TEXT NOT NULL,
                    ord         INTEGER NOT NULL,
                    rowid       INTEGER NOT NULL,
                    chunk_start INTEGER NOT NULL DEFAULT 0,
                    chunk_end   INTEGER NOT NULL DEFAULT 0,
                    snippet     TEXT NOT NULL DEFAULT '',
                    body_hash   TEXT NOT NULL,
                    dim         INTEGER NOT NULL,
                    model       TEXT NOT NULL,
                    updated_at  TEXT NOT NULL,
                    PRIMARY KEY (artifact_id, ord)
                )`,
				`CREATE INDEX IF NOT EXISTS idx_artifact_embedding_meta_rowid ON artifact_embedding_meta(rowid)`,
				`DELETE FROM artifact_embeddings`,
			}
			for _, s := range stmts {
				if _, err := tx.Exec(s); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		Version: 9,
		Name:    "recall_log: what the UserPromptSubmit hook injected, for precision reports",
		Apply: func(tx *sql.Tx) error {
			stmts := []string{
				`CREATE TABLE IF NOT EXISTS recall_log (
                    id          INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts          TEXT NOT NULL,
                    session_id  TEXT NOT NULL DEFAULT '',
                    repo        TEXT NOT NULL DEFAULT '',
                    rank        INTEGER NOT NULL,
                    tag         TEXT NOT NULL,
                    cur         INTEGER NOT NULL DEFAULT 0,
                    key         TEXT NOT NULL,
                    path        TEXT NOT NULL DEFAULT ''
                )`,
				`CREATE INDEX IF NOT EXISTS idx_recall_log_session ON recall_log(session_id)`,
				`CREATE INDEX IF NOT EXISTS idx_recall_log_ts ON recall_log(ts)`,
			}
			for _, s := range stmts {
				if _, err := tx.Exec(s); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		Version: 10,
		Name:    "drop dead active_sessions",
		Apply: func(tx *sql.Tx) error {
			_, err := tx.Exec(`DROP TABLE IF EXISTS active_sessions`)
			return err
		},
	},
	{
		Version: 11,
		Name:    "artifacts: notion catalog row mirror",
		Apply: func(tx *sql.Tx) error {
			_, err := tx.Exec(`ALTER TABLE artifacts ADD COLUMN notion_row TEXT`)
			return err
		},
	},
	{
		Version: 12,
		Name:    "artifact_embedding_meta: chunk_hash for per-chunk vector reuse",
		Apply: func(tx *sql.Tx) error {
			_, err := tx.Exec(`ALTER TABLE artifact_embedding_meta ADD COLUMN chunk_hash TEXT`)
			return err
		},
	},
}

// embeddingDimFromEnv returns the vec0 dimension as a string, honoring
// GIANTMEM_EMBED_DIM. Default 768 (bge-base-en-v1.5).
func embeddingDimFromEnv() string {
	v := os.Getenv("GIANTMEM_EMBED_DIM")
	if v == "" {
		return "768"
	}
	return v
}

// MigrateArchive brings archives.db up to the latest version.
func MigrateArchive(d *sql.DB) error {
	return migrate(d, archiveMigrations, "archives.db")
}

// MigrateLive brings live.db up to the latest version.
func MigrateLive(d *sql.DB) error {
	return migrate(d, liveMigrations, "live.db")
}

// SchemaVersion returns the current user_version of a db.
func SchemaVersion(d *sql.DB) (int, error) {
	var v int
	err := d.QueryRow("PRAGMA user_version").Scan(&v)
	return v, err
}

func migrate(d *sql.DB, migrations []Migration, label string) error {
	current, err := SchemaVersion(d)
	if err != nil {
		return fmt.Errorf("read user_version: %w", err)
	}
	for _, m := range migrations {
		if m.Version <= current {
			continue
		}
		tx, err := d.Begin()
		if err != nil {
			return err
		}
		if err := m.Apply(tx); err != nil {
			tx.Rollback()
			return fmt.Errorf("%s migration v%d (%s): %w", label, m.Version, m.Name, err)
		}
		if _, err := tx.Exec(fmt.Sprintf("PRAGMA user_version = %d", m.Version)); err != nil {
			tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		fmt.Fprintf(os.Stderr, "%s: applied migration v%d (%s)\n", label, m.Version, m.Name)
		current = m.Version
	}
	return nil
}

func txTableColumns(tx *sql.Tx, table string) (map[string]struct{}, error) {
	rows, err := tx.Query("PRAGMA table_info(" + table + ")")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]struct{}{}
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull, pk int
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err != nil {
			return nil, err
		}
		out[name] = struct{}{}
	}
	return out, rows.Err()
}
