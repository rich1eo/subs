/** Test helpers shared by the core and CLI tests (imported as "@subs/core/testing"). */

export { fakeProvider } from "./fake-provider";
export { makeVideo, tempDir } from "./files";
export { buildMkv, cueTimes, makeMkv, type MkvBlockSpec, type MkvSpec, type MkvTrackSpec, srtText } from "./mkv";
export { SRT, type SubOpts, subRecord } from "./fixtures";
export { untouchableSecrets } from "./secrets";
export { type Call, type MockState, mockApi } from "./mock-api";
