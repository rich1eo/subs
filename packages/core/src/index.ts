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
export { ApiError } from "./providers/opensubtitles/client";

// Workflows: what a front end calls.
export {
  type Log,
  type Obtained,
  obtainRequestFor,
  obtainSubtitle,
  type OutputSettings,
  type Quota,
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
export { describeTarget, flags, type ResultView, toView } from "./workflows/view";
export { type SearchOutcome, type SearchSpec, searchSubtitles, type Tristate } from "./providers/opensubtitles/search";
export type { Ranked } from "./providers/opensubtitles/rank";

// Settings and saved secrets.
export { type Config, CONFIG_KEYS, type ConfigKey, DEFAULT_CONFIG, parseLanguageList } from "./storage/settings";
export { memoryStore, type ResolvedCredentials, SECRET, type SecretStore } from "./storage/secrets";
export type { SubtitleCache } from "./storage/cache";

// Checking user input: encodings, formats, file names.
export { isValidEncoding } from "./media/encoding";
export { extensionForFormat, sanitizeFileName, SUB_FORMATS } from "./media/naming";

// Types that appear in the signatures above.
export type { Credentials, FetchFn, OpenSubtitlesClient } from "./providers/opensubtitles/client";
