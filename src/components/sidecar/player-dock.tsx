import { useEffect, useState, type RefObject } from "react";
import { Pause, PictureInPicture, Play, Share2 } from "lucide-react";
import { formatBytes, kindLabel, type LibraryItem } from "@/lib/media-db";

function formatClock(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const seconds = Math.floor(value);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function AudioScrub({ audioRef, active }: { audioRef: RefObject<HTMLAudioElement | null>; active: boolean }) {
  const [clock, setClock] = useState({ t: 0, d: 0 });

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !active) return;
    const tick = () => {
      setClock({ t: el.currentTime || 0, d: Number.isFinite(el.duration) ? el.duration : 0 });
    };
    tick();
    el.addEventListener("timeupdate", tick);
    el.addEventListener("durationchange", tick);
    return () => {
      el.removeEventListener("timeupdate", tick);
      el.removeEventListener("durationchange", tick);
    };
  }, [audioRef, active]);

  if (!active) return null;

  return (
    <div className="flex items-center gap-3 px-4 pt-3">
      <span className="w-10 text-sm tabular-nums text-mute">{formatClock(clock.t)}</span>
      <input
        className="min-w-0 flex-1"
        type="range"
        min={0}
        max={clock.d || 0}
        step={0.1}
        value={Math.min(clock.t, clock.d || 0)}
        aria-label="Position in the audio"
        onChange={(event) => {
          const el = audioRef.current;
          if (!el) return;
          el.currentTime = Number(event.target.value);
        }}
      />
      <span className="w-10 text-right text-sm tabular-nums text-mute">{formatClock(clock.d)}</span>
    </div>
  );
}

export function PlayerDock({
  item,
  url,
  view,
  playing,
  needsTap,
  videoRef,
  audioRef,
  textPreview,
  onToggle,
  onFloat,
  onShare,
  onAttach,
  onSpeak,
}: {
  item: LibraryItem | null;
  url: string | null;
  view: "chat" | "shelf";
  playing: boolean;
  needsTap: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  audioRef: RefObject<HTMLAudioElement | null>;
  textPreview: string;
  onToggle: () => void;
  onFloat: () => void;
  onShare: () => void;
  onAttach: () => void;
  onSpeak: () => void;
}) {
  const showVideo = item?.kind === "video";
  const videoClass = showVideo
    ? view === "chat"
      ? "max-h-64 w-full bg-ink"
      : "max-h-24 w-full bg-ink"
    : "pointer-events-none absolute h-px w-px opacity-0";

  return (
    <section
      className={item ? "relative border-t border-line bg-panel" : "pointer-events-none absolute h-px w-px overflow-hidden"}
      aria-label={item ? `Now playing ${item.title}` : undefined}
      aria-hidden={item ? undefined : true}
    >
      <video ref={videoRef} playsInline preload="auto" controls={Boolean(showVideo)} className={videoClass} />
      <audio ref={audioRef} preload="auto" className="pointer-events-none absolute top-0 left-0 h-px w-px opacity-0" />

      {needsTap && showVideo && (
        <div className="absolute inset-x-0 top-0 z-10 flex justify-center pt-8">
          <button
            type="button"
            onClick={onToggle}
            className="flex h-14 items-center gap-2 rounded-full bg-amber px-5 text-base font-medium text-amber-ink"
          >
            <Play className="ml-0.5 size-5" />
            Play
          </button>
        </div>
      )}

      {item?.kind === "image" && url && view === "chat" && (
        <img src={url} alt={item.title} className="still max-h-64 w-full object-contain bg-ink" />
      )}

      {item?.kind === "file" && item.mime === "application/pdf" && url && view === "chat" && (
        <iframe title={item.title} src={url} className="h-64 w-full bg-ink" />
      )}

      {item?.kind === "file" && textPreview && view === "chat" && (
        <p className="max-h-48 overflow-y-auto px-4 pt-4 text-pretty text-base leading-relaxed">{textPreview}</p>
      )}

      {(item?.kind === "note" || item?.kind === "request") && view === "chat" && (
        <div className="px-4 pt-4">
          <p className="font-display text-2xl leading-snug text-balance text-paper">{item.kind === "request" ? item.title : item.note}</p>
          {item.kind === "request" && <p className="mt-2 text-pretty text-base leading-relaxed text-mute">{item.note}</p>}
        </div>
      )}

      {item?.kind === "audio" && view === "chat" && <AudioScrub audioRef={audioRef} active />}

      {item && (
        <div className="flex items-center gap-2 px-4 py-3">
          {(item.kind === "audio" || item.kind === "video") && (
            <button
              type="button"
              onClick={onToggle}
              aria-label={playing && !needsTap ? "Pause" : "Play"}
              className="grid size-12 shrink-0 place-items-center rounded-full bg-amber text-amber-ink"
            >
              {playing && !needsTap ? <Pause className="size-5" /> : <Play className="ml-0.5 size-5" />}
            </button>
          )}
          {(item.kind === "note" || item.kind === "request") && (
            <button
              type="button"
              onClick={onSpeak}
              className="h-12 shrink-0 rounded-full bg-amber px-4 text-sm font-medium text-amber-ink"
            >
              Speak
            </button>
          )}
          {item.kind === "request" && (
            <button
              type="button"
              onClick={onAttach}
              className="h-12 shrink-0 rounded-full border border-line px-4 text-sm text-paper"
            >
              Attach
            </button>
          )}
          {item.kind === "video" && (
            <button
              type="button"
              onClick={onFloat}
              aria-label="Float over another app"
              className="grid size-12 shrink-0 place-items-center rounded-full bg-raised text-paper"
            >
              <PictureInPicture className="size-5" />
            </button>
          )}
          <button
            type="button"
            onClick={onShare}
            aria-label="Share the original file"
            className="grid size-12 shrink-0 place-items-center rounded-full bg-raised text-paper"
          >
            <Share2 className="size-5" />
          </button>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base text-paper">{item.title}</span>
            <span className="block truncate text-sm text-mute">
              {item.kind === "note" || item.kind === "request"
                ? kindLabel(item.kind)
                : `${item.filename} · ${formatBytes(item.bytes)} · original`}
              {needsTap && item.kind === "audio" ? " · tap play" : ""}
            </span>
          </span>
        </div>
      )}
    </section>
  );
}
