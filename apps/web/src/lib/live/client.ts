import { apiFetch, apiJson, readError } from "@/lib/cloud/client";
import { apiBaseUrl, normalizeApiBase } from "@/lib/cloud/config";
import type { ClientMessage } from "./protocol";

export type RoomVisibility = "link" | "team";

export interface RoomDemoMeta {
  map_name: string;
  match_label: string;
  payload_bytes: number;
}

export interface RoomInfo {
  id: string;
  visibility: RoomVisibility;
  team_id: string | null;
  host_steam_id: string;
  host_display_name: string;
  demo_meta: RoomDemoMeta;
  payload_ready: boolean;
  participant_count: number;
}

export async function createRoom(input: {
  visibility: RoomVisibility;
  teamId: string | null;
  mapName: string;
  matchLabel: string;
}): Promise<RoomInfo> {
  return apiJson<RoomInfo>("/api/v1/rooms", {
    method: "POST",
    body: JSON.stringify({
      visibility: input.visibility,
      team_id: input.visibility === "team" ? input.teamId : null,
      demo_meta: { map_name: input.mapName, match_label: input.matchLabel },
    }),
  });
}

export async function uploadRoomPayload(roomId: string, bytes: Uint8Array): Promise<void> {
  const response = await apiFetch(`/api/v1/rooms/${encodeURIComponent(roomId)}/payload`, {
    method: "PUT",
    headers: { "content-type": "application/octet-stream" },
    body: new Blob([bytes.slice()]),
  });
  if (!response.ok) throw await readError(response);
}

export async function fetchRoom(roomId: string): Promise<Response> {
  return apiFetch(`/api/v1/rooms/${encodeURIComponent(roomId)}`);
}

export async function downloadRoomPayload(roomId: string): Promise<Uint8Array> {
  const response = await apiFetch(`/api/v1/rooms/${encodeURIComponent(roomId)}/payload`);
  if (!response.ok) throw await readError(response);
  return new Uint8Array(await response.arrayBuffer());
}

export async function closeRoom(roomId: string): Promise<void> {
  await apiJson<void>(`/api/v1/rooms/${encodeURIComponent(roomId)}`, { method: "DELETE" });
}

export function roomSocketUrl(roomId: string, base = apiBaseUrl()): string {
  const root = normalizeApiBase(base).replace(/^http/, "ws");
  return `${root}/ws/rooms/${encodeURIComponent(roomId)}`;
}

export function sendClientMessage(socket: WebSocket, message: ClientMessage): void {
  if (socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify(message));
}
