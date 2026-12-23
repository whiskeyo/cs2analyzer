import type { ReviewProject } from "@/lib/notes/projectStore";
import { parseProject } from "@/lib/notes/projectStore";
import { apiJson } from "./client";
import { metaFromNote, writeNoteMeta } from "./store";
import type { NoteRecord, Visibility } from "./types";

/**
 * `payload` is the IndexedDB `ReviewProject` (schema 4). `demo_hash` is
 * `project.key` (`map|rounds|steam ids|file name`). File handles stay local.
 */
export function noteRequestBody(
  project: ReviewProject,
  visibility: Visibility,
  teamId: string | null,
): { payload: ReviewProject; visibility: Visibility; team_id: string | null } {
  return {
    payload: project,
    visibility,
    team_id: visibility === "team" ? teamId : null,
  };
}

export function readNotePayload(value: unknown): ReviewProject | null {
  return parseProject(value);
}

export async function syncNote(
  project: ReviewProject,
  visibility: Visibility,
  teamId: string | null,
): Promise<NoteRecord> {
  const record = await apiJson<NoteRecord>(
    `/api/v1/notes/by-demo/${encodeURIComponent(project.key)}`,
    {
      method: "PUT",
      body: JSON.stringify(noteRequestBody(project, visibility, teamId)),
    },
  );
  writeNoteMeta(project.key, metaFromNote(record));
  return record;
}

export async function listNotes(demoHash?: string): Promise<NoteRecord[]> {
  const query = demoHash ? `?demo_hash=${encodeURIComponent(demoHash)}` : "";
  const body = await apiJson<{ notes: NoteRecord[] }>(`/api/v1/notes${query}`);
  return body.notes;
}

export async function fetchSharedNote(slug: string): Promise<NoteRecord> {
  return apiJson<NoteRecord>(`/api/v1/shared/notes/${encodeURIComponent(slug)}`);
}
