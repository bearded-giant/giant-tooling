export namespace artifacts {
	
	export class Artifact {
	    id: string;
	    type: string;
	    feature?: string;
	    domain?: string;
	    name?: string;
	    status: string;
	    path: string;
	    repo: string;
	    branch: string;
	    worktree?: string;
	    size: number;
	    updated: string;
	    created?: string;
	    has_frontmatter: boolean;
	    scope?: string;
	    lifecycle?: string;
	    notion?: string;
	    notion_synced?: string;
	    notion_row?: string;
	    access_count?: number;
	    has_vec?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Artifact(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.type = source["type"];
	        this.feature = source["feature"];
	        this.domain = source["domain"];
	        this.name = source["name"];
	        this.status = source["status"];
	        this.path = source["path"];
	        this.repo = source["repo"];
	        this.branch = source["branch"];
	        this.worktree = source["worktree"];
	        this.size = source["size"];
	        this.updated = source["updated"];
	        this.created = source["created"];
	        this.has_frontmatter = source["has_frontmatter"];
	        this.scope = source["scope"];
	        this.lifecycle = source["lifecycle"];
	        this.notion = source["notion"];
	        this.notion_synced = source["notion_synced"];
	        this.notion_row = source["notion_row"];
	        this.access_count = source["access_count"];
	        this.has_vec = source["has_vec"];
	    }
	}
	export class ListFilter {
	    Type: string[];
	    ExcludeType: string[];
	    Status: string[];
	    Lifecycle: string[];
	    Scope: string;
	    Repo: string;
	    Branch: string;
	    Feature: string;
	    Domain: string;
	    Published: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ListFilter(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Type = source["Type"];
	        this.ExcludeType = source["ExcludeType"];
	        this.Status = source["Status"];
	        this.Lifecycle = source["Lifecycle"];
	        this.Scope = source["Scope"];
	        this.Repo = source["Repo"];
	        this.Branch = source["Branch"];
	        this.Feature = source["Feature"];
	        this.Domain = source["Domain"];
	        this.Published = source["Published"];
	    }
	}

}

export namespace backfill {
	
	export class Stats {
	    workspaces: number;
	    scanned: number;
	    upserted: number;
	    skipped: number;
	    empty: number;
	    too_large: number;
	    binary: number;
	    errors: number;
	
	    static createFrom(source: any = {}) {
	        return new Stats(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.workspaces = source["workspaces"];
	        this.scanned = source["scanned"];
	        this.upserted = source["upserted"];
	        this.skipped = source["skipped"];
	        this.empty = source["empty"];
	        this.too_large = source["too_large"];
	        this.binary = source["binary"];
	        this.errors = source["errors"];
	    }
	}

}

export namespace hub {
	
	export class Agent {
	    agent_id: string;
	    agent_type?: string;
	    description?: string;
	    calls: number;
	    errors: number;
	    first_ts?: string;
	
	    static createFrom(source: any = {}) {
	        return new Agent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent_id = source["agent_id"];
	        this.agent_type = source["agent_type"];
	        this.description = source["description"];
	        this.calls = source["calls"];
	        this.errors = source["errors"];
	        this.first_ts = source["first_ts"];
	    }
	}
	export class BundleFile {
	    path: string;
	    abs_path: string;
	    size: number;
	    kind: string;
	    link: string;
	
	    static createFrom(source: any = {}) {
	        return new BundleFile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.abs_path = source["abs_path"];
	        this.size = source["size"];
	        this.kind = source["kind"];
	        this.link = source["link"];
	    }
	}
	export class Bundle {
	    session_id: string;
	    provider?: string;
	    cwd?: string;
	    branch?: string;
	    first_prompt?: string;
	    updated?: string;
	    resume?: string;
	    files: BundleFile[];
	    dir: string;
	    link: string;
	
