import { describe, expect, test } from "bun:test";

import iconv from "iconv-lite";

import { SRT } from "../../testing";
import { decodeSubtitle, processSubtitle, stripTags } from "../encoding";

describe("subtitle files", () => {
  const bytes = new TextEncoder().encode(SRT);

  test("by default the bytes are left exactly as downloaded", () => {
    const p = processSubtitle(bytes, { encoding: "keep", stripTags: false });
    expect(p.bytes).toBe(bytes);
    expect(p.changed).toBe(false);
  });

  test("strips formatting tags", () => {
    expect(stripTags('<i>Hello</i> <font color="#fff">x</font> {\\an8}top')).toBe("Hello x top");
  });

  test("writes UTF-8 with a BOM", () => {
    const p = processSubtitle(bytes, { encoding: "utf8-bom", stripTags: false });
    expect([...p.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(p.bytes.subarray(3))).toBe(SRT);
  });

  test("converts to and from a legacy code page", () => {
    const p = processSubtitle(bytes, { encoding: "windows-1251", stripTags: true });
    expect(p.lossy).toBe(false);
    expect(iconv.decode(Buffer.from(p.bytes), "windows-1251")).toBe(stripTags(SRT));
    const back = decodeSubtitle(p.bytes);
    expect(back.text).toBe(stripTags(SRT));
    expect(back.encoding).toBe("windows-1251");
  });

  test("flags characters the target encoding can't hold", () => {
    expect(processSubtitle(bytes, { encoding: "windows-1252", stripTags: false }).lossy).toBe(true);
  });
});
