import {
  createContext,
  createSignal,
  onMount,
  useContext,
  type Accessor,
  type ParentProps,
  type Setter,
} from "solid-js";

import { api, ApiError, type User } from "./api";

interface AuthContextValue {
  user: Accessor<User | null>;
  ready: Accessor<boolean>;
  setUser: Setter<User | null>;
  clearUser: () => void;
  refreshUser: () => Promise<User | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>();

export function AuthProvider(props: ParentProps) {
  const [user, setUser] = createSignal<User | null>(null);
  const [ready, setReady] = createSignal(false);

  onMount(async () => {
    try {
      const response = await api.me();
      // Si la persona acaba de registrarse mientras esta comprobación estaba en curso,
      // no se debe sobrescribir su sesión nueva con la respuesta antigua.
      if (!user()) setUser(response.user);
    } catch {
      // Sin sesión válida el estado inicial ya es null.
    } finally {
      setReady(true);
    }
  });

  const clearUser = () => setUser(null);

  const refreshUser = async (): Promise<User | null> => {
    try {
      const response = await api.me();
      setUser(response.user);
      return response.user;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setUser(null);
      }
      return null;
    }
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch (error) {
      // Un 401 significa que la sesión ya no existía: el resultado local es el mismo.
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{ user, ready, setUser, clearUser, refreshUser, logout }}
    >
      {props.children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth debe usarse dentro de AuthProvider");
  return context;
}
