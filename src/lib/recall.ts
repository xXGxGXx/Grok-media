export type VaultRole = "original" | "plate" | "loop" | "note" | "client" | "poster" | "playable";

export const HASH_LIMIT = 400 * 1024 * 1024;

export const USER_KEYS = ["stars", "progress", "notes", "extraTags"] as const;

export type UserLayer = {
  stars: Record<string, true>;
  progress: Record<string, number>;
  notes: Record<string, string>;
  extraTags: Record<string, string[]>;
};

export function blankUser(): UserLayer {
  return { stars: {}, progress: {}, notes: {}, extraTags: {} };
}

function isPlain(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function keepKey(key: string): boolean {
  return key !== "__proto__" && key !== "constructor" && key !== "prototype";
}

/** Merge a backup into the user layer. Drops prototype keys. Never touches media. */
export function mergeUser(base: UserLayer, incoming: unknown): UserLayer {
  const next = blankUser();
  next.stars = { ...base.stars };
  next.progress = { ...base.progress };
  next.notes = { ...base.notes };
  next.extraTags = { ...base.extraTags };
  if (!isPlain(incoming)) return next;
  const stars = incoming.stars;
  if (isPlain(stars)) {
    for (const [key, value] of Object.entries(stars)) {
      if (keepKey(key) && value === true) next.stars[key] = true;
    }
  }
  const progress = incoming.progress;
  if (isPlain(progress)) {
    for (const [key, value] of Object.entries(progress)) {
      if (keepKey(key) && typeof value === "number" && value >= 0 && value <= 1) next.progress[key] = value;
    }
  }
  const notes = incoming.notes;
  if (isPlain(notes)) {
    for (const [key, value] of Object.entries(notes)) {
      if (keepKey(key) && typeof value === "string") next.notes[key] = value.slice(0, 4000);
    }
  }
  const extraTags = incoming.extraTags;
  if (isPlain(extraTags)) {
    for (const [key, value] of Object.entries(extraTags)) {
      if (!keepKey(key) || !Array.isArray(value)) continue;
      next.extraTags[key] = value.filter((tag): tag is string => typeof tag === "string").slice(0, 12);
    }
  }
  return next;
}

const USER_STORAGE = "recall-user-v1";

export function readUser(storage: Pick<Storage, "getItem"> | null): UserLayer {
  if (!storage) return blankUser();
  try {
    const raw = storage.getItem(USER_STORAGE);
    if (!raw) return blankUser();
    return mergeUser(blankUser(), JSON.parse(raw) as unknown);
  } catch {
    return blankUser();
  }
}

export function writeUser(storage: Pick<Storage, "setItem">, layer: UserLayer): void {
  storage.setItem(USER_STORAGE, JSON.stringify(layer));
}

/** Parent of a child code: drop only the final hyphen segment. `AI-M2001-poster` → `AI-M2001`. */
export function derivedParent(code: string): string | null {
  const cut = code.lastIndexOf("-");
  if (cut <= 0) return null;
  return code.slice(0, cut);
}

export type BenchRow = { code: string; role: string; link?: string | null };

export type Finding = { code: string; level: "error" | "warn"; message: string };

const CHILD_ROLES = new Set(["poster", "playable"]);

/**
 * Shelf check. Reads rows only. A poster or playable must name exactly one non-child parent.
 * A missing client link warns, unless strictLinks is set.
 */
export function bench(items: BenchRow[], opts?: { strictLinks?: boolean }): Finding[] {
  const findings: Finding[] = [];
  const counts = new Map<string, number>();
  for (const item of items) {
    if (!item.code) {
      findings.push({ code: "", level: "error", message: "A row has no code." });
      continue;
    }
    counts.set(item.code, (counts.get(item.code) ?? 0) + 1);
  }
  for (const [code, count] of counts) {
    if (count > 1) findings.push({ code, level: "error", message: `Code ${code} appears ${count} times.` });
  }
  for (const item of items) {
    if (!item.code) continue;
    if (CHILD_ROLES.has(item.role)) {
      const suffix = item.code.slice(item.code.lastIndexOf("-") + 1);
      if (suffix !== item.role) {
        findings.push({
          code: item.code,
          level: "error",
          message: `${item.code} is a ${item.role}, so its code has to end in -${item.role}.`,
        });
      }
      const parent = derivedParent(item.code);
      const matches = parent ? items.filter((row) => row.code === parent) : [];
      if (!parent || matches.length !== 1) {
        findings.push({
          code: item.code,
          level: "error",
          message: parent
            ? `${item.code} needs parent ${parent} exactly once. Found ${matches.length}.`
            : `${item.code} has no parent code to derive.`,
        });
      } else if (CHILD_ROLES.has(matches[0]?.role ?? "")) {
        findings.push({
          code: item.code,
          level: "error",
          message: `${item.code} points at ${parent}, which is itself a ${matches[0]?.role}.`,
        });
      }
    }
    if (item.role === "client" && (item.link === null || item.link === undefined || item.link === "")) {
      findings.push({
        code: item.code,
        level: opts?.strictLinks ? "error" : "warn",
        message: `${item.code} has no link. Left for review. Nothing was guessed.`,
      });
    }
  }
  return findings;
}

/** Resume as a fraction of duration. Inside the last 5 seconds, start over. */
export function resumeAt(duration: number, ratio: number): number {
  if (!(duration > 0) || !(ratio > 0) || ratio >= 1) return 0;
  const at = ratio * duration;
  if (duration - at < 5) return 0;
  if (at < 1) return 0;
  return at;
}

export type Token =
  | { kind: "word"; alts: string[] }
  | { kind: "phrase"; value: string }
  | { kind: "not"; value: string }
  | { kind: "field"; key: string; value: string };

const FIELD_KEYS = new Set(["tag", "kind", "code", "role", "is"]);

/** Words, "phrases", -exclude, a|b, and tag: kind: code: role: is: */
export function parseQuery(input: string): Token[] {
  const tokens: Token[] = [];
  const src = input.trim();
  let i = 0;
  while (i < src.length) {
    while (i < src.length && /\s/.test(src[i] ?? "")) i += 1;
    if (i >= src.length) break;
    if (src[i] === '"') {
      const end = src.indexOf('"', i + 1);
      const value = (end === -1 ? src.slice(i + 1) : src.slice(i + 1, end)).trim().toLowerCase();
      if (value) tokens.push({ kind: "phrase", value });
      i = end === -1 ? src.length : end + 1;
      continue;
    }
    let j = i;
    while (j < src.length && !/\s/.test(src[j] ?? "")) j += 1;
    const raw = src.slice(i, j);
    i = j;
    if (raw.startsWith("-") && raw.length > 1) {
      tokens.push({ kind: "not", value: raw.slice(1).toLowerCase() });
      continue;
    }
    const colon = raw.indexOf(":");
    if (colon > 0) {
      const key = raw.slice(0, colon).toLowerCase();
      const value = raw.slice(colon + 1).toLowerCase();
      if (FIELD_KEYS.has(key) && value) {
        tokens.push({ kind: "field", key, value });
        continue;
      }
    }
    const alts = raw
      .toLowerCase()
      .split("|")
      .map((part) => part.trim())
      .filter(Boolean);
    if (alts.length) tokens.push({ kind: "word", alts });
  }
  return tokens;
}

export type SearchRow = {
  title: string;
  code: string;
  kind: string;
  role: string;
  tags: string[];
  note: string;
  filename: string;
  starred: boolean;
};

function haystack(item: SearchRow): string {
  return [item.title, item.code, item.kind, item.role, item.note, item.filename, ...item.tags].join(" ").toLowerCase();
}

export function itemMatches(item: SearchRow, tokens: Token[]): boolean {
  if (!tokens.length) return true;
  const hay = haystack(item);
  for (const token of tokens) {
    if (token.kind === "phrase" && !hay.includes(token.value)) return false;
    if (token.kind === "not" && hay.includes(token.value)) return false;
    if (token.kind === "word" && !token.alts.some((alt) => hay.includes(alt))) return false;
    if (token.kind === "field") {
      if (token.key === "tag" && !item.tags.some((tag) => tag.toLowerCase() === token.value)) return false;
      if (token.key === "kind" && item.kind.toLowerCase() !== token.value) return false;
      if (token.key === "code" && !item.code.toLowerCase().includes(token.value)) return false;
      if (token.key === "role" && item.role.toLowerCase() !== token.value) return false;
      if (token.key === "is") {
        if (token.value === "star" || token.value === "starred") {
          if (!item.starred) return false;
        } else if (item.kind.toLowerCase() !== token.value && item.role.toLowerCase() !== token.value) return false;
      }
    }
  }
  return true;
}

export function roleForKind(kind: "video" | "audio" | "image" | "file" | "note" | "request"): VaultRole {
  if (kind === "video" || kind === "audio") return "loop";
  if (kind === "image") return "plate";
  if (kind === "note" || kind === "request") return "note";
  return "original";
}

export async function sha256Hex(data: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export type Sniff = { kind: "video" | "audio" | "image" | "file" | "note" | "request"; magic: string; mime: string };

function ascii(head: Uint8Array, start: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) out += String.fromCharCode(head[start + i] ?? 0);
  return out;
}

/** Real type from magic bytes. Null when the header is not a known media type. */
export function sniff(head: Uint8Array): Sniff | null {
  if (head.length >= 8 && ascii(head, 0, 8) === "\x89PNG\r\n\x1a\n") return { kind: "image", magic: "png", mime: "image/png" };
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { kind: "image", magic: "jpeg", mime: "image/jpeg" };
  const gif = ascii(head, 0, 6);
  if (gif === "GIF87a" || gif === "GIF89a") return { kind: "image", magic: "gif", mime: "image/gif" };
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WEBP") return { kind: "image", magic: "webp", mime: "image/webp" };
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WAVE") return { kind: "audio", magic: "wav", mime: "audio/wav" };
  if (ascii(head, 4, 4) === "ftyp") return { kind: "video", magic: "mp4", mime: "video/mp4" };
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return { kind: "video", magic: "webm", mime: "video/webm" };
  }
  if (ascii(head, 0, 4) === "OggS") return { kind: "audio", magic: "ogg", mime: "audio/ogg" };
  if (ascii(head, 0, 3) === "ID3") return { kind: "audio", magic: "mp3", mime: "audio/mpeg" };
  if (head[0] === 0xff && (head[1] === 0xfb || head[1] === 0xf3 || head[1] === 0xf2)) {
    return { kind: "audio", magic: "mp3", mime: "audio/mpeg" };
  }
  if (ascii(head, 0, 4) === "%PDF") return { kind: "file", magic: "pdf", mime: "application/pdf" };
  return null;
}

export type ImportPlan = {
  state: "add" | "duplicate" | "too-big";
  code?: string;
};

/** Decide before writing. Same hash already on the shelf means the bytes stay where they are. */
export function planImport(size: number, sha: string | null, existingShas: string[]): ImportPlan {
  if (size > HASH_LIMIT || sha === null) return { state: "too-big" };
  if (existingShas.includes(sha)) return { state: "duplicate" };
  return { state: "add", code: `imp-${sha.slice(0, 16)}` };
}
