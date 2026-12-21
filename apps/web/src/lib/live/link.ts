/**
 * Join links use the prerendered `/live` page plus a query string.
 * Static hosting serves that directory's index.html and does not rewrite unknown paths.
 */

export function livePath(roomId: string): string {
  return `/live?room=${encodeURIComponent(roomId)}`;
}

export function liveUrl(roomId: string, origin: string): string {
  const root = origin.replace(/\/+$/, "");
  return `${root}${livePath(roomId)}`;
}

function readRoom(raw: string): string | null {
  const text = raw.replace(/^[?#]/, "");
  if (text.trim() === "") return null;
  const room = new URLSearchParams(text).get("room")?.trim();
  return room ? room : null;
}

export function parseLiveLocation(search: string, hash = ""): string | null {
  return readRoom(search) ?? readRoom(hash);
}
