/**
 * @subs/core public API: OpenSubtitles.com search, ranking and quota-safe downloading, with
 * no terminal or UI code. Front ends (packages/cli, a future UI) import only from here.
 * Everything not listed is internal and free to change: add to this list on purpose.
 */

// Setup: one Core per process.
export { type Core, type CoreOptions, createCore } from "./create-core";
export { VERSION } from "./version";

// Errors: SubsError for what core rejects, ApiError for what OpenSubtitles answers.
export { describeError, type ErrorKind, SubsError } from "./errors";
export { ApiError } from "./providers/opensubtitles/api/errors";

// Workflows: what a front end calls.
export {
  type Obtained,
  obtainRequestFor,
  obtainSubtitle,
  type OutputSettings,
  type Services,
} from "./workflows/download";
export { type Candidates, findCandidates, isCached, subtitleTargetFor } from "./workflows/find";
export {
  type FolderItem,
  type FolderOptions,
  type FolderPlan,
  type FolderRun,
  type ItemStatus,
  planFolder,
  runFolderPlan,
} from "./workflows/folder";
export { pathExists, type Saved, saveSubtitle, writeSubtitleFile } from "./workflows/save";
export { type SearchOutcome, type SearchSpec, searchSubtitles } from "./workflows/search";
export { type SyncRequest, type SyncResult, syncSubtitle, type TrackInfo } from "./workflows/sync";
export { describeTarget, flags, type ResultView, toView } from "./workflows/view";
export type { Ranked } from "./providers/rank";

// Provider types a front end names. `Core.provider` carries the full contract (providers/provider.ts).
export type { Log, Quota, Tristate } from "./providers/provider";

// Settings and saved secrets.
export { CONFIG_KEYS, type ConfigKey, parseLanguageList } from "./storage/config-keys";
export { type Config, DEFAULT_CONFIG } from "./storage/settings";
export type { ResolvedCredentials } from "./storage/credentials";
export { memoryStore, SECRET, type SecretStore } from "./storage/secret-store";
export type { SubtitleCache } from "./storage/cache";

// Checking user input: encodings, formats, file names.
export { isValidEncoding } from "./media/encoding";
export { extensionForFormat, sanitizeFileName, SUB_FORMATS } from "./media/naming";

// Types that appear in the signatures above.
export type { Credentials } from "./providers/opensubtitles/api/auth";
export type { FetchFn, OpenSubtitlesClient } from "./providers/opensubtitles/api/client";
