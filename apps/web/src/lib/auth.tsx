"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, refresh, setAccessToken, setOnAuthLost } from "./api";

export type Role = "POLICYHOLDER" | "AGENT" | "UNDERWRITER" | "CLAIMS_OFFICER" | "FINANCE_OFFICER" | "ADMIN";
export interface User { id: string; email: string; fullName?: string; role: Role; permissions: string[] }
interface Ctx { user: User | null; loading: boolean; login: (email: string, password: string) => Promise<void>; logout: () => Promise<void>; can: (p: string) => boolean }

const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setOnAuthLost(() => { setAccessToken(null); setUser(null); });
    refresh().then(async (ok) => {
      if (ok) setUser((await api<{ data: User }>("/auth/me")).data);
    }).finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api<{ data: { accessToken: string; user: User } }>("/auth/login", { method: "POST", json: { email, password } });
    setAccessToken(r.data.accessToken);
    setUser((await api<{ data: User }>("/auth/me")).data);
  }, []);

  const logout = useCallback(async () => {
    await api("/auth/logout", { method: "POST", headers: { "x-requested-with": "insurecore" } }).catch(() => undefined);
    setAccessToken(null);
    setUser(null);
  }, []);

  // UI convenience only: every permission is enforced again by the API.
  const can = useCallback((p: string) => !!user?.permissions.includes(p), [user]);
  return <AuthCtx.Provider value={{ user, loading, login, logout, can }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
};
