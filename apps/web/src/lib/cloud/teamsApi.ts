import { apiJson } from "./client";
import type { TeamSummary } from "./types";

export async function listTeams(): Promise<TeamSummary[]> {
  const body = await apiJson<{ teams: TeamSummary[] }>("/api/v1/teams");
  return body.teams;
}

export async function createTeam(name: string): Promise<TeamSummary> {
  return apiJson<TeamSummary>("/api/v1/teams", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export async function teamDetail(id: string): Promise<TeamSummary> {
  return apiJson<TeamSummary>(`/api/v1/teams/${encodeURIComponent(id)}`);
}

export async function rotateInvite(id: string): Promise<string> {
  const body = await apiJson<{ invite_code: string }>(
    `/api/v1/teams/${encodeURIComponent(id)}/invite/rotate`,
    { method: "POST", body: "{}" },
  );
  return body.invite_code;
}

export async function joinTeam(inviteCode: string): Promise<TeamSummary> {
  return apiJson<TeamSummary>("/api/v1/teams/join", {
    method: "POST",
    body: JSON.stringify({ invite_code: inviteCode }),
  });
}

export async function removeMember(teamId: string, steamId: string): Promise<void> {
  await apiJson<void>(
    `/api/v1/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(steamId)}`,
    { method: "DELETE" },
  );
}

export async function deleteTeam(id: string): Promise<void> {
  await apiJson<void>(`/api/v1/teams/${encodeURIComponent(id)}`, { method: "DELETE" });
}
