import { apiJson } from "./client";
import type { Visibility } from "./types";

export interface SavedRoundSummary {
  id: string;
  owner_id: string;
  team_id: string | null;
  visibility: Visibility;
  share_slug: string | null;
  title: string;
  map_name: string;
  round_numbers: number[];
  created_at: string;
  updated_at: string;
}

export interface SavedRoundRecord extends SavedRoundSummary {
  payload_gzip: string;
}

export async function listSavedRounds(): Promise<SavedRoundSummary[]> {
  const body = await apiJson<{ saved_rounds: SavedRoundSummary[] }>("/api/v1/saved-rounds");
  return body.saved_rounds;
}

export async function createSavedRound(input: {
  title: string;
  mapName: string;
  roundNumbers: number[];
  visibility: Visibility;
  teamId: string | null;
  payloadGzip: string;
}): Promise<SavedRoundRecord> {
  return apiJson<SavedRoundRecord>("/api/v1/saved-rounds", {
    method: "POST",
    body: JSON.stringify({
      title: input.title,
      map_name: input.mapName,
      round_numbers: input.roundNumbers,
      visibility: input.visibility,
      team_id: input.visibility === "team" ? input.teamId : null,
      payload_gzip: input.payloadGzip,
    }),
  });
}

export async function fetchSavedRound(id: string): Promise<SavedRoundRecord> {
  return apiJson<SavedRoundRecord>(`/api/v1/saved-rounds/${encodeURIComponent(id)}`);
}

export async function fetchSharedRounds(slug: string): Promise<SavedRoundRecord> {
  return apiJson<SavedRoundRecord>(`/api/v1/shared/rounds/${encodeURIComponent(slug)}`);
}

export async function deleteSavedRound(id: string): Promise<void> {
  await apiJson<void>(`/api/v1/saved-rounds/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
