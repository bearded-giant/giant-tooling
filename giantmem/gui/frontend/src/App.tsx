import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import "highlight.js/styles/github-dark.css";
import {
  BrowserOpenURL,
  ClipboardSetText,
  EventsOn,
  WindowGetPosition,
  WindowGetSize,
  WindowSetPosition,
  WindowSetSize,
} from "../wailsjs/runtime/runtime";
import "./App.css";
import {
  ActivityCounts,
  BrowseTree,
  DaySessions,
  DeleteProject,
  DownloadFile,
  DoitAvailable,
  FacetCounts,
  GetArtifactBody,
  GetLiveBody,
  GetPref,
  KeepBundleFile,
  ListSessions,
  LiveMtime,
  OpenPath,
  ProjectHeatmap,
  ProjectSparkline,
  ReadFile,
  ReadFileHead,
  RecentFiles,
  RecentRepos,
  ResolveTranscript,
  SearchFTS,
  SearchHybrid,
  SearchPublished,
  SearchToolUses,
  SessionFacets,
  SessionHub,
  SessionImages,
  SessionLengthStats,
  SessionPathByID,
  SessionReports,
  SessionToolCalls,
  SetPref,
  SetToolStar,
  TakePendingLink,
  ToolMix,
  TranscriptForSession,
  Version,
} from "../wailsjs/go/main/App";
import { artifacts, hub, main, search, sessions } from "../wailsjs/go/models";
import PruneModal from "./PruneModal";
import { DoitDetail, DoitItems, DoitSidebar, useDoit } from "./DoitView";
import { WsSidebar, WsTree, useWorkspace } from "./WorkspaceView";
import { Switch } from "./Switch";
import giantImg from "./assets/images/giant.jpg";

// save effects run on mount with the localStorage seed; a fresh webview's
// defaults would overwrite the prefs file before its load lands
const loadedPrefs = new Set<string>();
const loadPref = (key: string) => GetPref(key).finally(() => loadedPrefs.add(key));
const savePref = (key: string, value: string) => {
  if (loadedPrefs.has(key)) SetPref(key, value).catch(() => {});
};

type Tab = "artifacts" | "workspace" | "sessions" | "tools" | "activity" | "day" | "doit";

// lucide icon paths, the set obsidian's ribbon uses
const TABS: { id: Tab; label: string; icon: JSX.Element }[] = [
  { id: "activity", label: "activity", icon: <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /> },
  {
    id: "sessions",
    label: "sessions",
    icon: (
      <>
        <path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z" />
        <path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1" />
      </>
    ),
  },
  {
    id: "day",
    label: "day",
    icon: (
      <>
        <path d="M8 2v4" />
        <path d="M16 2v4" />
        <rect width="18" height="18" x="3" y="4" rx="2" />
        <path d="M3 10h18" />
      </>
    ),
  },
  {
    id: "artifacts",
    label: "artifacts",
    icon: (
      <>
        <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
        <path d="M14 2v4a2 2 0 0 0 2 2h4" />
        <path d="M10 9H8" />
        <path d="M16 13H8" />
        <path d="M16 17H8" />
      </>
    ),
  },
  {
    id: "workspace",
    label: "workspace files",
    icon: <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />,
  },
  {
    id: "tools",
    label: "tools",
    icon: (
      <>
        <polyline points="4 17 10 11 4 5" />
        <line x1="12" x2="20" y1="19" y2="19" />
      </>
    ),
  },
  {
    id: "doit",
    label: "doit - todos",
    icon: (
      <>
        <rect x="3" y="5" width="6" height="6" rx="1" />
        <path d="m3 17 2 2 4-4" />
        <path d="M13 6h8" />
        <path d="M13 12h8" />
        <path d="M13 18h8" />
      </>
    ),
  },
];

// capital letters jump to a tab; lowercase stays free for the cursor keys
const TAB_KEYS: Record<string, Tab> = { A: "activity", S: "sessions", Y: "day", R: "artifacts", W: "workspace", T: "tools", D: "doit" };
const TAB_KEY = Object.fromEntries(Object.entries(TAB_KEYS).map(([k, v]) => [v, k])) as Record<Tab, string>;

