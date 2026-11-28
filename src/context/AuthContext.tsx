import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { AuthUser } from '../../shared/types';
import {
  apiRequest,
  getMemoryAuthToken,
  setMemoryAuthToken,
  setUnauthorizedHandler,
} from '../lib/api';

export type SyncTopic =
  | 'dashboard'
  | 'products'
  | 'finance'
  | 'users'
  | 'logs'
  | 'archives';

type SyncListener = (topics: SyncTopic[]) => void;

interface AuthContextValue {
  user: AuthUser | null;
  setupRequired: boolean;
  loading: boolean;
  login: (
    identifier: string,
    password: string,
    rememberMe: boolean
  ) => Promise<void>;
  setupSuperadmin: (payload: {
    fullName: string;
    username: string;
    email: string;
    password: string;
    rememberMe: boolean;
  }) => Promise<void>;
  logout: () => Promise<void>;
  subscribeSync: (listener: SyncListener) => () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [setupRequired, setSetupRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const listenersRef = useRef<Set<SyncListener>>(new Set());

  const subscribeSync = useCallback((listener: SyncListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const checkInitialState = useCallback(async () => {
    setLoading(true);
    try {
      const status = await apiRequest<{ setupRequired: boolean }>(
        '/api/auth/status',
        { skipAuthRedirect: true }
      );
      setSetupRequired(status.setupRequired);

      if (!status.setupRequired) {
        try {
          const me = await apiRequest<{ user: AuthUser }>('/api/auth/me', {
            skipAuthRedirect: true,
          });
          setUser(me.user);
        } catch {
          setUser(null);
          setMemoryAuthToken(null);
        }
      } else {
        setUser(null);
        setMemoryAuthToken(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setMemoryAuthToken(null);
      setUser(null);
    });
    void checkInitialState();
    return () => setUnauthorizedHandler(null);
  }, [checkInitialState]);

  // Real-time SSE subscription via fetch stream (supports Bearer + HttpOnly cookie)
  useEffect(() => {
    if (!user) return;
    let active = true;
    const controller = new AbortController();

    const connectStream = async () => {
      while (active) {
        try {
          const headers: Record<string, string> = {
            'X-Requested-With': 'XMLHttpRequest',
          };
          const token = getMemoryAuthToken();
          if (token) headers['Authorization'] = `Bearer ${token}`;

          const response = await fetch('/api/events', {
            headers,
            credentials: 'include',
            signal: controller.signal,
          });

          if (!response.ok || !response.body) {
            throw new Error('SSE unavailable');
          }

          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (active) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() ?? '';

            for (const block of blocks) {
              const lines = block.split('\n');
              let eventName = '';
              let dataStr = '';
              for (const line of lines) {
                if (line.startsWith('event:')) eventName = line.slice(6).trim();
                if (line.startsWith('data:')) dataStr += line.slice(5).trim();
              }
              if (eventName === 'sync' && dataStr) {
                try {
                  const parsed = JSON.parse(dataStr) as { topics?: SyncTopic[] };
                  if (Array.isArray(parsed.topics) && parsed.topics.length > 0) {
                    for (const listener of listenersRef.current) {
                      listener(parsed.topics);
                    }
                  }
                } catch {
                  // Ignore malformed event chunk
                }
              }
            }
          }
        } catch {
          if (!active) break;
          await new Promise((r) => setTimeout(r, 3500));
        }
      }
    };

    void connectStream();

    return () => {
      active = false;
      controller.abort();
    };
  }, [user]);

  const login = useCallback(
    async (identifier: string, password: string, rememberMe: boolean) => {
      const res = await apiRequest<{ user: AuthUser; token: string }>(
        '/api/auth/login',
        {
          method: 'POST',
          skipAuthRedirect: true,
          body: JSON.stringify({ identifier, password, rememberMe }),
        }
      );
      setMemoryAuthToken(res.token);
      setSetupRequired(false);
      setUser(res.user);
    },
    []
  );

  const setupSuperadmin = useCallback(
    async (payload: {
      fullName: string;
      username: string;
      email: string;
      password: string;
      rememberMe: boolean;
    }) => {
      const res = await apiRequest<{ user: AuthUser; token: string }>(
        '/api/auth/setup',
        {
          method: 'POST',
          skipAuthRedirect: true,
          body: JSON.stringify(payload),
        }
      );
      setMemoryAuthToken(res.token);
      setSetupRequired(false);
      setUser(res.user);
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', {
        method: 'POST',
        skipAuthRedirect: true,
      });
    } finally {
      setMemoryAuthToken(null);
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        setupRequired,
        loading,
        login,
        setupSuperadmin,
        logout,
        subscribeSync,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
