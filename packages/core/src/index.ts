export { loadConfig, saveConfig, DEFAULT_CONFIG } from "./config.js";
export { CaptureService, isSessionVerifiedForAutoSave } from "./capture.js";
export type { CaptureResult, FinalizeResult } from "./capture.js";
export { ReRouteError, debugLog, isDebugEnabled, runNonBlocking } from "./errors.js";
export {
  cosineSimilarity,
  decodeVector,
  encodeVector,
  trigramSimilarity,
} from "./matching/cosine.js";
export { createOptionalEmbeddingProvider } from "./matching/embeddings.js";
export type { EmbeddingProvider } from "./matching/embeddings.js";
export {
  buildFtsQuery,
  computeTokenOverlap,
  normalizeBm25,
  tokenize,
} from "./matching/keyword.js";
export { RouteMatcher } from "./matching/matcher.js";
export {
  computeRepoKey,
  findGitRoot,
  findRepoRoot,
  getConfigPath,
  getDataDir,
  getDbPath,
  getGlobalDataDir,
  getGlobalDbPath,
  normalizeRelativePath,
} from "./paths.js";
export {
  containsForbiddenContentKey,
  extractErrorSignature,
  redactSecrets,
  sanitizeText,
} from "./redaction.js";
export {
  EmbeddingsConfigSchema,
  ExportBundleSchema,
  ExportRouteSchema,
  OutcomeResultSchema,
  ReRouteConfigSchema,
  RecordOutcomeInputSchema,
  RouteSourceSchema,
  RouteStatusSchema,
  RouteStepInputSchema,
  StepKindSchema,
} from "./schemas.js";
export { checkFts5Support, openDatabase } from "./storage/db.js";
export type { DatabaseHandle, OpenDatabaseOptions, SqliteDatabase } from "./storage/db.js";
export { MIGRATIONS, runMigrations } from "./storage/migrations.js";
export { RouteRepository } from "./storage/route-repo.js";
export type { ListRoutesFilter } from "./storage/route-repo.js";
export { SessionRepository } from "./storage/session-repo.js";
export { buildCommandLabel, detectTestCommand } from "./test-detector.js";
export type { TestDetectionResult } from "./test-detector.js";
export { buildExportBundle, importExportBundle } from "./transfer.js";
export type { ImportSummary } from "./transfer.js";
export type * from "./types.js";
