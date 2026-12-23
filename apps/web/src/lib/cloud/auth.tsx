import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { apiFetch, apiJson } from "./client";
import { cloudEnabled } from "./config";
import type { Me } from "./types";

interface AuthState {
  enabled: boolean;
  ready: boolean;
  user: Me | null;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  devLogin: (steamId: string, displayName: string) => Promise<void>;
  updateDisplayName: (displayName: string) => Promise<void>;
}

const DISABLED: AuthState = {
  enabled: false,
  ready: true,
  user: null,
  refresh: async () => undefined,
  logout: async () => undefined,
  devLogin: async () => undefined,
  updateDisplayName: async () => undefined,
};

const AuthContext = createContext<AuthState>(DISABLED);

export function AuthProvider({ children }: { children: ReactNode }) {
  const enabled = cloudEnabled();
  const [user, setUser] = useState<Me | null>(null);
  const [ready, setReady] = useState(!enabled);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setUser(null);
      setReady(true);
      return;
    }
    try {
      const response = await apiFetch("/api/v1/auth/me");
      if (!response.ok) {
        setUser(null);
        return;
      }
      setUser((await response.json()) as Me);
    } catch {
      setUser(null);
    } finally {
      setReady(true);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void apiFetch("/api/v1/auth/me")
      .then(async (response) => {
        if (cancelled || !response.ok) return null;
        return (await response.json()) as Me;
      })
      .then((me) => {
        if (cancelled) return;
        setUser(me);
        setReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        setUser(null);
        setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const logout = useCallback(async () => {
    if (!enabled) return;
    try {
      await apiJson<void>("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // The cookie is cleared locally even if the API is unreachable.
    }
    setUser(null);
  }, [enabled]);

  const devLogin = useCallback(async (steamId: string, displayName: string) => {
    const me = await apiJson<Me>("/api/v1/auth/dev/login", {
      method: "POST",
      body: JSON.stringify({ steam_id: steamId, display_name: displayName }),
    });
    setUser(me);
    setReady(true);
  }, []);

  const updateDisplayName = useCallback(async (displayName: string) => {
    const me = await apiJson<Me>("/api/v1/auth/me", {
      method: "PATCH",
      body: JSON.stringify({ displayName }),
    });
    setUser(me);
  }, []);

  const value = useMemo<AuthState>(
    () => ({ enabled, ready, user, refresh, logout, devLogin, updateDisplayName }),
    [enabled, ready, user, refresh, logout, devLogin, updateDisplayName],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
