/** Tiny Matroska files for tests, and synthetic cue timelines and SRT files to go with them. */

import { writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface MkvTrackSpec {
  number: number;
  /** Matroska TrackType: 1 video, 2 audio, 17 subtitle (default). */
  type?: number;
  codec: string;
  language?: string;
  bcp47?: string;
  name?: string;
  forced?: boolean;
  default?: boolean;
  compression?: { algo: number; settings?: Uint8Array };
}

export interface MkvBlockSpec {
  track: number;
  /** In timestamp ticks (milliseconds with the default scale). */
  time: number;
  data?: Uint8Array;
  /** Write a BlockGroup (with a BlockDuration) instead of a SimpleBlock. */
  group?: boolean;
  laced?: boolean;
}

export interface MkvSpec {
  docType?: string;
  /** Nanoseconds per tick; Matroska's default is 1 000 000 (1 ms). */
  timestampScale?: number;
  tracks: MkvTrackSpec[];
  blocks: MkvBlockSpec[];
  /** Ticks per cluster (each block's time relative to its cluster must fit in 16 bits). */
  clusterTicks?: number;
  /** Write Segment and Clusters with unknown sizes, as live recorders do. */
  unknownSizes?: boolean;
}

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

function idBytes(id: number): Uint8Array {
  const bytes: number[] = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) bytes.unshift(v % 256);
  return new Uint8Array(bytes);
}

function sizeBytes(size: number): Uint8Array {
  for (let len = 1; len <= 8; len++) {
    if (size < 2 ** (7 * len) - 1) {
      const bytes = new Uint8Array(len);
      let v = size;
      for (let i = len - 1; i >= 0; i--) {
        bytes[i] = v % 256;
        v = Math.floor(v / 256);
      }
      bytes[0]! |= 0x80 >> (len - 1);
      return bytes;
    }
  }
  throw new Error("size too large");
}

const UNKNOWN_SIZE = new Uint8Array([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);

const el = (id: number, ...data: Uint8Array[]) => {
  const body = concat(data);
  return concat([idBytes(id), sizeBytes(body.length), body]);
};
const unknownEl = (id: number, ...data: Uint8Array[]) => concat([idBytes(id), UNKNOWN_SIZE, ...data]);

function uintBytes(v: number): Uint8Array {
  const bytes: number[] = [];
  for (let x = v; x > 0; x = Math.floor(x / 256)) bytes.unshift(x % 256);
  return new Uint8Array(bytes.length ? bytes : [0]);
}
const uintEl = (id: number, v: number) => el(id, uintBytes(v));
const strEl = (id: number, s: string) => el(id, new TextEncoder().encode(s));

function trackEntry(t: MkvTrackSpec): Uint8Array {
  const parts = [uintEl(0xd7, t.number), uintEl(0x83, t.type ?? 17), strEl(0x86, t.codec)];
  if (t.language) parts.push(strEl(0x22b59c, t.language));
  if (t.bcp47) parts.push(strEl(0x22b59d, t.bcp47));
  if (t.name) parts.push(strEl(0x536e, t.name));
  if (t.forced !== undefined) parts.push(uintEl(0x55aa, t.forced ? 1 : 0));
  if (t.default !== undefined) parts.push(uintEl(0x88, t.default ? 1 : 0));
  if (t.compression) {
    const comp = [uintEl(0x4254, t.compression.algo)];
    if (t.compression.settings) comp.push(el(0x4255, t.compression.settings));
    parts.push(el(0x6d80, el(0x6240, el(0x5034, ...comp))));
  }
  return el(0xae, ...parts);
}

function block(b: MkvBlockSpec, clusterTime: number, simple: boolean): Uint8Array {
  const rel = b.time - clusterTime;
  const flags = (simple ? 0x80 : 0) | (b.laced ? 0x02 : 0);
  const header = new Uint8Array([0x80 | b.track, (rel >> 8) & 0xff, rel & 0xff, flags]);
  return concat([header, b.data ?? new TextEncoder().encode("Line")]);
}

/** The bytes of an MKV file with these tracks and blocks (blocks are sorted by time). */
export function buildMkv(spec: MkvSpec): Uint8Array {
  const clusterTicks = spec.clusterTicks ?? 30_000;
  const header = el(0x1a45dfa3, uintEl(0x4286, 1), strEl(0x4282, spec.docType ?? "matroska"));
  const info = el(0x1549a966, uintEl(0x2ad7b1, spec.timestampScale ?? 1_000_000), strEl(0x4d80, "subs tests"));
  const tracks = el(0x1654ae6b, ...spec.tracks.map(trackEntry));
  const voidEl = el(0xec, new Uint8Array(5));

  const clusters: Uint8Array[] = [];
  const byCluster = new Map<number, MkvBlockSpec[]>();
  for (const b of spec.blocks.toSorted((x, y) => x.time - y.time)) {
    const i = Math.floor(b.time / clusterTicks);
    byCluster.set(i, [...(byCluster.get(i) ?? []), b]);
  }
  for (const [i, blocks] of byCluster) {
    const time = i * clusterTicks;
    const children = [
      uintEl(0xe7, time),
      ...blocks.map((b) =>
        b.group ? el(0xa0, el(0xa1, block(b, time, false)), uintEl(0x9b, 1500)) : el(0xa3, block(b, time, true)),
      ),
    ];
    clusters.push(spec.unknownSizes ? unknownEl(0x1f43b675, ...children) : el(0x1f43b675, ...children));
  }
  const body = [voidEl, info, tracks, ...clusters, el(0x1254c367, el(0x7373))];
  return concat([header, spec.unknownSizes ? unknownEl(0x18538067, ...body) : el(0x18538067, ...body)]);
}

export async function makeMkv(dir: string, name: string, spec: MkvSpec): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, buildMkv(spec));
  return path;
}

/** Deterministic cue start times (ms): `count` cues with gaps of 1–8 s, from `from`. */
export function cueTimes(count: number, seed = 1, from = 60_000): number[] {
  const times: number[] = [];
  let x = seed;
  let t = from;
  for (let i = 0; i < count; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    t += 1000 + ((x >>> 8) % 7000);
    times.push(t);
  }
  return times;
}

const p = (n: number, w = 2) => String(n).padStart(w, "0");

const time = (ms: number) => {
  const t = Math.max(0, Math.round(ms));
  return `${p(Math.floor(t / 3_600_000))}:${p(Math.floor((t % 3_600_000) / 60_000))}:${p(Math.floor((t % 60_000) / 1000))},${p(t % 1000, 3)}`;
};

/** SRT text with one cue per start (each 1.5 s long), numbered lines as the text. */
export function srtText(starts: number[], eol = "\n"): string {
  return starts
    .map((s, i) => [String(i + 1), `${time(s)} --> ${time(s + 1500)}`, `Line ${i + 1}`, ""].join(eol))
    .join(eol);
}
