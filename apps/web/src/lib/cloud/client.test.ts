import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch, CloudDisabledError } from "./client";

describe("apiFetch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends cookies and does not call the network when the API URL is empty", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(apiFetch("/api/v1/auth/me", undefined, "  ")).rejects.toBeInstanceOf(
      CloudDisabledError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("includes credentials and joins the configured origin", async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async () => new Response("{}", { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await apiFetch(
      "/api/v1/notes",
      { method: "PUT", body: JSON.stringify({ visibility: "private" }) },
      "http://api.test/",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "http://api.test/api/v1/notes",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
      }),
    );
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
  });
});
