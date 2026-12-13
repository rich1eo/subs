/**
 * The subtitle tracks inside a Matroska (MKV, WebM) file and the time of each of their cues.
 *
 * Only element headers and subtitle blocks are read, so a 20 GB film is scanned in seconds; the
 * video and audio data are skipped. Subtitle text is never decoded: `sync` needs only the times.
 * Format reference: RFC 9559 (Matroska) and RFC 8794 (EBML).
 */

import { open } from "node:fs/promises";
import { inflateSync } from "node:zlib";

import { SubsError } from "../errors";

export interface SubtitleTrack {
  /** The track's number in the file (Matroska TrackNumber). */
  number: number;
  /** Codec ID, e.g. "S_TEXT/UTF8", "S_TEXT/ASS", "S_HDMV/PGS". */
  codec: string;
  /** "text" (SRT, ASS, WebVTT, ...) or "image" (PGS, VobSub): image tracks still have exact times. */
  kind: "text" | "image";
  /** Language: the BCP 47 tag when the file has one, otherwise the ISO 639-2 code ("eng" by default). */
  language: string;
  name: string;
  forced: boolean;
  default: boolean;
  /** Cue start times in milliseconds, in file order. */
  starts: number[];
}

const ID = {
  EBML: 0x1a45dfa3,
  DocType: 0x4282,
  Segment: 0x18538067,
  Info: 0x1549a966,
  TimestampScale: 0x2ad7b1,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackNumber: 0xd7,
  TrackType: 0x83,
  CodecID: 0x86,
  Language: 0x22b59c,
  LanguageBCP47: 0x22b59d,
  Name: 0x536e,
  FlagDefault: 0x88,
  FlagForced: 0x55aa,
  ContentEncodings: 0x6d80,
  ContentEncoding: 0x6240,
  ContentCompression: 0x5034,
  ContentCompAlgo: 0x4254,
  ContentCompSettings: 0x4255,
  Cluster: 0x1f43b675,
  Timestamp: 0xe7,
  SimpleBlock: 0xa3,
  BlockGroup: 0xa0,
  Block: 0xa1,
} as const;

/** Elements that can follow a Cluster at the Segment level: where a Cluster of unknown size ends. */
const SEGMENT_LEVEL = new Set([
  0x114d9b74, // SeekHead
  ID.Info,
  ID.Tracks,
  ID.Cluster,
  0x1c53bb6b, // Cues
  0x1941a469, // Attachments
  0x1043a770, // Chapters
  0x1254c367, // Tags
]);

const TRACK_TYPE_SUBTITLE = 17;
const TEXT_CODEC = /^S_TEXT\//;

const invalid = (path: string, why: string) => new SubsError(`${path} is not a readable MKV file (${why}).`, "failed");

interface Header {
  id: number;
  /** Data size; null when the size is unknown (allowed for Segment and Cluster). */
  size: number | null;
  /** Length of the ID and size fields together. */
  length: number;
}

interface TrackSetup {
  track: SubtitleTrack;
  /** Zlib (0) or header stripping (3), needed to look inside PGS blocks. */
  compression: { algo: number; settings: Uint8Array } | null;
}

/** Positional reads through a small buffer: element headers are tiny and often close together. */
class Reader {
  private buf = new Uint8Array(0);
  private bufPos = 0;
  constructor(
    private readonly fh: Awaited<ReturnType<typeof open>>,
    readonly size: number,
  ) {}

  async bytes(pos: number, length: number): Promise<Uint8Array> {
    if (pos < this.bufPos || pos + length > this.bufPos + this.buf.length) {
      const want = Math.max(length, 4096);
      const buf = new Uint8Array(Math.min(want, Math.max(0, this.size - pos)));
      const { bytesRead } = await this.fh.read(buf, 0, buf.length, pos);
      this.buf = buf.subarray(0, bytesRead);
      this.bufPos = pos;
    }
    const start = pos - this.bufPos;
    return this.buf.subarray(start, Math.min(start + length, this.buf.length));
  }
}

/** All subtitle tracks of an MKV/WebM file with their cue start times. Throws SubsError for other files. */
export async function readSubtitleTracks(path: string): Promise<SubtitleTrack[]> {
  const fh = await open(path, "r").catch(() => {
    throw new SubsError(`Can't open ${path}.`, "invalid_input");
  });
  try {
    return await scan(new Reader(fh, (await fh.stat()).size), path);
  } finally {
    await fh.close();
  }
}

