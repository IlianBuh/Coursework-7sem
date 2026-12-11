import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, api } from '../../api';
import type { SessionGateway, User } from '../../api';

type SessionState =
  | { status: 'loading' | 'guest' | 'error'; user: null }
  | { status: 'authenticated'; user: User };

type SessionContextValue = SessionState & {
  setUser: (user: User | null) => void;
  expire: () => void;
  refresh: () => Promise<void>;
  login: SessionGateway['signIn'];
  register: SessionGateway['register'];
  logout: () => Promise<void>;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children, gateway = api }: { children: ReactNode; gateway?: SessionGateway }) {
  const [session, setSession] = useState<SessionState>({ status: 'loading', user: null });
  const version = useRef(0);

  const setUser = useCallback((user: User | null) => {
    version.current += 1;
    setSession(user ? { status: 'authenticated', user } : { status: 'guest', user: null });
  }, []);

  const expire = useCallback(() => setUser(null), [setUser]);

  const load = useCallback(async (signal?: AbortSignal) => {
    const requestVersion = ++version.current;
    setSession(state => state.status === 'authenticated' ? state : { status: 'loading', user: null });
    try {
      const user = await gateway.getCurrentUser(signal);
      if (!signal?.aborted && requestVersion === version.current) setUser(user);
    } catch (error) {
      if (signal?.aborted || requestVersion !== version.current) return;
      if (error instanceof ApiError && error.status === 401) {
        expire();
      } else {
        setSession(state => state.status === 'authenticated' ? state : { status: 'error', user: null });
      }
    }
  }, [expire, gateway, setUser]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const value = useMemo<SessionContextValue>(() => ({
    ...session,
    setUser,
    expire,
    refresh: () => load(),
    async login(input) {
      const user = await gateway.signIn(input);
      setUser(user);
      return user;
    },
    async register(input) {
      const user = await gateway.register(input);
      setUser(user);
      return user;
    },
    async logout() {
      try {
        await gateway.signOut();
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
      }
      expire();
    },
  }), [expire, gateway, load, session, setUser]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('SessionProvider is required.');
  return session;
}
