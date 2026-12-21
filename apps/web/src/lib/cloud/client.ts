import { apiBaseUrl, normalizeApiBase } from "./config";

export class CloudApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "CloudApiError";
    this.status = status;
  }
}

export class CloudDisabledError extends Error {
  constructor() {
    super("Cloud API is not configured");
    this.name = "CloudDisabledError";
  }
}

export async function apiFetch(
  path: string,
  init: RequestInit = {},
  base = apiBaseUrl(),
): Promise<Response> {
  const root = normalizeApiBase(base);
  if (!root) {
    throw new CloudDisabledError();
  }
  const headers = new Headers(init.headers);
  if (init.body != null && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return fetch(`${root}${path}`, {
    ...init,
    credentials: "include",
    headers,
  });
}

export async function readError(response: Response): Promise<CloudApiError> {
  let message = response.statusText || "Request failed";
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error.trim() !== "") {
      message = body.error;
    }
  } catch {
    // Non-JSON errors still surface the status text.
  }
  return new CloudApiError(response.status, message);
}

export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(path, init);
  if (!response.ok) {
    throw await readError(response);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}
