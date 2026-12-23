export type Visibility = "private" | "team" | "link";

export interface Me {
  steam_id: string;
  display_name: string;
  avatar_url: string | null;
}

export interface TeamMember {
  steam_id: string;
  display_name: string;
  role: string;
  joined_at: string;
}

export interface TeamSummary {
  id: string;
  name: string;
  owner_steam_id: string;
  role: string;
  member_count: number;
  invite_code: string;
  created_at: string;
  updated_at: string;
  members?: TeamMember[];
}

export interface NoteRecord {
  id: string;
  demo_hash: string;
  owner_steam_id: string;
  visibility: Visibility;
  team_id: string | null;
  share_slug: string | null;
  payload: unknown;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface PlaybookRecord {
  id: string;
  client_id: string | null;
  owner_steam_id: string;
  title: string;
  map_name: string | null;
  visibility: Visibility;
  team_id: string | null;
  share_slug: string | null;
  payload: unknown;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface CloudMeta {
  serverId: string;
  version: number;
  visibility: Visibility;
  teamId: string | null;
  shareSlug: string | null;
}