function Icon({ children }: { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="23"
      height="23"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const TOOL_NAMES = [
  "Bash",
  "Read",
  "Write",
  "Edit",
  "Glob",
  "Grep",
  "WebFetch",
  "WebSearch",
  "Skill",
  "Agent",
  "TodoWrite",
  "run_command",
  "read_file",
  "write_file",
  "edit_file",
  "search_web",
  "invoke_subagent",
];

type DateRange = { preset: string; from: string; to: string };

// preset -> duration spec understood by the Go side (search.parseSinceUntil).
// "all" clears the bound; "custom" uses the from/to date inputs.
const DATE_PRESETS: { value: string; label: string }[] = [
  { value: "all", label: "All time" },
  { value: "15m", label: "Last 15 min" },
  { value: "1h", label: "Last 1 hour" },
  { value: "4h", label: "Last 4 hours" },
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "custom", label: "Custom range…" },
];

function rangeSinceUntil(r: DateRange): { since: string; until: string } {
  if (r.preset === "all") return { since: "", until: "" };
  if (r.preset === "custom") return { since: r.from || "", until: r.to || "" };
  return { since: r.preset, until: "" };
}

// client-side ms bounds for browse mode (mtime filtering without a backend trip)
function rangeToMs(r: DateRange): { from: number; to: number } {
  if (r.preset === "all") return { from: 0, to: Infinity };
  if (r.preset === "custom") {
    const from = r.from ? Date.parse(r.from) : 0;
    const to = r.to ? Date.parse(r.to) + 86400000 : Infinity;
    return { from, to };
  }
  const m = /^(\d+)([mhd])$/.exec(r.preset);
  if (!m) return { from: 0, to: Infinity };
  const unit = m[2] === "m" ? 60000 : m[2] === "h" ? 3600000 : 86400000;
  return { from: Date.now() - Number(m[1]) * unit, to: Infinity };
}

// sidebar filter grammar: free text (substring over rel/repo/feature/worktree)
// plus ext:md style tokens
type SidebarFilter = { text: string; ext: string };

function parseSidebarFilter(q: string): SidebarFilter {
  let ext = "";
  const words: string[] = [];
  for (const w of q.trim().toLowerCase().split(/\s+/)) {
    if (!w) continue;
    if (w.startsWith("ext:")) ext = w.slice(4).replace(/^\./, "");
    else words.push(w);
  }
  return { text: words.join(" "), ext };
}

const PUBLISHED_TYPES = new Set(["claude-artifact", "vault"]);

function rowMatchesFilter(r: main.BrowseRow, f: SidebarFilter): boolean {
  if (f.ext) {
    const name = r.path.split("/").pop() || "";
    const e = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
    if (e !== f.ext) return false;
  }
  if (
    f.text &&
    !`${r.rel} ${r.repo} ${r.feature} ${r.worktree} ${r.project || ""}`.toLowerCase().includes(f.text)
  ) {
    return false;
  }
  return true;
}

type Selection =
  | { kind: "artifact"; id: string }
  | { kind: "file"; path: string }
  | { kind: "session"; path: string; focus?: main.DeepLink }
  | null;

function App() {
  const [tab, setTab] = useState<Tab>("activity");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const [selFeature, setSelFeature] = useState<string>("");
  const [selRepo, setSelRepo] = useState<string>("");
  const [selType, setSelType] = useState<string>("");
  const [pubHits, setPubHits] = useState<main.BrowseRow[]>([]);
  const [sidebarFilter, setSidebarFilter] = useState("");
  const [browseRows, setBrowseRows] = useState<main.BrowseRow[]>([]);
  // history docs = per-session turn-set summaries. Useful, but they bump on
  // every session and drown the recent view — hence the toggle.
  const [showHistory, setShowHistory] = useState<boolean>(
    () => localStorage.getItem("gm.showHistory") !== "0",
  );
  useEffect(() => {
    loadPref("showHistory")
      .then((v) => {
        if (v) setShowHistory(v !== "0");
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    const v = showHistory ? "1" : "0";
    localStorage.setItem("gm.showHistory", v);
    savePref("showHistory", v);
  }, [showHistory]);
  // sidebarWidth: localStorage seeds first paint (avoids flash) and the
  // Go-backed prefs file is the source of truth across restarts. Read both
  // — file wins, then writes go to both.
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const n = Number(localStorage.getItem("gm.sidebarWidth"));
    return Number.isFinite(n) && n >= 180 && n <= 600 ? n : 260;
  });
  useEffect(() => {
    loadPref("sidebarWidth")
      .then((v) => {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 180 && n <= 600) setSidebarWidth(n);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    localStorage.setItem("gm.sidebarWidth", String(sidebarWidth));
    savePref("sidebarWidth", String(sidebarWidth));
  }, [sidebarWidth]);
  // listWidth null = list and detail split the space evenly
  const [listWidth, setListWidth] = useState<number | null>(() => {
    const n = Number(localStorage.getItem("gm.listWidth"));
    return n >= 240 ? n : null;
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    () => localStorage.getItem("gm.sidebarCollapsed") === "1",
  );
  useEffect(() => {
    loadPref("listWidth")
      .then((v) => {
        const n = Number(v);
        if (n >= 240) setListWidth(n);
      })
      .catch(() => {});
    loadPref("sidebarCollapsed")
      .then((v) => {
        if (v) setSidebarCollapsed(v === "1");
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    const v = listWidth ? String(listWidth) : "";
    localStorage.setItem("gm.listWidth", v);
    savePref("listWidth", v);
  }, [listWidth]);
  useEffect(() => {
    const v = sidebarCollapsed ? "1" : "0";
    localStorage.setItem("gm.sidebarCollapsed", v);
    savePref("sidebarCollapsed", v);
  }, [sidebarCollapsed]);

  const [turnOrder, setTurnOrder] = useState<"asc" | "desc">(() => {
    const v = localStorage.getItem("gm.turnOrder");
    return v === "asc" ? "asc" : "desc";
  });
  useEffect(() => {
    localStorage.setItem("gm.turnOrder", turnOrder);
  }, [turnOrder]);

  // restore window size/position once at mount, then persist on resize.
  useEffect(() => {
    (async () => {
      const saved = localStorage.getItem("gm.win");
      if (!saved) return;
      try {
        const { w, h, x, y } = JSON.parse(saved);
        if (typeof w === "number" && typeof h === "number" && w > 400 && h > 300) {
          WindowSetSize(w, h);
        }
        if (typeof x === "number" && typeof y === "number") {
          WindowSetPosition(x, y);
        }
      } catch {
        // ignore corrupt entry
      }
    })();
    const save = debounce(async () => {
      try {
        const size = await WindowGetSize();
        const pos = await WindowGetPosition();
        localStorage.setItem(
          "gm.win",
          JSON.stringify({ w: size.w, h: size.h, x: pos.x, y: pos.y }),
        );
      } catch {
        // ignore: wails not ready or window closed
      }
    }, 400);
    window.addEventListener("resize", save);
    // catch position changes too — there's no native window-move event in
    // wails' webview, so we ride on resize plus a slow heartbeat.
    const tick = window.setInterval(save, 4000);
    return () => {
      window.removeEventListener("resize", save);
      window.clearInterval(tick);
    };
  }, []);
  const [collapsed, setCollapsed] = useState<Set<string>>(
    new Set(["feature", "repo", "topic", "dir_type"]),
  );

  const [facets, setFacets] = useState<main.FacetCountsResult | null>(null);
  const [sessionFacets, setSessionFacets] =
    useState<main.SessionFacetCounts | null>(null);
  const [toolHits, setToolHits] = useState<main.ToolUseHit[]>([]);
  const [toolNameFilter, setToolNameFilter] = useState<string>(
    () => localStorage.getItem("gm.toolNameFilter") || "any",
  );
  const [toolErrorsOnly, setToolErrorsOnly] = useState(false);
  const [toolStarredOnly, setToolStarredOnly] = useState(false);
  const [day, setDay] = useState<string>(todayISO());
  const [dayRows, setDayRows] = useState<hub.DaySession[]>([]);
  const [toolSelected, setToolSelected] = useState<main.ToolUseHit | null>(null);
  useEffect(() => {
    loadPref("toolNameFilter")
      .then((v) => {
        if (v) setToolNameFilter(v);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    localStorage.setItem("gm.toolNameFilter", toolNameFilter);
    savePref("toolNameFilter", toolNameFilter);
  }, [toolNameFilter]);
  const [selSessionProject, setSelSessionProject] = useState("");
  const [selSessionProvider, setSelSessionProvider] = useState("");
  const [selSessionDirType, setSelSessionDirType] = useState("");
  const [selSessionTopic, setSelSessionTopic] = useState("");
  const [dateRange, setDateRange] = useState<DateRange>(() => {
    try {
      const raw = localStorage.getItem("gm.dateRange");
      if (raw) return JSON.parse(raw) as DateRange;
    } catch {}
    return { preset: "all", from: "", to: "" };
  });
  const { since, until } = useMemo(() => rangeSinceUntil(dateRange), [dateRange]);
  useEffect(() => {
    loadPref("dateRange")
      .then((v) => {
        if (v) {
          try {
            setDateRange(JSON.parse(v) as DateRange);
          } catch {}
        }
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    const s = JSON.stringify(dateRange);
    localStorage.setItem("gm.dateRange", s);
    savePref("dateRange", s);
  }, [dateRange]);
  const [hybridRows, setHybridRows] = useState<search.HybridResult[]>([]);
  const [sessionHits, setSessionHits] = useState<search.Hit[]>([]);

  const [selection, setSelection] = useState<Selection>(null);
  const [detailArt, setDetailArt] = useState<artifacts.Artifact | null>(null);
  const [detailFile, setDetailFile] = useState<main.BrowseRow | null>(null);
  const [detailBody, setDetailBody] = useState<string>("");
  const [sessionLines, setSessionLines] = useState<SessionTurn[] | null>(null);
  const [turnFilter, setTurnFilter] = useState("");
  const [expandRev, setExpandRev] = useState(0);
  const [defaultExpanded, setDefaultExpanded] = useState(true);

  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [repoMenu, setRepoMenu] = useState<{
    repo: string;
    x: number;
    y: number;
    purgeDefault: boolean;
  } | null>(null);
  const [deleteRepo, setDeleteRepo] = useState<{
    repo: string;
    purgeDefault: boolean;
  } | null>(null);
  const [justRefreshed, setJustRefreshed] = useState(false);
  const [repoActivity, setRepoActivity] = useState<main.RepoActivity[]>([]);
  const [expandedWorktree, setExpandedWorktree] = useState<string | null>(null);
  const [expandedFiles, setExpandedFiles] = useState<main.FileActivity[]>([]);
  const [activityCounts, setActivityCounts] = useState<main.ActivityCounts | null>(null);
  const [activityFilter, setActivityFilter] = useState("");
  const [sparklines, setSparklines] = useState<Record<string, main.SparklinePoint[]>>({});
  const [heatmap, setHeatmap] = useState<main.HeatmapCell[]>([]);
  const [toolMix, setToolMix] = useState<hub.ToolCount[]>([]);
  const [lengths, setLengths] = useState<hub.LengthSummary[]>([]);
  const [version, setVersion] = useState<string>("");
  const [aboutOpen, setAboutOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [pruneOpen, setPruneOpen] = useState(false);
  const [uiZoom, setUiZoom] = useState<number>(() => {
    const n = Number(localStorage.getItem("gm.uiZoom"));
    // the default moved from 90 to 100; a stored 90 from before that was the default, not a choice
    if (!localStorage.getItem("gm.uiZoom100")) {
      localStorage.setItem("gm.uiZoom100", "1");
      if (n === 90) return 100;
    }
    return Number.isFinite(n) && n >= 80 && n <= 150 ? n : 100;
  });
  useEffect(() => {
    loadPref("uiZoom")
      .then((v) => {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 80 && n <= 150) setUiZoom(n);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    localStorage.setItem("gm.uiZoom", String(uiZoom));
    savePref("uiZoom", String(uiZoom));
    // css zoom scales the whole app; supported by WKWebView
    (document.body.style as any).zoom = uiZoom === 100 ? "" : `${uiZoom}%`;
  }, [uiZoom]);
  // the tab only shows where do-it.nvim keeps its lists
  const [doitOn, setDoitOn] = useState(false);
  useEffect(() => {
    DoitAvailable()
      .then(setDoitOn)
      .catch(() => {});
  }, []);
  const doit = useDoit(tab === "doit", debouncedQuery, reloadKey, setErr);
  const ws = useWorkspace(
    tab === "workspace",
    reloadKey,
    selection?.kind === "file" ? selection.path : "",
    (path) => setSelection({ kind: "file", path }),
    setErr,
  );
  const searchRef = useRef<HTMLInputElement>(null);
  const sidebarFilterRef = useRef<HTMLInputElement>(null);
  const navCol = useRef<"sidebar" | "results" | "detail">("results");

  const refreshAll = useCallback(() => {
    setReloadKey((k) => k + 1);
    setJustRefreshed(true);
    window.setTimeout(() => setJustRefreshed(false), 600);
  }, []);

  // poll live.db mtime every 5s. when daemon reconciler or peer PostToolUse
  // hook writes, mtime changes → bump reloadKey so all queries re-run.
  // visual flash via justRefreshed reuses the manual-refresh treatment.
  useEffect(() => {
    let lastMtime = 0;
    const tick = async () => {
      // prune closes live.db mid-run; polling it then just paints errors
      if (pruneOpen) return;
      try {
        const m = await LiveMtime();
        if (lastMtime === 0) {
          lastMtime = m;
          return;
        }
        if (m > lastMtime) {
          lastMtime = m;
          refreshAll();
        }
      } catch {}
    };
    const id = window.setInterval(tick, 5000);
    return () => window.clearInterval(id);
  }, [refreshAll, pruneOpen]);

  useEffect(() => {
    FacetCounts()
      .then((f) => setFacets(f))
      .catch((e) => setErr(String(e)));
    BrowseTree()
      .then((rows) => setBrowseRows(rows || []))
      .catch((e) => setErr(String(e)));
    Version()
      .then((v: string) => setVersion(v))
      .catch(() => setVersion(""));
    RecentRepos(50)
      .then((rows) => setRepoActivity(rows || []))
      .catch((e) => setErr(String(e)));
    ActivityCounts()
      .then((c) => setActivityCounts(c))
      .catch((e) => setErr(String(e)));
    ProjectHeatmap(14, 10)
      .then((cells) => setHeatmap(cells || []))
      .catch((e) => setErr(String(e)));
    ToolMix(7)
      .then((m) => setToolMix(m || []))
      .catch((e) => setErr(String(e)));
    SessionLengthStats(7)
      .then((l) => setLengths(l || []))
      .catch((e) => setErr(String(e)));
  }, [reloadKey]);

  useEffect(() => {
    SessionFacets(since, until)
      .then((sf) => setSessionFacets(sf))
      .catch((e) => setErr(String(e)));
  }, [since, until, reloadKey]);

  // day tab: same project column as sessions, built from that day's rows
  const dayProjects = useMemo(() => {
    const counts: Record<string, number> = {};
    const last: Record<string, string> = {};
    for (const r of dayRows) {
      counts[r.project] = (counts[r.project] || 0) + 1;
      if (r.last_ts > (last[r.project] || "")) last[r.project] = r.last_ts;
    }
    return { counts, last };
  }, [dayRows]);
  const dayView = useMemo(
    () =>
      dayRows.filter(
        (r) =>
          (!selSessionProject || r.project === selSessionProject) &&
          (!selSessionProvider || (r.provider || "claude") === selSessionProvider),
      ),
    [dayRows, selSessionProject, selSessionProvider],
  );
  const dayProviders = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of dayRows) {
      const p = r.provider || "claude";
      counts[p] = (counts[p] || 0) + 1;
    }
    return counts;
  }, [dayRows]);
  // one header per project, sidebar order; rows stay chronological inside
  const dayGroups = useMemo(() => {
    const by = new Map<string, hub.DaySession[]>();
    for (const r of dayView) {
      const g = by.get(r.project);
      if (g) g.push(r);
      else by.set(r.project, [r]);
    }
    return [...by.entries()].sort((a, b) =>
      (dayProjects.last[b[0]] || "").localeCompare(dayProjects.last[a[0]] || ""),
    );
  }, [dayView, dayProjects]);

  // sparklines: fan out per visible repo after RecentRepos lands. Cached by
  // worktreePath so re-renders don't refetch. On reloadKey bump we refetch
  // in place (NOT wipe-then-fetch) — wiping caused a frame where rows had
  // no sparkline + a race when the daemon backfill bumped reloadKey faster
  // than the fetch could land.
  useEffect(() => {
    if (tab !== "activity") return;
    if (!repoActivity.length) return;
    const wanted = repoActivity.slice(0, 30).map((r) => r.worktreePath);
    let cancelled = false;
    Promise.all(
      wanted.map((wt) =>
        ProjectSparkline(wt, 7)
          .then((pts) => [wt, pts] as [string, main.SparklinePoint[]])
          .catch(() => [wt, [] as main.SparklinePoint[]] as [string, main.SparklinePoint[]]),
      ),
    ).then((pairs) => {
      if (cancelled) return;
      setSparklines((prev) => {
        const next = { ...prev };
        for (const [wt, pts] of pairs) next[wt] = pts;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [tab, repoActivity, reloadKey]);

  // load files for the currently-expanded worktree; reset when collapsed or
  // when reloadKey bumps (auto-refresh from LiveMtime poll).
  useEffect(() => {
    if (!expandedWorktree) {
      setExpandedFiles([]);
      return;
    }
    RecentFiles(expandedWorktree, 100)
      .then((rows) => setExpandedFiles(rows || []))
      .catch((e) => setErr(String(e)));
  }, [expandedWorktree, reloadKey]);

  // browse mode (no query): compact grouped list from the tree data. Shared
  // context (repo · feature) lives in the group header once, not on
  // every row — the old flat ListArtifacts wall repeated it 80 times. Sidebar
  // filter (text + ext:md) and the topbar date range both apply here, so
  // "md files touched in the last 15 min for repo X" is: pick repo, 15m
  // preset, type ext:md.
  const sbFilter = useMemo(() => parseSidebarFilter(sidebarFilter), [sidebarFilter]);
  const rangedRows = useMemo(() => {
    const { from, to } = rangeToMs(dateRange);
    return browseRows.filter((r) => {
      if (!showHistory && r.type === "history") return false;
      const ms = r.mtime * 1000;
      if (ms < from || ms >= to) return false;
      return rowMatchesFilter(r, sbFilter);
    });
  }, [browseRows, sbFilter, dateRange, showHistory, reloadKey]);
  const typeCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of rangedRows) c[r.type] = (c[r.type] || 0) + 1;
    return c;
  }, [rangedRows]);
  const typedRows = useMemo(
    () => (selType ? rangedRows.filter((r) => r.type === selType) : rangedRows),
    [rangedRows, selType],
  );
  // sidebar = the recent view's repo · feature group headers, freshest first
  const browseBuckets = useMemo(() => {
    const byKey = new Map<string, BrowseBucket>();
    for (const r of typedRows) {
      const key = `${r.repo}\x00${r.feature}`;
      let b = byKey.get(key);
      if (!b) {
        b = { repo: r.repo, feature: r.feature, count: 0, last: 0, dead: true };
        byKey.set(key, b);
      }
      b.count++;
      if (r.mtime > b.last) b.last = r.mtime;
      if (!r.dead) b.dead = false;
    }
    return [...byKey.values()].sort((a, b) => b.last - a.last);
  }, [typedRows]);
  const browseGroups = useMemo(() => {
    const picked = !!selRepo || !!selFeature;
    const rows = picked
      ? typedRows.filter((r) => (!selRepo || r.repo === selRepo) && r.feature === selFeature)
      : typedRows;
    // freshest bucket first, newest file first inside; the 300-row cap only
    // applies to the unfiltered view
    const recent = [...rows].sort((a, b) => b.mtime - a.mtime).slice(0, picked ? undefined : 300);
    const buckets = new Map<string, { dir: string; files: main.BrowseRow[] }>();
    for (const r of recent) {
      const key = `${r.repo}\x00${r.feature}`;
      let b = buckets.get(key);
      if (!b) {
        b = { dir: r.feature ? `${r.repo} · ${r.feature}` : r.repo, files: [] };
        buckets.set(key, b);
      }
      b.files.push(r);
    }
    return [...buckets.values()];
  }, [typedRows, selRepo, selFeature]);
  const browsePaths = useMemo(
    () => browseGroups.flatMap((g) => g.files.map((f) => f.path)),
    [browseGroups],
  );
  // search mode honors the same sidebar text/ext filter and type pick as browse
  const searching = debouncedQuery.trim() !== "";
  const pubView = useMemo(
    () => pubHits.filter((r) => (!selType || r.type === selType) && rowMatchesFilter(r, sbFilter)),
    [pubHits, selType, sbFilter],
  );
  const hybridView = useMemo(
    () =>
      hybridRows.filter((h) =>
        rowMatchesFilter(
          {
            path: h.artifact.path,
            rel: h.artifact.path,
            repo: h.artifact.repo,
            feature: h.artifact.feature || "",
            worktree: h.artifact.worktree || "",
          } as main.BrowseRow,
          sbFilter,
        ),
      ),
    [hybridRows, sbFilter],
  );

  // keyboard nav: up/down or j/k move the cursor in the last-clicked column,
  // enter opens a data-nav="open" row, right opens or expands the cursor row
  // (data-nav="open" or its [data-open] link), esc clear, / focus search
  useEffect(() => {
    const cursor = () => {
      if (document.querySelector(".modal-backdrop, .ctx-backdrop")) return { rows: [], i: -1 };
      const name = navCol.current === "sidebar" && sidebarCollapsed ? "results" : navCol.current;
      const rows = [...document.querySelectorAll<HTMLElement>(`.${name} [data-nav]`)];
      const cur = rows.indexOf(document.activeElement as HTMLElement);
      return { rows, i: cur >= 0 ? cur : rows.findIndex((r) => r.classList.contains("selected")) };
    };
    const openCursor = () => {
      if (navCol.current === "detail") return false;
      const { rows, i } = cursor();
      const row = rows[i];
      if (!row || row.getAttribute("aria-expanded") === "true") return false;
      const target = row.dataset.nav === "open" ? row : row.querySelector<HTMLElement>("[data-open]");
      target?.click();
      return !!target;
    };
    const moveCursor = (by: number) => {
      const { rows, i } = cursor();
      if (!rows.length) return false;
      const next = rows[Math.min(rows.length - 1, Math.max(0, i + by))];
      // re-clicking the selected row at either end would toggle it off
      if (next === rows[i]) return true;
      next.focus({ preventScroll: true });
      // rows without tabIndex can't hold focus; a stale focus would pin the cursor
      if (document.activeElement !== next) (document.activeElement as HTMLElement | null)?.blur();
      next.scrollIntoView({ block: "nearest" });
      if (next.dataset.nav !== "open") next.click();
      return true;
    };
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const inField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (e.key === "/" && !inField) {
        e.preventDefault();
        if (tab === "workspace") {
          ws.searchRef.current?.focus();
          return;
        }
        // activity and day have no topbar search; their sidebar filter is the
        // one that narrows the list, so open the sidebar to reach it
        if (tab !== "activity" && tab !== "day") {
          searchRef.current?.focus();
          return;
        }
        setSidebarCollapsed(false);
        requestAnimationFrame(() => sidebarFilterRef.current?.focus());
        return;
      }
      if (e.key === "Escape") {
        if (inField) {
          (e.target as HTMLElement).blur();
          return;
        }
        setSelection(null);
        return;
      }
      if (inField) return;
      if (e.key === "r" && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        refreshAll();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const active = document.activeElement as HTMLElement | null;
      if (e.key === "Enter" && active?.dataset.nav === "open") {
        e.preventDefault();
        active.click();
        return;
      }
      // doit binds its own j/k
      const down = e.key === "ArrowDown" || (e.key === "j" && tab !== "doit");
      const up = e.key === "ArrowUp" || (e.key === "k" && tab !== "doit");
      if ((down || up) && moveCursor(down ? 1 : -1)) e.preventDefault();
      if (e.key === "ArrowRight" && openCursor()) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, sidebarCollapsed, refreshAll]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector(".modal-backdrop, .ctx-backdrop")) return;
      if (e.key === "?") {
        setShortcutsOpen(true);
        e.preventDefault();
        return;
      }
      const next = TAB_KEYS[e.key];
      if (next && (next !== "doit" || doitOn)) {
        setTab(next);
        setSelection(null);
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doitOn]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 200);
    return () => clearTimeout(t);
  }, [query]);

  const filter = useMemo<artifacts.ListFilter>(
    () => ({
      Type: selType ? [selType] : [],
      ExcludeType: showHistory ? [] : ["history"],
      Status: [],
      Lifecycle: [],
      Scope: "",
      Repo: selRepo,
      Branch: "",
      Feature: selFeature,
      Domain: "",
      Published: false,
    }),
    [selFeature, selRepo, selType, showHistory],
  );

  // refetch results when inputs change
  useEffect(() => {
    setErr(null);
    if (tab === "doit" || tab === "workspace") return;
    setLoading(true);
    const run = async () => {
      try {
        if (tab === "artifacts") {
          if (debouncedQuery.trim()) {
            const pubWanted = selRepo === "published" || (!selRepo && !selFeature);
            const [r, p] = await Promise.all([
              selRepo === "published" || PUBLISHED_TYPES.has(selType)
                ? Promise.resolve([])
                : SearchHybrid(debouncedQuery, filter, 100, since, until),
              pubWanted ? SearchPublished(debouncedQuery, since, until) : Promise.resolve([]),
            ]);
            setHybridRows(r || []);
            setPubHits(p || []);
          } else {
            // browse mode renders from browseRows client-side
            setHybridRows([]);
            setPubHits([]);
          }
        } else if (tab === "tools") {
          const f: main.ToolUseFilter = {
            query: debouncedQuery,
            toolName: toolNameFilter === "any" ? "" : toolNameFilter,
            project: "",
            provider: selSessionProvider,
            useFTSPre: true,
            errorsOnly: toolErrorsOnly,
            starredOnly: toolStarredOnly,
            since,
            until,
            limit: 200,
          };
          const hits = (await SearchToolUses(f)) || [];
          setToolHits(hits);
        } else if (tab === "day") {
          setDayRows((await DaySessions(day)) || []);
        } else {
          let hits: search.Hit[];
          const sessionFilter: main.SessionFilter = {
            project: selSessionProject,
            provider: selSessionProvider,
            dirType: selSessionDirType,
            topic: selSessionTopic,
            since,
            until,
          };
          if (debouncedQuery.trim()) {
            const params: search.Params = {
              Query: debouncedQuery,
              Project: selSessionProject,
              DirType: selSessionDirType,
              SourceType: "session",
              Provider: selSessionProvider,
              Feature: "",
              Latest: false,
              LiveOnly: false,
              ArchiveOnly: true,
              Since: since,
              Until: until,
              Limit: 100,
              IncludeFull: true,
            };
            hits = (await SearchFTS(params)) || [];
            // client-side topic filter for FTS path since search.Run doesn't
            // know our topic dimension; date range is handled server-side
            if (selSessionTopic) {
              hits = hits.filter((h) => h.topic === selSessionTopic);
            }
            hits = [...hits].sort((a, b) =>
              (b.timestamp || "").localeCompare(a.timestamp || ""),
            );
          } else {
            hits = (await ListSessions(sessionFilter, 100)) || [];
          }
          setSessionHits(hits);
        }
      } catch (e) {
        setErr(String(e));
      } finally {
        setLoading(false);
      }
    };
    run();
  }, [
    tab,
    debouncedQuery,
    filter,
    selSessionProject,
    selSessionProvider,
    selSessionDirType,
    selSessionTopic,
    since,
    until,
    toolNameFilter,
    toolErrorsOnly,
    toolStarredOnly,
    day,
    reloadKey,
  ]);

  // load detail when selection changes
  useEffect(() => {
    if (!selection) {
      setDetailArt(null);
      setDetailFile(null);
      setDetailBody("");
      setSessionLines(null);
      return;
    }
    if (selection.kind === "artifact") {
      const row =
        hybridRows.find((h) => h.artifact?.id === selection.id)?.artifact ||
        null;
      setDetailArt(row);
      setDetailFile(null);
      setSessionLines(null);
      GetArtifactBody(selection.id)
        .then(setDetailBody)
        .catch((e: unknown) => setDetailBody(`# error\n\n${String(e)}`));
    } else if (selection.kind === "file") {
      setDetailArt(null);
      setSessionLines(null);
      setDetailFile(
        browseRows.find((r) => r.path === selection.path) ||
          pubHits.find((r) => r.path === selection.path) ||
          null,
      );
      if (selection.path.startsWith("http")) {
        setDetailBody("");
      } else {
        GetLiveBody(selection.path)
          .then(setDetailBody)
          .catch((e: unknown) => setDetailBody(`# error\n\n${String(e)}`));
      }
    } else {
      setDetailArt(null);
      setDetailFile(null);
      setDetailBody("");
      ResolveTranscript(selection.path)
        .then((p: string) => ReadFile(p))
        .then((raw: string) => setSessionLines(parseJSONL(raw)))
        .catch((e: unknown) => {
          setSessionLines(null);
          setErr(String(e));
        });
    }
  }, [selection, hybridRows, browseRows, pubHits, reloadKey]);

  // giantmem:// links from the vault daily note or a doit item
  useEffect(() => {
    const open = (l: main.DeepLink) => {
      if (l?.kind === "day" && l.day) {
        setTab("day");
        setSelection(null);
        setDay(l.day);
      } else if (l?.sessionId) {
        TranscriptForSession(l.sessionId)
          .then((path: string) => {
            setTab("sessions");
            setSelection({ kind: "session", path, focus: l });
          })
          .catch((e: unknown) => setErr(String(e)));
      }
    };
    TakePendingLink().then(open);
    return EventsOn("open-link", (l: main.DeepLink) => {
      open(l);
      // drain so a later remount does not replay a link already opened
      TakePendingLink();
    });
  }, []);
  useEffect(() => {
    const offs = [
      EventsOn("menu:settings", () => setSettingsOpen(true)),
      EventsOn("menu:about", () => setAboutOpen(true)),
      EventsOn("menu:shortcuts", () => setShortcutsOpen(true)),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  const clearFacets = () => {
    setSelFeature("");
    setSelRepo("");
    setSelType("");
  };

  const toggleCollapsed = useCallback((title: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  }, []);

  const totalRows =
    tab === "workspace"
      ? ws.fileCount
      : tab === "artifacts"
      ? searching
        ? hybridView.length + pubView.length
        : browsePaths.length
      : tab === "tools"
        ? toolHits.length
        : tab === "day"
          ? dayView.length
          : sessionHits.length;

  const trimmedQuery = query.trim();
  const queryActive = trimmedQuery.length > 0;
  const sessionFilterCount =
    (selSessionProject ? 1 : 0) +
    (selSessionProvider ? 1 : 0) +
    (selSessionDirType ? 1 : 0) +
    (selSessionTopic ? 1 : 0) +
    (tab === "sessions" && queryActive ? 1 : 0);
  const artifactFilterCount =
    (selFeature ? 1 : 0) +
    (selRepo ? 1 : 0) +
    (selType ? 1 : 0) +
    (tab === "artifacts" && queryActive ? 1 : 0);
  const toolFilterCount =
    (tab === "tools" && queryActive ? 1 : 0) +
    (tab === "tools" && toolNameFilter !== "any" ? 1 : 0) +
    (tab === "tools" && selSessionProvider ? 1 : 0);
  const activeFilterCount =
    tab === "sessions"
      ? sessionFilterCount
      : tab === "artifacts"
        ? artifactFilterCount
        : tab === "tools"
          ? toolFilterCount
          : tab === "day"
            ? (selSessionProject ? 1 : 0) + (selSessionProvider ? 1 : 0)
            : tab === "doit" && queryActive
            ? 1
            : 0;
  const hasActiveFilters = activeFilterCount > 0;

  return (
    <div
      id="App"
      className="app-grid"
      style={{
        // zero-width tracks hold the resizers between columns
        gridTemplateColumns: `44px ${sidebarCollapsed ? 0 : sidebarWidth}px 0 minmax(240px, ${
          listWidth ? `${listWidth}px` : "1fr"
        }) 0 minmax(240px, 1fr)`,
      }}
    >
      <div className="topbar">
        <div className="brand">
          <img src={giantImg} alt="" className="brand-mark" />
          giantmem
        </div>
        {tab === "day" && (
          <div className="search-wrap day-pick">
            <input
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value || todayISO())}
            />
            <button onClick={() => setDay(shiftDay(day, -1))}>‹ prev</button>
            <button onClick={() => setDay(todayISO())}>today</button>
            <button onClick={() => setDay(shiftDay(day, 1))}>next ›</button>
          </div>
        )}
        <div className="search-wrap" style={tab === "day" || tab === "workspace" ? { display: "none" } : undefined}>
          <input
            ref={searchRef}
            type="search"
            placeholder={
              tab === "artifacts"
                ? "hybrid search artifacts… (/ to focus)"
                : tab === "doit"
                  ? "search lists, items, notes… (/ to focus)"
                  : "FTS search sessions… (/ to focus)"
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {tab === "artifacts" && (
          <TypeAhead counts={typeCounts} value={selType} onChange={setSelType} />
        )}
        {tab !== "activity" && tab !== "day" && tab !== "doit" && tab !== "workspace" && (
          <div className="date-range" title="filter results by date range">
            <select
              value={dateRange.preset}
              onChange={(e) =>
                setDateRange((r) => ({ ...r, preset: e.target.value }))
              }
            >
              {DATE_PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            {dateRange.preset === "custom" && (
              <>
                <input
                  type="date"
                  value={dateRange.from}
                  max={dateRange.to || undefined}
                  onChange={(e) =>
                    setDateRange((r) => ({ ...r, from: e.target.value }))
                  }
                  title="from (inclusive)"
                />
                <span className="date-range-sep">→</span>
                <input
                  type="date"
                  value={dateRange.to}
                  min={dateRange.from || undefined}
                  onChange={(e) =>
                    setDateRange((r) => ({ ...r, to: e.target.value }))
                  }
                  title="to (inclusive)"
                />
              </>
            )}
          </div>
        )}
        <button
          className={`refresh-btn ${loading ? "spinning" : ""} ${justRefreshed ? "flash" : ""}`}
          onClick={refreshAll}
          disabled={loading}
          title="refresh results (r)"
          aria-label="refresh"
        >
          ⟳
        </button>
        {tab === "tools" && (
          <>
            <select
              value={selSessionProvider}
              onChange={(e) => setSelSessionProvider(e.target.value)}
              title="provider"
            >
              <option value="">all providers</option>
              <option value="claude">claude</option>
              <option value="agy">agy</option>
            </select>
            <select
              value={toolNameFilter}
              onChange={(e) => setToolNameFilter(e.target.value)}
              title="tool name"
            >
              <option value="any">any tool</option>
              {TOOL_NAMES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <label
              style={{
                fontSize: 14,
                color: "var(--fg-muted)",
                display: "flex",
                alignItems: "center",
                gap: 4,
              }}
              title="only tool calls whose result came back as an error"
            >
              <input
                type="checkbox"
                checked={toolErrorsOnly}
                onChange={(e) => setToolErrorsOnly(e.target.checked)}
              />
              errors only
            </label>
            <label
              style={{
                fontSize: 14,
                color: "var(--fg-muted)",
                display: "flex",
                alignItems: "center",
                gap: 4,
              }}
              title="only tool calls you starred (search box optional)"
            >
              <input
                type="checkbox"
                checked={toolStarredOnly}
                onChange={(e) => setToolStarredOnly(e.target.checked)}
              />
              starred
            </label>
          </>
        )}
      </div>

      <div
        className={`filter-chips${hasActiveFilters ? " has-filters" : " empty"}`}
      >
        {hasActiveFilters && (
          <span className="filter-active-label">
            {activeFilterCount} filter{activeFilterCount === 1 ? "" : "s"} active:
          </span>
        )}
        {queryActive && (
          <span className="filter-chip" onClick={() => setQuery("")}>
            search: {trimmedQuery} <span className="x">×</span>
          </span>
        )}
        {tab === "sessions" &&
          (!!selSessionProject ||
            !!selSessionProvider ||
            !!selSessionDirType ||
            !!selSessionTopic) && (
            <>
              {selSessionProvider && (
                <span
                  className="filter-chip"
                  onClick={() => setSelSessionProvider("")}
                >
                  provider: {selSessionProvider} <span className="x">×</span>
                </span>
              )}
              {selSessionProject && (
                <span
                  className="filter-chip"
                  onClick={() => setSelSessionProject("")}
                >
                  project: {selSessionProject} <span className="x">×</span>
                </span>
              )}
              {selSessionDirType && (
                <span
                  className="filter-chip"
                  onClick={() => setSelSessionDirType("")}
                >
                  dir_type: {selSessionDirType} <span className="x">×</span>
                </span>
              )}
              {selSessionTopic && (
                <span
                  className="filter-chip"
                  onClick={() => setSelSessionTopic("")}
                >
                  topic: {selSessionTopic} <span className="x">×</span>
                </span>
              )}
            </>
          )}
        {tab === "day" && (selSessionProject || selSessionProvider) && (
          <>
            {selSessionProvider && (
              <span
                className="filter-chip"
                onClick={() => setSelSessionProvider("")}
              >
                provider: {selSessionProvider} <span className="x">×</span>
              </span>
            )}
            {selSessionProject && (
              <span
                className="filter-chip"
                onClick={() => setSelSessionProject("")}
              >
                project: {selSessionProject} <span className="x">×</span>
              </span>
            )}
          </>
        )}
        {tab === "artifacts" &&
          (selFeature ? 1 : 0) + (selRepo ? 1 : 0) + (selType ? 1 : 0) > 0 && (
            <>
              {selType && (
                <span className="filter-chip" onClick={() => setSelType("")}>
                  type: {selType} <span className="x">×</span>
                </span>
              )}
              {selFeature && (
                <span
                  className="filter-chip"
                  onClick={() => setSelFeature("")}
                >
                  feature:{" "}
                  {selRepo ? `${selRepo}/${selFeature}` : selFeature}{" "}
                  <span className="x">×</span>
                </span>
              )}
              {selRepo && (
                <span
                  className="filter-chip"
                  onClick={() => setSelRepo("")}
                >
                  repo: {selRepo} <span className="x">×</span>
                </span>
              )}
            </>
          )}
        {tab === "tools" && toolNameFilter !== "any" && (
          <span
            className="filter-chip"
            onClick={() => setToolNameFilter("any")}
          >
            tool: {toolNameFilter} <span className="x">×</span>
          </span>
        )}
        {tab === "tools" && selSessionProvider && (
          <span
            className="filter-chip"
            onClick={() => setSelSessionProvider("")}
          >
            provider: {selSessionProvider} <span className="x">×</span>
          </span>
        )}
        {hasActiveFilters && (
          <span
            className="filter-chip"
            onClick={() => {
              setQuery("");
              if (tab === "sessions") {
                setSelSessionProject("");
                setSelSessionProvider("");
                setSelSessionDirType("");
                setSelSessionTopic("");
              } else if (tab === "artifacts") {
                clearFacets();
              } else if (tab === "tools") {
                setToolNameFilter("any");
                setSelSessionProvider("");
              } else if (tab === "day") {
                setSelSessionProject("");
                setSelSessionProvider("");
              }
            }}
            style={{ color: "var(--fg-muted)" }}
          >
            clear all
          </span>
        )}
      </div>

      <nav className="ribbon">
        <button
          className="ribbon-btn"
          data-tip={sidebarCollapsed ? "expand sidebar" : "collapse sidebar"}
          onClick={() => setSidebarCollapsed((c) => !c)}
        >
          <Icon>
            <rect x="3" y="3" width="18" height="18" rx="4" />
            <rect x="6.5" y="6.5" width="3.5" height="11" rx="1" fill="currentColor" stroke="none" />
          </Icon>
        </button>
        <div className="ribbon-sep" />
        {TABS.filter((t) => t.id !== "doit" || doitOn).map((t) => {
          const badge =
            t.id === "sessions" ? sessionFilterCount : t.id === "artifacts" ? artifactFilterCount : 0;
          return (
            <button
              key={t.id}
              className={`ribbon-btn${tab === t.id ? " active" : ""}`}
              data-tip={`${t.label}  ·  ${TAB_KEY[t.id]}`}
              onClick={() => {
                setTab(t.id);
                setSelection(null);
              }}
            >
              <Icon>{t.icon}</Icon>
              {badge > 0 && (
                <span className="tab-filter-badge" title={`${badge} filter(s) active`}>
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      <aside
        className={`sidebar${sidebarCollapsed ? " collapsed" : ""}`}
        onMouseDownCapture={() => (navCol.current = "sidebar")}
      >
        {tab === "doit" && <DoitSidebar d={doit} />}
        {tab === "workspace" && <WsSidebar w={ws} />}
        {tab === "artifacts" && (
          <>
            <div className="sidebar-filter">
              <input
                type="search"
                placeholder="filter files… (text, ext:md)"
                value={sidebarFilter}
                onChange={(e) => setSidebarFilter(e.target.value)}
              />
            </div>
            <div className="browse-toggles">
              <button
                className={`toggle-pill ${showHistory ? "on" : ""}`}
                onClick={() => setShowHistory((v) => !v)}
                title="session turn-set summaries (history/) in the file list"
              >
                history {showHistory ? "on" : "off"}
              </button>
            </div>
            <SingleFacetGroup
              title="type"
              counts={typeCounts}
              selected={selType}
              onPick={setSelType}
              isCollapsed={collapsed.has("type")}
              onToggleCollapse={() => toggleCollapsed("type")}
            />
            <BucketSidebar
              buckets={browseBuckets}
              selRepo={selRepo}
              selFeature={selFeature}
              onPick={(b) => {
                const on = selRepo === b.repo && selFeature === b.feature;
                setSelRepo(on ? "" : b.repo);
                setSelFeature(on ? "" : b.feature);
              }}
              onRepoMenu={(repo, x, y) =>
                setRepoMenu({ repo, x, y, purgeDefault: false })
              }
            />
            {(!!selFeature || !!selRepo || !!selType) && (
              <button className="facet-clear" onClick={clearFacets}>
                clear filters
              </button>
            )}
          </>
        )}
        {tab === "activity" && (
          <ActivitySidebar
            counts={activityCounts}
            filter={activityFilter}
            onFilter={setActivityFilter}
            heatmap={heatmap}
            toolMix={toolMix}
            lengths={lengths}
            filterRef={sidebarFilterRef}
          />
        )}
        {tab === "tools" && (
          <div style={{ color: "var(--fg-muted)", fontSize: 14 }}>
            <p style={{ marginTop: 0 }}>
              Searches each session's JSONL for <strong>tool_use</strong> blocks.
              Matches on input JSON and the paired tool_result body.
            </p>
            <p>
              <strong>Caveat:</strong> the archive FTS body only stores the
              first 20 Bash commands per session, each clipped at 150 chars,
              and skips other tool inputs / outputs entirely. Untick{" "}
              <em>FTS pre-filter</em> to scan every session jsonl (slow but
              complete).
            </p>
          </div>
        )}
        {tab === "day" && (
          <>
            <div className="sidebar-filter">
              <input
                ref={sidebarFilterRef}
                type="search"
                placeholder="filter projects…"
                value={sidebarFilter}
                onChange={(e) => setSidebarFilter(e.target.value)}
              />
            </div>
            <SingleFacetGroup
              title="provider"
              counts={dayProviders}
              selected={selSessionProvider}
              onPick={setSelSessionProvider}
              isCollapsed={collapsed.has("provider")}
              onToggleCollapse={() => toggleCollapsed("provider")}
            />
            <SingleFacetGroup
              title="project"
              counts={dayProjects.counts}
              recent={dayProjects.last}
              selected={selSessionProject}
              onPick={setSelSessionProject}
              filter={sidebarFilter}
              isCollapsed={collapsed.has("project")}
              onToggleCollapse={() => toggleCollapsed("project")}
            />
          </>
        )}
        {tab === "sessions" && sessionFacets && (
          <>
            <div className="sidebar-filter">
              <input
                type="search"
                placeholder="filter facets…"
                value={sidebarFilter}
                onChange={(e) => setSidebarFilter(e.target.value)}
              />
            </div>
            <SingleFacetGroup
              title="provider"
              counts={sessionFacets.byProvider || {}}
              selected={selSessionProvider}
              onPick={setSelSessionProvider}
              isCollapsed={collapsed.has("provider")}
              onToggleCollapse={() => toggleCollapsed("provider")}
            />
            <SingleFacetGroup
              title="project"
              counts={sessionFacets.byProject || {}}
              recent={sessionFacets.projectLast || {}}
              selected={selSessionProject}
              onPick={setSelSessionProject}
              filter={sidebarFilter}
              isCollapsed={collapsed.has("project")}
              onToggleCollapse={() => toggleCollapsed("project")}
              onItemMenu={(v, x, y) =>
                setRepoMenu({ repo: v, x, y, purgeDefault: true })
              }
            />
            <SingleFacetGroup
              title="dir_type"
              counts={sessionFacets.byDirType || {}}
              selected={selSessionDirType}
              onPick={setSelSessionDirType}
              filter={sidebarFilter}
              isCollapsed={collapsed.has("dir_type")}
              onToggleCollapse={() => toggleCollapsed("dir_type")}
            />
            <SingleFacetGroup
              title="topic"
              counts={sessionFacets.byTopic || {}}
              selected={selSessionTopic}
              onPick={setSelSessionTopic}
              minCount={1}
              filter={sidebarFilter}
              isCollapsed={collapsed.has("topic")}
              onToggleCollapse={() => toggleCollapsed("topic")}
            />
            {(selSessionProject ||
              selSessionProvider ||
              selSessionDirType ||
              selSessionTopic) && (
              <button
                className="facet-clear"
                onClick={() => {
                  setSelSessionProject("");
                  setSelSessionProvider("");
                  setSelSessionDirType("");
                  setSelSessionTopic("");
                }}
              >
                clear filters
              </button>
            )}
          </>
        )}
      </aside>
      <ColResizer
        min={180}
        max={600}
        hidden={sidebarCollapsed}
        onResize={setSidebarWidth}
        onReset={() => setSidebarWidth(260)}
      />

      <section className="results" onMouseDownCapture={() => (navCol.current = "results")}>
        {tab === "doit" && <DoitItems d={doit} />}
        {tab === "workspace" && <WsTree w={ws} />}
        {tab === "artifacts" && searching && pubView.length > 0 && (
          <BrowseList
            groups={[{ dir: `published · ${pubView.length}`, files: pubView }]}
            selPath={selection?.kind === "file" ? selection.path : ""}
            onPick={(path) => setSelection({ kind: "file", path })}
            onType={setSelType}
          />
        )}
        {tab === "artifacts" && searching &&
          hybridView.map((h) => (
            <HybridRow
              key={h.artifact.id}
              row={h}
              selected={
                selection?.kind === "artifact" &&
                selection.id === h.artifact.id
              }
              onClick={() =>
                setSelection({ kind: "artifact", id: h.artifact.id })
              }
              onType={setSelType}
            />
          ))}
        {tab === "artifacts" && !searching && (
          <BrowseList
            groups={browseGroups}
            selPath={selection?.kind === "file" ? selection.path : ""}
            onPick={(path) => setSelection({ kind: "file", path })}
            onType={setSelType}
          />
        )}
        {tab === "tools" &&
          toolHits.map((h, i) => (
            <ToolUseRow
              key={`${h.sessionPath}:${h.turnIndex}:${i}`}
              hit={h}
              selected={
                toolSelected !== null &&
                toolSelected.sessionPath === h.sessionPath &&
                toolSelected.agentId === h.agentId &&
                toolSelected.turnIndex === h.turnIndex
              }
              onClick={() => setToolSelected(h)}
              onOpenSession={() => {
                setTab("sessions");
                setSelection({ kind: "session", path: h.sessionPath });
                setTurnFilter(h.inputSummary.split(" ").slice(0, 3).join(" "));
                setToolSelected(null);
              }}
            />
          ))}
        {tab === "sessions" &&
          sessionHits.map((h) => (
            <SessionRow
              key={h.filepath + h.timestamp}
              hit={h}
              selected={
                selection?.kind === "session" && selection.path === h.filepath
              }
              onClick={() =>
                setSelection({ kind: "session", path: h.filepath })
              }
            />
          ))}
        {tab === "day" && dayView.length === 0 && !loading && (
          <div className="detail-empty">no sessions with tool activity on {day}</div>
        )}
        {tab === "day" &&
          dayGroups.map(([project, rows]) => (
            <div key={project}>
              <div className="browse-group-head">{project}</div>
              {rows.map((r) => (
                <DaySessionRow
                  key={r.session_id}
                  row={r}
                  onClick={() => {
                    setTab("sessions");
                    setSelection({ kind: "session", path: r.transcript });
                  }}
                />
              ))}
            </div>
          ))}
        {tab === "activity" && (
          <ActivityList
            repos={repoActivity.filter((r) =>
              activityFilter
                ? r.project.toLowerCase().includes(activityFilter.toLowerCase()) ||
                  r.worktreePath.toLowerCase().includes(activityFilter.toLowerCase())
                : true,
            )}
            expandedWorktree={expandedWorktree}
            expandedFiles={expandedFiles}
            sparklines={sparklines}
            onToggle={(wt) =>
              setExpandedWorktree((cur) => (cur === wt ? null : wt))
            }
            selPath={selection?.kind === "file" ? selection.path : ""}
            onPick={(path) => setSelection({ kind: "file", path })}
            onRepoMenu={(repo, x, y) =>
              setRepoMenu({ repo, x, y, purgeDefault: false })
            }
          />
        )}
      </section>
      <ColResizer
        min={240}
        max={4000}
        onResize={setListWidth}
        onReset={() => setListWidth(null)}
      />

      <section className="detail" onMouseDownCapture={() => (navCol.current = "detail")}>
        {tab === "tools" && toolSelected && (
          <ToolUseDetail
            hit={toolSelected}
            onStarToggled={() => setToolHits((hs) => [...hs])}
            onOpenSession={() => {
              setTab("sessions");
              setSelection({ kind: "session", path: toolSelected.sessionPath });
              setTurnFilter(
                toolSelected.inputSummary.split(" ").slice(0, 3).join(" "),
              );
              setToolSelected(null);
            }}
          />
        )}
        {tab === "tools" && !toolSelected && (
          <div className="detail-empty">
            {toolHits.length > 0
              ? "pick a row to see the input + output"
              : loading
                ? "loading…"
                : "no results"}
          </div>
        )}
        {tab === "doit" && <DoitDetail d={doit} />}
        {tab !== "tools" && tab !== "doit" && !selection && (
          <div className="detail-empty">
            {totalRows > 0
              ? "pick a row to read the body"
              : loading
                ? "loading…"
                : "no results"}
          </div>
        )}
        {selection?.kind === "artifact" && detailArt && (
          <>
            <header className="detail-head">
              <h1 style={{ marginBottom: 0 }}>{detailArt.path.split("/").pop()}</h1>
              <div className="meta">
                <span className={`chip type-${detailArt.type}`}>
                  {detailArt.type}
                </span>
                {detailArt.status && <span className="chip">{detailArt.status}</span>}
                {detailArt.lifecycle && (
                  <span className="chip">{detailArt.lifecycle}</span>
                )}
                {detailArt.repo && <span>repo: {detailArt.repo}</span>}
                {detailArt.worktree && (
                  <span title={detailArt.worktree}>
                    worktree: {shortPath(detailArt.worktree)}
                  </span>
                )}
                {detailArt.branch && <span>branch: {detailArt.branch}</span>}
                {detailArt.feature && (
                  <span>feature: {detailArt.feature}</span>
                )}
                {detailArt.updated && (
                  <span>updated: {formatTime(detailArt.updated)}</span>
                )}
                <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace', opacity: 0.7 }}>
                  {detailArt.path}
                </span>
                <CopyButton
                  text={
                    detailArt.worktree
                      ? `${detailArt.worktree}/.giantmem/${detailArt.path}`
                      : detailArt.path
                  }
                  label="copy absolute path"
                />
              </div>
            </header>
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight as any]}
            >
              {detailBody}
            </ReactMarkdown>
          </>
        )}
        {selection?.kind === "file" && (
          <FileDetail
            path={selection.path}
            row={detailFile || (tab === "workspace" ? ws.rowFor(selection.path) : null)}
            body={detailBody}
            onOpenSession={async (sid) => {
              try {
                const p = await SessionPathByID(sid);
                setTab("sessions");
                setSelection({ kind: "session", path: p });
              } catch (e) {
                setErr(String(e));
              }
            }}
          />
        )}
        {selection?.kind === "session" && (
          <SessionDetail
            path={selection.path}
            sessionId={sessionIDFromPath(selection.path)}
            focus={selection.focus}
            turns={sessionLines}
            filter={turnFilter}
            onFilterChange={setTurnFilter}
            files={browseRows.filter(
              (r) =>
                r.sessionId &&
                r.sessionId === sessionIDFromPath(selection.path),
            )}
            onOpenFile={(path) => {
              setTab("artifacts");
              setSelection({ kind: "file", path });
            }}
            defaultExpanded={defaultExpanded}
            expandRev={expandRev}
            order={turnOrder}
            onToggleOrder={() =>
              setTurnOrder((o) => (o === "desc" ? "asc" : "desc"))
            }
            onOpenSession={async (sid) => {
              try {
                const p = await TranscriptForSession(sid);
                setSelection({ kind: "session", path: p });
              } catch (e) {
                setErr(String(e));
              }
            }}
            onExpandAll={() => {
              setDefaultExpanded(true);
              setExpandRev((r) => r + 1);
            }}
            onCollapseAll={() => {
              setDefaultExpanded(false);
              setExpandRev((r) => r + 1);
            }}
          />
        )}
      </section>

      <div className="status-bar">
        <span>
          {tab === "doit"
            ? `${doit.views.length} lists · ${doit.views.reduce((n, v) => n + v.open, 0)} open`
            : `${totalRows} ${tab}`}
          {loading && " · loading…"}
        </span>
        {err && <span className="err">err: {err}</span>}
        {!err && facets && (
          <span className="ok">
            facets: {Object.values(facets.byType || {}).reduce((a, b) => a + b, 0)} artifacts
          </span>
        )}
        <span className="status-spacer" />
        <button
          type="button"
          className="status-about"
          onClick={() => setPruneOpen(true)}
          title="archive old docs out of live.db"
        >
          prune
        </button>
        <button
          type="button"
          className="status-about"
          onClick={() => setShortcutsOpen(true)}
          title="keyboard shortcuts (?)"
        >
          shortcuts
        </button>
        <button
          type="button"
          className="status-about"
          onClick={() => setSettingsOpen(true)}
          title="ui settings"
        >
          settings
        </button>
        <button
          type="button"
          className="status-about"
          onClick={() => setAboutOpen(true)}
          title="about giantmem"
        >
          about
        </button>
        {version && (
          <span className="status-version" title="giantmem GUI version">
            v{version}
          </span>
        )}
      </div>
      {aboutOpen && (
        <AboutModal version={version} onClose={() => setAboutOpen(false)} />
      )}
      {shortcutsOpen && <ShortcutsModal onClose={() => setShortcutsOpen(false)} />}
      {settingsOpen && (
        <SettingsModal
          uiZoom={uiZoom}
          onZoom={setUiZoom}
          showHistory={showHistory}
          onShowHistory={setShowHistory}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {pruneOpen && (
        <PruneModal onClose={() => setPruneOpen(false)} onPruned={refreshAll} />
      )}
      {repoMenu && (
        <RepoContextMenu
          menu={repoMenu}
          onClose={() => setRepoMenu(null)}
          onDelete={() => {
            setDeleteRepo({
              repo: repoMenu.repo,
              purgeDefault: repoMenu.purgeDefault,
            });
            setRepoMenu(null);
          }}
        />
      )}
      {deleteRepo && (
        <ConfirmDeleteModal
          repo={deleteRepo.repo}
          fileCount={browseRows.filter((r) => r.repo === deleteRepo.repo).length}
          sessionCount={sessionFacets?.byProject?.[deleteRepo.repo] || 0}
          purgeDefault={deleteRepo.purgeDefault}
          onCancel={() => setDeleteRepo(null)}
          onConfirm={(purge) => {
            DeleteProject(deleteRepo.repo, purge)
              .then(() => {
                if (selRepo === deleteRepo.repo) {
                  setSelRepo("");
                  setSelFeature("");
                }
                if (selSessionProject === deleteRepo.repo) {
                  setSelSessionProject("");
                }
                setDeleteRepo(null);
                refreshAll();
              })
              .catch((e) => {
                setDeleteRepo(null);
                setErr(String(e));
              });
          }}
        />
      )}
    </div>
  );
}

function RepoContextMenu({
  menu,
  onClose,
  onDelete,
}: {
  menu: { repo: string; x: number; y: number };
  onClose: () => void;
  onDelete: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // keep the menu on-screen when the click lands near the bottom edge
  const top = Math.min(menu.y, window.innerHeight - 80);
  return (
    <div className="ctx-backdrop" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }}>
      <div className="ctx-menu" style={{ left: menu.x, top }} onClick={(e) => e.stopPropagation()}>
        <div className="ctx-title" title={menu.repo}>{menu.repo}</div>
        <button type="button" className="ctx-item danger" onClick={onDelete}>
          Delete from index…
        </button>
      </div>
    </div>
  );
}

function ConfirmDeleteModal({
  repo,
  fileCount,
  sessionCount,
  purgeDefault,
  onCancel,
  onConfirm,
}: {
  repo: string;
  fileCount: number;
  sessionCount: number;
  purgeDefault: boolean;
  onCancel: () => void;
  onConfirm: (purgeArchive: boolean) => void;
}) {
  const [purge, setPurge] = useState(purgeDefault);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "y") onConfirm(purge);
      if (k === "n" || e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onConfirm, onCancel, purge]);
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        className="modal confirm-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Confirm delete"
      >
        <h2 className="settings-title">Delete project?</h2>
        <p className="confirm-text">
          Remove <strong>{repo}</strong> ({fileCount} indexed{" "}
          {fileCount === 1 ? "file" : "files"}) from the live index.
        </p>
        <div className="settings-row confirm-purge">
          <div className="settings-info">
            <div className="settings-label">Also delete archived history</div>
            <div className="settings-desc">
              {sessionCount} archived session{" "}
              {sessionCount === 1 ? "doc" : "docs"} — this is what the sessions
              tab lists. Off keeps them searchable.
            </div>
          </div>
          <Switch checked={purge} onChange={setPurge} />
        </div>
        <div className="confirm-actions">
          <button type="button" onClick={onCancel}>
            Cancel <span className="key-hint">n</span>
          </button>
          <button type="button" className="danger" onClick={() => onConfirm(purge)}>
            Delete <span className="key-hint">y</span>
          </button>
        </div>
      </div>
    </div>
  );
}

// text size is a scale, not an absolute px — the UI mixes 12-28px on
// purpose (hierarchy), so one fixed size would flatten it. Each step
// scales everything proportionally.
const TEXT_SIZES: { label: string; zoom: number }[] = [
  { label: "Small", zoom: 90 },
  { label: "Default", zoom: 100 },
  { label: "Large", zoom: 110 },
  { label: "X-Large", zoom: 120 },
  { label: "Huge", zoom: 130 },
];

function SettingsModal({
  uiZoom,
  onZoom,
  showHistory,
  onShowHistory,
  onClose,
}: {
  uiZoom: number;
  onZoom: (n: number) => void;
  showHistory: boolean;
  onShowHistory: (v: boolean) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal settings-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
      >
        <button
          type="button"
          className="modal-close"
          onClick={onClose}
          aria-label="close"
        >
          ×
        </button>
        <div className="settings-head">
          <img src={giantImg} alt="" className="settings-mark" />
          <div>
            <h2 className="settings-title">Settings</h2>
            <div className="settings-brand">giantmem</div>
          </div>
        </div>

        <div className="settings-section">Appearance</div>
        <div className="settings-row">
          <div className="settings-info">
            <div className="settings-label">Text size</div>
            <div className="settings-desc">
              Scales the whole UI proportionally — element sizes differ by
              design, so there's no single font size to set.
            </div>
          </div>
          <div className="segmented">
            {TEXT_SIZES.map((s) => (
              <button
                key={s.zoom}
                type="button"
                className={uiZoom === s.zoom ? "active" : ""}
                onClick={() => onZoom(s.zoom)}
                title={`${s.zoom}%`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="settings-section">File list</div>
        <div className="settings-row">
          <div className="settings-info">
            <div className="settings-label">Show history docs</div>
            <div className="settings-desc">
              Per-session turn-set summaries (history/). Every session bumps
              them, so hiding them keeps the recent view to real work docs.
            </div>
          </div>
          <Switch checked={showHistory} onChange={onShowHistory} />
        </div>
      </div>
    </div>
  );
}

function AboutModal({
  version,
  onClose,
}: {
  version: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const repoURL = "https://github.com/bearded-giant/giant-tooling";
  const siteURL = "https://beardedgiantllc.com";
  const openLink = (e: React.MouseEvent, url: string) => {
    e.preventDefault();
    BrowserOpenURL(url);
  };
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal about-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="About giantmem"
      >
        <button
          type="button"
          className="modal-close"
          onClick={onClose}
          aria-label="close"
        >
          ×
        </button>
        <img src={giantImg} alt="" className="about-mark" />
        <h1 className="about-title">giantmem</h1>
        {version && <div className="about-version">v{version}</div>}
        <div className="about-tagline">Built by Bearded Giant</div>
        <div className="about-links">
          <a href={repoURL} onClick={(e) => openLink(e, repoURL)}>
            {repoURL.replace(/^https?:\/\//, "")}
          </a>
          <a href={siteURL} onClick={(e) => openLink(e, siteURL)}>
            beardedgiantllc.com
          </a>
        </div>
      </div>
    </div>
  );
}

// ----- artifacts sidebar ----------------------------------------------------

type BrowseBucket = {
  repo: string;
  feature: string;
  count: number;
  last: number;
  dead: boolean;
};

function sessionIDFromPath(p: string): string {
  const parts = p.split("/");
  const stem = (parts.pop() || "").replace(/\.jsonl$/, "");
  if (stem === "transcript" || stem === "transcript_full") {
    // ~/.gemini/antigravity-cli/brain/<cid>/.system_generated/logs/transcript.jsonl
    if (
      parts.length >= 3 &&
      parts[parts.length - 1] === "logs" &&
      parts[parts.length - 2] === ".system_generated"
    ) {
      return parts[parts.length - 3] || stem;
    }
    // bundle snapshot of a pruned transcript: bundles/<slug>/<sid>/(claude|agy)/transcript.jsonl
    if (parts[parts.length - 1] === "claude" || parts[parts.length - 1] === "agy") {
      return parts[parts.length - 2] || stem;
    }
  }
  return stem;
}

function providerFromPath(p?: string): "claude" | "agy" {
  if (!p) return "claude";
  if (p.includes("/antigravity-cli/brain/") || p.endsWith("/agy/transcript.jsonl")) {
    return "agy";
  }
  return "claude";
}

function ProviderChip({ provider }: { provider?: string }) {
  const p = provider === "agy" ? "agy" : "claude";
  return (
    <span className={`chip provider-${p}`} title={p === "agy" ? "Antigravity" : "Claude Code"}>
      {p}
    </span>
  );
}

function BucketSidebar({
  buckets,
  selRepo,
  selFeature,
  onPick,
  onRepoMenu,
}: {
  buckets: BrowseBucket[];
  selRepo: string;
  selFeature: string;
  onPick: (b: BrowseBucket) => void;
  onRepoMenu: (repo: string, x: number, y: number) => void;
}) {
  return (
    <div className="tree">
      {buckets.map((b) => (
        <div
          key={`${b.repo}\x00${b.feature}`}
          data-nav
          className={`tree-row repo ${selRepo === b.repo && selFeature === b.feature ? "selected" : ""}`}
          onClick={() => onPick(b)}
          onContextMenu={(e) => {
            e.preventDefault();
            onRepoMenu(b.repo, e.clientX, e.clientY);
          }}
          title={`${b.repo}${b.feature ? ` · ${b.feature}` : ""} · last ${formatMtime(b.last)}`}
        >
          <span className="tree-label">
            {b.repo}
            {b.feature && <span className="bucket-feature"> · {b.feature}</span>}
          </span>
          {b.dead && <span className="chip dead">gone</span>}
          <span className="count">{b.count}</span>
        </div>
      ))}
      {buckets.length === 0 && (
        <div style={{ color: "var(--fg-muted)", fontSize: 14 }}>nothing in range</div>
      )}
    </div>
  );
}

// ----- file detail ----------------------------------------------------------

// parseCSV: minimal RFC-4180 — quoted fields, embedded commas/newlines.
function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQ = false;
        }
      } else {
        cur += c;
      }
    } else if (c === '"') {
      inQ = true;
    } else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur);
      cur = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else {
      cur += c;
    }
  }
  if (cur !== "" || row.length) {
    row.push(cur);
    if (row.some((v) => v !== "")) rows.push(row);
  }
  return rows;
}

function splitFrontmatter(body: string): { fm: Record<string, string>; rest: string } {
  if (!body.startsWith("---\n")) return { fm: {}, rest: body };
  const end = body.indexOf("\n---", 3);
  if (end < 0) return { fm: {}, rest: body };
  const fm: Record<string, string> = {};
  for (const line of body.slice(4, end).split("\n")) {
    const m = /^([A-Za-z_][\w-]*):\s*(.+)$/.exec(line);
    if (m) fm[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  const nl = body.indexOf("\n", end + 4);
  return { fm, rest: nl < 0 ? "" : body.slice(nl + 1) };
}

function FileDetail({
  path,
  row,
  body,
  onOpenSession,
}: {
  path: string;
  row: main.BrowseRow | null;
  body: string;
  onOpenSession: (sessionID: string) => void;
}) {
  const published = row?.repo === "published";
  const isURL = path.startsWith("http");
  const name = published ? row!.rel : path.split("/").pop() || path;
  const file = path.split("/").pop() || path;
  const ext = isURL ? "" : file.includes(".") ? file.split(".").pop()!.toLowerCase() : "";
  const csvRows = useMemo(
    () => (ext === "csv" ? parseCSV(body).slice(0, 500) : null),
    [ext, body],
  );
  const [raw, setRaw] = useState(false);
  const md = ext === "md" || ext === "mmd";
  const { fm, rest } = useMemo(() => (md ? splitFrontmatter(body) : { fm: {} as Record<string, string>, rest: body }), [md, body]);
  const gmAt = path.indexOf("/.giantmem/");
  const relPath = gmAt >= 0 ? path.slice(gmAt + 1) : "";
  const onDisk = !isURL && !row?.dead;
  return (
    <>
      <header className="detail-head">
        <h1 style={{ marginBottom: 0 }}>{name}</h1>
        <div className="meta">
          {row?.type ? (
            <span className={`chip type-${row.type}`}>{row.type}</span>
          ) : (
            fm.type && <span className={`chip type-${fm.type}`}>{fm.type}</span>
          )}
          {fm.status && <span className="chip">{fm.status}</span>}
          {fm.lifecycle && <span className="chip">{fm.lifecycle}</span>}
          {row?.dead && <span className="chip dead">{published ? "deleted from disk" : "worktree gone"}</span>}
          {published ? (
            row?.project && <span>project: {row.project}</span>
          ) : (
            <>
              {row?.repo && <span>repo: {row.repo}</span>}
              {row?.feature && <span>feature: {row.feature}</span>}
            </>
          )}
          {isURL && (
            <button className="mini-btn" onClick={() => BrowserOpenURL(path)}>
              open
            </button>
          )}
          {published && !isURL && !row?.dead && (
            <button
              className="mini-btn"
              onClick={() => OpenPath(`obsidian://open?path=${encodeURIComponent(path)}`, false)}
            >
              open in Obsidian
            </button>
          )}
          {row?.mtime ? <span>updated: {formatTime(new Date(row.mtime * 1000).toISOString())}</span> : null}
          {row?.sessionId && (
            <a
              onClick={() => onOpenSession(row.sessionId)}
              style={{ color: "var(--accent)", cursor: "pointer" }}
              title={`open session ${row.sessionId}`}
            >
              session {row.sessionId.slice(0, 8)} ›
            </a>
          )}
          <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace', opacity: 0.7 }}>{path}</span>
          <CopyButton text={path} label={isURL ? "copy url" : "copy absolute path"} />
          {relPath && <CopyButton text={relPath} label="copy relative path" caption="rel" />}
          {onDisk && (
            <button className="mini-btn" onClick={() => OpenPath(path, true)}>
              reveal
            </button>
          )}
          {onDisk && !published && (
            <button className="mini-btn" onClick={() => OpenPath(path, false)}>
              open
            </button>
          )}
          {!isURL && (
            <button className="mini-btn" onClick={() => DownloadFile(path).catch((e: unknown) => console.error(e))}>
              download
            </button>
          )}
          {md && (
            <button className="mini-btn" onClick={() => setRaw((r) => !r)}>
              {raw ? "rendered" : "raw"}
            </button>
          )}
        </div>
      </header>
      {isURL ? null : md && raw ? (
        <pre className="raw-body">{body}</pre>
      ) : md ? (
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeHighlight as any]}
        >
          {rest}
        </ReactMarkdown>
      ) : csvRows ? (
        <div className="csv-wrap">
          <table className="csv-table">
            <thead>
              <tr>
                {(csvRows[0] || []).map((h, i) => (
                  <th key={i}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {csvRows.slice(1).map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <pre className="raw-body">{body}</pre>
      )}
    </>
  );
}

function ColResizer({
  min,
  max,
  hidden,
  onResize,
  onReset,
}: {
  min: number;
  max: number;
  hidden?: boolean;
  onResize: (w: number) => void;
  onReset: () => void;
}) {
  const dragging = useRef(false);
  const startX = useRef(0);
  const startW = useRef(0);
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return;
      const dx = e.clientX - startX.current;
      const next = Math.max(min, Math.min(max, startW.current + dx));
      onResize(next);
    };
    const onUp = () => {
      dragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [onResize, min, max]);
  return (
    <div
      className="col-resizer"
      style={hidden ? { visibility: "hidden" } : undefined}
      title="drag to resize, double-click to reset"
      onMouseDown={(e) => {
        dragging.current = true;
        startX.current = e.clientX;
        // rendered width, not state: the list column is 1fr until first drag
        startW.current = (e.currentTarget.previousElementSibling as HTMLElement).offsetWidth;
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
      }}
      onDoubleClick={onReset}
    />
  );
}

function StarButton({
  sessionId,
  agentId,
  seq,
  starred,
  onToggled,
}: {
  sessionId: string;
  agentId: string;
  seq: number;
  starred: boolean;
  onToggled: (on: boolean) => void;
}) {
  return (
    <button
      className="mini-btn"
      title={starred ? "unstar this call" : "star this call"}
      onClick={(e) => {
        e.stopPropagation();
        SetToolStar(sessionId, agentId, seq, !starred)
          .then(() => onToggled(!starred))
          .catch((err: unknown) => console.error(err));
      }}
    >
      {starred ? "★ starred" : "☆ star"}
    </button>
  );
}

function CopyButton({ text, label, caption }: { text: string; label?: string; caption?: string }) {
  const [copied, setCopied] = useState(false);
  if (!text) return null;
  const onClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await ClipboardSetText(text);
    } catch {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        return;
      }
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  return (
    <button
      className={`copy-btn ${copied ? "copied" : ""}`}
      onClick={onClick}
      title={label || `copy: ${text}`}
      aria-label="copy"
    >
      {copied ? "✓" : caption || "⎘"}
    </button>
  );
}

function FacetHeader({
  title,
  count,
  isCollapsed,
  onToggleCollapse,
  activeCount = 0,
}: {
  title: string;
  count: number;
  isCollapsed: boolean;
  onToggleCollapse?: () => void;
  activeCount?: number;
}) {
  return (
    <h4 className="facet-header" onClick={onToggleCollapse}>
      <span>
        <span className="facet-arrow">{isCollapsed ? "▸" : "▾"}</span> {title}
      </span>
      <span className="facet-header-meta">
        {activeCount > 0 && <span className="active-dot">{activeCount}</span>}
        <span className="facet-header-count">{count}</span>
      </span>
    </h4>
  );
}

function SingleFacetGroup({
  title,
  counts,
  selected,
  onPick,
  minCount = 0,
  filter = "",
  isCollapsed = false,
  onToggleCollapse,
  onItemMenu,
  recent,
}: {
  title: string;
  counts: Record<string, number>;
  recent?: Record<string, string>;
  selected: string;
  onPick: (v: string) => void;
  minCount?: number;
  filter?: string;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  onItemMenu?: (v: string, x: number, y: number) => void;
}) {
  const q = filter.toLowerCase();
  const sorted = Object.entries(counts)
    .filter(([k, n]) => k !== "" && n >= minCount && (!q || k.toLowerCase().includes(q)))
    .sort((a, b) =>
      recent ? (recent[b[0]] || "").localeCompare(recent[a[0]] || "") : b[1] - a[1],
    );
  if (sorted.length === 0 && !selected) return null;
  return (
    <div className="facet-group">
      <FacetHeader
        title={title}
        count={sorted.length}
        isCollapsed={isCollapsed}
        onToggleCollapse={onToggleCollapse}
        activeCount={selected ? 1 : 0}
      />
      {!isCollapsed &&
        sorted.map(([v, n]) => (
          <div
            key={v}
            data-nav
            className={`facet-row ${selected === v ? "selected" : ""}`}
            onClick={() => onPick(selected === v ? "" : v)}
            onContextMenu={
              onItemMenu
                ? (e) => {
                    e.preventDefault();
                    onItemMenu(v, e.clientX, e.clientY);
                  }
                : undefined
            }
          >
            <span>{v}</span>
            <span className="count">{n}</span>
          </div>
        ))}
    </div>
  );
}

// BrowseList: compact rows for browse mode. Every group carries the shared
// repo · feature context in its header exactly once, so rows are just
// name + type + time.
// own menu, not a datalist: webkit caps the native popup at ~3 rows
function TypeAhead({
  counts,
  value,
  onChange,
}: {
  counts: Record<string, number>;
  value: string;
  onChange: (t: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => setDraft(value), [value]);
  const q = draft === value ? "" : draft.trim().toLowerCase();
  const matches = Object.entries(counts)
    .filter(([t]) => !q || t.includes(q))
    .sort((a, b) => (q ? Number(!a[0].startsWith(q)) - Number(!b[0].startsWith(q)) : 0) || b[1] - a[1]);
  const options: [string, number][] = q ? matches : [["", 0], ...matches];
  const pick = (t: string) => {
    onChange(t);
    setDraft(t);
    setOpen(false);
    inputRef.current?.blur();
  };
  return (
    <div className="date-range type-ahead" title="filter by artifact type (search and browse)">
      <input
        ref={inputRef}
        type="search"
        placeholder="all types"
        value={draft}
        onFocus={(e) => {
          setOpen(true);
          setActive(0);
          e.target.select();
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          setOpen(true);
          setActive(0);
          if (e.target.value === "") onChange("");
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const d = e.key === "ArrowDown" ? 1 : -1;
            setActive((a) => Math.max(0, Math.min(options.length - 1, a + d)));
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (options[active]) pick(options[active][0]);
          } else if (e.key === "Escape") {
            setDraft(value);
            setOpen(false);
          }
        }}
        onBlur={() => {
          setOpen(false);
          setDraft(value);
        }}
      />
      {open && options.length > 0 && (
        <div className="type-menu" role="listbox">
          {options.map(([t, n], i) => (
            <div
              key={t || "(all)"}
              role="option"
              aria-selected={t === value}
              className={`type-opt${i === active ? " active" : ""}${t === value ? " current" : ""}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(t);
              }}
            >
              <span>{t || "all types"}</span>
              {t && <span className="count">{n}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TypeChip({ type, onType }: { type: string; onType?: (t: string) => void }) {
  return (
    <span
      className={`chip type-${type}${onType ? " clickable" : ""}`}
      title={onType ? `show only ${type}` : undefined}
      onClick={
        onType
          ? (e) => {
              e.stopPropagation();
              onType(type);
            }
          : undefined
      }
    >
      {type}
    </span>
  );
}

function BrowseList({
  groups,
  selPath,
  onPick,
  onType,
}: {
  groups: { dir: string; files: main.BrowseRow[] }[];
  selPath: string;
  onPick: (path: string) => void;
  onType?: (t: string) => void;
}) {
  if (groups.length === 0) {
    return null;
  }
  return (
    <>
      {groups.map((g) => (
        <div key={g.dir || "(recent)"}>
          <div className="browse-group-head">{g.dir}</div>
          {g.files.map((f) => (
            <div
              key={f.path}
              data-nav
              className={`browse-row ${selPath === f.path ? "selected" : ""}`}
              onClick={() => onPick(f.path)}
              title={f.path}
            >
              {f.type && <TypeChip type={f.type} onType={onType} />}
              <span className="browse-name">
                {f.feature && f.rel.startsWith(`features/${f.feature}/`)
                  ? f.rel.slice(`features/${f.feature}/`.length)
                  : f.rel}
              </span>
              {f.dead && <span className="chip dead">gone</span>}
              {f.project && f.repo === "published" && <span className="browse-meta">{f.project}</span>}
              <span className="browse-meta">{formatMtime(f.mtime)}</span>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

// formatMtime: today -> HH:MM, else date. Recent view is about "what just
// happened", a bare date can't answer that.
function formatMtime(mtime: number): string {
  const d = new Date(mtime * 1000);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString();
}

function HybridRow({
  row,
  selected,
  onClick,
  onType,
}: {
  row: search.HybridResult;
  selected: boolean;
  onClick: () => void;
  onType?: (t: string) => void;
}) {
  const a = row.artifact;
  return (
    <div
      data-nav
      className={`result-row ${selected ? "selected" : ""}`}
      onClick={onClick}
      title={`score ${row.score.toFixed(3)} · fts ${row.fts_score.toFixed(2)} · vec ${row.vector_score.toFixed(2)} · rec ${row.recency_score.toFixed(2)} · acc ${row.access_score.toFixed(2)}`}
    >
      <div className="row-head">
        <TypeChip type={a.type} onType={onType} />
        <span className="row-title">{a.path.split("/").pop()}</span>
        {a.updated && <span className="row-meta">{formatTime(a.updated)}</span>}
      </div>
      <div className="row-path">
        {[a.repo, a.feature].filter(Boolean).join(" · ")} · {a.path}
      </div>
    </div>
  );
}

function ToolUseRow({
  hit,
  selected,
  onClick,
  onOpenSession,
}: {
  hit: main.ToolUseHit;
  selected: boolean;
  onClick: () => void;
  onOpenSession: () => void;
}) {
  return (
    <div
      data-nav
      className={`result-row ${selected ? "selected" : ""}`}
      onClick={onClick}
    >
      <div className="row-head">
        <ProviderChip provider={hit.provider || providerFromPath(hit.sessionPath)} />
        <span className={`chip tool ${hit.isError ? "err" : ""}`}>
          {hit.toolName}
        </span>
        <span className="row-title">{hit.inputSummary || "(no summary)"}</span>
        {hit.timestamp && (
          <span className="row-meta">{formatTime(hit.timestamp)}</span>
        )}
      </div>
      <div className="row-meta">
        {hit.project && <strong>{hit.project}</strong>}
        {hit.sessionId && (
          <>
            {" · "}
            <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace' }}>
              {hit.sessionId.slice(0, 8)}
            </span>
          </>
        )}
        {hit.agentId ? ` · subagent ${hit.agentId.slice(0, 8)}` : ""}
        {" · #"}
        {hit.turnIndex}
        {hit.isError && <span style={{ color: "var(--danger)" }}> · error</span>}
        {hit.starred && <span title="starred"> · ★</span>}
        {" · "}
        <a
          data-open
          onClick={(e) => {
            e.stopPropagation();
            onOpenSession();
          }}
          style={{ color: "var(--accent)", cursor: "pointer" }}
        >
          open session ›
        </a>
      </div>
      {hit.outputClip && (
        <div className="row-meta" style={{ marginTop: 4, opacity: 0.75 }}>
          {hit.outputClip}
        </div>
      )}
    </div>
  );
}

function ToolUseDetail({
  hit,
  onOpenSession,
  onStarToggled,
}: {
  hit: main.ToolUseHit;
  onOpenSession: () => void;
  onStarToggled: () => void;
}) {
  let inputObj: any = null;
  try {
    inputObj = JSON.parse(hit.inputJSON);
  } catch {
    inputObj = hit.inputJSON;
  }
  const inputText = JSON.stringify(inputObj, null, 2);
  return (
    <>
      <header className="detail-head">
        <h2 style={{ marginTop: 0, marginBottom: 0 }}>
          {hit.toolName} <span style={{ color: "var(--fg-muted)" }}>· {hit.inputSummary}</span>
        </h2>
        <div className="meta">
          <ProviderChip provider={hit.provider || providerFromPath(hit.sessionPath)} />
          {hit.project && <span>project: {hit.project}</span>}
          {hit.sessionId && (
            <span title={hit.sessionId}>
              session: {hit.sessionId.slice(0, 12)}
            </span>
          )}
          <span>#{hit.turnIndex}</span>
          {hit.timestamp && <span>{formatTime(hit.timestamp)}</span>}
          <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace', opacity: 0.7 }}>
            {hit.sessionPath}
          </span>
          <CopyButton text={hit.sessionPath} label="copy session path" />
          <CopyButton text={hit.link || ""} label="copy deep link" />
          {hit.link && (
            <StarButton
              sessionId={hit.sessionId}
              agentId={hit.agentId || ""}
              seq={hit.turnIndex}
              starred={!!hit.starred}
              onToggled={(on) => {
                hit.starred = on;
                onStarToggled();
              }}
            />
          )}
          <button
            onClick={onOpenSession}
            style={{
              padding: "2px 8px",
              fontSize: 14,
            }}
          >
            open session ›
          </button>
        </div>
      </header>
      <div className="tool-body" style={{ padding: 10, marginTop: 0 }}>
        <ToolSection title="Input" body={inputText} mono />
        {hit.output !== undefined && hit.output !== "" && (
          <ToolSection
            title={hit.output.length >= 500 ? "Output (first 500 chars, full result in the session)" : "Output"}
            body={hit.output}
            mono
            statusColor={hit.isError ? "danger" : "success"}
          />
        )}
        {(hit.output === undefined || hit.output === "") && !hit.isError && (
          <p style={{ color: "var(--fg-muted)", marginTop: 8 }}>
            (no tool_result paired in JSONL)
          </p>
        )}
      </div>
    </>
  );
}

function ActivityList({
  repos,
  expandedWorktree,
  expandedFiles,
  sparklines,
  onToggle,
  selPath,
  onPick,
  onRepoMenu,
}: {
  repos: main.RepoActivity[];
  expandedWorktree: string | null;
  expandedFiles: main.FileActivity[];
  sparklines: Record<string, main.SparklinePoint[]>;
  onToggle: (worktree: string) => void;
  selPath: string;
  onPick: (path: string) => void;
  onRepoMenu: (repo: string, x: number, y: number) => void;
}) {
  if (!repos.length) {
    return (
      <div className="row-meta" style={{ padding: 12 }}>
        no activity (live.db empty? or filter excludes everything)
      </div>
    );
  }
  return (
    <>
      {repos.map((r) => {
        const isOpen = expandedWorktree === r.worktreePath;
        const spark = sparklines[r.worktreePath] || [];
        return (
          <div key={r.worktreePath} className="result-row">
            <div
              data-nav="open"
              tabIndex={-1}
              aria-expanded={isOpen}
              onClick={() => onToggle(r.worktreePath)}
              onContextMenu={(e) => {
                e.preventDefault();
                onRepoMenu(r.project, e.clientX, e.clientY);
              }}
              style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 10 }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row-head">
                  <span className="chip">{isOpen ? "▾" : "▸"}</span>
                  <span className="row-title">{r.project}</span>
                </div>
                <div className="row-meta">
                  {r.docCount} doc{r.docCount === 1 ? "" : "s"} · {r.worktreePath}
                </div>
              </div>
              {/* fixed-width sparkline slot so age stays aligned even when
                  data hasn't loaded yet for a worktree */}
              <div style={{ width: 84, flexShrink: 0 }}>
                {spark.length > 0 && <Sparkline points={spark} />}
              </div>
              <div
                className="row-meta"
                style={{ width: 36, textAlign: "right", flexShrink: 0 }}
              >
                {ago(r.mtime)}
              </div>
            </div>
            {isOpen && (
              <div style={{ marginTop: 8, paddingLeft: 12, borderLeft: "2px solid var(--border)" }}>
                {expandedFiles.length === 0 && (
                  <div className="row-meta">loading…</div>
                )}
                {expandedFiles.map((f) => (
                  <div
                    key={f.path}
                    data-nav
                    className={`activity-file ${selPath === f.path ? "selected" : ""}`}
                    onClick={() => onPick(f.path)}
                  >
                    <span className="row-meta" style={{ marginRight: 8 }}>
                      {ago(f.mtime)}
                    </span>
                    {f.feature && (
                      <span className="chip" style={{ marginRight: 6 }}>
                        {f.feature}
                      </span>
                    )}
                    {f.dirType && (
                      <span className="row-meta" style={{ marginRight: 6 }}>
                        {f.dirType}
                      </span>
                    )}
                    <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace' }}>
                      {trimWorktree(f.path, r.worktreePath)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

// ago renders a unix-second mtime as a short relative string (e.g. "23m",
// "11h", "3d"). Used by ActivityList; keep colocated to avoid pulling in a
// date lib for one place.
function ago(mtime: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - mtime));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}

function trimWorktree(path: string, wt: string): string {
  if (wt && path.startsWith(wt + "/")) return path.slice(wt.length + 1);
  return path;
}

// Sparkline renders a fixed-width inline SVG bar chart of doc-write counts
// per day. Empty days render as a flat baseline so all rows visually align.
function Sparkline({ points }: { points: main.SparklinePoint[] }) {
  const w = 84;
  const h = 22;
  const max = Math.max(1, ...points.map((p) => p.count));
  const bw = w / points.length;
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      style={{ flexShrink: 0, opacity: 0.85 }}
      aria-label="7-day activity"
    >
      {points.map((p, i) => {
        const bh = (p.count / max) * (h - 2);
        return (
          <rect
            key={p.day}
            x={i * bw + 0.5}
            y={h - bh}
            width={Math.max(1, bw - 1)}
            height={Math.max(1, bh)}
            fill={p.count === 0 ? "var(--border)" : "var(--accent)"}
          />
        );
      })}
    </svg>
  );
}

function ActivitySidebar({
  counts,
  filter,
  onFilter,
  heatmap,
  toolMix,
  lengths,
  filterRef,
}: {
  counts: main.ActivityCounts | null;
  filter: string;
  onFilter: (v: string) => void;
  heatmap: main.HeatmapCell[];
  toolMix: hub.ToolCount[];
  lengths: hub.LengthSummary[];
  filterRef?: React.RefObject<HTMLInputElement>;
}) {
  return (
    <>
      {counts && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 6,
            padding: "8px 4px",
          }}
        >
          <Tile label="live docs" value={counts.liveDocs} />
          <Tile label="sessions" value={counts.sessions} />
          <Tile label="writes today" value={counts.writesToday} accent />
          <Tile label="active features" value={counts.activeFeatures} />
        </div>
      )}
      <div className="sidebar-filter">
        <input
          ref={filterRef}
          type="search"
          placeholder="filter projects… (/)"
          value={filter}
          onChange={(e) => onFilter(e.target.value)}
        />
      </div>
      {heatmap.length > 0 && <HeatmapPanel cells={heatmap} />}
      <ToolMixPanel counts={toolMix} />
      <SessionLengthPanel rows={lengths} />
    </>
  );
}

function SessionLengthPanel({ rows }: { rows: hub.LengthSummary[] }) {
  if (!rows.length) return null;
  return (
    <div style={{ padding: "8px 4px" }}>
      <div
        style={{
          fontSize: 14,
          color: "var(--fg-muted)",
          marginBottom: 6,
          letterSpacing: "0.04em",
          textTransform: "uppercase",
        }}
        title="active time: gaps between main-thread tool calls, each capped at 15 min"
      >
        session length · 7d
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr) auto auto",
          columnGap: 8,
          rowGap: 3,
          fontSize: 14,
        }}
      >
        <span className="row-meta">project</span>
        <span className="row-meta" style={{ textAlign: "right" }}>
          sessions
        </span>
        <span className="row-meta" style={{ textAlign: "right" }}>
          p50 active
        </span>
        {rows.slice(0, 8).map((r) => (
          <Fragment key={r.project}>
            <span
              title={`${r.project}: p95 ${fmtSecs(r.active_p95_sec)}, avg ${fmtSecs(r.active_avg_sec)}, p50 span ${fmtSecs(r.span_p50_sec)}`}
              style={{ color: "var(--fg)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {r.project.split("/").pop()}
            </span>
            <span style={{ color: "var(--fg)", textAlign: "right" }}>{r.sessions}</span>
            <span style={{ color: "var(--fg)", textAlign: "right" }}>{fmtSecs(r.active_p50_sec)}</span>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function fmtSecs(s: number): string {
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
}

function ToolMixPanel({ counts }: { counts: hub.ToolCount[] }) {
  const total = counts.reduce((n, c) => n + c.calls, 0);
  if (!total) return null;
  const top = counts.slice(0, 8);
  return (
    <div style={{ padding: "8px 4px" }}>
      <div
        style={{
          fontSize: 14,
          color: "var(--fg-muted)",
          marginBottom: 6,
          letterSpacing: "0.04em",
          textTransform: "uppercase",
        }}
      >
        tool calls · 7d · {total.toLocaleString()}
      </div>
      {top.map((c) => (
        <div
          key={c.tool}
          title={`${c.tool}: ${c.calls.toLocaleString()} calls, ${c.errors} errors`}
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 1fr) 64px 34px",
            gap: 6,
            alignItems: "center",
            fontSize: 14,
            padding: "2px 0",
          }}
        >
          <span style={{ color: "var(--fg)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {c.tool.replace(/^mcp__/, "mcp:")}
          </span>
          <div style={{ height: 8 }}>
            <div
              style={{
                height: 8,
                width: `${Math.max(2, (100 * c.calls) / top[0].calls)}%`,
                background: "var(--accent)",
                borderRadius: "0 4px 4px 0",
              }}
            />
          </div>
          <span className="row-meta" style={{ textAlign: "right" }}>
            {Math.round((100 * c.calls) / total)}%
          </span>
        </div>
      ))}
    </div>
  );
}

function Tile({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: boolean;
}) {
  return (
    <div
      style={{
        background: "var(--bg-2)",
        border: "1px solid var(--border)",
        borderRadius: 4,
        padding: "6px 8px",
      }}
    >
      <div
        style={{
          fontSize: 16,
          fontWeight: 700,
          color: accent ? "var(--accent)" : "var(--fg)",
        }}
      >
        {value.toLocaleString()}
      </div>
      <div style={{ fontSize: 14, color: "var(--fg-muted)" }}>{label}</div>
    </div>
  );
}

// HeatmapPanel pivots flat HeatmapCell[] into a project × day grid.
// Cell color saturates with count relative to the panel's max so a sleepy
// repo still shows shape, not just one bright row.
function HeatmapPanel({ cells }: { cells: main.HeatmapCell[] }) {
  if (!cells.length) return null;
  const byWt = new Map<string, { project: string; days: main.HeatmapCell[] }>();
  for (const c of cells) {
    if (!byWt.has(c.worktreePath)) {
      byWt.set(c.worktreePath, { project: c.project, days: [] });
    }
    byWt.get(c.worktreePath)!.days.push(c);
  }
  const max = Math.max(1, ...cells.map((c) => c.count));
  const rows = Array.from(byWt.entries());
  return (
    <div style={{ padding: "8px 4px" }}>
      <div
        style={{
          fontSize: 14,
          color: "var(--fg-muted)",
          marginBottom: 6,
          letterSpacing: "0.04em",
          textTransform: "uppercase",
        }}
      >
        last 14 days · top {rows.length}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {rows.map(([wt, info]) => (
          <div
            key={wt}
            style={{ display: "flex", alignItems: "center", gap: 6 }}
          >
            <div
              style={{
                flex: 1,
                fontSize: 14,
                color: "var(--fg-muted)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
              title={wt}
            >
              {info.project}
            </div>
            <div style={{ display: "flex", gap: 1 }}>
              {info.days.map((c) => (
                <div
                  key={c.day}
                  title={`${c.day}: ${c.count}`}
                  style={{
                    width: 9,
                    height: 9,
                    background: heatColor(c.count, max),
                    border: "1px solid var(--border)",
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      {/* gradient legend — 5 swatches from empty to max so users can map
          color back to count. tooltip on each shows the bucket. */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          marginTop: 8,
          fontSize: 14,
          color: "var(--fg-muted)",
        }}
      >
        <span>0</span>
        <div style={{ display: "flex", gap: 1 }}>
          {[0, 0.25, 0.5, 0.75, 1].map((f) => {
            const n = Math.round(f * max);
            return (
              <div
                key={f}
                title={`${n}`}
                style={{
                  width: 12,
                  height: 9,
                  background: heatColor(n, max),
                  border: "1px solid var(--border)",
                }}
              />
            );
          })}
        </div>
        <span>{max}+</span>
      </div>
    </div>
  );
}

// heatColor returns the cell background for a (count, panel-max) pair.
// 0 = subtle bg-3, anything else fades from low-intensity accent up to
// solid white at the panel max. Single helper so the row cells + legend
// stay perfectly in sync.
function heatColor(count: number, max: number): string {
  if (count <= 0) return "var(--bg-3)";
  const f = Math.min(1, count / max);
  if (f >= 1) return "white";
  // ramp: dark bg-3 → accent → white. Two color-mix legs.
  if (f < 0.5) {
    const pct = Math.round((f / 0.5) * 100);
    return `color-mix(in srgb, var(--accent) ${pct}%, var(--bg-3))`;
  }
  const pct = Math.round(((f - 0.5) / 0.5) * 100);
  return `color-mix(in srgb, white ${pct}%, var(--accent))`;
}

function SessionRow({
  hit,
  selected,
  onClick,
}: {
  hit: search.Hit;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <div
      data-nav
      className={`result-row ${selected ? "selected" : ""}`}
      onClick={onClick}
    >
      <div className="row-head">
        <ProviderChip provider={hit.provider || providerFromPath(hit.filepath)} />
        <span className="row-title">
          {hit.topic || hit.filename || "(session)"}
        </span>
        {hit.model && <span className="chip model-chip">{hit.model}</span>}
        {hit.timestamp && (
          <span className="row-meta">{formatTime(hit.timestamp)}</span>
        )}
      </div>
      <div className="row-meta">
        {hit.project && <strong>{hit.project}</strong>}
        {hit.cwd && <> · {hit.cwd}</>}
        {hit.session_id && (
          <> · <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace' }}>{hit.session_id.slice(0, 8)}</span></>
        )}
      </div>
      <div className="row-path">{hit.filepath}</div>
      {hit.snippet && (
        <div className="row-meta" style={{ marginTop: 4 }}>
          {hit.snippet}
        </div>
      )}
    </div>
  );
}

type ContentBlock =
  | { type: "text"; text: string }
  | {
      type: "tool_call";
      name: string;
      input: any;
      id?: string;
      result?: string;
      isError?: boolean;
      images?: string[];
    }
  | { type: "tool_result"; content: any; tool_use_id?: string; is_error?: boolean }
  | { type: "thinking"; thinking: string }
  | { type: "image"; src: string }
  | { type: "unknown"; raw: any };

type SessionTurn = {
  role: string;
  timestamp?: string;
  toolCount: number;
  textCount: number;
  thinkingCount: number;
  blocks: ContentBlock[];
  raw: any;
};

function decodeAgyArgs(raw: any): any {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw || {};
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") {
      try {
        out[k] = JSON.parse(v);
      } catch {
        out[k] = v;
      }
    } else {
      out[k] = v;
    }
  }
  return out;
}

function normalizeAgyTool(name: string, args: any): { name: string; input: any } {
  if (name === "call_mcp_tool" && args?.ServerName && args?.ToolName) {
    return {
      name: `mcp__${args.ServerName}__${args.ToolName}`,
      input: args.Arguments && typeof args.Arguments === "object" ? args.Arguments : {},
    };
  }
  return { name, input: args };
}

function unwrapUserRequest(s: string): string {
  const m = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/.exec(s);
  return m ? m[1].trim() : s.trim();
}

function parseJSONL(raw: string): SessionTurn[] {
  const turns: SessionTurn[] = [];
  const agyPending: Extract<ContentBlock, { type: "tool_call" }>[] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj.type === "USER_INPUT") {
        agyPending.length = 0;
        const text = unwrapUserRequest(String(obj.content ?? ""));
        if (!text) continue;
        turns.push({
          role: "user",
          timestamp: obj.created_at || undefined,
          toolCount: 0,
          textCount: 0,
          thinkingCount: 0,
          blocks: [{ type: "text", text }],
          raw: obj,
        });
        continue;
      }
      if (obj.type === "SYSTEM_MESSAGE") {
        continue;
      }
      if (obj.type === "PLANNER_RESPONSE") {
        agyPending.length = 0;
        const blocks: ContentBlock[] = [];
        if (typeof obj.thinking === "string" && obj.thinking.trim()) {
          blocks.push({ type: "thinking", thinking: obj.thinking });
        }
        if (typeof obj.content === "string" && obj.content.trim()) {
          blocks.push({ type: "text", text: obj.content });
        }
        if (Array.isArray(obj.tool_calls)) {
          obj.tool_calls.forEach((tc: any, idx: number) => {
            const decoded = decodeAgyArgs(tc?.args);
            const norm = normalizeAgyTool(String(tc?.name ?? "tool"), decoded);
            const block: Extract<ContentBlock, { type: "tool_call" }> = {
              type: "tool_call",
              name: norm.name,
              input: norm.input,
              id: `agy-${obj.step_index ?? 0}-${idx}`,
            };
            blocks.push(block);
            agyPending.push(block);
          });
        }
        turns.push({
          role: "assistant",
          timestamp: obj.created_at || undefined,
          toolCount: 0,
          textCount: 0,
          thinkingCount: 0,
          blocks,
          raw: obj,
        });
        continue;
      }
      if (obj.type === "GENERIC") {
        const text = String(obj.content ?? "");
        const isError = obj.status === "ERROR";
        const target = agyPending.shift();
        if (target) {
          target.result = text;
          target.isError = isError;
        } else if (text.trim()) {
          turns.push({
            role: "system",
            timestamp: obj.created_at || undefined,
            toolCount: 0,
            textCount: 0,
            thinkingCount: 0,
            blocks: [{ type: "tool_result", content: text, is_error: isError }],
            raw: obj,
          });
        }
        continue;
      }
      const role: string =
        obj.type ||
        obj.role ||
        (obj.message && obj.message.role) ||
        "event";
      if (!TURN_ROWS.has(role)) continue;
      if (role === "system" && typeof obj.content !== "string") continue;
      const blocks = extractBlocks(obj).map((b) =>
        b.type === "text" && role !== "assistant"
          ? { ...b, text: commandText(b.text) }
          : b,
      );
      turns.push({
        role,
        timestamp: obj.timestamp || obj.ts || undefined,
        toolCount: 0,
        textCount: 0,
        thinkingCount: 0,
        blocks,
        raw: obj,
      });
    } catch {
      turns.push({
        role: "raw",
        toolCount: 0,
        textCount: 0,
        thinkingCount: 0,
        blocks: [{ type: "text", text: line }],
        raw: null,
      });
    }
  }
  // pair tool_use with its tool_result by tool_use_id, then drop the
  // standalone result blocks. devtools-style nesting.
  const resultByID = new Map<
    string,
    { text: string; isError: boolean; images: string[] }
  >();
  for (const t of turns) {
    for (const b of t.blocks) {
      if (b.type === "tool_result" && b.tool_use_id) {
        resultByID.set(b.tool_use_id, {
          text: stringifyResult(b.content),
          isError: !!b.is_error,
          images: resultImages(b.content),
        });
      }
    }
  }
  for (const t of turns) {
    t.blocks = t.blocks
      .map((b): ContentBlock => {
        if (b.type === "tool_call") {
          const r = b.id ? resultByID.get(b.id) : undefined;
          return r
            ? { ...b, result: r.text, isError: r.isError, images: r.images }
            : b;
        }
        return b;
      })
      .filter((b) => {
        if (b.type !== "tool_result") return true;
        return !(b.tool_use_id && resultByID.has(b.tool_use_id));
      });
    for (const b of t.blocks) {
      if (b.type === "tool_call") t.toolCount++;
      else if (b.type === "text") t.textCount++;
      else if (b.type === "thinking") t.thinkingCount++;
    }
  }
  // Drop empty turns. Many user turns hold only system-reminder text or
  // tool_result blocks that just paired upward — they leave nothing
  // worth showing. A turn survives if it has any tool call, any
  // thinking block, or any non-blank text/result content.
  return turns.filter((t) => {
    if (t.toolCount > 0 || t.thinkingCount > 0) return true;
    for (const b of t.blocks) {
      if (b.type === "text" && b.text.trim() !== "") return true;
      if (
        b.type === "tool_result" &&
        (stringifyResult(b.content).trim() !== "" ||
          resultImages(b.content).length > 0)
      ) {
        return true;
      }
      if (b.type === "unknown" || b.type === "image") return true;
    }
    return false;
  });
}

// the rest (mode, attachment, cost-state, api-request-*, pr-link, ...) is harness bookkeeping.
const TURN_ROWS = new Set(["user", "assistant", "system"]);

function commandText(s: string): string {
  const t = s.trim();
  if (!t.startsWith("<command-") && !t.startsWith("<local-command-")) return s;
  const name = /<command-name>([\s\S]*?)<\/command-name>/.exec(t);
  if (name) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(t)?.[1].trim();
    return "`" + [name[1].trim(), args].filter(Boolean).join(" ") + "`";
  }
  const out = /^<local-command-(?:stdout|stderr)>([\s\S]*?)<\/local-command-(?:stdout|stderr)>/.exec(t);
  return out ? out[1].replace(/\x1b\[[0-9;]*m/g, "").trim() : "";
}

function stringifyResult(content: any): string {
  if (content == null) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((c: any) => c?.type !== "image")
      .map((c: any) =>
        typeof c === "string" ? c : c?.text || JSON.stringify(c, null, 2),
      )
      .join("\n");
  }
  return JSON.stringify(content, null, 2);
}

function imageSrc(c: any): string | null {
  if (c?.source?.type === "base64" && c.source.data)
    return `data:${c.source.media_type};base64,${c.source.data}`;
  if (c?.source?.type === "url" && c.source.url) return c.source.url;
  return null;
}

function resultImages(content: any): string[] {
  if (!Array.isArray(content)) return [];
  return content
    .filter((c: any) => c?.type === "image")
    .map(imageSrc)
    .filter((s): s is string => !!s);
}

function extractBlocks(obj: any): ContentBlock[] {
  const content = obj?.message?.content ?? obj?.content;
  if (content == null) {
    if (typeof obj?.text === "string") return [{ type: "text", text: obj.text }];
    return [{ type: "unknown", raw: obj }];
  }
  if (typeof content === "string") return [{ type: "text", text: content }];
  if (!Array.isArray(content)) return [{ type: "unknown", raw: content }];
  return content.map((c: any): ContentBlock => {
    if (typeof c === "string") return { type: "text", text: c };
    switch (c.type) {
      case "text":
        return { type: "text", text: String(c.text ?? "") };
      case "tool_use":
        return {
          type: "tool_call",
          name: String(c.name ?? "tool"),
          input: c.input,
          id: c.id,
        };
      case "tool_result":
        return {
          type: "tool_result",
          content: c.content,
          tool_use_id: c.tool_use_id,
          is_error: !!c.is_error,
        };
      case "thinking":
        return { type: "thinking", thinking: String(c.thinking ?? "") };
      case "image": {
        const src = imageSrc(c);
        return src ? { type: "image", src } : { type: "unknown", raw: c };
      }
      default:
        return { type: "unknown", raw: c };
    }
  });
}

// describeTool produces a one-line caption for a tool call from its input —
// the bit the devtools header shows next to the tool name.
function describeTool(name: string, input: any): string {
  if (!input || typeof input !== "object") return "";
  switch (name) {
    case "Bash":
      return clip(input.description || input.command || "", 80);
    case "run_command":
      return clip(input.toolSummary || input.CommandLine || "", 80);
    case "Read":
    case "Write":
    case "Edit":
      return clip(input.file_path || "", 80);
    case "read_file":
    case "write_file":
    case "edit_file":
      return clip(input.Path || "", 80);
    case "Glob":
      return clip(input.pattern || "", 80);
    case "Grep":
      return clip(
        `${input.pattern || ""}${input.path ? ` in ${input.path}` : ""}`,
        80,
      );
    case "TodoWrite":
      return Array.isArray(input.todos) ? `${input.todos.length} todos` : "";
    case "WebFetch":
    case "WebSearch":
    case "search_web":
      return clip(input.url || input.query || "", 80);
    case "Skill":
      return clip(input.skill || "", 40);
    case "Agent":
      return clip(input.description || input.subagent_type || "", 60);
    case "invoke_subagent":
      return clip(input.Role || input.TypeName || input.Prompt || "", 60);
    case "manage_task":
      return clip(`${input.Action || ""} ${input.TaskId || ""}`, 60);
  }
  // generic: first string-valued prop
  for (const [k, v] of Object.entries(input)) {
    if (typeof v === "string") return clip(`${k}: ${v}`, 80);
  }
  return "";
}

function clip(s: string, n: number): string {
  if (!s) return "";
  s = s.replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function SessionDetail({
  path,
  sessionId,
  focus,
  turns,
  filter,
  onFilterChange,
  files,
  onOpenFile,
  defaultExpanded,
  expandRev,
  order,
  onToggleOrder,
  onExpandAll,
  onCollapseAll,
  onOpenSession,
}: {
  path: string;
  sessionId: string;
  focus?: main.DeepLink;
  turns: SessionTurn[] | null;
  filter: string;
  onFilterChange: (s: string) => void;
  files: main.BrowseRow[];
  onOpenFile: (path: string) => void;
  defaultExpanded: boolean;
  expandRev: number;
  order: "asc" | "desc";
  onToggleOrder: () => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  onOpenSession: (sessionId: string) => void;
}) {
  const [reportsOn, setReportsOn] = useState<boolean>(
    () => localStorage.getItem("gm.transcriptReports") === "1",
  );
  useEffect(() => {
    loadPref("transcriptReports")
      .then((v) => {
        if (v) setReportsOn(v === "1");
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    const v = reportsOn ? "1" : "0";
    localStorage.setItem("gm.transcriptReports", v);
    savePref("transcriptReports", v);
  }, [reportsOn]);
  const [reports, setReports] = useState<main.SessionReportsData | null>(null);
  useEffect(() => {
    setReports(null);
    SessionReports(path)
      .then(setReports)
      .catch(() => setReports(null));
  }, [path]);
  const shownReports = useMemo(() => {
    const rs = reports?.reports || [];
    const q = filter.trim().toLowerCase();
    const base = q
      ? rs.filter((r) => r.text.toLowerCase().includes(q) || r.prompt.toLowerCase().includes(q))
      : rs;
    return order === "desc" ? [...base].reverse() : base;
  }, [reports, filter, order]);
  const filtered = useMemo(() => {
    if (!turns) return null;
    const q = filter.trim().toLowerCase();
    const base = q ? turns.filter((t) => turnMatches(t, q)) : turns;
    // JSONL is appended oldest -> newest; default desc shows newest first.
    return order === "desc" ? [...base].reverse() : base;
  }, [turns, filter, order]);
  const totalTools = useMemo(
    () => (turns || []).reduce((acc, t) => acc + t.toolCount, 0),
    [turns],
  );
  const [sub, setSub] = useState<"transcript" | "tools" | "files" | "images" | "links">("transcript");
  useEffect(() => {
    if (focus?.kind === "tool") setSub("tools");
    else if (focus?.kind === "file") setSub("files");
  }, [focus]);
  const [hubData, setHubData] = useState<main.SessionHubData | null>(null);
  useEffect(() => {
    setHubData(null);
    if (!sessionId) return;
    SessionHub(sessionId)
      .then(setHubData)
      .catch(() => setHubData(null));
  }, [sessionId]);
  const [images, setImages] = useState<hub.Image[] | null>(null);
  const [imagesErr, setImagesErr] = useState("");
  useEffect(() => {
    setImages(null);
    setImagesErr("");
    if (!sessionId) return;
    SessionImages(sessionId)
      .then((r) => setImages(r || []))
      .catch((e: unknown) => setImagesErr(String(e)));
  }, [sessionId]);
  const fileCount = hubData?.bundle?.files?.length || 0;
  const linkCount = hubData?.links?.length || 0;
  const provider = hubData?.provider || providerFromPath(path);
  const heading =
    hubData?.topic ||
    (path.endsWith("/transcript.jsonl") || path.endsWith("/transcript_full.jsonl")
      ? sessionId.slice(0, 12)
      : path.split("/").pop());
  return (
    <>
      <header className="detail-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <ProviderChip provider={provider} />
          <h2 style={{ marginTop: 0, marginBottom: 0 }}>{heading}</h2>
          {hubData?.model && <span className="chip model-chip">{hubData.model}</span>}
        </div>
        <div className="meta">
          <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace', opacity: 0.7 }}>{path}</span>
          <CopyButton text={path} label="copy file path" />
          <CopyButton text={hubData?.link || ""} label="copy deep link" />
          {turns && (
            <span>
              {turns.length} turn{turns.length === 1 ? "" : "s"} ·{" "}
              {totalTools} tool call{totalTools === 1 ? "" : "s"}
            </span>
          )}
        </div>
      </header>
      <SessionHubHeader data={hubData} />
      <div className="subtabs">
        <button className={sub === "transcript" ? "active" : ""} onClick={() => setSub("transcript")}>
          transcript
        </button>
        <button className={sub === "tools" ? "active" : ""} onClick={() => setSub("tools")}>
          tools{hubData ? ` (${hubData.calls})` : ""}
          {hubData && hubData.errors > 0 && <span className="subtab-err"> {hubData.errors} err</span>}
        </button>
        <button className={sub === "files" ? "active" : ""} onClick={() => setSub("files")}>
          files ({fileCount})
        </button>
        <button className={sub === "images" ? "active" : ""} onClick={() => setSub("images")}>
          images{images ? ` (${images.length})` : ""}
        </button>
        <button className={sub === "links" ? "active" : ""} onClick={() => setSub("links")}>
          links ({linkCount})
        </button>
      </div>
      {sub === "tools" && <SessionToolsPanel sessionId={sessionId} agents={hubData?.agents || []} focus={focus} />}
      {sub === "files" && <SessionFilesPanel sessionId={sessionId} bundle={hubData?.bundle} error={hubData?.bundleError} focus={focus} />}
      {sub === "images" && <SessionImagesPanel images={images} error={imagesErr} />}
      {sub === "links" && <SessionLinksPanel links={hubData?.links || []} />}
      {sub === "transcript" && (
      <>
      {files.length > 0 && (
        <div className="session-files">
          <div className="session-files-title">
            files written this session ({files.length})
          </div>
          {files.map((f) => (
            <div
              key={f.path}
              className="session-file-row"
              onClick={() => onOpenFile(f.path)}
              title={f.path}
            >
              {f.type && <span className={`chip type-${f.type}`}>{f.type}</span>}
              <span className="session-file-name">{f.rel}</span>
              <span className="row-meta">
                {f.repo}
                {f.feature ? ` · ${f.feature}` : ""}
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="transcript-toolbar">
        <input
          type="search"
          placeholder="filter turns…"
          value={filter}
          onChange={(e) => onFilterChange(e.target.value)}
        />
        <button
          onClick={onToggleOrder}
          title={
            order === "desc"
              ? "newest first — click for oldest first"
              : "oldest first — click for newest first"
          }
        >
          {order === "desc" ? "↓ newest" : "↑ oldest"}
        </button>
        <button
          className={reportsOn ? "active" : ""}
          onClick={() => setReportsOn((v) => !v)}
          title="only each turn's final report: the text the terminal showed when the turn ended"
        >
          reports{reports ? ` (${reports.reports.length})` : ""}
        </button>
        {!reportsOn && <button onClick={onExpandAll}>expand all</button>}
        {!reportsOn && <button onClick={onCollapseAll}>collapse all</button>}
      </div>
      {reports && reports.reports.length === 0 && (
        <div className="session-notice">
          no model output
          {reports.clearedFrom && (
            <>
              {" "}(/clear stub), continued from{" "}
              <a href="#" onClick={(e) => { e.preventDefault(); onOpenSession(reports.clearedFrom!); }}>
                {reports.clearedFrom.slice(0, 8)}
              </a>
            </>
          )}
        </div>
      )}
      {reportsOn && reports === null && <div>loading reports…</div>}
      {reportsOn &&
        shownReports.map((r, i) => <ReportView key={`${path}:${i}`} report={r} />)}
      {reportsOn && reports && reports.reports.length > 0 && shownReports.length === 0 && (
        <div className="detail-empty">no reports match filter</div>
      )}
      {!reportsOn && turns === null && <div>loading transcript…</div>}
      {!reportsOn && filtered &&
        filtered.map((t, i) => (
          <SessionTurnView
            key={`${expandRev}:${i}`}
            turn={t}
            defaultOpen={defaultExpanded}
            filter={filter}
          />
        ))}
      {!reportsOn && filtered && filtered.length === 0 && (
        <div className="detail-empty">no turns match filter</div>
      )}
      </>
      )}
    </>
  );
}

function ReportView({ report }: { report: sessions.Report }) {
  return (
    <details className="session-turn assistant report" open>
      <summary className="turn-summary">
        <span className="turn-caret">▸</span>
        <span className="who">report</span>
        {report.prompt && (
          <span className="turn-summary-meta report-prompt" title={report.prompt}>
            {report.prompt}
          </span>
        )}
        <span className="turn-summary-spacer" />
        <CopyButton text={report.text} label="copy report text" />
        {report.timestamp && (
          <span className="turn-time" title={formatRelative(report.timestamp)}>
            {formatTime(report.timestamp)}
          </span>
        )}
      </summary>
      <div className="turn-body">
        <div className="turn-text">
          <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight as any]}>
            {report.text}
          </ReactMarkdown>
        </div>
      </div>
    </details>
  );
}

function turnMatches(t: SessionTurn, q: string): boolean {
  if (t.role.toLowerCase().includes(q)) return true;
  for (const b of t.blocks) {
    if (b.type === "text" && b.text.toLowerCase().includes(q)) return true;
    if (b.type === "thinking" && b.thinking.toLowerCase().includes(q)) return true;
    if (b.type === "tool_call") {
      if (b.name.toLowerCase().includes(q)) return true;
      const desc = describeTool(b.name, b.input).toLowerCase();
      if (desc.includes(q)) return true;
      if (b.result && b.result.toLowerCase().includes(q)) return true;
      if (
        b.input &&
        JSON.stringify(b.input).toLowerCase().includes(q)
      )
        return true;
    }
  }
  return false;
}

function SessionTurnView({
  turn,
  defaultOpen,
  filter,
}: {
  turn: SessionTurn;
  defaultOpen: boolean;
  filter: string;
}) {
  const summary: string[] = [];
  if (turn.textCount) summary.push(`${turn.textCount} msg`);
  if (turn.thinkingCount) summary.push(`${turn.thinkingCount} think`);
  if (turn.toolCount)
    summary.push(`${turn.toolCount} tool call${turn.toolCount === 1 ? "" : "s"}`);
  return (
    <details className={`session-turn ${turn.role}`} open={defaultOpen}>
      <summary className="turn-summary">
        <span className="turn-caret">▸</span>
        <span className="who">{turn.role}</span>
        {summary.length > 0 && (
          <span className="turn-summary-meta">{summary.join(" · ")}</span>
        )}
        <span className="turn-summary-spacer" />
        {turn.timestamp && (
          <span className="turn-time" title={formatRelative(turn.timestamp)}>
            {formatTime(turn.timestamp)}
          </span>
        )}
      </summary>
      <div className="turn-body">
        {turn.blocks.map((b, i) => (
          <BlockView
            key={i}
            block={b}
            defaultOpen={defaultOpen}
            filter={filter}
          />
        ))}
      </div>
    </details>
  );
}

function BlockView({
  block,
  defaultOpen,
  filter,
}: {
  block: ContentBlock;
  defaultOpen: boolean;
  filter: string;
}) {
  if (block.type === "text") {
    return (
      <div className="turn-text">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeHighlight as any]}
        >
          {block.text}
        </ReactMarkdown>
      </div>
    );
  }
  if (block.type === "tool_call") {
    const desc = describeTool(block.name, block.input);
    // auto-open when a filter matches something inside this tool call.
    const q = filter.trim().toLowerCase();
    const filterHit =
      !!q &&
      ((block.name && block.name.toLowerCase().includes(q)) ||
        desc.toLowerCase().includes(q) ||
        (block.result && block.result.toLowerCase().includes(q)) ||
        JSON.stringify(block.input || {}).toLowerCase().includes(q));
    const open = defaultOpen || filterHit;
    return (
      <details className={`tool-call ${block.isError ? "is-error" : ""}`} open={open}>
        <summary>
          <span className="tool-caret">▸</span>
          <span className="tool-icon">🔧</span>
          <strong className="tool-name">{block.name}</strong>
          {desc && (
            <>
              <span className="tool-dash">—</span>
              <span className="tool-desc">{desc}</span>
            </>
          )}
          {block.isError && <span className="chip tool err">error</span>}
        </summary>
        <div className="tool-body">
          <ToolSection title="Input" body={JSON.stringify(block.input, null, 2)} mono />
          {block.result !== undefined && (
            <ToolSection
              title="Output"
              body={block.result}
              mono
              statusColor={block.isError ? "danger" : "success"}
            />
          )}
          {block.images?.map((src, i) => (
            <img key={i} className="turn-image" src={src} alt="tool result image" />
          ))}
        </div>
      </details>
    );
  }
  if (block.type === "image") {
    return <img className="turn-image" src={block.src} alt="pasted image" />;
  }
  if (block.type === "tool_result") {
    // orphan tool_result: render minimally.
    return (
      <details className="tool-call orphan" open={defaultOpen}>
        <summary>
          <span className="tool-caret">▸</span>
          <span className="chip tool">tool_result</span>
        </summary>
        <ToolSection title="Output" body={stringifyResult(block.content)} mono />
        {resultImages(block.content).map((src, i) => (
          <img key={i} className="turn-image" src={src} alt="tool result image" />
        ))}
      </details>
    );
  }
  if (block.type === "thinking") {
    return (
      <details className="tool-call thinking-block" open={defaultOpen}>
        <summary>
          <span className="tool-caret">▸</span>
          <span className="chip thinking">thinking</span>
        </summary>
        <pre className="tool-pre" style={{ opacity: 0.85 }}>
          {block.thinking}
        </pre>
      </details>
    );
  }
  return (
    <pre style={{ whiteSpace: "pre-wrap", fontSize: 14, opacity: 0.7 }}>
      {JSON.stringify(block, null, 2)}
    </pre>
  );
}

function ToolSection({
  title,
  body,
  mono = false,
  statusColor,
}: {
  title: string;
  body: string;
  mono?: boolean;
  statusColor?: "success" | "danger";
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="tool-section">
      <div
        className="tool-section-head"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="tool-section-caret">{open ? "▾" : "▸"}</span>
        <span className="tool-section-title">{title}</span>
        {statusColor && (
          <span className={`tool-dot ${statusColor}`} aria-hidden />
        )}
      </div>
      {open && (
        <pre className={`tool-pre ${mono ? "" : "wrap"}`}>{body || "(empty)"}</pre>
      )}
    </div>
  );
}

// shortPath returns ~/last-2-segments form of an absolute path so the UI can
// surface worktree context like 'cc-wt/stage' or 'python/recharge-auth'
// without eating row width.
function debounce<F extends (...a: any[]) => void>(fn: F, ms: number): F {
  let t: number | undefined;
  return ((...args: any[]) => {
    if (t) window.clearTimeout(t);
    t = window.setTimeout(() => fn(...args), ms);
  }) as F;
}

function shortPath(p?: string): string {
  if (!p) return "";
  const segs = p.split("/").filter(Boolean);
  if (segs.length <= 2) return p;
  return segs.slice(-2).join("/");
}

type ParsedTs = { date: Date; hasTime: boolean };

// parseTimestamp handles ISO 8601, the YYYYMMDD_HHMMSS form the documents
// table writes from file mtime, and bare YYYY-MM-DD dates from frontmatter.
// hasTime tells the renderer whether to show the time portion — without it
// we'd render date-only frontmatter as 12:00 AM (or local 5 PM, etc, since
// 'new Date(\"2026-06-02\")' resolves to UTC midnight and shifts in local tz).
function parseTimestamp(s?: string): ParsedTs | null {
  if (!s) return null;
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})$/);
  if (compact) {
    return {
      date: new Date(
        Number(compact[1]),
        Number(compact[2]) - 1,
        Number(compact[3]),
        Number(compact[4]),
        Number(compact[5]),
        Number(compact[6]),
      ),
      hasTime: true,
    };
  }
  const dateOnly = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    return {
      date: new Date(
        Number(dateOnly[1]),
        Number(dateOnly[2]) - 1,
        Number(dateOnly[3]),
      ),
      hasTime: false,
    };
  }
  const t = new Date(s);
  if (Number.isNaN(t.getTime())) return null;
  // anything else is treated as having a real wall-clock time
  return { date: t, hasTime: true };
}

// formatTime renders an absolute local datetime — 2026-06-01 12:30 PM —
// across rows, detail headers, and transcript turns. Use formatRelative
// when you want '5m ago' as a tooltip instead.
function formatTime(s?: string): string {
  const p = parseTimestamp(s);
  if (!p) return s || "";
  const t = p.date;
  const y = t.getFullYear();
  const mo = String(t.getMonth() + 1).padStart(2, "0");
  const d = String(t.getDate()).padStart(2, "0");
  if (!p.hasTime) return `${y}-${mo}-${d}`;
  let h = t.getHours();
  const min = String(t.getMinutes()).padStart(2, "0");
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12;
  if (h === 0) h = 12;
  return `${y}-${mo}-${d} ${h}:${min} ${ap}`;
}

function formatRelative(s?: string): string {
  const p = parseTimestamp(s);
  if (!p) return s || "";
  const diff = (Date.now() - p.date.getTime()) / 1000;
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return formatTime(s);
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(y, m - 1, d + delta);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}

function clock(ts?: string): string {
  if (!ts) return "";
  const t = new Date(ts);
  return isNaN(t.getTime()) ? "" : t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function prettyJSON(raw?: string): string {
  if (!raw) return "";
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

const FENCE_LANG: Record<string, string> = {
  py: "python", sh: "bash", bash: "bash", js: "javascript", mjs: "javascript", ts: "typescript",
  go: "go", sql: "sql", json: "json", jsonl: "json", yaml: "yaml", yml: "yaml", md: "markdown",
  lua: "lua", diff: "diff", patch: "diff", html: "xml", toml: "ini",
};

function fenced(path: string, body: string): string {
  const ext = (path.split(".").pop() || "").toLowerCase();
  const runs = body.match(/`+/g) || [];
  const fence = "`".repeat(Math.max(3, ...runs.map((r) => r.length + 1)));
  return `${fence}${FENCE_LANG[ext] || "plaintext"}\n${body}\n${fence}`;
}

function SessionHubHeader({ data }: { data: main.SessionHubData | null }) {
  const b = data?.bundle;
  const [promptOpen, setPromptOpen] = useState(false);
  useEffect(() => setPromptOpen(false), [data?.sessionId, b?.session_id]);
  if (!data && !b) return null;
  const cwd = b?.cwd || data?.cwd || "";
  const rawResume = b?.resume || data?.resume || "";
  const resume = rawResume ? (cwd ? `cd ${cwd} && ${rawResume}` : rawResume) : "";
  if (!b && !resume && !cwd) return null;
  return (
    <div className="hub-meta">
      {b?.first_prompt && (
        <div
          className={`hub-prompt ${promptOpen ? "open" : ""}`}
          title={promptOpen ? "" : "click to show the full prompt"}
          onClick={() => !promptOpen && setPromptOpen(true)}
        >
          {b.first_prompt}
        </div>
      )}
      <div className="meta">
        {b?.first_prompt && (
          <>
            <button className="mini-btn" onClick={() => setPromptOpen(!promptOpen)}>
              {promptOpen ? "collapse prompt" : "full prompt"}
            </button>
            <CopyButton text={b.first_prompt} label="copy prompt" />
          </>
        )}
        {b?.branch && <span>branch: {b.branch}</span>}
        {b?.dir && (
          <>
            <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace', opacity: 0.7 }}>{shortPath(b.dir)}</span>
            <CopyButton text={b.dir} label="copy bundle path" />
            <button className="mini-btn" onClick={() => OpenPath(b.dir, false)}>
              open bundle
            </button>
          </>
        )}
        {resume && (
          <>
            <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace', opacity: 0.7 }}>{rawResume}</span>
            <CopyButton text={resume} label="copy resume command" />
          </>
        )}
      </div>
    </div>
  );
}

function SessionToolsPanel({
  sessionId,
  agents,
  focus,
}: {
  sessionId: string;
  agents: hub.Agent[];
  focus?: main.DeepLink;
}) {
  const [calls, setCalls] = useState<hub.ToolUse[] | null>(null);
  const [agent, setAgent] = useState("");
  const [q, setQ] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    setCalls(null);
    SessionToolCalls(sessionId, "")
      .then((r) => setCalls(r || []))
      .catch(() => setCalls([]));
  }, [sessionId]);
  useEffect(() => {
    if (focus?.kind !== "tool" || !calls) return;
    const key = `${focus.agent === "main" ? "" : focus.agent}:${focus.seq}`;
    setOpen(key);
    requestAnimationFrame(() => document.getElementById(`call-${key}`)?.scrollIntoView({ block: "center" }));
  }, [focus, calls]);
  const label = (id: string) => {
    const a = agents.find((x) => x.agent_id === id);
    if (!a) return `subagent ${id}`;
    return `${a.agent_type || "subagent"}: ${a.description || id}`;
  };
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const m = new Map<string, hub.ToolUse[]>();
    for (const c of calls || []) {
      const id = c.agent_id || "";
      if (agent === "main" && id !== "") continue;
      if (agent && agent !== "main" && id !== agent) continue;
      if (errorsOnly && !c.is_error) continue;
      if (needle && !`${c.tool} ${c.summary} ${c.input || ""}`.toLowerCase().includes(needle)) continue;
      if (!m.has(id)) m.set(id, []);
      m.get(id)!.push(c);
    }
    return [...m.entries()];
  }, [calls, agent, q, errorsOnly]);
  const mix = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of calls || []) m.set(c.tool, (m.get(c.tool) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [calls]);
  if (calls === null) return <div className="detail-empty">loading tool calls…</div>;
  if (calls.length === 0) {
    return <div className="detail-empty">no indexed tool calls (run `giantmem db ingest --sessions-only`)</div>;
  }
  return (
    <div className="hub-panel">
      <div className="row-meta" style={{ marginBottom: 6 }} title={mix.map(([t, n]) => `${t} ${n}`).join("\n")}>
        {mix
          .slice(0, 6)
          .map(([t, n]) => `${t.replace(/^mcp__/, "mcp:")} ${Math.round((100 * n) / calls.length)}%`)
          .join(" · ")}
        {mix.length > 6 && ` · +${mix.length - 6} more`}
      </div>
      <div className="transcript-toolbar">
        <input type="search" placeholder="filter tool calls…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={agent} onChange={(e) => setAgent(e.target.value)} title="thread">
          <option value="">all threads</option>
          <option value="main">main thread</option>
          {agents.map((a) => (
            <option key={a.agent_id} value={a.agent_id}>
              {label(a.agent_id)} ({a.calls})
            </option>
          ))}
        </select>
        <label className="hub-check">
          <input type="checkbox" checked={errorsOnly} onChange={(e) => setErrorsOnly(e.target.checked)} />
          errors only
        </label>
      </div>
      {groups.length === 0 && <div className="detail-empty">no tool calls match</div>}
      {groups.map(([id, list]) => (
        <div key={id || "main"} className="hub-group">
          <div className="hub-group-title">
            {id ? label(id) : "main thread"} · {list.length}
          </div>
          {list.map((c) => {
            const key = `${id}:${c.seq}`;
            return (
              <div key={key} id={`call-${key}`}>
                <div data-nav className={`hub-row ${open === key ? "selected" : ""}`} onClick={() => setOpen(open === key ? null : key)}>
                  <span className="row-meta hub-seq">#{c.seq}</span>
                  <span className={`chip tool ${c.is_error ? "err" : ""}`}>{c.tool}</span>
                  {c.starred && <span className="row-meta" title="starred">★</span>}
                  <span className="hub-summary" title={c.summary}>
                    {c.summary}
                  </span>
                  {c.ts && <span className="row-meta">{clock(c.ts)}</span>}
                </div>
                {open === key && (
                  <div className="tool-body">
                    <ToolSection title="Input" body={prettyJSON(c.input)} mono />
                    {c.result_head && (
                      <ToolSection
                        title={c.result_head.length >= 500 ? "Result (first 500 chars)" : "Result"}
                        body={c.result_head}
                        mono
                        statusColor={c.is_error ? "danger" : "success"}
                      />
                    )}
                    <CopyButton text={c.summary} label="copy summary (command / path)" />
                    <CopyButton text={c.link} label="copy deep link" />
                    <StarButton
                      sessionId={sessionId}
                      agentId={c.agent_id || ""}
                      seq={c.seq}
                      starred={!!c.starred}
                      onToggled={(on) => {
                        c.starred = on;
                        setCalls((cs) => (cs ? [...cs] : cs));
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const KIND_ORDER = ["script", "workflow", "patch", "doc", "data", "log", "transcript", "other"];

function SessionFilesPanel({
  sessionId,
  bundle,
  error,
  focus,
}: {
  sessionId: string;
  bundle?: hub.Bundle;
  error?: string;
  focus?: main.DeepLink;
}) {
  const [kind, setKind] = useState("");
  const [sel, setSel] = useState<hub.BundleFile | null>(null);
  const [head, setHead] = useState<main.FileHead | null>(null);
  const [kept, setKept] = useState("");
  useEffect(() => {
    const f = focus?.kind === "file" ? bundle?.files?.find((x) => x.path === focus.file) : undefined;
    setSel(f || null);
    if (f) requestAnimationFrame(() => document.getElementById(`file-${f.path}`)?.scrollIntoView({ block: "nearest" }));
  }, [bundle?.dir, focus]);
  useEffect(() => {
    setHead(null);
    setKept("");
    if (!sel) return;
    ReadFileHead(sel.abs_path, 512 * 1024)
      .then(setHead)
      .catch((e: unknown) => setHead({ content: String(e), size: 0, truncated: false, binary: false }));
  }, [sel]);
  if (!bundle) {
    return <div className="detail-empty">{error ? `no archived files: ${error}` : "no archived files for this session"}</div>;
  }
  const counts = new Map<string, number>();
  for (const f of bundle.files || []) counts.set(f.kind, (counts.get(f.kind) || 0) + 1);
  const kinds = KIND_ORDER.filter((k) => counts.has(k));
  const files = (bundle.files || [])
    .filter((f) => !kind || f.kind === kind)
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.path.localeCompare(b.path));
  return (
    <div className="hub-panel">
      <div className="subtabs">
        <button className={kind === "" ? "active" : ""} onClick={() => setKind("")}>
          all ({bundle.files?.length || 0})
        </button>
        {kinds.map((k) => (
          <button key={k} className={kind === k ? "active" : ""} onClick={() => setKind(k)}>
            {k} ({counts.get(k)})
          </button>
        ))}
      </div>
      <div className="hub-files">
        {files.map((f) => (
          <div
            key={f.path}
            id={`file-${f.path}`}
            data-nav
            className={`hub-row ${sel?.path === f.path ? "selected" : ""}`}
            onClick={() => setSel(sel?.path === f.path ? null : f)}
            title={f.abs_path}
          >
            <span className="chip">{f.kind}</span>
            <span className="hub-summary">{f.path}</span>
            <span className="row-meta">{f.size >= 1024 ? `${Math.round(f.size / 1024)} KB` : `${f.size} B`}</span>
          </div>
        ))}
      </div>
      {sel && (
        <div className="hub-viewer">
          <div className="meta">
            <strong>{sel.path}</strong>
            <CopyButton text={sel.abs_path} label="copy absolute path" />
            <CopyButton text={sel.link} label="copy deep link" />
            <button className="mini-btn" onClick={() => OpenPath(sel.abs_path, false)}>
              open
            </button>
            <button className="mini-btn" onClick={() => OpenPath(sel.abs_path, true)}>
              reveal in Finder
            </button>
            <button
              className="mini-btn"
              title="copy into the local snippets folder under the giantmem archive"
              onClick={() =>
                KeepBundleFile(sessionId, sel.path)
                  .then(setKept)
                  .catch((e: unknown) => setKept(`keep failed: ${e}`))
              }
            >
              keep as snippet
            </button>
            {kept && (
              <span className="row-meta">
                {kept.startsWith("keep failed") ? kept : `kept: ${shortPath(kept)}`}
                <CopyButton text={kept.startsWith("/") ? kept : ""} label="copy snippet path" />
              </span>
            )}
            {head?.truncated && <span className="row-meta">showing first 512 KB of {Math.round(head.size / 1024)} KB</span>}
          </div>
          {!head && <div className="detail-empty">loading…</div>}
          {head?.binary &&
            (isImagePath(sel.path) ? (
              <img className="image-full" src={imageURL(sel.abs_path)} alt={sel.path} />
            ) : (
              <div className="detail-empty">binary file</div>
            ))}
          {head && !head.binary && head.content.length > 150000 && <pre className="hub-pre">{head.content}</pre>}
          {head && !head.binary && head.content.length <= 150000 && (
            <ReactMarkdown rehypePlugins={[rehypeHighlight as any]}>{fenced(sel.path, head.content)}</ReactMarkdown>
          )}
        </div>
      )}
    </div>
  );
}

function isImagePath(p: string): boolean {
  return /\.(png|jpe?g|gif|webp)$/i.test(p);
}

function imageURL(path: string, index?: number): string {
  const q = new URLSearchParams({ path });
  if (index !== undefined) q.set("index", String(index));
  return `/session-image?${q}`;
}

function sessionImageURL(im: hub.Image): string {
  return im.source === "file" ? imageURL(im.path) : imageURL(im.path, im.index);
}

function sessionImageLabel(im: hub.Image): string {
  if (im.source === "file") return im.file || shortPath(im.path);
  const who = im.source === "agent" ? `agent ${(im.agent_id || "").slice(0, 8)} · ` : "";
  return `${who}${im.tool || "pasted"}${im.ts ? ` · ${clock(im.ts)}` : ""}`;
}

function SessionImagesPanel({ images: imgs, error }: { images: hub.Image[] | null; error: string }) {
  const [sel, setSel] = useState<hub.Image | null>(null);
  useEffect(() => setSel(null), [imgs]);
  if (error) return <div className="detail-empty">{error}</div>;
  if (!imgs) return <div className="detail-empty">loading…</div>;
  if (imgs.length === 0) return <div className="detail-empty">no images in this session</div>;
  return (
    <div className="hub-panel">
      <div className="row-meta">
        {imgs.length} image{imgs.length === 1 ? "" : "s"}
      </div>
      {sel && (
        <div className="hub-viewer">
          <div className="meta">
            <strong>{sessionImageLabel(sel)}</strong>
            <span className="row-meta">{sel.size >= 1024 ? `${Math.round(sel.size / 1024)} KB` : `${sel.size} B`}</span>
            {sel.source === "file" ? (
              <>
                <CopyButton text={sel.path} label="copy absolute path" />
                <button className="mini-btn" onClick={() => OpenPath(sel.path, false)}>
                  open
                </button>
                <button className="mini-btn" onClick={() => OpenPath(sel.path, true)}>
                  reveal in Finder
                </button>
              </>
            ) : (
              <CopyButton text={sel.path} label="copy transcript path" />
            )}
            <button className="mini-btn" onClick={() => setSel(null)}>
              close
            </button>
          </div>
          <img className="image-full" src={sessionImageURL(sel)} alt={sessionImageLabel(sel)} />
        </div>
      )}
      <div className="image-grid">
        {imgs.map((im) => (
          <figure
            key={`${im.path}#${im.index}`}
            data-nav
            className={`image-tile ${sel === im ? "selected" : ""}`}
            onClick={() => setSel(sel === im ? null : im)}
            title={im.source === "file" ? im.path : `${im.path} #${im.index}`}
          >
            <img loading="lazy" src={sessionImageURL(im)} alt="" />
            <figcaption>{sessionImageLabel(im)}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}

const LINK_ORDER = ["artifact", "vault", "handoff", "mr", "doit"];

function SessionLinksPanel({ links }: { links: hub.Link[] }) {
  if (links.length === 0) return <div className="detail-empty">nothing recorded for this session</div>;
  const sorted = [...links].sort(
    (a, b) => LINK_ORDER.indexOf(a.kind) - LINK_ORDER.indexOf(b.kind) || (a.ts || "").localeCompare(b.ts || ""),
  );
  return (
    <div className="hub-panel">
      {sorted.map((l) => {
        const isURL = l.target.startsWith("http");
        const isPath = l.target.startsWith("/");
        return (
          <div key={`${l.kind}:${l.target}`} className="hub-row" title={l.target}>
            <span className={`chip link-${l.kind}`}>{l.kind}</span>
            <span className="hub-summary">{l.label || l.target}</span>
            {l.ts && <span className="row-meta">{formatTime(l.ts)}</span>}
            {isURL && (
              <button className="mini-btn" onClick={() => BrowserOpenURL(l.target)}>
                open
              </button>
            )}
            {isPath && (
              <button
                className="mini-btn"
                onClick={() =>
                  OpenPath(
                    l.kind === "vault" ? `obsidian://open?path=${encodeURIComponent(l.target)}` : l.target,
                    false,
                  )
                }
              >
                {l.kind === "vault" ? "open in Obsidian" : "open"}
              </button>
            )}
            <CopyButton text={l.target} label={l.kind === "doit" ? "copy doit id" : "copy"} />
          </div>
        );
      })}
    </div>
  );
}

function DaySessionRow({ row, onClick }: { row: hub.DaySession; onClick: () => void }) {
  return (
    <div data-nav="open" tabIndex={-1} className="result-row" onClick={onClick}>
      <div className="row-head">
        <ProviderChip provider={row.provider || providerFromPath(row.transcript)} />
        <span className="row-meta">
          {clock(row.first_ts)}–{clock(row.last_ts)}
        </span>
        <span className="row-title">{row.first_prompt || row.topic || row.session_id.slice(0, 8)}</span>
        {row.model && <span className="chip model-chip">{row.model}</span>}
      </div>
      <div className="row-meta">
        <strong>{row.project}</strong>
        {` · ${row.calls} calls`}
        {row.active_sec > 0 && ` · active ${fmtSecs(row.active_sec)}`}
        {row.errors > 0 && <span style={{ color: "var(--danger)" }}>{` · ${row.errors} errors`}</span>}
        {` · ${row.files} files · ${row.links} links · `}
        <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace' }}>{row.session_id.slice(0, 8)}</span>
      </div>
    </div>
  );
}

export default App;

const SHORTCUTS: { group: string; rows: [string, string][] }[] = [
  {
    group: "everywhere",
    rows: [
      ["/", "focus the search box"],
      ["esc", "leave a field, or clear the selection"],
      ["r", "refresh everything"],
      ["?", "this list"],
      ["⌘ /", "this list (Help menu)"],
      ["⌘ ,", "settings"],
    ],
  },
  {
    group: "tabs",
    rows: [
      ["A", "activity"],
      ["S", "sessions"],
      ["Y", "day"],
      ["R", "artifacts"],
      ["T", "tools"],
      ["D", "doit - todos"],
    ],
  },
  {
    group: "lists (activity, sessions, day, artifacts, tools)",
    rows: [
      ["j / k  or  ↓ / ↑", "move the cursor in the last-clicked column"],
      ["enter", "open the row under the cursor"],
      ["→", "open or expand the row under the cursor"],
    ],
  },
  {
    group: "doit - todos",
    rows: [
      ["⌘ enter", "save the item or note being edited"],
      ["esc", "cancel the edit"],
    ],
  },
];

function ShortcutsModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal shortcuts-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
      >
        <button type="button" className="modal-close" onClick={onClose} aria-label="close">
          ×
        </button>
        <h2 className="settings-title">Keyboard shortcuts</h2>
        {SHORTCUTS.map((g) => (
          <section key={g.group} className="shortcuts-group">
            <h3>{g.group}</h3>
            <dl>
              {g.rows.map(([k, what]) => (
                <Fragment key={k}>
                  <dt>
                    {k.split("  ").map((part, i) => (
                      <Fragment key={i}>
                        {i > 0 && " "}
                        {part.trim() === "or" ? "or" : <span className="kbd">{part.trim()}</span>}
                      </Fragment>
                    ))}
                  </dt>
                  <dd>{what}</dd>
                </Fragment>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </div>
  );
}
