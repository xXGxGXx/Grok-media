import { getBlob, putItem, type LibraryItem } from "@/lib/media-db";
import { HASH_LIMIT, roleForKind, sha256Hex, sniff, type VaultRole } from "@/lib/recall";

const STARTERS: Record<string, { code: string; role: VaultRole }> = {
  "Cabin tone": { code: "SYN-TONE", role: "loop" },
  "Lane card": { code: "SYN-CARD", role: "plate" },
  "Voice card": { code: "SYN-NOTE", role: "note" },
  "Signal pass": { code: "SYN-PASS", role: "loop" },
};

function legacyCode(id: string): string {
  const compact = id.replace(/[^a-z0-9]/gi, "").slice(0, 12) || "item";
  return `legacy-${compact}`;
}

async function tonePoster(): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("poster");
  pen.fillStyle = "#141310";
  pen.fillRect(0, 0, 960, 540);
  pen.fillStyle = "#e6a23c";
  pen.fillRect(64, 64, 120, 12);
  pen.fillStyle = "#f4efe6";
  pen.font = "600 72px Georgia, serif";
  pen.fillText("Tone poster", 64, 200);
  pen.fillStyle = "#a39888";
  pen.font = "400 28px sans-serif";
  pen.fillText("Child of SYN-TONE. Not the original.", 64, 270);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("poster");
  return blob;
}

/** Fill catalog codes and, if needed, add a poster as a new file. Never replaces a stored original. */
export async function annotateLibrary(items: LibraryItem[]): Promise<LibraryItem[]> {
  const next: LibraryItem[] = [];
  for (const item of items) {
    const copy: LibraryItem = { ...item, tags: [...item.tags] };
    let changed = false;
    const starter = STARTERS[item.title];
    if (!copy.code && starter) {
      copy.code = starter.code;
      copy.role = starter.role;
      changed = true;
    }
    if (!copy.code) {
      copy.code = legacyCode(item.id);
      changed = true;
    }
    if (!copy.role) {
      copy.role = roleForKind(item.kind);
      changed = true;
    }
    if (!copy.sha256 && item.kind !== "note" && item.kind !== "request" && item.bytes <= HASH_LIMIT) {
      const blob = await getBlob(item.id);
      if (blob) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        copy.sha256 = await sha256Hex(bytes);
        copy.magic = sniff(bytes.slice(0, 32))?.magic ?? "unsniffed";
        changed = true;
      }
    }
    if (changed) await putItem(copy);
    next.push(copy);
  }

  const byCode = new Map<string, LibraryItem[]>();
  for (const item of next) {
    const code = item.code ?? "";
    const group = byCode.get(code) ?? [];
    group.push(item);
    byCode.set(code, group);
  }
  for (const group of byCode.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.createdAt - b.createdAt);
    for (const extra of group.slice(1)) {
      extra.code = legacyCode(extra.id);
      extra.role = roleForKind(extra.kind);
      delete extra.parentCode;
      await putItem(extra);
    }
  }

  const tone = next.find((item) => item.code === "SYN-TONE");
  if (tone && !next.some((item) => item.code === "SYN-TONE-poster")) {
    const poster = await tonePoster();
    const bytes = new Uint8Array(await poster.arrayBuffer());
    const sha = await sha256Hex(bytes);
    const child: LibraryItem = {
      id: "SYN-TONE-poster",
      title: "Tone poster",
      kind: "image",
      mime: "image/png",
      filename: "syn-tone-poster.png",
      bytes: poster.size,
      createdAt: Date.now(),
      tags: ["poster", "starter"],
      note: "Poster only. The cabin tone original is a different file and was not rewritten.",
      code: "SYN-TONE-poster",
      role: "poster",
      parentCode: "SYN-TONE",
      sha256: sha,
      magic: "png",
    };
    await putItem(child, new Blob([bytes], { type: "image/png" }));
    next.push(child);
  }

  return next.sort((a, b) => a.createdAt - b.createdAt);
}
