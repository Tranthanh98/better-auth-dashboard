import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { authClient } from "../lib/auth-client";
import { ApiError, fetchAccess, type Access } from "../lib/dashboard-api";

type AuthState =
  | { status: "loading" | "signed-out" | "denied" }
  | { status: "error"; message: string }
  | { status: "ready"; access: Access };

interface AuthContextType {
  state: AuthState;
  refresh: () => Promise<void>;
  /** Resolves to an error message, or null on success. */
  login: (email: string, password: string) => Promise<string | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });

  const refresh = useCallback(async () => {
    try {
      const access = await fetchAccess();
      setState(access ? { status: "ready", access } : { status: "signed-out" });
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        setState({ status: "denied" });
      } else {
        setState({
          status: "error",
          message:
            error instanceof Error ? error.message : "Could not reach the server",
        });
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(
    async (email: string, password: string) => {
      try {
        const { data, error } = await authClient.signIn.email({
          email,
          password,
        });
        if (error) return error.message || "Sign in failed";
        if (data && "twoFactorRedirect" in data) {
          return "This account uses two-factor authentication. Sign in through your app, then open the dashboard again.";
        }
      } catch {
        return "Could not reach the server";
      }
      await refresh();
      return null;
    },
    [refresh]
  );

  const logout = useCallback(async () => {
    await authClient.signOut().catch(() => {});
    await refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ state, refresh, login, logout }),
    [state, refresh, login, logout]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}

/** For pages rendered inside RequireAdmin. */
export function useAccess() {
  const { state } = useAuth();
  if (state.status !== "ready") {
    throw new Error("useAccess must be used within RequireAdmin");
  }
  return state.access;
}
