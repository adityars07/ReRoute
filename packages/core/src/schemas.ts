import { z } from "zod";

export const RouteStatusSchema = z.enum(["verified", "unverified", "stale"]);
export const RouteSourceSchema = z.enum(["auto", "manual", "import"]);
export const StepKindSchema = z.enum(["read", "search", "edit", "test", "note"]);
export const OutcomeResultSchema = z.enum(["success", "failure", "partial", "skipped"]);

export const RouteStepInputSchema = z.object({
  kind: StepKindSchema,
  target: z.string().max(240).default(""),
  summary: z.string().max(280).default(""),
  exitStatus: z.number().int().nullable().optional(),
});

export const EmbeddingsConfigSchema = z.object({
  enabled: z.boolean().default(false),
  model: z.string().min(1).default("Xenova/all-MiniLM-L6-v2"),
  weight: z.number().min(0).max(1).default(0.35),
});

export const ReRouteConfigSchema = z.object({
  minScore: z.number().min(0).max(1).default(0.35),
  maxRecallResults: z.number().int().min(1).max(20).default(3),
  sessionTtlHours: z.number().min(1).max(720).default(24),
  maxSessionEvents: z.number().int().min(10).max(2000).default(250),
  maxStepsPerRoute: z.number().int().min(1).max(200).default(40),
  autoSave: z.boolean().default(true),
  embeddings: EmbeddingsConfigSchema.default({
    enabled: false,
    model: "Xenova/all-MiniLM-L6-v2",
    weight: 0.35,
  }),
  extraTestPatterns: z.array(z.string().min(1)).default([]),
});

export const ExportRouteSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  title: z.string().min(1).max(140),
  problemSummary: z.string().max(600).default(""),
  errorSignature: z.string().max(240).default(""),
  repoKey: z.string().max(64).default("global"),
  status: RouteStatusSchema.default("unverified"),
  source: RouteSourceSchema.default("import"),
  agent: z.string().max(64).default("import"),
  testCommandLabel: z.string().max(120).default(""),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  steps: z.array(RouteStepInputSchema).default([]),
});

export const ExportBundleSchema = z.object({
  format: z.literal("reroute-export"),
  version: z.literal(1),
  exportedAt: z.string(),
  routes: z.array(ExportRouteSchema),
});

export const RecordOutcomeInputSchema = z.object({
  routeId: z.string().min(1).max(64),
  result: OutcomeResultSchema,
  sessionId: z.string().max(128).nullable().optional(),
  toolCallsSavedEstimate: z.number().int().min(0).max(200).default(0),
});
