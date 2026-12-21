import { parsePlaybookImageDataUrls } from "@/lib/playbook/playbookImageStore";
import { encodePlaybookBundleImages } from "@/lib/playbook/transfer";
import { parsePlaybook } from "@/lib/playbook/parse";
import type { Playbook } from "@/lib/playbook/types";
import { isRecord } from "@/lib/validate/guards.ts";
import { apiJson } from "./client";
import { metaFromPlaybook, readPlaybookMeta, writePlaybookMeta } from "./store";
import type { PlaybookRecord, Visibility } from "./types";

/** Cloud document: the playbook JSON plus optional photo data URLs. */
export interface PlaybookCloudPayload {
  playbook: Playbook;
  images: Record<string, string>;
}

export function buildPlaybookPayload(
  playbook: Playbook,
  images: Record<string, string> = {},
): PlaybookCloudPayload {
  return { playbook, images };
}

export function readPlaybookPayload(value: unknown): PlaybookCloudPayload | null {
  if (!isRecord(value)) return null;
  const playbook = parsePlaybook(value.playbook);
  if (!playbook) return null;
  return { playbook, images: parsePlaybookImageDataUrls(value.images) };
}

export function playbookRequestBody(
  playbook: Playbook,
  images: Record<string, string>,
  visibility: Visibility,
  teamId: string | null,
): {
  title: string;
  map_name: string;
  payload: PlaybookCloudPayload;
  visibility: Visibility;
  team_id: string | null;
  client_id: string;
} {
  return {
    title: playbook.title,
    map_name: playbook.mapName,
    payload: buildPlaybookPayload(playbook, images),
    visibility,
    team_id: visibility === "team" ? teamId : null,
    client_id: playbook.key,
  };
}

export async function syncPlaybook(
  playbook: Playbook,
  visibility: Visibility,
  teamId: string | null,
): Promise<PlaybookRecord> {
  const images = await encodePlaybookBundleImages([playbook]);
  const body = playbookRequestBody(playbook, images, visibility, teamId);
  const existing = readPlaybookMeta(playbook.key);
  const record = existing
    ? await apiJson<PlaybookRecord>(`/api/v1/playbooks/${encodeURIComponent(existing.serverId)}`, {
        method: "PUT",
        body: JSON.stringify(body),
      })
    : await apiJson<PlaybookRecord>("/api/v1/playbooks", {
        method: "POST",
        body: JSON.stringify(body),
      });
  writePlaybookMeta(playbook.key, metaFromPlaybook(record));
  return record;
}

export async function listPlaybooks(): Promise<PlaybookRecord[]> {
  const body = await apiJson<{ playbooks: PlaybookRecord[] }>("/api/v1/playbooks");
  return body.playbooks;
}

export async function fetchSharedPlaybook(slug: string): Promise<PlaybookRecord> {
  return apiJson<PlaybookRecord>(`/api/v1/shared/playbooks/${encodeURIComponent(slug)}`);
}
