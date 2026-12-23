export type ShareKind = "playbook" | "notes";

export interface ShareTarget {
  kind: ShareKind;
  slug: string;
}

/**
 * Share links use the prerendered `/shared` page plus a query string.
 * OVH serves that directory's index.html and does not rewrite unknown paths,
 * so `/shared?playbook=` and `/shared#playbook=` both work on the static host.
 */
export function sharedPath(kind: ShareKind, slug: string): string {
  const key = kind === "playbook" ? "playbook" : "notes";
  return `/shared?${key}=${encodeURIComponent(slug)}`;
}

export function sharedUrl(kind: ShareKind, slug: string, origin: string): string {
  const root = origin.replace(/\/+$/, "");
  return `${root}${sharedPath(kind, slug)}`;
}

export function teamInviteUrl(code: string, origin: string): string {
  const root = origin.replace(/\/+$/, "");
  return `${root}/?invite=${encodeURIComponent(code)}`;
}

function readParams(raw: string): ShareTarget | null {
  const text = raw.replace(/^[?#]/, "");
  if (text.trim() === "") return null;
  const params = new URLSearchParams(text);
  const playbook = params.get("playbook")?.trim();
  if (playbook) return { kind: "playbook", slug: playbook };
  const notes = params.get("notes")?.trim();
  if (notes) return { kind: "notes", slug: notes };
  return null;
}

export function parseShareLocation(search: string, hash = ""): ShareTarget | null {
  return readParams(search) ?? readParams(hash);
}