async function scan(r: Reader, path: string): Promise<SubtitleTrack[]> {
  const fail = (why: string) => invalid(path, why);

  async function header(pos: number, end: number): Promise<Header> {
    const b = await r.bytes(pos, 12);
    if (b.length < 2) throw fail("it ends in the middle of an element");
    const idLength = Math.clz32(b[0]!) - 23;
    if (idLength < 1 || idLength > 4) throw fail(`bad element ID at byte ${pos}`);
    let id = 0;
    for (let i = 0; i < idLength; i++) id = id * 256 + b[i]!;
    const first = b[idLength];
    if (first === undefined) throw fail("it ends in the middle of an element");
    const sizeLength = Math.clz32(first) - 23;
    if (sizeLength < 1 || sizeLength > 8 || idLength + sizeLength > b.length)
      throw fail(`bad element size at byte ${pos}`);
    let size = first & (0xff >> sizeLength);
    let unknown = size === 0xff >> sizeLength;
    for (let i = 1; i < sizeLength; i++) {
      const byte = b[idLength + i]!;
      if (byte !== 0xff) unknown = false;
      size = size * 256 + byte;
    }
    const length = idLength + sizeLength;
    if (!unknown && pos + length + size > end) throw fail(`an element at byte ${pos} runs past its end`);
    return { id, size: unknown ? null : size, length };
  }

  async function uint(pos: number, size: number): Promise<number> {
    if (size > 8) throw fail(`an integer at byte ${pos} is too long`);
    let v = 0;
    for (const byte of await r.bytes(pos, size)) v = v * 256 + byte;
    return v;
  }

  const text = async (pos: number, size: number) =>
    new TextDecoder().decode(await r.bytes(pos, size)).replace(/\0+$/, "");

  /** Calls `fn` for each child of the element whose data spans [start, end). */
  async function children(start: number, end: number, fn: (h: Header, data: number) => Promise<void>) {
    for (let pos = start; pos < end;) {
      const h = await header(pos, end);
      if (h.size === null) throw fail(`an element of unknown size at byte ${pos}`);
      await fn(h, pos + h.length);
      pos += h.length + h.size;
    }
  }

  // EBML header: the file must say it is Matroska or WebM.
  const ebml = await header(0, r.size);
  if (ebml.id !== ID.EBML || ebml.size === null) throw fail("no EBML header");
  let docType = "matroska";
  await children(ebml.length, ebml.length + ebml.size, async (h, data) => {
    if (h.id === ID.DocType) docType = await text(data, h.size!);
  });
  if (docType !== "matroska" && docType !== "webm") throw fail(`document type "${docType}"`);

  const segPos = ebml.length + ebml.size;
  const seg = await header(segPos, r.size);
  if (seg.id !== ID.Segment) throw fail("no Segment");
  const segStart = segPos + seg.length;
  const segEnd = seg.size === null ? r.size : segStart + seg.size;

  let scale = 1_000_000; // nanoseconds per timestamp tick
  const tracks = new Map<number, TrackSetup>();
  let sawTracks = false;

  async function readTrackEntry(start: number, end: number) {
    let type = 0;
    const t: SubtitleTrack = {
      number: 0,
      codec: "",
      kind: "text",
      language: "eng",
      name: "",
      forced: false,
      default: true,
      starts: [],
    };
    let bcp47: string | null = null;
    let compression: TrackSetup["compression"] = null;
    await children(start, end, async (h, data) => {
      const size = h.size!;
      if (h.id === ID.TrackNumber) t.number = await uint(data, size);
      else if (h.id === ID.TrackType) type = await uint(data, size);
      else if (h.id === ID.CodecID) t.codec = await text(data, size);
      else if (h.id === ID.Language) t.language = await text(data, size);
      else if (h.id === ID.LanguageBCP47) bcp47 = await text(data, size);
      else if (h.id === ID.Name) t.name = await text(data, size);
      else if (h.id === ID.FlagDefault) t.default = (await uint(data, size)) === 1;
      else if (h.id === ID.FlagForced) t.forced = (await uint(data, size)) === 1;
      else if (h.id === ID.ContentEncodings) compression = await readCompression(data, data + size);
    });
    if (type !== TRACK_TYPE_SUBTITLE || t.number === 0) return;
    if (bcp47) t.language = bcp47;
    t.kind = TEXT_CODEC.test(t.codec) ? "text" : "image";
    tracks.set(t.number, { track: t, compression });
  }

  async function readCompression(start: number, end: number): Promise<TrackSetup["compression"]> {
    let found: TrackSetup["compression"] = null;
    await children(start, end, async (enc, encData) => {
      if (enc.id !== ID.ContentEncoding) return;
      await children(encData, encData + enc.size!, async (c, cData) => {
        if (c.id !== ID.ContentCompression) return;
        let algo = 0;
        let settings = new Uint8Array(0);
        await children(cData, cData + c.size!, async (s, sData) => {
          if (s.id === ID.ContentCompAlgo) algo = await uint(sData, s.size!);
          else if (s.id === ID.ContentCompSettings) settings = new Uint8Array(await r.bytes(sData, s.size!));
        });
        found = { algo, settings };
      });
    });
    return found;
  }

  /** A Block or SimpleBlock: track number, then a 16-bit timestamp relative to the cluster's. */
  async function readBlock(pos: number, size: number, clusterTime: number) {
    const b = await r.bytes(pos, Math.min(size, 12));
    const numLength = Math.clz32(b[0] ?? 0) - 23;
    if (numLength < 1 || numLength > 8 || b.length < numLength + 3) throw fail(`bad block at byte ${pos}`);
    let number = b[0]! & (0xff >> numLength);
    for (let i = 1; i < numLength; i++) number = number * 256 + b[i]!;
    const setup = tracks.get(number);
    if (!setup) return;
    const relative = (((b[numLength]! << 8) | b[numLength + 1]!) << 16) >> 16; // signed 16-bit
    const lacing = (b[numLength + 2]! >> 1) & 3;
    const dataPos = pos + numLength + 3;
    const dataSize = size - numLength - 3;
    if (lacing !== 0 || dataSize <= 0) return; // laced or empty subtitle blocks carry no single cue
    const start = Math.round(((clusterTime + relative) * scale) / 1e6);
    if (setup.track.codec === "S_HDMV/PGS") {
      // A PGS display set either shows a picture (a cue starts) or clears the screen (it ends).
      if (await pgsClears(setup, dataPos, dataSize)) return;
    }
    setup.track.starts.push(start);
  }

  /** True when this PGS display set has no composition objects: it clears the screen. */
  async function pgsClears(setup: TrackSetup, pos: number, size: number): Promise<boolean> {
    const c = setup.compression;
    let data: Uint8Array;
    if (c?.algo === 0) {
      try {
        data = inflateSync(await r.bytes(pos, size));
      } catch {
        return false;
      }
    } else {
      const raw = await r.bytes(pos, Math.min(size, 16));
      data = c?.algo === 3 ? new Uint8Array([...c.settings, ...raw]) : raw;
    }
    // Segment: type (0x16 = presentation composition), 2-byte length, then 10 bytes before the object count.
    return data[0] === 0x16 && data.length > 13 && data[13] === 0;
  }

  async function readCluster(start: number, end: number, unknownSize: boolean): Promise<number> {
    let time = 0;
    let pos = start;
    while (pos < end) {
      const h = await header(pos, end);
      if (unknownSize && SEGMENT_LEVEL.has(h.id)) return pos;
      if (h.size === null) throw fail(`an element of unknown size at byte ${pos}`);
      const data = pos + h.length;
      if (h.id === ID.Timestamp) time = await uint(data, h.size);
      else if (h.id === ID.SimpleBlock) await readBlock(data, h.size, time);
      else if (h.id === ID.BlockGroup) {
        await children(data, data + h.size, async (g, gData) => {
          if (g.id === ID.Block) await readBlock(gData, g.size!, time);
        });
      }
      pos = data + h.size;
    }
    return end;
  }

  for (let pos = segStart; pos < segEnd;) {
    const h = await header(pos, segEnd);
    const data = pos + h.length;
    if (h.id === ID.Cluster) {
      if (!sawTracks) throw fail("clusters before the track list");
      if (tracks.size === 0) break; // nothing to collect
      pos = await readCluster(data, h.size === null ? segEnd : data + h.size, h.size === null);
      continue;
    }
    if (h.size === null) throw fail(`an element of unknown size at byte ${pos}`);
    if (h.id === ID.Info) {
      await children(data, data + h.size, async (c, cData) => {
        if (c.id === ID.TimestampScale) scale = await uint(cData, c.size!);
      });
    } else if (h.id === ID.Tracks) {
      sawTracks = true;
      await children(data, data + h.size, async (c, cData) => {
        if (c.id === ID.TrackEntry) await readTrackEntry(cData, cData + c.size!);
      });
    }
    pos = data + h.size;
  }
  if (!sawTracks) throw fail("no track list");
  return [...tracks.values()].map((s) => s.track);
}
