"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";
import type { User } from "oidc-client-ts";
import { getUserManager } from "../lib/auth";
import { COGNITO_CLIENT_ID, COGNITO_DOMAIN } from "../lib/config";

type AuthContextType = {
  loading: boolean;
  email: string | null;
  idToken: string | null;
  signIn: (returnTo?: string) => void;
  signOut: () => void;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const manager = getUserManager();
    let cancelled = false;

    async function restore(): Promise<User | null> {
      try {
        const stored = await manager.getUser();
        if (stored && stored.expired) {
          try {
            return await manager.signinSilent(); // uses the refresh token
          } catch {
            return null;
          }
        }
        return stored;
      } catch {
        return null;
      }
    }

    restore().then((restored) => {
      if (!cancelled) {
        setUser(restored);
        setLoading(false);
      }
    });

    const onLoaded = (loaded: User) => setUser(loaded);
    const onUnloaded = () => setUser(null);
    manager.events.addUserLoaded(onLoaded);
    manager.events.addUserUnloaded(onUnloaded);

    return () => {
      cancelled = true;
      manager.events.removeUserLoaded(onLoaded);
      manager.events.removeUserUnloaded(onUnloaded);
    };
  }, []);

  const signIn = useCallback((returnTo?: string) => {
    const target =
      returnTo ?? `${window.location.pathname}${window.location.search}`;
    void getUserManager().signinRedirect({ state: { returnTo: target } });
  }, []);

  const signOut = useCallback(() => {
    void getUserManager()
      .removeUser()
      .then(() => {
        const home = `${window.location.origin}/`;
        if (COGNITO_DOMAIN && COGNITO_CLIENT_ID) {
          // Also ends the Cognito hosted-UI session, so the next sign-in asks for a password again
          window.location.href =
            `${COGNITO_DOMAIN}/logout?client_id=${encodeURIComponent(COGNITO_CLIENT_ID)}` +
            `&logout_uri=${encodeURIComponent(home)}`;
        } else {
          window.location.href = home;
        }
      });
  }, []);

  const value = useMemo<AuthContextType>(
    () => ({
      loading,
      email: typeof user?.profile?.email === "string" ? user.profile.email : null,
      idToken: user && !user.expired ? (user.id_token ?? null) : null,
      signIn,
      signOut,
    }),
    [loading, user, signIn, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }

  return context;
}
