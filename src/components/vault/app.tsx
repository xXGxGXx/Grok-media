import { useEffect, useMemo, useRef, useState } from "react";
import {
  Eye,
  EyeOff,
  Image as ImageIcon,
  Mic,
  Pause,
  PictureInPicture,
  Play,
  Plus,
  Search,
  Share2,
  Shield,
  Star,
  X,
} from "lucide-react";
import { annotateLibrary } from "@/lib/annotate";
import { bestMatch, parseCommand, stepItem } from "@/lib/commands";
import {
  formatBytes,
  getBlob,
  kindFromFile,
  kindLabel,
  listItems,
  loadLibrary,
  peekUrl,
  prettyName,
  putItem,
  removeItem,
  urlFor,
  watchClip,
  type LibraryItem,
} from "@/lib/media-db";
import {
  HASH_LIMIT,
  bench,
  blankUser,
  itemMatches,
  mergeUser,
  parseQuery,
  planImport,
  readUser,
  resumeAt,
  roleForKind,
  sha256Hex,
  sniff,
  writeUser,
  type UserLayer,
} from "@/lib/recall";

type Chip = "all" | "star" | "video" | "audio" | "image" | "note";

type Rec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const CHIPS: { id: Chip; label: string }[] = [
  { id: "all", label: "All" },
  { id: "star", label: "Starred" },
  { id: "video", label: "Video" },
  { id: "audio", label: "Audio" },
  { id: "image", label: "Stills" },
  { id: "note", label: "Notes" },
];

function keyOf(item: LibraryItem): string {
  return item.code || item.id;
}

function rowOf(item: LibraryItem, user: UserLayer) {
  const code = keyOf(item);
  return {
    title: item.title,
    code,
    kind: item.kind,
    role: item.role ?? "original",
    tags: [...item.tags, ...(user.extraTags[code] ?? [])],
    note: user.notes[code] || item.note,
    filename: item.filename,
    starred: user.stars[code] === true,
  };
}

function recognitionCtor(): (new () => Rec) | null {
  if (typeof window === "undefined") return null;
  const host = window as Window & { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

async function filesFromDrop(transfer: DataTransfer): Promise<File[]> {
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      out.push(file);
      return;
    }
    if (!entry.isDirectory) return;
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    for (const child of batch) await walk(child);
  };
  const items = transfer.items;
  if (!items?.length) return [...transfer.files];
  for (const item of items) {
    const entry = item.webkitGetAsEntry?.();
    if (entry) await walk(entry);
    else if (item.kind === "file") {
      const file = item.getAsFile();
      if (file) out.push(file);
    }
  }
  return out;
}