	    static createFrom(source: any = {}) {
	        return new Bundle(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.session_id = source["session_id"];
	        this.provider = source["provider"];
	        this.cwd = source["cwd"];
	        this.branch = source["branch"];
	        this.first_prompt = source["first_prompt"];
	        this.updated = source["updated"];
	        this.resume = source["resume"];
	        this.files = this.convertValues(source["files"], BundleFile);
	        this.dir = source["dir"];
	        this.link = source["link"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class DaySession {
	    session_id: string;
	    project: string;
	    provider?: string;
	    model?: string;
	    topic?: string;
	    transcript: string;
	    first_ts: string;
	    last_ts: string;
	    calls: number;
	    errors: number;
	    links: number;
	    first_prompt?: string;
	    files: number;
	    active_sec: number;
	
	    static createFrom(source: any = {}) {
	        return new DaySession(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.session_id = source["session_id"];
	        this.project = source["project"];
	        this.provider = source["provider"];
	        this.model = source["model"];
	        this.topic = source["topic"];
	        this.transcript = source["transcript"];
	        this.first_ts = source["first_ts"];
	        this.last_ts = source["last_ts"];
	        this.calls = source["calls"];
	        this.errors = source["errors"];
	        this.links = source["links"];
	        this.first_prompt = source["first_prompt"];
	        this.files = source["files"];
	        this.active_sec = source["active_sec"];
	    }
	}
	export class Image {
	    source: string;
	    agent_id?: string;
	    tool?: string;
	    ts?: string;
	    file?: string;
	    path: string;
	    index: number;
	    media_type: string;
	    size: number;
	
	    static createFrom(source: any = {}) {
	        return new Image(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.source = source["source"];
	        this.agent_id = source["agent_id"];
	        this.tool = source["tool"];
	        this.ts = source["ts"];
	        this.file = source["file"];
	        this.path = source["path"];
	        this.index = source["index"];
	        this.media_type = source["media_type"];
	        this.size = source["size"];
	    }
	}
	export class LengthSummary {
	    project: string;
	    sessions: number;
	    active_p50_sec: number;
	    active_p95_sec: number;
	    active_avg_sec: number;
	    span_p50_sec: number;
	
	    static createFrom(source: any = {}) {
	        return new LengthSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.project = source["project"];
	        this.sessions = source["sessions"];
	        this.active_p50_sec = source["active_p50_sec"];
	        this.active_p95_sec = source["active_p95_sec"];
	        this.active_avg_sec = source["active_avg_sec"];
	        this.span_p50_sec = source["span_p50_sec"];
	    }
	}
	export class Link {
	    kind: string;
	    target: string;
	    label?: string;
	    ts?: string;
	
	    static createFrom(source: any = {}) {
	        return new Link(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.target = source["target"];
	        this.label = source["label"];
	        this.ts = source["ts"];
	    }
	}
	export class ToolCount {
	    tool: string;
	    calls: number;
	    errors: number;
	
	    static createFrom(source: any = {}) {
	        return new ToolCount(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.tool = source["tool"];
	        this.calls = source["calls"];
	        this.errors = source["errors"];
	    }
	}
	export class ToolUse {
	    session_id: string;
	    agent_id?: string;
	    project: string;
	    provider?: string;
	    seq: number;
	    ts?: string;
	    tool: string;
	    summary: string;
	    input?: string;
	    result_head?: string;
	    is_error?: boolean;
	    starred?: boolean;
	    link: string;
	
	    static createFrom(source: any = {}) {
	        return new ToolUse(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.session_id = source["session_id"];
	        this.agent_id = source["agent_id"];
	        this.project = source["project"];
	        this.provider = source["provider"];
	        this.seq = source["seq"];
	        this.ts = source["ts"];
	        this.tool = source["tool"];
	        this.summary = source["summary"];
	        this.input = source["input"];
	        this.result_head = source["result_head"];
	        this.is_error = source["is_error"];
	        this.starred = source["starred"];
	        this.link = source["link"];
	    }
	}

}

export namespace main {
	
	export class ActivityCounts {
	    liveDocs: number;
	    sessions: number;
	    writesToday: number;
	    activeFeatures: number;
	
	    static createFrom(source: any = {}) {
	        return new ActivityCounts(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.liveDocs = source["liveDocs"];
	        this.sessions = source["sessions"];
	        this.writesToday = source["writesToday"];
	        this.activeFeatures = source["activeFeatures"];
	    }
	}
	export class BrowseRow {
	    path: string;
	    rel: string;
	    repo: string;
	    feature: string;
	    worktree: string;
	    type: string;
	    mtime: number;
	    sessionId: string;
	    dead: boolean;
	    project?: string;
	
	    static createFrom(source: any = {}) {
	        return new BrowseRow(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.rel = source["rel"];
	        this.repo = source["repo"];
	        this.feature = source["feature"];
	        this.worktree = source["worktree"];
	        this.type = source["type"];
	        this.mtime = source["mtime"];
	        this.sessionId = source["sessionId"];
	        this.dead = source["dead"];
	        this.project = source["project"];
	    }
	}
	export class DBSizes {
	    main: number;
	    wal: number;
	
	    static createFrom(source: any = {}) {
	        return new DBSizes(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.main = source["main"];
	        this.wal = source["wal"];
	    }
	}
	export class DeepLink {
	    kind: string;
	    sessionId?: string;
	    day?: string;
	    agent?: string;
	    seq: number;
	    file?: string;
	
	    static createFrom(source: any = {}) {
	        return new DeepLink(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.sessionId = source["sessionId"];
	        this.day = source["day"];
	        this.agent = source["agent"];
	        this.seq = source["seq"];
	        this.file = source["file"];
	    }
	}
	export class DoitEdit {
	    text: string;
	    description: string;
	    priority: string;
	    due: string;
	    type: string;
	    deps: string;
	    claude: boolean;
	    sequence: number;
	    worktree: string;
	    feature: string;
	
	    static createFrom(source: any = {}) {
	        return new DoitEdit(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.text = source["text"];
	        this.description = source["description"];
	        this.priority = source["priority"];
	        this.due = source["due"];
	        this.type = source["type"];
	        this.deps = source["deps"];
	        this.claude = source["claude"];
	        this.sequence = source["sequence"];
	        this.worktree = source["worktree"];
	        this.feature = source["feature"];
	    }
	}
	export class DoitNote {
	    id: string;
	    title: string;
	    body: string;
	    created_at: number;
	    updated_at: number;
	
	    static createFrom(source: any = {}) {
	        return new DoitNote(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.body = source["body"];
	        this.created_at = source["created_at"];
	        this.updated_at = source["updated_at"];
	    }
	}
	export class DoitTwin {
	    list: string;
	    id: string;
	
	    static createFrom(source: any = {}) {
	        return new DoitTwin(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.list = source["list"];
	        this.id = source["id"];
	    }
	}
	export class DoitTodo {
	    id: string;
	    text: string;
	    description: string;
	    done: boolean;
	    in_progress: boolean;
	    priorities: string;
	    due_date: string;
	    sequence: number;
	    order_index: number;
	    created_at: number;
	    completed_at: number;
	    source: string;
	    worktree: string;
	    feature: string;
	    parent_id: string;
	    depth: number;
	    twin?: DoitTwin;
	
	    static createFrom(source: any = {}) {
	        return new DoitTodo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.text = source["text"];
	        this.description = source["description"];
	        this.done = source["done"];
	        this.in_progress = source["in_progress"];
	        this.priorities = source["priorities"];
	        this.due_date = source["due_date"];
	        this.sequence = source["sequence"];
	        this.order_index = source["order_index"];
	        this.created_at = source["created_at"];
	        this.completed_at = source["completed_at"];
	        this.source = source["source"];
	        this.worktree = source["worktree"];
	        this.feature = source["feature"];
	        this.parent_id = source["parent_id"];
	        this.depth = source["depth"];
	        this.twin = this.convertValues(source["twin"], DoitTwin);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DoitList {
	    name: string;
	    todos: DoitTodo[];
	    notes: DoitNote[];
	    updated_at: number;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new DoitList(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.todos = this.convertValues(source["todos"], DoitTodo);
	        this.notes = this.convertValues(source["notes"], DoitNote);
	        this.updated_at = source["updated_at"];
	        this.error = source["error"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class DoitSync {
	    mode: string;
	    online: boolean;
	    queue: number;
	    conflicts: number;
	    error: string;
	
	    static createFrom(source: any = {}) {
	        return new DoitSync(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.mode = source["mode"];
	        this.online = source["online"];
	        this.queue = source["queue"];
	        this.conflicts = source["conflicts"];
	        this.error = source["error"];
	    }
	}
	
	
	export class FacetCountsResult {
	    byType: Record<string, number>;
	    byLifecycle: Record<string, number>;
	    byStatus: Record<string, number>;
	    byFeature: Record<string, number>;
	    byRepo: Record<string, number>;
	
	    static createFrom(source: any = {}) {
	        return new FacetCountsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.byType = source["byType"];
	        this.byLifecycle = source["byLifecycle"];
	        this.byStatus = source["byStatus"];
	        this.byFeature = source["byFeature"];
	        this.byRepo = source["byRepo"];
	    }
	}
	export class FeatureRow {
	    repo: string;
	    feature: string;
	    count: number;
	    worktree?: string;
	
	    static createFrom(source: any = {}) {
	        return new FeatureRow(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.repo = source["repo"];
	        this.feature = source["feature"];
	        this.count = source["count"];
	        this.worktree = source["worktree"];
	    }
	}
	export class FileActivity {
	    path: string;
	    project: string;
	    feature?: string;
	    dirType: string;
	    mtime: number;
	
	    static createFrom(source: any = {}) {
	        return new FileActivity(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.project = source["project"];
	        this.feature = source["feature"];
	        this.dirType = source["dirType"];
	        this.mtime = source["mtime"];
	    }
	}
	export class FileHead {
	    content: string;
	    size: number;
	    truncated: boolean;
	    binary: boolean;
	
	    static createFrom(source: any = {}) {
	        return new FileHead(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.content = source["content"];
	        this.size = source["size"];
	        this.truncated = source["truncated"];
	        this.binary = source["binary"];
	    }
	}
	export class HeatmapCell {
	    worktreePath: string;
	    project: string;
	    day: string;
	    count: number;
	
	    static createFrom(source: any = {}) {
	        return new HeatmapCell(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.worktreePath = source["worktreePath"];
	        this.project = source["project"];
	        this.day = source["day"];
	        this.count = source["count"];
	    }
	}
	export class RepoActivity {
	    project: string;
	    worktreePath: string;
	    docCount: number;
	    mtime: number;
	
	    static createFrom(source: any = {}) {
	        return new RepoActivity(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.project = source["project"];
	        this.worktreePath = source["worktreePath"];
	        this.docCount = source["docCount"];
	        this.mtime = source["mtime"];
	    }
	}
	export class SessionFacetCounts {
	    byProject: Record<string, number>;
	    byProvider: Record<string, number>;
	    byDirType: Record<string, number>;
	    byTopic: Record<string, number>;
	    projectLast: Record<string, string>;
	
	    static createFrom(source: any = {}) {
	        return new SessionFacetCounts(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.byProject = source["byProject"];
	        this.byProvider = source["byProvider"];
	        this.byDirType = source["byDirType"];
	        this.byTopic = source["byTopic"];
	        this.projectLast = source["projectLast"];
	    }
	}
	export class SessionFilter {
	    project?: string;
	    provider?: string;
	    dirType?: string;
	    topic?: string;
	    since?: string;
	    until?: string;
	
	    static createFrom(source: any = {}) {
	        return new SessionFilter(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.project = source["project"];
	        this.provider = source["provider"];
	        this.dirType = source["dirType"];
	        this.topic = source["topic"];
	        this.since = source["since"];
	        this.until = source["until"];
	    }
	}
	export class SessionHubData {
	    sessionId: string;
	    provider?: string;
	    model?: string;
	    topic?: string;
	    project?: string;
	    cwd?: string;
	    resume?: string;
	    link: string;
	    bundle?: hub.Bundle;
	    bundleError?: string;
	    links: hub.Link[];
	    agents: hub.Agent[];
	    calls: number;
	    errors: number;
	
	    static createFrom(source: any = {}) {
	        return new SessionHubData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.provider = source["provider"];
	        this.model = source["model"];
	        this.topic = source["topic"];
	        this.project = source["project"];
	        this.cwd = source["cwd"];
	        this.resume = source["resume"];
	        this.link = source["link"];
	        this.bundle = this.convertValues(source["bundle"], hub.Bundle);
	        this.bundleError = source["bundleError"];
	        this.links = this.convertValues(source["links"], hub.Link);
	        this.agents = this.convertValues(source["agents"], hub.Agent);
	        this.calls = source["calls"];
	        this.errors = source["errors"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SessionReportsData {
	    reports: sessions.Report[];
	    clearedFrom?: string;
	
	    static createFrom(source: any = {}) {
	        return new SessionReportsData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.reports = this.convertValues(source["reports"], sessions.Report);
	        this.clearedFrom = source["clearedFrom"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SparklinePoint {
	    day: string;
	    count: number;
	
	    static createFrom(source: any = {}) {
	        return new SparklinePoint(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.day = source["day"];
	        this.count = source["count"];
	    }
	}
	export class ToolUseFilter {
	    query?: string;
	    toolName?: string;
	    project?: string;
	    provider?: string;
	    useFTSPre?: boolean;
	    since?: string;
	    until?: string;
	    limit?: number;
	    errorsOnly?: boolean;
	    starredOnly?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ToolUseFilter(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.query = source["query"];
	        this.toolName = source["toolName"];
	        this.project = source["project"];
	        this.provider = source["provider"];
	        this.useFTSPre = source["useFTSPre"];
	        this.since = source["since"];
	        this.until = source["until"];
	        this.limit = source["limit"];
	        this.errorsOnly = source["errorsOnly"];
	        this.starredOnly = source["starredOnly"];
	    }
	}
	export class ToolUseHit {
	    sessionPath: string;
	    sessionId: string;
	    project?: string;
	    provider?: string;
	    timestamp?: string;
	    turnIndex: number;
	    toolName: string;
	    inputSummary: string;
	    inputJSON: string;
	    output?: string;
	    outputClip?: string;
	    isError?: boolean;
	    agentId?: string;
	    link?: string;
	    starred?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ToolUseHit(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionPath = source["sessionPath"];
	        this.sessionId = source["sessionId"];
	        this.project = source["project"];
	        this.provider = source["provider"];
	        this.timestamp = source["timestamp"];
	        this.turnIndex = source["turnIndex"];
	        this.toolName = source["toolName"];
	        this.inputSummary = source["inputSummary"];
	        this.inputJSON = source["inputJSON"];
	        this.output = source["output"];
	        this.outputClip = source["outputClip"];
	        this.isError = source["isError"];
	        this.agentId = source["agentId"];
	        this.link = source["link"];
	        this.starred = source["starred"];
	    }
	}
	export class UploadResult {
	    written: string[];
	    conflicts: string[];
	    skipped: string[];
	
	    static createFrom(source: any = {}) {
	        return new UploadResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.written = source["written"];
	        this.conflicts = source["conflicts"];
	        this.skipped = source["skipped"];
	    }
	}
	export class WsNode {
	    ws: string;
	    rel: string;
	    dir: boolean;
	    size: number;
	    mtime: number;
	    indexed: boolean;
	    sessionId: string;
	
	    static createFrom(source: any = {}) {
	        return new WsNode(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ws = source["ws"];
	        this.rel = source["rel"];
	        this.dir = source["dir"];
	        this.size = source["size"];
	        this.mtime = source["mtime"];
	        this.indexed = source["indexed"];
	        this.sessionId = source["sessionId"];
	    }
	}
	export class WsWorkspace {
	    dir: string;
	    label: string;
	    dead: boolean;
	    files: number;
	    mtime: number;
	    activeFeature: string;
	    features: Record<string, string>;
	
	    static createFrom(source: any = {}) {
	        return new WsWorkspace(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.dir = source["dir"];
	        this.label = source["label"];
	        this.dead = source["dead"];
	        this.files = source["files"];
	        this.mtime = source["mtime"];
	        this.activeFeature = source["activeFeature"];
	        this.features = source["features"];
	    }
	}
	export class WsProject {
	    name: string;
	    root: string;
	    kind: string;
	    flat: boolean;
	    mtime: number;
	    workspaces: WsWorkspace[];
	
	    static createFrom(source: any = {}) {
	        return new WsProject(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.root = source["root"];
	        this.kind = source["kind"];
	        this.flat = source["flat"];
	        this.mtime = source["mtime"];
	        this.workspaces = this.convertValues(source["workspaces"], WsWorkspace);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace project {
	
	export class Deleted {
	    liveDocs: number;
	    artifacts: number;
	    embeddings: number;
	    accessRows: number;
	    archiveDocs: number;
	
	    static createFrom(source: any = {}) {
	        return new Deleted(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.liveDocs = source["liveDocs"];
	        this.artifacts = source["artifacts"];
	        this.embeddings = source["embeddings"];
	        this.accessRows = source["accessRows"];
	        this.archiveDocs = source["archiveDocs"];
	    }
	}

}

export namespace prune {
	
	export class Band {
	    days: number;
	    docs: number;
	    bytes: number;
	
	    static createFrom(source: any = {}) {
	        return new Band(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.days = source["days"];
	        this.docs = source["docs"];
	        this.bytes = source["bytes"];
	    }
	}
	export class Bucket {
	    repo: string;
	    bands: Band[];
	    oldest: number;
	    newest: number;
	
	    static createFrom(source: any = {}) {
	        return new Bucket(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.repo = source["repo"];
	        this.bands = this.convertValues(source["bands"], Band);
	        this.oldest = source["oldest"];
	        this.newest = source["newest"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Options {
	    repos: string[];
	    olderThan: string;
	    vacuum: boolean;
	    db: string;
	    vacuumOnly: boolean;
	    stopDaemon: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Options(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.repos = source["repos"];
	        this.olderThan = source["olderThan"];
	        this.vacuum = source["vacuum"];
	        this.db = source["db"];
	        this.vacuumOnly = source["vacuumOnly"];
	        this.stopDaemon = source["stopDaemon"];
	    }
	}

}

export namespace search {
	
	export class Hit {
	    score: number;
	    source: string;
	    project: string;
	    timestamp?: string;
	    dir_type?: string;
	    feature?: string;
	    filepath: string;
	    filename: string;
	    is_latest?: boolean;
	    source_type?: string;
	    session_id?: string;
	    cwd?: string;
	    topic?: string;
	    provider?: string;
	    model?: string;
	    snippet?: string;
	
	    static createFrom(source: any = {}) {
	        return new Hit(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.score = source["score"];
	        this.source = source["source"];
	        this.project = source["project"];
	        this.timestamp = source["timestamp"];
	        this.dir_type = source["dir_type"];
	        this.feature = source["feature"];
	        this.filepath = source["filepath"];
	        this.filename = source["filename"];
	        this.is_latest = source["is_latest"];
	        this.source_type = source["source_type"];
	        this.session_id = source["session_id"];
	        this.cwd = source["cwd"];
	        this.topic = source["topic"];
	        this.provider = source["provider"];
	        this.model = source["model"];
	        this.snippet = source["snippet"];
	    }
	}
	export class HybridResult {
	    artifact: artifacts.Artifact;
	    score: number;
	    fts_score: number;
	    vector_score: number;
	    recency_score: number;
	    access_score: number;
	    chunk_ord: number;
	    passage?: string;
	
	    static createFrom(source: any = {}) {
	        return new HybridResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.artifact = this.convertValues(source["artifact"], artifacts.Artifact);
	        this.score = source["score"];
	        this.fts_score = source["fts_score"];
	        this.vector_score = source["vector_score"];
	        this.recency_score = source["recency_score"];
	        this.access_score = source["access_score"];
	        this.chunk_ord = source["chunk_ord"];
	        this.passage = source["passage"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Params {
	    Query: string;
	    Project: string;
	    DirType: string;
	    SourceType: string;
	    Provider: string;
	    Feature: string;
	    Latest: boolean;
	    LiveOnly: boolean;
	    ArchiveOnly: boolean;
	    Since: string;
	    Until: string;
	    Limit: number;
	    IncludeFull: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Params(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Query = source["Query"];
	        this.Project = source["Project"];
	        this.DirType = source["DirType"];
	        this.SourceType = source["SourceType"];
	        this.Provider = source["Provider"];
	        this.Feature = source["Feature"];
	        this.Latest = source["Latest"];
	        this.LiveOnly = source["LiveOnly"];
	        this.ArchiveOnly = source["ArchiveOnly"];
	        this.Since = source["Since"];
	        this.Until = source["Until"];
	        this.Limit = source["Limit"];
	        this.IncludeFull = source["IncludeFull"];
	    }
	}

}

export namespace sessions {
	
	export class Report {
	    timestamp: string;
	    prompt: string;
	    text: string;
	
	    static createFrom(source: any = {}) {
	        return new Report(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.timestamp = source["timestamp"];
	        this.prompt = source["prompt"];
	        this.text = source["text"];
	    }
	}

}

