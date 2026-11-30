import type { LibraryItem } from "@/lib/media-db";

export type Command =
  | { type: "help" }
  | { type: "pause" }
  | { type: "stop" }
  | { type: "next" }
  | { type: "prev" }
  | { type: "shelf" }
  | { type: "chat" }
  | { type: "float" }
  | { type: "share" }
  | { type: "louder" }
  | { type: "quieter" }
  | { type: "autoplay"; on: boolean }
  | { type: "speak"; on: boolean }
  | { type: "play"; query: string }
  | { type: "add-note"; title: string; body: string }
  | { type: "add-request"; title: string; body: string }
  | { type: "implicit"; query: string };

function tidy(value: string): string {
  const t = value.trim();
  if (!t) return "Untitled";
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function splitTitleBody(rest: string): { title: string; body: string } {
  const clean = rest.replace(/[.!?]+$/g, "").trim();
  const spoken = clean.match(/^(.{1,48}?)\s+(?:that says|saying)\s+(.+)$/i);
  if (spoken?.[1] && spoken[2]) return { title: tidy(spoken[1]), body: spoken[2].trim() };
  const colon = clean.match(/^(.{1,48}?):\s+(.+)$/);
  if (colon?.[1] && colon[2]) return { title: tidy(colon[1]), body: colon[2].trim() };
  return { title: tidy(clean.slice(0, 48)), body: clean };
}

export function parseCommand(raw: string): Command {
  const text = raw.trim().replace(/\s+/g, " ");
  const lower = text.toLowerCase().replace(/[.!?]+$/g, "").trim();
  if (!lower) return { type: "help" };
  if (/^(help|what can i say|commands)$/.test(lower)) return { type: "help" };
  if (/^(pause|hold on|hold)$/.test(lower)) return { type: "pause" };
  if (/^(stop|silence)$/.test(lower)) return { type: "stop" };
  if (/^(next|skip)$/.test(lower)) return { type: "next" };
  if (/^(previous|prev|back)$/.test(lower)) return { type: "prev" };
  if (/^(shelf|library|my files|files)$/.test(lower)) return { type: "shelf" };
  if (/^(chat|back to chat)$/.test(lower)) return { type: "chat" };
  if (/^(float|pop out|picture in picture|pip)$/.test(lower)) return { type: "float" };
  if (/^(share|send it|hand it over|hand off)$/.test(lower)) return { type: "share" };
  if (/^(louder|volume up|turn it up)$/.test(lower)) return { type: "louder" };
  if (/^(quieter|softer|volume down|turn it down)$/.test(lower)) return { type: "quieter" };
  const autoplay = lower.match(/^autoplay (on|off)$/);
  if (autoplay) return { type: "autoplay", on: autoplay[1] === "on" };
  const speak = lower.match(/^(?:speak|voice) (on|off)$/);
  if (speak) return { type: "speak", on: speak[1] === "on" };

  const note = text.match(/^(?:add|file|save)\s+(?:a\s+)?(?:note|card)\s+(?:called\s+|named\s+)?(.+)$/i);
  if (note?.[1]) {
    const parts = splitTitleBody(note[1]);
    return { type: "add-note", ...parts };
  }
  const request = text.match(/^(?:add|file)\s+(?:a\s+)?request\s+(?:for\s+|called\s+|named\s+)?(.+)$/i);
  if (request?.[1]) {
    const parts = splitTitleBody(request[1]);
    return { type: "add-request", ...parts };
  }
  const play = text.match(/^(?:play|show|open|put on|cue|pull up)\s+(.+)$/i);
  if (play?.[1]) return { type: "play", query: play[1].replace(/[.!?]+$/g, "").trim() };
  return { type: "implicit", query: text.replace(/[.!?]+$/g, "").trim() };
}

function norm(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^(the|a|an|my|our)\s+/, "");
}

function scoreItem(item: LibraryItem, query: string): number {
  const q = norm(query);
  if (!q) return 0;
  const title = norm(item.title);
  if (title === q) return 100;
  if (title.includes(q) || (q.includes(title) && title.length > 3)) return 86;
  if (item.tags.some((tag) => norm(tag) === q)) return 74;
  const words = q.split(" ").filter((word) => word.length > 2);
  if (!words.length) return 0;
  const hay = `${title} ${item.tags.map(norm).join(" ")} ${norm(item.note)} ${norm(item.filename)}`;
  const hits = words.filter((word) => hay.includes(word)).length;
  return (hits / words.length) * 64;
}

export function bestMatch(items: LibraryItem[], query: string, min = 45): LibraryItem | null {
  let best: LibraryItem | null = null;
  let score = 0;
  for (const item of items) {
    const next = scoreItem(item, query);
    if (next > score) {
      score = next;
      best = item;
    }
  }
  return score >= min ? best : null;
}

export function stepItem(items: LibraryItem[], nowId: string | null, dir: 1 | -1): LibraryItem | null {
  const order = items.filter((item) => item.kind !== "request");
  if (!order.length) return null;
  const idx = order.findIndex((item) => item.id === nowId);
  const start = idx < 0 ? (dir === 1 ? -1 : 0) : idx;
  return order[(start + dir + order.length) % order.length] ?? null;
}
