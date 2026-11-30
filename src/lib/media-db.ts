import type { VaultRole } from "@/lib/recall";

export type MediaKind = "video" | "audio" | "image" | "file" | "note" | "request";

export type LibraryItem = {
  id: string;
  title: string;
  kind: MediaKind;
  mime: string;
  filename: string;
  bytes: number;
  createdAt: number;
  tags: string[];
  note: string;
  /** Stable catalog code. Children end in -poster or -playable. */
  code?: string;
  role?: VaultRole;
  parentCode?: string;
  sha256?: string;
  magic?: string;
};

const DB_NAME = "sidecar";
const DB_VERSION = 1;
const SEEDED = "sidecar-seeded-v1";
const CLIP = "sidecar-clip-v1";

const urls = new Map<string, string>();
let dbPromise: Promise<IDBDatabase> | null = null;

function uid(): string {
  return crypto.randomUUID();
}

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("items")) db.createObjectStore("items", { keyPath: "id" });
        if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error("shelf"));
      };
    });
  }
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function reqResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function peekUrl(id: string): string | null {
  return urls.get(id) ?? null;
}

export function dropUrl(id: string) {
  const url = urls.get(id);
  if (url) URL.revokeObjectURL(url);
  urls.delete(id);
}

export async function listItems(): Promise<LibraryItem[]> {
  const db = await openDb();
  const tx = db.transaction("items", "readonly");
  const rows = await reqResult(tx.objectStore("items").getAll() as IDBRequest<LibraryItem[]>);
  await txDone(tx);
  return rows.sort((a, b) => a.createdAt - b.createdAt);
}

export async function getBlob(id: string): Promise<Blob | null> {
  const db = await openDb();
  const tx = db.transaction("blobs", "readonly");
  const blob = await reqResult(tx.objectStore("blobs").get(id) as IDBRequest<Blob | undefined>);
  await txDone(tx);
  return blob ?? null;
}

export async function urlFor(id: string): Promise<string | null> {
  const cached = urls.get(id);
  if (cached) return cached;
  const blob = await getBlob(id);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urls.set(id, url);
  return url;
}

export async function putItem(item: LibraryItem, blob?: Blob): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["items", "blobs"], "readwrite");
  tx.objectStore("items").put(item);
  if (blob) tx.objectStore("blobs").put(blob, item.id);
  await txDone(tx);
  if (blob) {
    dropUrl(item.id);
    urls.set(item.id, URL.createObjectURL(blob));
  }
}

export async function removeItem(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["items", "blobs"], "readwrite");
  tx.objectStore("items").delete(id);
  tx.objectStore("blobs").delete(id);
  await txDone(tx);
  dropUrl(id);
}

export function kindFromFile(file: File): MediaKind {
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  if (file.type.startsWith("image/")) return "image";
  return "file";
}

