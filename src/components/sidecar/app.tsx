import { useEffect, useRef, useState } from "react";
import { Mic, Plus, X } from "lucide-react";
import { bestMatch, parseCommand, stepItem, type Command } from "@/lib/commands";
import {
  addFile,
  addTextItem,
  attachFile,
  getBlob,
  listItems,
  loadLibrary,
  peekUrl,
  prettyName,
  removeItem,
  uniqueTitle,
  urlFor,
  watchClip,
  type LibraryItem,
} from "@/lib/media-db";
import { PlayerDock } from "@/components/sidecar/player-dock";
import { Shelf } from "@/components/sidecar/shelf";

type Role = "user" | "sidecar";

type Msg = {
  id: string;
  role: Role;
  text: string;
  at: number;
};

type RecEvent = {
  results: ArrayLike<{ isFinal: boolean; [index: number]: { transcript: string } }>;
};

type RecError = { error: string };

type Rec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: RecEvent) => void) | null;
  onerror: ((event: RecError) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const HELP =
  "Say play and the name. Pause. Next. Back. Shelf. Float. Share. Louder. Quieter. Add note, then a name. Add request, then what you need. Or tap plus to upload the original file.";

const INTRO: Msg = {
  id: "intro",
  role: "sidecar",
  text: "This shelf holds your files. Ask by name and the original shows up here. If it can play, it starts. If the phone holds the sound, tap play. Float keeps a video on top of another app. Share hands the file over.",
  at: 0,
};

const STARTERS = [
  { title: "Cabin tone", hint: "Audio · original wav", text: "play cabin tone" },
  { title: "Lane card", hint: "Still · original png", text: "show lane card" },
  { title: "Voice card", hint: "Spoken commands", text: "play voice card" },
];

const MSG_KEY = "sidecar-messages";

function uid(): string {
  return crypto.randomUUID();
}

function recognitionCtor(): (new () => Rec) | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & {
    SpeechRecognition?: new () => Rec;
    webkitSpeechRecognition?: new () => Rec;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function SidecarApp() {
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [ready, setReady] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([INTRO]);
  const [view, setView] = useState<"chat" | "shelf">("chat");
  const [draft, setDraft] = useState("");
  const [autoplay, setAutoplay] = useState(true);
  const [speakOn, setSpeakOn] = useState(true);
  const [stay, setStay] = useState(false);
  const [listening, setListening] = useState(false);
  const [liveLine, setLiveLine] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [nowId, setNowId] = useState<string | null>(null);
  const [nowUrl, setNowUrl] = useState<string | null>(null);
  const [needsTap, setNeedsTap] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState("");
  const [requestTitle, setRequestTitle] = useState("");
  const [requestBody, setRequestBody] = useState("");
  const [recording, setRecording] = useState(false);

  const bag = useRef({
    items: [] as LibraryItem[],
    nowId: null as string | null,
    autoplay: true,
    speakOn: true,
    messages: [INTRO] as Msg[],
    ready: false,
  });
  bag.current.items = items;
  bag.current.nowId = nowId;
  bag.current.autoplay = autoplay;
  bag.current.speakOn = speakOn;
  bag.current.messages = messages;
  bag.current.ready = ready;

  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const recRef = useRef<Rec | null>(null);
  const stayRef = useRef(false);
  const speakingRef = useRef(false);
  const runRef = useRef<(text: string) => void>(() => {});
  const fileRef = useRef<HTMLInputElement>(null);
  const attachRef = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const memoRef = useRef<MediaRecorder | null>(null);
  const memoChunks = useRef<Blob[]>([]);
  const bootRef = useRef<Promise<LibraryItem[]> | null>(null);

  const startListenRef = useRef<() => void>(() => {});

  function boot(): Promise<LibraryItem[]> {
    if (typeof window === "undefined") return Promise.resolve([]);
    if (!bootRef.current) bootRef.current = loadLibrary();
    return bootRef.current;
  }

  const nowItem = items.find((item) => item.id === nowId) ?? null;

  useEffect(() => {
    const onPlay = (event: Event) => {
      const current = activeMedia();
      if (event.target === current) setPlaying(true);
    };
    const onPause = (event: Event) => {
      const current = activeMedia();
      if (event.target === current) setPlaying(false);
    };
    const video = videoRef.current;
    const audio = audioRef.current;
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
  }, []);

  useEffect(() => {
    const storedAuto = localStorage.getItem("sidecar-autoplay");
    const storedSpeak = localStorage.getItem("sidecar-speak");
    if (storedAuto === "0") setAutoplay(false);
    if (storedSpeak === "0") setSpeakOn(false);
    const raw = localStorage.getItem(MSG_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Msg[];
      if (Array.isArray(parsed) && parsed.length && parsed.every((entry) => entry && typeof entry.text === "string")) {
        setMessages(parsed);
      }
    } catch {
      /* keep the intro */
    }
  }, []);

  useEffect(() => {
    let live = true;
    boot()
      .then((list) => {
        if (!live) return;
        setItems(list);
        setReady(true);
      })
      .catch(() => {
        if (!live) return;
        setBanner("The shelf couldn't open on this device.");
        setReady(true);
      });
    const stop = watchClip(() => {
      if (!live) return;
      listItems()
        .then((list) => {
          if (live) setItems(list);
        })
        .catch(() => {});
    });
    return () => {
      live = false;
      stop();
    };
  }, []);

  useEffect(() => {
    if (view !== "chat") return;
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, view]);

  useEffect(() => {
    let live = true;
    const item = items.find((entry) => entry.id === nowId);
    if (!item || item.kind === "note" || item.kind === "request") {
      setNowUrl(null);
      return;
    }
    const cached = peekUrl(item.id);
    if (cached) {
      setNowUrl(cached);
      return;
    }
    urlFor(item.id)
      .then((url) => {
        if (live) setNowUrl(url);
      })
      .catch(() => {
        if (live) setNowUrl(null);
      });
    return () => {
      live = false;
    };
  }, [nowId, items]);

  useEffect(() => {
    let live = true;
    const item = items.find((entry) => entry.id === nowId);
    if (!item || item.kind !== "file" || !item.mime.startsWith("text/")) {
      setTextPreview("");
      return;
    }
    getBlob(item.id)
      .then((blob) => blob?.text() ?? "")
      .then((text) => {
        if (live) setTextPreview(text.slice(0, 4000));
      })
      .catch(() => {
        if (live) setTextPreview("");
      });
    return () => {
      live = false;
    };
  }, [nowId, items]);

  function activeMedia(): HTMLMediaElement | null {
    const item = bag.current.items.find((entry) => entry.id === bag.current.nowId);
    if (item?.kind === "video") return videoRef.current;
    if (item?.kind === "audio") return audioRef.current;
    return null;
  }

  function pushExchange(userText: string, sideText: string, nextView: "chat" | "shelf" = "chat") {
    const next = [
      ...bag.current.messages,
      { id: uid(), role: "user" as const, text: userText, at: Date.now() },
      { id: uid(), role: "sidecar" as const, text: sideText, at: Date.now() },
    ].slice(-40);
    bag.current.messages = next;
    setMessages(next);
    localStorage.setItem(MSG_KEY, JSON.stringify(next));
    setView(nextView);
  }

  function say(line: string) {
    if (!bag.current.speakOn || typeof window === "undefined" || !window.speechSynthesis) return;
    speakingRef.current = true;
    try {
      recRef.current?.stop();
    } catch {
      /* recognition was idle */
    }
    const utterance = new SpeechSynthesisUtterance(line.slice(0, 420));
    utterance.lang = "en-AU";
    utterance.rate = 1.02;
    const done = () => {
      speakingRef.current = false;
      if (stayRef.current) startListenRef.current();
    };
    utterance.onend = done;
    utterance.onerror = done;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }

  async function focusItem(item: LibraryItem): Promise<boolean> {
    setNowId(item.id);
    bag.current.nowId = item.id;
    setView("chat");
    const cached = peekUrl(item.id);
    if (cached) setNowUrl(cached);
    if (item.kind !== "video") videoRef.current?.pause();
    if (item.kind !== "audio") audioRef.current?.pause();
    if (item.kind !== "audio" && item.kind !== "video") {
      setNeedsTap(false);
      setPlaying(false);
      return true;
    }
    const url = peekUrl(item.id) ?? (await urlFor(item.id));
    const el = item.kind === "video" ? videoRef.current : audioRef.current;
    if (!el || !url) {
      setNeedsTap(true);
      return false;
    }
    if (el.src !== url) el.src = url;
    if (!bag.current.autoplay) {
      setNeedsTap(true);
      setPlaying(false);
      return false;
    }
    try {
      await el.play();
      setNeedsTap(false);
      setPlaying(true);
      return true;
    } catch {
      setNeedsTap(true);
      setPlaying(false);
      return false;
    }
  }

  function lineFor(item: LibraryItem, started: boolean): string {
    if (item.kind === "note") return item.note;
    if (item.kind === "request") return `${item.title}. Still waiting on the file.`;
    if (item.kind === "image") return `Showing ${item.title}.`;
    if (item.kind === "file") return `${item.title}. This one isn't a player. Share or open the original.`;
    if (!started) return `${item.title} is up. Tap play if you don't hear it.`;
    return `Playing ${item.title}.`;
  }

  async function openItem(item: LibraryItem, userText: string) {
    const started = await focusItem(item);
    const line = lineFor(item, started);
    pushExchange(userText, line);
    say(item.kind === "note" ? item.note : line);
  }

  async function shareCurrent(userText: string | null) {
    const item = bag.current.items.find((entry) => entry.id === bag.current.nowId);
    if (!item) {
      const line = "Play something first, then say share.";
      if (userText) pushExchange(userText, line);
      else setBanner(line);
      say(line);
      return;
    }
    try {
      if (item.kind === "note" || item.kind === "request") {
        const text = `${item.title}\n${item.note}`;
        let line = "Copied the note.";
        try {
          await navigator.share({ title: item.title, text });
          line = "Share sheet is open.";
        } catch (error) {
          const name = error instanceof Error ? error.name : "";
          if (name === "AbortError") return;
          await navigator.clipboard.writeText(text);
        }
        if (userText) pushExchange(userText, line);
        else setBanner(line);
        say(line);
        return;
      }
      const blob = await getBlob(item.id);
      if (!blob) {
        const line = "The original file isn't on the shelf anymore.";
        if (userText) pushExchange(userText, line);
        say(line);
        return;
      }
      const file = new File([blob], item.filename, { type: item.mime || "application/octet-stream" });
      const canFiles = !navigator.canShare || navigator.canShare({ files: [file] });
      if (navigator.share && canFiles) {
        await navigator.share({ files: [file], title: item.title });
        const line = "Share sheet is open.";
        if (userText) pushExchange(userText, line);
        say(line);
        return;
      }
      downloadBlob(blob, item.filename);
      const line = "This view can't open the share sheet, so the original file downloaded.";
      if (userText) pushExchange(userText, line);
      say(line);
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      if (name === "AbortError") return;
      const blob = await getBlob(item.id).catch(() => null);
      if (blob) downloadBlob(blob, item.filename);
      const line = "Share didn't open, so the original file downloaded.";
      if (userText) pushExchange(userText, line);
      say(line);
    }
  }

  async function floatCurrent(userText: string | null) {
    const item = bag.current.items.find((entry) => entry.id === bag.current.nowId);
    const video = videoRef.current;
    if (!video || item?.kind !== "video") {
      const line = "Float needs a video. Audio stays in the bar under the chat.";
      if (userText) pushExchange(userText, line);
      else setBanner(line);
      say(line);
      return;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        const line = "Brought the video back into the chat.";
        if (userText) pushExchange(userText, line);
        say(line);
        return;
      }
      await video.play().catch(() => {});
      await video.requestPictureInPicture();
      const line = "Floating. It stays on top of the other app.";
      if (userText) pushExchange(userText, line);
      say(line);
    } catch {
      const line = "This browser wouldn't float the video. It still plays in the chat.";
      if (userText) pushExchange(userText, line);
      say(line);
    }
  }

  async function runCommand(text: string, cmd: Command) {
    const library = bag.current.items;
    if (cmd.type === "help") {
      pushExchange(text, HELP);
      say(HELP);
      return;
    }
    if (cmd.type === "pause") {
      activeMedia()?.pause();
      window.speechSynthesis?.cancel();
      pushExchange(text, "Paused.");
      say("Paused.");
      return;
    }
    if (cmd.type === "stop") {
      const el = activeMedia();
      if (el) {
        el.pause();
        el.currentTime = 0;
      }
      window.speechSynthesis?.cancel();
      pushExchange(text, "Stopped.");
      say("Stopped.");
      return;
    }
    if (cmd.type === "shelf") {
      pushExchange(text, "Shelf is open.", "shelf");
      say("Shelf is open.");
      return;
    }
    if (cmd.type === "chat") {
      setView("chat");
      pushExchange(text, "Back in the chat.");
      say("Back in the chat.");
      return;
    }
    if (cmd.type === "autoplay") {
      setAutoplay(cmd.on);
      bag.current.autoplay = cmd.on;
      localStorage.setItem("sidecar-autoplay", cmd.on ? "1" : "0");
      const line = cmd.on ? "Autoplay is on." : "Autoplay is off. Tap play when you want sound.";
      pushExchange(text, line);
      say(line);
      return;
    }
    if (cmd.type === "speak") {
      setSpeakOn(cmd.on);
      bag.current.speakOn = cmd.on;
      localStorage.setItem("sidecar-speak", cmd.on ? "1" : "0");
      const line = cmd.on ? "I'll speak replies." : "Voice replies are off.";
      pushExchange(text, line);
      if (cmd.on) say(line);
      return;
    }
    if (cmd.type === "louder" || cmd.type === "quieter") {
      const el = activeMedia();
      if (!el) {
        pushExchange(text, "Nothing is playing.");
        say("Nothing is playing.");
        return;
      }
      el.volume = Math.max(0, Math.min(1, el.volume + (cmd.type === "louder" ? 0.2 : -0.2)));
      const line = `Volume ${Math.round(el.volume * 100)} percent.`;
      pushExchange(text, line);
      say(line);
      return;
    }
    if (cmd.type === "float") {
      await floatCurrent(text);
      return;
    }
    if (cmd.type === "share") {
      await shareCurrent(text);
      return;
    }
    if (cmd.type === "add-note" || cmd.type === "add-request") {
      const kind = cmd.type === "add-note" ? "note" : "request";
      const item = await addTextItem(kind, cmd.title, cmd.body);
      const list = await listItems();
      bag.current.items = list;
      setItems(list);
      setNowId(item.id);
      const line = kind === "note" ? `Filed ${item.title}.` : `Requested ${item.title}. Attach the file when you have it.`;
      pushExchange(text, line);
      say(line);
      return;
    }
    if (cmd.type === "next" || cmd.type === "prev") {
      const item = stepItem(library, bag.current.nowId, cmd.type === "next" ? 1 : -1);
      if (!item) {
        pushExchange(text, "The shelf is empty.");
        say("The shelf is empty.");
        return;
      }
      await openItem(item, text);
      return;
    }
    const query = cmd.type === "play" ? cmd.query : cmd.query;
    const min = cmd.type === "play" ? 45 : 72;
    const hit = bestMatch(library, query, min);
    if (!hit) {
      const line =
        cmd.type === "play"
          ? `Nothing on the shelf matches ${query}.`
          : "Say play and a name, or tap plus to add a file.";
      pushExchange(text, line);
      say(line);
      return;
    }
    await openItem(hit, text);
  }

  async function run(text: string) {
    const clean = text.trim();
    if (!clean) return;
    try {
      if (!bag.current.ready) {
        const list = await boot();
        bag.current.items = list;
        bag.current.ready = true;
        setItems(list);
        setReady(true);
      }
      await runCommand(clean, parseCommand(clean));
    } catch {
      setBanner("That didn't file. Try again.");
    }
  }

  runRef.current = (text: string) => {
    void run(text);
  };

  function ensureRec(): Rec | null {
    if (recRef.current) return recRef.current;
    const Ctor = recognitionCtor();
    if (!Ctor) return null;
    const rec = new Ctor();
    rec.lang = "en-AU";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (event) => {
      let finalText = "";
      let interim = "";
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const piece = result?.[0]?.transcript ?? "";
        if (result?.isFinal) finalText += piece;
        else interim += piece;
      }
      setLiveLine((interim || finalText).trim());
      const heard = finalText.trim();
      if (heard) {
        setLiveLine("");
        setDraft("");
        runRef.current(heard);
      }
    };
    rec.onerror = (event) => {
      if (event.error === "no-speech" || event.error === "aborted") return;
      setListening(false);
      stayRef.current = false;
      setStay(false);
      setBanner(event.error === "not-allowed" ? "Microphone permission is off." : "Voice didn't catch that.");
    };
    rec.onend = () => {
      setListening(false);
      if (stayRef.current && !speakingRef.current) {
        try {
          rec.start();
          setListening(true);
        } catch {
          setListening(false);
        }
      }
    };
    recRef.current = rec;
    return rec;
  }

  function startListen() {
    const rec = ensureRec();
    if (!rec) {
      setBanner("This browser can't hear you. Type, or tap a phrase. On Android, Chrome handles voice.");
      return;
    }
    setBanner(null);
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(true);
    }
  }

  startListenRef.current = startListen;

  async function ingest(list: FileList | File[] | null) {
    const incoming = list ? Array.from(list).slice(0, 12) : [];
    if (!incoming.length) return;
    const target = attachRef.current;
    attachRef.current = null;
    try {
      if (target) {
        const file = incoming[0];
        if (!file) return;
        const item = await attachFile(target, file);
        const listItemsNow = await listItems();
        bag.current.items = listItemsNow;
        setItems(listItemsNow);
        if (item) await openItem(item, `Attach ${item.title}`);
        return;
      }
      const added: LibraryItem[] = [];
      for (const file of incoming) {
        const title = uniqueTitle([...bag.current.items, ...added], prettyName(file.name));
        added.push(await addFile(file, title));
      }
      const listItemsNow = await listItems();
      bag.current.items = listItemsNow;
      setItems(listItemsNow);
      const last = added[added.length - 1];
      if (!last) return;
      const line =
        added.length === 1
          ? `Filed ${last.title}. Original ${last.filename}.`
          : `Filed ${added.length}. ${last.title} is up. The rest are on the shelf.`;
      const started = await focusItem(last);
      pushExchange(added.length === 1 ? `Add ${last.filename}` : `Add ${added.length} files`, started ? line : `${line} Tap play if you don't hear it.`);
      say(started ? line : `${last.title} is up. Tap play if you don't hear it.`);
    } catch {
      setBanner("That file didn't fit on this device.");
    }
  }

  async function manualToggle() {
    const item = bag.current.items.find((entry) => entry.id === bag.current.nowId);
    if (!item) return;
    if (item.kind === "note" || item.kind === "request") {
      say(item.note || item.title);
      return;
    }
    const el = item.kind === "video" ? videoRef.current : audioRef.current;
    if (!el) return;
    if (!el.src || el.src === window.location.href) {
      const url = peekUrl(item.id) ?? (await urlFor(item.id));
      if (url) el.src = url;
    }
    if (playing && !needsTap) {
      el.pause();
      return;
    }
    try {
      await el.play();
      setNeedsTap(false);
      setPlaying(true);
    } catch {
      setNeedsTap(true);
    }
  }

  async function toggleMemo() {
    if (recording && memoRef.current) {
      memoRef.current.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      memoChunks.current = [];
      rec.ondataavailable = (event) => {
        if (event.data.size) memoChunks.current.push(event.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        const blob = new Blob(memoChunks.current, { type: rec.mimeType || "audio/webm" });
        if (!blob.size) return;
        const file = new File([blob], `voice-memo-${Date.now()}.webm`, { type: blob.type });
        void ingest([file]);
      };
      rec.start();
      memoRef.current = rec;
      setRecording(true);
    } catch {
      setBanner("The microphone wasn't available. Upload a file or file a request instead.");
    }
  }

  async function fileRequest() {
    const title = requestTitle.trim();
    const body = requestBody.trim();
    if (!title) return;
    await run(`add request ${title}${body ? ` that says ${body}` : ""}`);
    setRequestTitle("");
    setRequestBody("");
    setAddOpen(false);
  }

  const chips = [
    ...STARTERS.map((starter) => ({ label: starter.title, text: starter.text })),
    ...items
      .filter((item) => !STARTERS.some((starter) => starter.title === item.title))
      .slice(-2)
      .map((item) => ({ label: item.title, text: `play ${item.title}` })),
    { label: "Shelf", text: "shelf" },
  ];

  const fresh = messages.length === 1 && messages[0]?.id === "intro";

  return (
    <div className="relative mx-auto flex h-dvh w-full max-w-lg flex-col overflow-hidden bg-ink text-paper">
      <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <p className="font-display text-3xl leading-none text-paper">Sidecar</p>
          <p className="mt-1 truncate text-sm text-mute">
            {listening ? "Listening" : ready ? `${items.length} on this device` : "Opening the shelf"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setView(view === "shelf" ? "chat" : "shelf")}
          className="h-12 shrink-0 rounded-full bg-amber px-4 text-sm font-medium text-amber-ink"
        >
          {view === "shelf" ? "Chat" : "Shelf"}
        </button>
      </header>

      {view === "shelf" ? (
        <Shelf
          items={items}
          nowId={nowId}
          onOpen={(item) => {
            void openItem(item, `Play ${item.title}`);
          }}
          onDelete={(id) => {
            void removeItem(id).then(async () => {
              const list = await listItems();
              setItems(list);
              if (bag.current.nowId === id) {
                setNowId(null);
                videoRef.current?.pause();
                audioRef.current?.pause();
              }
            });
          }}
          onAttach={(id) => {
            attachRef.current = id;
            fileRef.current?.click();
          }}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="flex flex-col gap-4">
            {messages.map((msg) =>
              msg.role === "user" ? (
                <p key={msg.id} className="max-w-xs self-end break-words rounded-2xl bg-amber px-4 py-3 text-base text-amber-ink">
                  {msg.text}
                </p>
              ) : (
                <div key={msg.id} className="flex gap-3">
                  <span className="mt-2 size-2 shrink-0 rounded-full bg-amber" />
                  <p className="text-pretty text-base leading-relaxed">{msg.text}</p>
                </div>
              ),
            )}
            {fresh && (
              <div className="flex flex-col gap-2 pt-2">
                {STARTERS.map((starter) => (
                  <button
                    key={starter.title}
                    type="button"
                    onClick={() => void run(starter.text)}
                    className="flex min-h-14 items-center justify-between rounded-card border border-line bg-panel px-4 text-left"
                  >
                    <span>
                      <span className="block text-base text-paper">{starter.title}</span>
                      <span className="block text-sm text-mute">{starter.hint}</span>
                    </span>
                    <span className="text-sm font-medium text-amber">Play</span>
                  </button>
                ))}
                <p className="pt-2 text-sm text-mute">Upload with plus, or say add request and what you need.</p>
              </div>
            )}
            <div ref={endRef} />
          </div>
        </div>
      )}

      <PlayerDock
        item={nowItem}
        url={nowUrl}
        view={view}
        playing={playing}
        needsTap={needsTap}
        videoRef={videoRef}
        audioRef={audioRef}
        textPreview={textPreview}
        onToggle={() => void manualToggle()}
        onFloat={() => void floatCurrent(null)}
        onShare={() => void shareCurrent(null)}
        onAttach={() => {
          if (!nowId) return;
          attachRef.current = nowId;
          fileRef.current?.click();
        }}
        onSpeak={() => {
          const item = bag.current.items.find((entry) => entry.id === bag.current.nowId);
          if (!item) return;
          const previous = bag.current.speakOn;
          bag.current.speakOn = true;
          say(item.note || item.title);
          bag.current.speakOn = previous;
        }}
      />

      {banner && (
        <div className="flex items-center gap-3 border-t border-line px-4 py-2" role="status">
          <p className="min-w-0 flex-1 text-sm text-amber">{banner}</p>
          <button type="button" aria-label="Dismiss" onClick={() => setBanner(null)} className="grid size-11 place-items-center text-mute">
            <X className="size-4" />
          </button>
        </div>
      )}

      {liveLine && <p className="px-4 pt-2 text-lg text-amber">{liveLine}</p>}

      <div className="dock-pad border-t border-line bg-ink">
        <div className="flex gap-2 overflow-x-auto px-4 pt-3">
          {chips.map((chip) => (
            <button
              key={chip.text}
              type="button"
              onClick={() => void run(chip.text)}
              className="h-11 shrink-0 rounded-full bg-raised px-4 text-sm text-paper"
            >
              {chip.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 px-4 pt-3">
          <button
            type="button"
            aria-label="Add to the shelf"
            onClick={() => setAddOpen(true)}
            className="grid size-12 shrink-0 place-items-center rounded-full bg-raised text-paper"
          >
            <Plus className="size-5" />
          </button>
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                const value = draft;
                setDraft("");
                void run(value);
              }
            }}
            placeholder={listening ? "Listening" : "Say play, then a name"}
            aria-label="Message the shelf"
            className="h-12 min-w-0 flex-1 rounded-full border border-line bg-panel px-4 text-base text-paper outline-none placeholder:text-mute"
          />
          <button
            type="button"
            aria-pressed={listening}
            aria-label={listening ? "Stop listening" : "Listen"}
            onClick={() => {
              if (listening) {
                stayRef.current = false;
                setStay(false);
                try {
                  recRef.current?.stop();
                } catch {
                  /* already stopped */
                }
                setListening(false);
                return;
              }
              startListen();
            }}
            className={
              listening
                ? "grid size-12 shrink-0 place-items-center rounded-full bg-amber text-amber-ink ring-4 ring-amber/40"
                : "grid size-12 shrink-0 place-items-center rounded-full bg-raised text-paper"
            }
          >
            <Mic className="size-5" />
          </button>
        </div>
        <div className="flex flex-wrap gap-2 px-4 pt-2">
          <button
            type="button"
            aria-pressed={autoplay}
            onClick={() => {
              const next = !autoplay;
              setAutoplay(next);
              localStorage.setItem("sidecar-autoplay", next ? "1" : "0");
            }}
            className={autoplay ? "h-11 rounded-full px-3 text-sm text-amber" : "h-11 rounded-full px-3 text-sm text-mute"}
          >
            Autoplay
          </button>
          <button
            type="button"
            aria-pressed={speakOn}
            onClick={() => {
              const next = !speakOn;
              setSpeakOn(next);
              localStorage.setItem("sidecar-speak", next ? "1" : "0");
            }}
            className={speakOn ? "h-11 rounded-full px-3 text-sm text-amber" : "h-11 rounded-full px-3 text-sm text-mute"}
          >
            Speak
          </button>
          <button
            type="button"
            aria-pressed={stay}
            onClick={() => {
              const next = !stay;
              setStay(next);
              stayRef.current = next;
              if (next) startListen();
              else {
                try {
                  recRef.current?.stop();
                } catch {
                  /* idle */
                }
                setListening(false);
              }
            }}
            className={stay ? "h-11 rounded-full px-3 text-sm text-amber" : "h-11 rounded-full px-3 text-sm text-mute"}
          >
            Hands-free
          </button>
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        multiple
        accept="image/*,video/*,audio/*,.pdf,.txt,text/plain,application/pdf"
        className="sr-only"
        onChange={(event) => {
          void ingest(event.target.files);
          event.target.value = "";
        }}
      />

      {addOpen && (
        <div className="absolute inset-0 z-20 flex items-end bg-ink/80" onClick={() => setAddOpen(false)}>
          <div
            role="dialog"
            aria-label="Add to the shelf"
            className="dock-pad w-full rounded-t-2xl border border-line bg-panel px-4 pt-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl text-paper">Add</h2>
              <button type="button" aria-label="Close" onClick={() => setAddOpen(false)} className="grid size-12 place-items-center text-mute">
                <X className="size-5" />
              </button>
            </div>
            <p className="text-sm text-mute">Original files stay on this device.</p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="h-12 flex-1 rounded-full bg-amber text-sm font-medium text-amber-ink"
              >
                Upload
              </button>
              <button
                type="button"
                onClick={() => void toggleMemo()}
                className="h-12 flex-1 rounded-full border border-line text-sm text-paper"
              >
                {recording ? "Stop memo" : "Voice memo"}
              </button>
            </div>
            <label className="mt-4 block text-sm text-mute" htmlFor="req-title">
              Request
            </label>
            <input
              id="req-title"
              value={requestTitle}
              onChange={(event) => setRequestTitle(event.target.value)}
              placeholder="What you need"
              className="mt-1 h-12 w-full rounded-xl border border-line bg-ink px-3 text-base text-paper outline-none placeholder:text-mute"
            />
            <textarea
              value={requestBody}
              onChange={(event) => setRequestBody(event.target.value)}
              placeholder="Details, optional"
              aria-label="Request details"
              className="mt-2 min-h-24 w-full rounded-xl border border-line bg-ink px-3 py-3 text-base text-paper outline-none placeholder:text-mute"
            />
            <button
              type="button"
              onClick={() => void fileRequest()}
              className="mt-3 h-12 w-full rounded-full bg-raised text-sm font-medium text-paper"
            >
              File this request
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
