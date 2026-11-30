import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bench,
  derivedParent,
  itemMatches,
  mergeUser,
  parseQuery,
  planImport,
  resumeAt,
  sha256Hex,
  sniff,
} from "./recall.ts";

describe("derived parent", () => {
  it("drops only the final segment", () => {
    assert.equal(derivedParent("M1001-poster"), "M1001");
    assert.equal(derivedParent("M1001-playable"), "M1001");
    assert.equal(derivedParent("AI-M2001-poster"), "AI-M2001");
  });
});

describe("bench", () => {
  const sample = [
    { code: "M1001", role: "plate" },
    { code: "M1001-poster", role: "poster" },
    { code: "M1001-playable", role: "playable" },
    { code: "AI-M2001", role: "loop" },
    { code: "AI-M2001-poster", role: "poster" },
    { code: "CLIENT-001", role: "client", link: null },
  ];

  it("accepts the synthetic catalog aside from the unlinked client", () => {
    const findings = bench(sample);
    assert.equal(findings.filter((row) => row.level === "error").length, 0);
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.code, "CLIENT-001");
  });

  it("does not treat a poster as the original", () => {
    const findings = bench([{ code: "M1001-poster", role: "poster" }]);
    assert.ok(findings.some((row) => row.level === "error" && row.message.includes("M1001")));
  });

  it("rejects a child suffix that does not match the role", () => {
    const findings = bench([
      { code: "M1001", role: "plate" },
      { code: "M1001-poster", role: "playable" },
    ]);
    assert.ok(findings.some((row) => row.message.includes("end in -playable")));
  });

  it("rejects a duplicated parent code", () => {
    const findings = bench([
      { code: "M1001", role: "plate" },
      { code: "M1001", role: "loop" },
      { code: "M1001-poster", role: "poster" },
    ]);
    assert.ok(findings.some((row) => row.message.includes("exactly once")));
  });

  it("can make a missing client link blocking", () => {
    const findings = bench([{ code: "CLIENT-001", role: "client", link: null }], { strictLinks: true });
    assert.equal(findings[0]?.level, "error");
  });
});

describe("search", () => {
  const item = {
    title: "Cabin tone",
    code: "SYN-TONE",
    kind: "audio",
    role: "loop",
    tags: ["starter", "tone"],
    note: "kept on this device",
    filename: "cabin-tone.wav",
    starred: true,
  };

  it("matches phrases, exclusions, fields and alternatives", () => {
    assert.equal(itemMatches(item, parseQuery('"cabin tone"')), true);
    assert.equal(itemMatches(item, parseQuery("cabin -device")), false);
    assert.equal(itemMatches(item, parseQuery("tag:tone kind:audio")), true);
    assert.equal(itemMatches(item, parseQuery("tag:missing")), false);
    assert.equal(itemMatches(item, parseQuery("code:syn-tone is:star")), true);
    assert.equal(itemMatches(item, parseQuery("flute|tone")), true);
    assert.equal(itemMatches(item, parseQuery("role:poster")), false);
  });
});

describe("resume and import plan", () => {
  it("skips a resume inside the last five seconds", () => {
    assert.equal(resumeAt(12, 0.8), 0);
    assert.equal(resumeAt(30, 0.5), 15);
    assert.equal(resumeAt(4, 0.25), 0);
  });

  it("refuses a duplicate hash and an oversized file", () => {
    assert.deepEqual(planImport(10, "abc", ["abc"]), { state: "duplicate" });
    assert.equal(planImport(10, "abcdef", []).code, "imp-abcdef");
    assert.equal(planImport(HASH_SENTINEL, "abc", []).state, "too-big");
  });
});

const HASH_SENTINEL = 400 * 1024 * 1024 + 1;

describe("bytes", () => {
  it("hashes and sniffs without rewriting", async () => {
    assert.equal(await sha256Hex(new TextEncoder().encode("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    assert.equal(sniff(png)?.magic, "png");
    const wav = new Uint8Array(12);
    wav.set([82, 73, 70, 70, 0, 0, 0, 0, 87, 65, 86, 69]);
    assert.equal(sniff(wav)?.kind, "audio");
  });
});

describe("user layer", () => {
  it("drops prototype keys and keeps stars", () => {
    const incoming: Record<string, unknown> = {
      stars: { M1001: true },
      progress: { M1001: 1.4 },
      notes: { M1001: "keep" },
    };
    Object.defineProperty(incoming, "__proto__", { value: { polluted: true }, enumerable: true });
    const merged = mergeUser({ stars: { "SYN-TONE": true }, progress: {}, notes: {}, extraTags: {} }, incoming);
    assert.equal(merged.stars["SYN-TONE"], true);
    assert.equal(merged.stars.M1001, true);
    assert.equal(merged.progress.M1001, undefined);
    assert.equal(merged.notes.M1001, "keep");
    assert.equal(Object.hasOwn(merged, "constructor"), false);
  });
});