export function prettyName(filename: string): string {
  const base = filename.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim();
  if (!base) return "Untitled";
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export function uniqueTitle(items: LibraryItem[], base: string): string {
  const names = new Set(items.map((item) => item.title.toLowerCase()));
  if (!names.has(base.toLowerCase())) return base;
  let n = 2;
  while (names.has(`${base} ${n}`.toLowerCase())) n += 1;
  return `${base} ${n}`;
}

function tagsFrom(filename: string): string[] {
  return filename
    .replace(/\.[a-z0-9]+$/i, "")
    .split(/[^a-z0-9]+/i)
    .map((part) => part.toLowerCase())
    .filter((part) => part.length > 2)
    .slice(0, 6);
}

export async function addFile(file: File, title: string): Promise<LibraryItem> {
  const item: LibraryItem = {
    id: uid(),
    title,
    kind: kindFromFile(file),
    mime: file.type || "application/octet-stream",
    filename: file.name || "file",
    bytes: file.size,
    createdAt: Date.now(),
    tags: tagsFrom(file.name || title),
    note: "",
  };
  await putItem(item, file);
  return item;
}

export async function addTextItem(kind: "note" | "request", title: string, body: string): Promise<LibraryItem> {
  const item: LibraryItem = {
    id: uid(),
    title,
    kind,
    mime: "text/plain",
    filename: `${title.replace(/\s+/g, "-").toLowerCase()}.txt`,
    bytes: body.length,
    createdAt: Date.now(),
    tags: tagsFrom(title),
    note: body,
  };
  await putItem(item);
  return item;
}

export async function attachFile(id: string, file: File): Promise<LibraryItem | null> {
  const items = await listItems();
  const prev = items.find((item) => item.id === id);
  if (!prev) return null;
  const next: LibraryItem = {
    ...prev,
    kind: kindFromFile(file),
    mime: file.type || "application/octet-stream",
    filename: file.name || prev.filename,
    bytes: file.size,
    tags: Array.from(new Set([...prev.tags, ...tagsFrom(file.name || prev.title)])),
  };
  await putItem(next, file);
  return next;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function kindLabel(kind: MediaKind): string {
  if (kind === "video") return "Video";
  if (kind === "audio") return "Audio";
  if (kind === "image") return "Still";
  if (kind === "note") return "Note";
  if (kind === "request") return "Request";
  return "File";
}

function makeToneWav(): Blob {
  const sampleRate = 22050;
  const seconds = 2.4;
  const n = Math.floor(sampleRate * seconds);
  const pcm = new Int16Array(n);
  for (let i = 0; i < n; i += 1) {
    const t = i / sampleRate;
    const env = Math.min(1, t * 6) * Math.min(1, (seconds - t) * 3);
    const s =
      0.34 * Math.sin(2 * Math.PI * 196 * t) +
      0.22 * Math.sin(2 * Math.PI * 247 * t) +
      0.14 * Math.sin(2 * Math.PI * 294 * t);
    const wobble = 0.08 * Math.sin(2 * Math.PI * 3 * t);
    const v = Math.max(-1, Math.min(1, (s + wobble) * env));
    pcm[i] = (v * 0.7 * 32767) | 0;
  }
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const writeStr = (off: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(off + i, value.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  let offset = 44;
  for (let i = 0; i < pcm.length; i += 1) {
    view.setInt16(offset, pcm[i] ?? 0, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

async function makePoster(): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 1200;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("poster");
  g.fillStyle = "#141310";
  g.fillRect(0, 0, 900, 1200);
  g.fillStyle = "#e6a23c";
  g.fillRect(72, 96, 96, 14);
  g.fillStyle = "#f4efe6";
  g.font = "600 120px Georgia, serif";
  g.fillText("Lane", 72, 320);
  g.fillText("card", 72, 450);
  g.fillStyle = "#a39888";
  g.font = "400 36px sans-serif";
  g.fillText("Original still, kept on this device.", 72, 560);
  g.strokeStyle = "#3c362e";
  g.lineWidth = 2;
  g.strokeRect(72, 680, 756, 360);
  g.fillStyle = "#e6a23c";
  g.beginPath();
  g.arc(450, 860, 54, 0, Math.PI * 2);
  g.fill();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("poster");
  return blob;
}

async function makeClip(): Promise<Blob | null> {
  if (typeof MediaRecorder === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const g = canvas.getContext("2d");
  if (!g || typeof canvas.captureStream !== "function") return null;
  const stream = canvas.captureStream(30);
  const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
    ? "video/webm;codecs=vp8"
    : MediaRecorder.isTypeSupported("video/webm")
      ? "video/webm"
      : "";
  if (!mime) {
    stream.getTracks().forEach((track) => track.stop());
    return null;
  }
  const rec = new MediaRecorder(stream, { mimeType: mime });
  const chunks: Blob[] = [];
  rec.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  const stopped = new Promise<Blob>((resolve) => {
    rec.onstop = () => resolve(new Blob(chunks, { type: mime }));
  });
  rec.start();
  const start = performance.now();
  await new Promise<void>((resolve) => {
    const frame = (now: number) => {
      const t = (now - start) / 1000;
      g.fillStyle = "#141310";
      g.fillRect(0, 0, 640, 360);
      g.fillStyle = "#e6a23c";
      g.fillRect(48, 48, 72, 8);
      g.fillStyle = "#f4efe6";
      g.font = "600 48px Georgia, serif";
      g.fillText("Signal pass", 48, 120);
      g.beginPath();
      g.fillStyle = "#e6a23c";
      g.arc(48 + Math.min(t / 1.5, 1) * 480, 220, 26, 0, Math.PI * 2);
      g.fill();
      if (t < 1.5) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
  rec.stop();
  stream.getTracks().forEach((track) => track.stop());
  const blob = await stopped;
  return blob.size > 0 ? blob : null;
}

const VOICE_NOTE =
  "Say play and the name. Pause. Next. Back. Shelf. Float. Share. Louder. Quieter. Add note, then a name. Add request, then what you need. Or tap plus to upload the original file.";

async function seedClip(): Promise<boolean> {
  if (localStorage.getItem(CLIP)) return false;
  try {
    const blob = await makeClip();
    if (!blob) return false;
    const file = new File([blob], "signal-pass.webm", { type: blob.type || "video/webm" });
    const items = await listItems();
    if (items.some((item) => item.title === "Signal pass")) {
      localStorage.setItem(CLIP, "1");
      return false;
    }
    const item = await addFile(file, "Signal pass");
    item.tags = ["starter", "video", "signal"];
    item.note = "Short original video so Float has something to lift.";
    await putItem(item, blob);
    localStorage.setItem(CLIP, "1");
    return true;
  } catch {
    return false;
  }
}

export async function loadLibrary(): Promise<LibraryItem[]> {
  if (!localStorage.getItem(SEEDED)) {
    const now = Date.now();
    const tone = makeToneWav();
    await putItem(
      {
        id: uid(),
        title: "Cabin tone",
        kind: "audio",
        mime: "audio/wav",
        filename: "cabin-tone.wav",
        bytes: tone.size,
        createdAt: now,
        tags: ["starter", "audio", "tone"],
        note: "",
      },
      tone,
    );
    try {
      const poster = await makePoster();
      await putItem(
        {
          id: uid(),
          title: "Lane card",
          kind: "image",
          mime: "image/png",
          filename: "lane-card.png",
          bytes: poster.size,
          createdAt: now + 1,
          tags: ["starter", "still", "card"],
          note: "",
        },
        poster,
      );
    } catch {
      /* still works without the still */
    }
    await putItem({
      id: uid(),
      title: "Voice card",
      kind: "note",
      mime: "text/plain",
      filename: "voice-card.txt",
      bytes: VOICE_NOTE.length,
      createdAt: now + 2,
      tags: ["starter", "note", "voice"],
      note: VOICE_NOTE,
    });
    localStorage.setItem(SEEDED, "1");
  }
  const items = await listItems();
  await Promise.all(items.filter((item) => item.kind !== "note" && item.kind !== "request").map((item) => urlFor(item.id)));
  void seedClip();
  return items;
}

export function watchClip(onReady: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  if (localStorage.getItem(CLIP)) return () => {};
  const timer = window.setInterval(() => {
    if (localStorage.getItem(CLIP)) {
      window.clearInterval(timer);
      onReady();
    }
  }, 500);
  const kill = window.setTimeout(() => window.clearInterval(timer), 8000);
  return () => {
    window.clearInterval(timer);
    window.clearTimeout(kill);
  };
}
