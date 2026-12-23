import type { CloudMeta, NoteRecord, PlaybookRecord, Visibility } from "./types";

const NOTES_KEY = "cs2analyzer.cloud.notes";
const PLAYBOOKS_KEY = "cs2analyzer.cloud.playbooks";

const VISIBILITIES: readonly Visibility[] = ["private", "team", "link"];

function isVisibility(value: unknown): value is Visibility {
  return typeof value === "string" && VISIBILITIES.some((item) => item === value);
}

function readMap(storageKey: string): Record<string, CloudMeta> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, CloudMeta> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (!value || typeof value !== "object") continue;
      const row = value as Partial<CloudMeta>;
      if (typeof row.serverId !== "string" || typeof row.version !== "number") continue;
      if (!isVisibility(row.visibility)) continue;
      out[key] = {
        serverId: row.serverId,
        version: row.version,
        visibility: row.visibility,
        teamId: typeof row.teamId === "string" ? row.teamId : null,
        shareSlug: typeof row.shareSlug === "string" ? row.shareSlug : null,
      };
    }
    return out;
  } catch {
    return {};
  }
}

function writeMap(storageKey: string, map: Record<string, CloudMeta>): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(storageKey, JSON.stringify(map));
}

export function metaFromNote(note: NoteRecord): CloudMeta {
  return {
    serverId: note.id,
    version: note.version,
    visibility: note.visibility,
    teamId: note.team_id,
    shareSlug: note.share_slug,
  };
}

export function metaFromPlaybook(book: PlaybookRecord): CloudMeta {
  return {
    serverId: book.id,
    version: book.version,
    visibility: book.visibility,
    teamId: book.team_id,
    shareSlug: book.share_slug,
  };
}

export function readNoteMeta(demoHash: string): CloudMeta | null {
  return readMap(NOTES_KEY)[demoHash] ?? null;
}

export function writeNoteMeta(demoHash: string, meta: CloudMeta): void {
  const map = readMap(NOTES_KEY);
  map[demoHash] = meta;
  writeMap(NOTES_KEY, map);
}

export function readPlaybookMeta(clientId: string): CloudMeta | null {
  return readMap(PLAYBOOKS_KEY)[clientId] ?? null;
}

export function writePlaybookMeta(clientId: string, meta: CloudMeta): void {
  const map = readMap(PLAYBOOKS_KEY);
  map[clientId] = meta;
  writeMap(PLAYBOOKS_KEY, map);
}
