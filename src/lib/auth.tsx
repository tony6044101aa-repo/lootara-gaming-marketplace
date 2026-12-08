import type { Session, User } from "@supabase/supabase-js";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";

type AuthContextValue = {
  user: User | null;
  session: Session | null;
  roles: string[];
  loading: boolean;
  isAdmin: boolean;
  isSeller: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: {
    email: string;
    password: string;
    username: string;
    displayName?: string;
  }) => Promise<{ needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  refreshRoles: () => Promise<string[]>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const loadRoles = useCallback(async (user: User | null) => {
    if (!user) {
      setRoles([]);
      return [];
    }
    try {
      const { data } = await db.from("user_roles").select("role").eq("user_id", user.id);
      const list = ((data ?? []) as { role: string }[]).map((row) => row.role);
      setRoles(list);
      return list;
    } catch (error) {
      console.error("[Auth] Não foi possível carregar os papéis do usuário:", error);
      setRoles([]);
      return [];
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    try {
      supabase.auth
        .getSession()
        .then(({ data }) => {
          if (!active) return;
          setSession(data.session);
          setLoading(false);
          void loadRoles(data.session?.user ?? null);
        })
        .catch((error) => {
          console.error("[Auth] Não foi possível abrir a sessão:", error);
          if (active) setLoading(false);
        });

      const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
        if (!active) return;
        setSession(nextSession);
        setLoading(false);
        void loadRoles(nextSession?.user ?? null);
      });
      unsubscribe = () => subscription.subscription.unsubscribe();
    } catch (error) {
      // A missing/misconfigured Supabase env must not crash the whole app shell.
      // Pages that need data surface their own DbError/empty states instead.
      console.error("[Auth] Supabase indisponível nesta implantação:", error);
      setLoading(false);
    }

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [loadRoles]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
  }, []);

  const signUp = useCallback(
    async (input: { email: string; password: string; username: string; displayName?: string }) => {
      const { data, error } = await supabase.auth.signUp({
        email: input.email,
        password: input.password,
        options: {
          data: {
            username: input.username,
            display_name: input.displayName || input.username,
          },
          ...(typeof window !== "undefined"
            ? { emailRedirectTo: `${window.location.origin}/` }
            : {}),
        },
      });
      if (error) throw new Error(error.message);
      return { needsConfirmation: !data.session };
    },
    [],
  );

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setRoles([]);
  }, []);

  const refreshRoles = useCallback(
    async () => loadRoles(session?.user ?? null),
    [loadRoles, session?.user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      session,
      roles,
      loading,
      isAdmin: roles.includes("admin"),
      isSeller: roles.includes("seller"),
      signIn,
      signUp,
      signOut,
      refreshRoles,
    }),
    [loading, roles, session, signIn, signOut, signUp, refreshRoles],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
