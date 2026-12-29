export interface RouteStep {
  id: number;
  seq: number;
  kind: "read" | "search" | "edit" | "test" | "note";
  target: string;
  summary: string;
  exitStatus: number | null;
}

export interface OutcomeRecord {
  id: number;
  routeId: string;
  sessionId: string | null;
  result: "success" | "failure" | "partial" | "skipped";
  toolCallsSavedEstimate: number;
  createdAt: string;
}

export interface RouteItem {
  id: string;
  title: string;
  problemSummary: string;
  errorSignature: string;
  repoKey: string;
  status: "verified" | "unverified" | "stale";
  source: "auto" | "manual" | "import";
  agent: string;
  testCommandLabel: string;
  createdAt: string;
  updatedAt: string;
  useCount: number;
  successCount: number;
  failureCount: number;
  confidence: number;
  score?: number;
  steps?: RouteStep[];
  outcomes?: OutcomeRecord[];
}

export interface StatsData {
  totalRoutes: number;
  verifiedRoutes: number;
  unverifiedRoutes: number;
  staleRoutes: number;
  totalUses: number;
  totalSuccesses: number;
  totalFailures: number;
  estimatedToolCallsSaved: number;
  activeSessions: number;
}

export interface AgentCheck {
  adapter: string;
  displayName: string;
  supportMode: "automatic" | "mcp" | "manual";
  liveTested: boolean;
  detected: boolean;
  hooksInstalled: boolean;
  mcpConfigured: boolean;
  configPath: string | null;
  docsUrl: string;
  initCommand: string;
  issues: string[];
}

export interface ReRouteConfigDto {
  minScore: number;
  maxRecallResults: number;
  sessionTtlHours: number;
  maxSessionEvents: number;
  maxStepsPerRoute: number;
  autoSave: boolean;
  embeddings: { enabled: boolean; model: string; weight: number };
  extraTestPatterns: string[];
}

export async function fetchStats(): Promise<StatsData> {
  const res = await fetch("/api/stats");
  if (!res.ok) throw new Error("Failed to load stats");
  return (await res.json()) as StatsData;
}

export async function fetchRoutes(q: string, status: string): Promise<RouteItem[]> {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (status) params.set("status", status);
  const res = await fetch(`/api/routes?${params.toString()}`);
  if (!res.ok) throw new Error("Failed to load routes");
  const data = (await res.json()) as { routes: RouteItem[] };
  return data.routes;
}

export async function fetchRouteDetail(id: string): Promise<RouteItem> {
  const res = await fetch(`/api/routes/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error("Route not found");
  return (await res.json()) as RouteItem;
}

export async function deleteRoute(id: string): Promise<void> {
  const res = await fetch(`/api/routes/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { "X-ReRoute-Local": "1" },
  });
  if (!res.ok) throw new Error("Failed to delete route");
}

export async function deleteAllRoutes(): Promise<number> {
  const res = await fetch("/api/routes", {
    method: "DELETE",
    headers: { "X-ReRoute-Local": "1" },
  });
  if (!res.ok) throw new Error("Failed to delete routes");
  const data = (await res.json()) as { deleted: number };
  return data.deleted;
}

export interface MetaInfo {
  dataDir: string;
  configPath: string;
}

export async function fetchMeta(): Promise<MetaInfo> {
  const res = await fetch("/api/meta");
  if (!res.ok) throw new Error("Failed to load metadata");
  return (await res.json()) as MetaInfo;
}

export async function fetchAgents(): Promise<AgentCheck[]> {
  const res = await fetch("/api/agents");
  if (!res.ok) throw new Error("Failed to load agents");
  const data = (await res.json()) as { agents: AgentCheck[] };
  return data.agents;
}

export async function fetchSettings(): Promise<ReRouteConfigDto> {
  const res = await fetch("/api/settings");
  if (!res.ok) throw new Error("Failed to load settings");
  return (await res.json()) as ReRouteConfigDto;
}

export async function saveSettings(config: ReRouteConfigDto): Promise<ReRouteConfigDto> {
  const res = await fetch("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-ReRoute-Local": "1" },
    body: JSON.stringify(config),
  });
  if (!res.ok) throw new Error("Failed to save settings");
  return (await res.json()) as ReRouteConfigDto;
}