export function VaultApp() {
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<UserLayer>(() => blankUser());
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<Chip>("all");
  const [viewer, setViewer] = useState<LibraryItem | null>(null);
  const [benchOpen, setBenchOpen] = useState(false);
  const [soft, setSoft] = useState(false);
  const [covered, setCovered] = useState(false);
  const [banner, setBanner] = useState("");
  const [listening, setListening] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [voiceNote, setVoiceNote] = useState("");

  const userRef = useRef(user);
  userRef.current = user;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const viewerRef = useRef(viewer);
  viewerRef.current = viewer;
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const chipRow = useRef<HTMLDivElement>(null);
  const recRef = useRef<Rec | null>(null);
  const progressTick = useRef(0);
  const pendingProgress = useRef<{ code: string; ratio: number } | null>(null);

  const tokens = useMemo(() => parseQuery(query), [query]);
  const findings = useMemo(
    () => bench(items.map((item) => ({ code: item.code || "", role: item.role || "original" }))),
    [items],
  );
  const errors = findings.filter((row) => row.level === "error");

  const shown = useMemo(() => {
    return items.filter((item) => {
      if (chip === "star" && user.stars[keyOf(item)] !== true) return false;
      if (chip === "video" && item.kind !== "video") return false;
      if (chip === "audio" && item.kind !== "audio") return false;
      if (chip === "image" && item.kind !== "image") return false;
      if (chip === "note" && item.kind !== "note" && item.kind !== "request") return false;
      return itemMatches(rowOf(item, user), tokens);
    });
  }, [items, chip, user, tokens]);

  function refresh() {
    return listItems()
      .then((rows) => annotateLibrary(rows))
      .then((rows) => {
        setItems(rows);
        return rows;
      });
  }

  useEffect(() => {
    setUser(readUser(typeof localStorage === "undefined" ? null : localStorage));
    let live = true;
    loadLibrary()
      .then((rows) => annotateLibrary(rows))
      .then((rows) => {
        if (!live) return;
        setItems(rows);
        setReady(true);
      })
      .catch(() => {
        if (!live) return;
        setBanner("The shelf could not open on this device.");
        setReady(true);
      });
    const stop = watchClip(() => {
      void refresh();
    });
    return () => {
      live = false;
      stop();
    };
  }, []);

  useEffect(() => {
    const flush = () => {
      const pending = pendingProgress.current;
      const layer = pending
        ? { ...userRef.current, progress: { ...userRef.current.progress, [pending.code]: pending.ratio } }
        : userRef.current;
      userRef.current = layer;
      writeUser(localStorage, layer);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    writeUser(localStorage, user);
  }, [user, ready]);

  useEffect(() => {
    const onPop = () => setViewer(null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const main = document.getElementById("main");
    if (main) main.inert = Boolean(viewer || covered);
    if (viewer) dialogRef.current?.focus();
    return () => {
      if (main) main.inert = false;
    };
  }, [viewer, covered]);

  useEffect(() => {
    const video = videoRef.current;
    const audio = audioRef.current;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    video?.addEventListener("play", onPlay);
    video?.addEventListener("pause", onPause);
    audio?.addEventListener("play", onPlay);
    audio?.addEventListener("pause", onPause);
    return () => {
      video?.removeEventListener("play", onPlay);
      video?.removeEventListener("pause", onPause);
      audio?.removeEventListener("play", onPlay);
      audio?.removeEventListener("pause", onPause);
    };
  }, [viewer]);

  function openItem(item: LibraryItem) {
    const already = viewerRef.current;
    if (!already) returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSpeed(1);
    setViewer(item);
    if (already) history.replaceState({ recall: item.id }, "");
    else history.pushState({ recall: item.id }, "");
  }

  function closeViewer() {
    if (history.state && typeof history.state === "object" && "recall" in history.state) history.back();
    else setViewer(null);
    returnFocus.current?.focus();
  }

  function toggleStar(item: LibraryItem) {
    const code = keyOf(item);
    setUser((prev) => {
      const stars = { ...prev.stars };
      if (stars[code]) delete stars[code];
      else stars[code] = true;
      return { ...prev, stars };
    });
  }

  function rememberProgress(item: LibraryItem, ratio: number) {
    const code = keyOf(item);
    pendingProgress.current = { code, ratio };
    const now = Date.now();
    if (now - progressTick.current < 1500) return;
    progressTick.current = now;
    setUser((prev) => ({ ...prev, progress: { ...prev.progress, [code]: ratio } }));
  }

  async function ingest(files: File[]) {
    const shas = itemsRef.current.map((item) => item.sha256).filter((sha): sha is string => Boolean(sha));
    const lines: string[] = [];
    const added: LibraryItem[] = [];
    for (const file of files) {
      if (!file.size) continue;
      if (file.size > HASH_LIMIT) {
        lines.push(`${file.name} is over 400 MB, so it was left untouched.`);
        continue;
      }
      const buf = await file.arrayBuffer();
      const sha = await sha256Hex(buf);
      const plan = planImport(file.size, sha, shas);
      if (plan.state !== "add" || !plan.code) {
        lines.push(`${file.name} is already on the shelf. The original was not copied again.`);
        continue;
      }
      const sniffed = sniff(new Uint8Array(buf.slice(0, 32)));
      const kind = sniffed?.kind ?? kindFromFile(file);
      const mime = sniffed?.mime || file.type || "application/octet-stream";
      const stored = file.type === mime ? file : new Blob([buf], { type: mime });
      if (stored.size !== buf.byteLength) {
        lines.push(`${file.name} changed size while copying, so nothing was kept.`);
        continue;
      }
      const item: LibraryItem = {
        id: plan.code,
        title: prettyName(file.name),
        kind,
        mime,
        filename: file.name || "file",
        bytes: stored.size,
        createdAt: Date.now(),
        tags: [],
        note: "",
        code: plan.code,
        role: roleForKind(kind),
        sha256: sha,
        magic: sniffed?.magic ?? "unsniffed",
      };
      await putItem(item, stored);
      const back = await getBlob(item.id);
      const again = back ? await sha256Hex(await back.arrayBuffer()) : "";
      if (again !== sha) {
        await removeItem(item.id);
        lines.push(`${file.name} failed the second hash, so the copy was removed.`);
        continue;
      }
      shas.push(sha);
      added.push(item);
      lines.push(`${item.title} added as ${item.code}. Hash matched before and after. Original file was not rewritten.`);
    }
    if (added.length) {
      const rows = await annotateLibrary(await listItems());
      setItems(rows);
    }
    setBanner(lines.join(" ") || "Nothing new to add.");
  }

  function activeMedia(): HTMLMediaElement | null {
    const item = viewerRef.current;
    if (!item) return null;
    if (item.kind === "video") return videoRef.current;
    if (item.kind === "audio") return audioRef.current;
    return null;
  }

  function togglePlay() {
    const media = activeMedia();
    if (!media) return;
    if (media.paused) void media.play().catch(() => setBanner("Tap play. This browser held the sound."));
    else media.pause();
  }

  function step(dir: 1 | -1) {
    const next = stepItem(itemsRef.current, viewerRef.current?.id ?? null, dir);
    if (next) openItem(next);
  }

  async function shareOriginal() {
    const item = viewerRef.current;
    if (!item) return;
    const blob = await getBlob(item.id);
    if (!blob) {
      setBanner("No file is stored for that card.");
      return;
    }
    const file = new File([blob], item.filename, { type: blob.type || item.mime });
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: item.title });
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = item.filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setBanner("Handed you the stored bytes, unchanged.");
  }

  async function saveFrame() {
    const item = viewerRef.current;
    const video = videoRef.current;
    if (!item || !video || !video.videoWidth) {
      setBanner("A frame can be saved only while the video itself is on screen.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const pen = canvas.getContext("2d");
    if (!pen) return;
    pen.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) return;
    const sha = await sha256Hex(await blob.arrayBuffer());
    const code = `imp-${sha.slice(0, 16)}`;
    if (itemsRef.current.some((row) => row.sha256 === sha || row.code === code)) {
      setBanner("That frame is already a separate still. The video was not changed.");
      return;
    }
    const frame: LibraryItem = {
      id: code,
      title: `${item.title} frame`,
      kind: "image",
      mime: "image/png",
      filename: `${code}.png`,
      bytes: blob.size,
      createdAt: Date.now(),
      tags: ["frame"],
      note: `Still taken from ${item.code ?? item.title}. The video file was not rewritten.`,
      code,
      role: "plate",
      sha256: sha,
      magic: "png",
    };
    await putItem(frame, blob);
    setItems(await annotateLibrary(await listItems()));
    setBanner("Saved a new still. The video original was not rewritten.");
  }

  function runCommand(raw: string) {
    const lower = raw.trim().toLowerCase().replace(/[.!?]+$/g, "");
    if (!lower) return;
    if (lower === "bench" || lower === "check") {
      setBenchOpen(true);
      setBanner(errors.length ? "Bench found something to review." : "Bench is clean.");
      return;
    }
    if (lower === "cover" || lower === "hide") {
      setCovered(true);
      return;
    }
    if (lower === "soften" || lower === "blur") {
      setSoft((value) => !value);
      return;
    }
    if ((lower === "star" || lower === "favourite" || lower === "favorite") && viewerRef.current) {
      toggleStar(viewerRef.current);
      return;
    }
    const command = parseCommand(raw);
    if (command.type === "pause" || command.type === "stop") activeMedia()?.pause();
    else if (command.type === "next") step(1);
    else if (command.type === "prev") step(-1);
    else if (command.type === "float") void videoRef.current?.requestPictureInPicture?.().catch(() => setBanner("Picture in picture needs a video playing here."));
    else if (command.type === "share") void shareOriginal();
    else if (command.type === "play" || command.type === "implicit") {
      const hit = bestMatch(itemsRef.current, command.query);
      if (hit) openItem(hit);
      else {
        setQuery(command.query);
        setBanner(`Nothing named that. Showing the search for “${command.query}”.`);
      }
    } else if (command.type === "shelf") {
      if (viewerRef.current) closeViewer();
    } else if (command.type === "help") {
      setBanner("Try play and a name, pause, next, bench, cover, or star.");
    }
  }

  function startVoice() {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      setVoiceNote("This browser has no speech recognition.");
      return;
    }
    setVoiceNote("Listening. The browser speech service may go online. Nothing is sent by this shelf itself.");
    const rec = recRef.current ?? new Ctor();
    rec.lang = "en-AU";
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (event) => {
      const text = event.results[0]?.[0]?.transcript ?? "";
      if (text) runCommand(text);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  }

  function onMediaMeta(item: LibraryItem, media: HTMLMediaElement) {
    const at = resumeAt(media.duration, userRef.current.progress[keyOf(item)] ?? 0);
    if (at > 0) media.currentTime = at;
    media.playbackRate = speed;
  }

  function backup() {
    const payload = {
      version: 1,
      note: "Metadata only. No file bytes and no lock. A poster is not an original.",
      items: items.map((item) => ({
        code: item.code,
        role: item.role,
        parentCode: item.parentCode,
        title: item.title,
        kind: item.kind,
        bytes: item.bytes,
        sha256: item.sha256,
        magic: item.magic,
      })),
      user: userRef.current,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "recall-metadata.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setBanner("Metadata backup only. Media files stayed put.");
  }

  async function restore(file: File) {
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      if (!parsed || typeof parsed !== "object") throw new Error("shape");
      const layer = mergeUser(userRef.current, (parsed as { user?: unknown }).user);
      setUser(layer);
      writeUser(localStorage, layer);
      setBanner("Metadata merged. No media was moved or replaced.");
    } catch {
      setBanner("That file is not a metadata backup.");
    }
  }

  async function removeCopy(item: LibraryItem) {
    const children = items.filter((row) => row.parentCode === item.code);
    const warning = children.length
      ? ` ${children.length} child card${children.length === 1 ? "" : "s"} will be left without a parent. The bench will say so.`
      : "";
    const ok = window.confirm(`Remove the shelf copy of ${item.title}? Files outside this app are not touched.${warning}`);
    if (!ok) return;
    await removeItem(item.id);
    setViewer(null);
    setItems(await listItems());
    setBanner("Shelf copy removed. Nothing outside this app was changed.");
  }

  const liveViewer = viewer ? (items.find((item) => item.id === viewer.id) ?? viewer) : null;

  useEffect(() => {
    folderRef.current?.setAttribute("webkitdirectory", "");
    folderRef.current?.setAttribute("directory", "");
  }, []);

  useEffect(() => {
    if (!liveViewer || peekUrl(liveViewer.id)) return;
    let live = true;
    void urlFor(liveViewer.id).then(() => {
      if (live) setItems((rows) => [...rows]);
    });
    return () => {
      live = false;
    };
  }, [liveViewer]);

  const viewerUrl = liveViewer ? peekUrl(liveViewer.id) : null;

  return (
    <div className="min-h-dvh bg-ink text-paper">
      <div id="main" className="mx-auto flex min-h-dvh max-w-3xl flex-col">
        <header className="safe-top sticky top-0 z-20 border-b border-line bg-ink/95 px-4 pb-3 backdrop-blur">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h1 className="font-display text-3xl leading-none">Recall</h1>
              <p className="mt-1 text-sm text-mute">On this device. A poster never replaces the original.</p>
            </div>
            <p className="pb-1 text-sm text-mute">{ready ? `${shown.length} shown` : "Opening"}</p>
          </div>
          <label className="mt-3 flex h-12 items-center gap-2 rounded-card border border-line bg-panel px-3">
            <Search className="size-5 text-mute" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder='Search, or tag: kind: "phrase" -skip'
              className="h-full min-w-0 flex-1 bg-transparent outline-none"
              aria-label="Search the shelf"
              enterKeyHint="search"
            />
          </label>
          <div ref={chipRow} className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {CHIPS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                aria-pressed={chip === entry.id}
                className={
                  chip === entry.id
                    ? "h-11 shrink-0 rounded-full bg-amber px-4 text-sm font-medium text-amber-ink"
                    : "h-11 shrink-0 rounded-full border border-line bg-panel px-4 text-sm text-paper"
                }
                onClick={(event) => {
                  setChip(entry.id);
                  const row = chipRow.current;
                  const button = event.currentTarget;
                  if (!row) return;
                  row.scrollLeft = button.offsetLeft - row.clientWidth / 2 + button.clientWidth / 2;
                }}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </header>

        <div className="flex gap-2 overflow-x-auto px-4 py-3">
          <button type="button" className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-amber px-4 text-sm font-medium text-amber-ink" onClick={() => fileRef.current?.click()}>
            <Plus className="size-4" />
            Add files
          </button>
          <button type="button" className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm" onClick={() => folderRef.current?.click()}>
            Folder
          </button>
          <button
            type="button"
            aria-pressed={listening}
            className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm"
            onClick={startVoice}
          >
            <Mic className="size-4" />
            Voice
          </button>
          <button type="button" aria-pressed={benchOpen} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm" onClick={() => setBenchOpen((value) => !value)}>
            <Shield className="size-4" />
            {errors.length ? `Bench ${errors.length}` : "Bench"}
          </button>
          <button type="button" aria-pressed={soft} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm" onClick={() => setSoft((value) => !value)}>
            {soft ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
            {soft ? "Sharp" : "Soften"}
          </button>
          <button type="button" className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm" onClick={() => setCovered(true)}>
            Cover
          </button>
        </div>

        {voiceNote && <p className="px-4 pb-2 text-sm text-mute">{voiceNote}</p>}
        {banner && <p className="px-4 pb-2 text-sm text-paper">{banner}</p>}

        {benchOpen && (
          <section className="mx-4 mb-3 rounded-card border border-line bg-panel p-4" aria-label="Bench">
            <h2 className="font-display text-xl">Bench</h2>
            <p className="mt-1 text-sm text-mute">
              {errors.length
                ? "A child card is missing its parent, or the parent code is duplicated. Nothing was repaired."
                : "Clean. Posters point at a real parent and do not stand in for it."}
            </p>
            <ul className="mt-3 space-y-2 text-sm">
              {findings.length === 0 && <li className="text-mute">No findings.</li>}
              {findings.map((row) => (
                <li key={`${row.code}-${row.message}`}>{row.message}</li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={backup}>
                Save metadata
              </button>
              <label className="inline-flex h-11 cursor-pointer items-center rounded-full border border-line px-4 text-sm">
                Merge metadata
                <input
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void restore(file);
                    event.target.value = "";
                  }}
                />
              </label>
            </div>
          </section>
        )}

        <div
          className={dragging ? "mx-4 mb-4 flex flex-1 rounded-card border border-amber bg-panel" : "flex flex-1 flex-col px-4 pb-16"}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void filesFromDrop(event.dataTransfer).then((files) => ingest(files));
          }}
        >
          {dragging && <p className="m-auto text-center text-mute">Drop files or a folder. Bytes are copied in, not rewritten.</p>}
          {!dragging && ready && shown.length === 0 && (
            <div className="rounded-card border border-dashed border-line px-4 py-10 text-center">
              <p className="font-display text-2xl">Nothing in this view</p>
              <p className="mt-2 text-sm text-mute">Add a file, or clear the search. Samples already on the shelf stay in All.</p>
            </div>
          )}
          {!dragging && (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {shown.map((item) => {
                const url = peekUrl(item.id);
                const starred = user.stars[keyOf(item)] === true;
                const ratio = user.progress[keyOf(item)] ?? 0;
                return (
                  <li key={item.id} className="overflow-hidden rounded-card bg-panel lift">
                    <button type="button" className="relative block aspect-video w-full bg-ink text-left" onClick={() => openItem(item)}>
                      {item.kind === "image" && url && (
                        <img src={url} alt="" className={soft ? "thumb-soft size-full object-cover" : "size-full object-cover"} />
                      )}
                      {item.kind !== "image" && (
                        <span className="flex size-full flex-col items-start justify-end p-3">
                          {item.kind === "audio" || item.kind === "video" ? <Play className="mb-auto size-6 text-amber" /> : <ImageIcon className="mb-auto size-6 text-amber" />}
                          <span className="text-sm text-mute">{kindLabel(item.kind)}</span>
                        </span>
                      )}
                      {ratio > 0.02 && ratio < 0.98 && (
                        <span className="absolute inset-x-0 bottom-0 h-1 bg-line">
                          <span className="block h-full bg-amber" style={{ width: `${Math.round(ratio * 100)}%` }} />
                        </span>
                      )}
                    </button>
                    <div className="flex items-start gap-2 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{item.title}</p>
                        <p className="truncate text-sm text-mute">
                          {item.code} · {item.role}
                          {item.parentCode ? ` · of ${item.parentCode}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-pressed={starred}
                        aria-label={starred ? `Unstar ${item.title}` : `Star ${item.title}`}
                        className="grid size-11 place-items-center"
                        onClick={() => toggleStar(item)}
                      >
                        <Star className={starred ? "size-5 fill-amber text-amber" : "size-5 text-mute"} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <footer className="px-4 pb-8 text-sm text-mute">
          A cover only hides the shelf. It is not encryption. Voice is opt-in and uses the browser speech service.
        </footer>
      </div>

      <input ref={fileRef} type="file" multiple className="sr-only" onChange={(event) => {
        const list = event.target.files;
        if (list?.length) void ingest([...list]);
        event.target.value = "";
      }} />
      <input
        ref={folderRef}
        type="file"
        multiple
        className="sr-only"
        onChange={(event) => {
          const list = event.target.files;
          if (list?.length) void ingest([...list]);
          event.target.value = "";
        }}
      />

      {liveViewer && (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={liveViewer.title}
          tabIndex={-1}
          className="fixed inset-0 z-40 flex flex-col bg-ink outline-none"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeViewer();
            } else if (event.key === " " && event.target === dialogRef.current) {
              event.preventDefault();
              togglePlay();
            } else if (event.key === "ArrowRight") step(1);
            else if (event.key === "ArrowLeft") step(-1);
          }}
        >
          <div className="flex items-center gap-2 px-3 safe-top">
            <button type="button" className="grid size-11 place-items-center" onClick={closeViewer} aria-label="Close">
              <X className="size-5" />
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-xl">{liveViewer.title}</p>
              <p className="truncate text-sm text-mute">
                {liveViewer.code} · {formatBytes(liveViewer.bytes)}
                {liveViewer.sha256 ? ` · ${liveViewer.sha256.slice(0, 12)}` : ""}
              </p>
            </div>
            <button type="button" className="grid size-11 place-items-center" aria-label="Star" onClick={() => toggleStar(liveViewer)}>
              <Star className={user.stars[keyOf(liveViewer)] ? "size-5 fill-amber text-amber" : "size-5"} />
            </button>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center bg-ink">
            {liveViewer.kind === "video" && viewerUrl && (
              <video
                ref={videoRef}
                src={viewerUrl}
                className="max-h-full max-w-full"
                playsInline
                controls
                onLoadedMetadata={(event) => onMediaMeta(liveViewer, event.currentTarget)}
                onTimeUpdate={(event) => {
                  const media = event.currentTarget;
                  if (media.duration > 0) rememberProgress(liveViewer, media.currentTime / media.duration);
                }}
              />
            )}
            {liveViewer.kind === "audio" && viewerUrl && (
              <div className="w-full max-w-md px-6">
                <p className="font-display text-3xl">{liveViewer.title}</p>
                <audio
                  ref={audioRef}
                  src={viewerUrl}
                  className="mt-4 w-full"
                  controls
                  onLoadedMetadata={(event) => onMediaMeta(liveViewer, event.currentTarget)}
                  onTimeUpdate={(event) => {
                    const media = event.currentTarget;
                    if (media.duration > 0) rememberProgress(liveViewer, media.currentTime / media.duration);
                  }}
                />
              </div>
            )}
            {liveViewer.kind === "image" && viewerUrl && <img src={viewerUrl} alt={liveViewer.title} className="max-h-full max-w-full object-contain" />}
            {(liveViewer.kind === "note" || liveViewer.kind === "request") && (
              <p className="max-w-md px-6 text-lg leading-relaxed">{user.notes[keyOf(liveViewer)] || liveViewer.note}</p>
            )}
            {liveViewer.kind === "file" && <p className="px-6 text-mute">Stored as {liveViewer.filename}. Open the share button to take the original bytes.</p>}
          </div>
          <div className="safe-bottom flex flex-wrap gap-2 px-3 pt-3">
            {(liveViewer.kind === "video" || liveViewer.kind === "audio") && (
              <button type="button" className="inline-flex h-11 items-center gap-2 rounded-full bg-amber px-4 text-sm font-medium text-amber-ink" onClick={togglePlay}>
                {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
                {playing ? "Pause" : "Play"}
              </button>
            )}
            {(liveViewer.kind === "video" || liveViewer.kind === "audio") &&
              [1, 1.5, 2].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  aria-pressed={speed === rate}
                  className={speed === rate ? "h-11 rounded-full bg-amber px-4 text-sm text-amber-ink" : "h-11 rounded-full border border-line px-4 text-sm"}
                  onClick={() => {
                    setSpeed(rate);
                    const media = activeMedia();
                    if (media) media.playbackRate = rate;
                  }}
                >
                  {rate === 1 ? "1×" : `${rate}×`}
                </button>
              ))}
            {liveViewer.kind === "video" && (
              <button
                type="button"
                className="inline-flex h-11 items-center gap-2 rounded-full border border-line px-4 text-sm"
                onClick={() => {
                  const video = videoRef.current;
                  if (!video?.requestPictureInPicture) {
                    setBanner("Picture in picture is not available here.");
                    return;
                  }
                  void video.requestPictureInPicture().catch(() => setBanner("Picture in picture was refused."));
                }}
              >
                <PictureInPicture className="size-4" />
                Float
              </button>
            )}
            {liveViewer.kind === "video" && (
              <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void saveFrame()}>
                Save frame
              </button>
            )}
            <button type="button" className="inline-flex h-11 items-center gap-2 rounded-full border border-line px-4 text-sm" onClick={() => void shareOriginal()}>
              <Share2 className="size-4" />
              Original
            </button>
            <button type="button" className="h-11 rounded-full border border-line px-4 text-sm text-mute" onClick={() => void removeCopy(liveViewer)}>
              Remove copy
            </button>
          </div>
          {liveViewer.parentCode && (
            <p className="px-4 pb-4 text-sm text-mute">This is a child of {liveViewer.parentCode}. It does not count as that original.</p>
          )}
        </div>
      )}

      {covered && (
        <button
          type="button"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-ink px-8 text-center"
          onClick={() => setCovered(false)}
        >
          <EyeOff className="size-8 text-mute" />
          <span className="font-display text-3xl">Covered</span>
          <span className="max-w-xs text-sm text-mute">Tap to look again. This keeps casual eyes off the shelf. It is not a lock and not encryption.</span>
        </button>
      )}
    </div>
  );
}
