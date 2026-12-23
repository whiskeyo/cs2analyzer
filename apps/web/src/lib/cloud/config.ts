/** Cloud features stay off until a build sets `VITE_API_URL`. */

export function normalizeApiBase(value: string | undefined | null): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\/+$/, "");
}

export function apiBaseUrl(): string {
  return normalizeApiBase(import.meta.env.VITE_API_URL);
}

export function cloudEnabled(): boolean {
  return apiBaseUrl() !== "";
}

/** Local and CI only. Production builds leave this unset. */
export function devAuthEnabled(): boolean {
  return import.meta.env.VITE_DEV_AUTH === "true";
}

export function steamLoginUrl(): string {
  return `${apiBaseUrl()}/api/v1/auth/steam/login`;
}
