import { useMemo, useState } from "react";
import { AudioLines, FileText, Image as ImageIcon, Search, Square, StickyNote, Trash2, Video } from "lucide-react";
import { formatBytes, kindLabel, type LibraryItem, type MediaKind } from "@/lib/media-db";

type Filter = "all" | "playable" | "notes" | "requests";

function KindIcon({ kind }: { kind: MediaKind }) {
  const className = "size-5 text-amber";
  if (kind === "video") return <Video className={className} />;
  if (kind === "audio") return <AudioLines className={className} />;
  if (kind === "image") return <ImageIcon className={className} />;
  if (kind === "note") return <StickyNote className={className} />;
  if (kind === "request") return <Square className={className} />;
  return <FileText className={className} />;
}

export function Shelf({
  items,
  nowId,
  onOpen,
  onDelete,
  onAttach,
}: {
  items: LibraryItem[];
  nowId: string | null;
  onOpen: (item: LibraryItem) => void;
  onDelete: (id: string) => void;
  onAttach: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "playable" && item.kind !== "video" && item.kind !== "audio" && item.kind !== "image") return false;
      if (filter === "notes" && item.kind !== "note") return false;
      if (filter === "requests" && item.kind !== "request") return false;
      if (!q) return true;
      return `${item.title} ${item.filename} ${item.note} ${item.tags.join(" ")}`.toLowerCase().includes(q);
    });
  }, [items, query, filter]);

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "playable", label: "Playable" },
    { id: "notes", label: "Notes" },
    { id: "requests", label: "Requests" },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-4 pt-4">
        <label className="flex h-12 items-center gap-2 rounded-card border border-line bg-panel px-3">
          <Search className="size-5 shrink-0 text-mute" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search the shelf"
            aria-label="Search the shelf"
            className="min-w-0 flex-1 bg-transparent text-base text-paper outline-none placeholder:text-mute"
          />
        </label>
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {filters.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-pressed={filter === entry.id}
              onClick={() => setFilter(entry.id)}
              className={
                filter === entry.id
                  ? "h-11 shrink-0 rounded-full bg-amber px-4 text-sm font-medium text-amber-ink"
                  : "h-11 shrink-0 rounded-full bg-raised px-4 text-sm text-paper"
              }
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto px-4 pt-2">
        {shown.length === 0 && (
          <li className="py-8 text-base text-mute">
            {items.length === 0 ? "Nothing filed yet. Use plus to upload, or say add request." : "Nothing in this cut of the shelf."}
          </li>
        )}
        {shown.map((item) => {
          const meta =
            item.kind === "request"
              ? "Waiting for a file"
              : item.kind === "note"
                ? "Spoken note"
                : `${kindLabel(item.kind)} · ${formatBytes(item.bytes)}`;
          return (
            <li key={item.id} className="flex items-center gap-2 border-b border-line py-2">
              <button
                type="button"
                onClick={() => onOpen(item)}
                className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-raised">
                  <KindIcon kind={item.kind} />
                </span>
                <span className="min-w-0">
                  <span className={`block truncate text-base ${item.id === nowId ? "text-amber" : "text-paper"}`}>{item.title}</span>
                  <span className="block truncate text-sm text-mute">{meta}</span>
                </span>
              </button>
              {item.kind === "request" && confirmId !== item.id && (
                <button
                  type="button"
                  onClick={() => onAttach(item.id)}
                  className="h-12 shrink-0 rounded-full bg-amber px-4 text-sm font-medium text-amber-ink"
                >
                  Attach
                </button>
              )}
              {confirmId === item.id ? (
                <div className="flex shrink-0 gap-2">
                  <button type="button" onClick={() => setConfirmId(null)} className="h-12 rounded-full px-3 text-sm text-mute">
                    Keep
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDelete(item.id);
                      setConfirmId(null);
                    }}
                    className="h-12 rounded-full border border-line px-4 text-sm text-paper"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label={`Remove ${item.title}`}
                  onClick={() => setConfirmId(item.id)}
                  className="grid size-12 shrink-0 place-items-center rounded-full text-mute"
                >
                  <Trash2 className="size-5" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <details className="px-4 py-4 text-sm text-mute">
        <summary className="text-base text-paper">Beside another AI app</summary>
        <p className="mt-2 text-pretty leading-relaxed">
          Files stay on this phone. They play in this chat, as the original. Say float to keep a video on top of Grok or any other app. Say share to hand that file to an app that can take it. On Android, split the screen from recents if you want both open.
        </p>
      </details>
    </div>
  );
}
