import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { crmApi } from './crmApi';
import type { TeamMember } from '../types/crm';

interface AuthContextType {
  user: TeamMember | null;
  isAdmin: boolean;
  initialized: boolean;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  setupAdmin: (payload: { name: string; email: string; username?: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isAdmin: false,
  initialized: true,
  loading: true,
  login: async () => {},
  setupAdmin: async () => {},
  logout: async () => {},
  refreshUser: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<TeamMember | null>(null);
  const [initialized, setInitialized] = useState(true);
  const [loading, setLoading] = useState(true);

  const checkSession = useCallback(async () => {
    try {
      setLoading(true);
      const status = await crmApi.getAuthStatus();
      setInitialized(status.initialized);
      if (status.initialized) {
        try {
          const me = await crmApi.getMe();
          setUser(me);
        } catch {
          setUser(null);
        }
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const login = async (identifier: string, password: string) => {
    const res = await crmApi.login(identifier, password);
    setUser(res.user);
    setInitialized(true);
  };

  const setupAdmin = async (payload: { name: string; email: string; username?: string; password: string }) => {
    const res = await crmApi.setupAdmin(payload);
    setUser(res.user);
    setInitialized(true);
  };

  const logout = async () => {
    await crmApi.logout();
    setUser(null);
  };

  const refreshUser = async () => {
    try {
      const me = await crmApi.getMe();
      setUser(me);
    } catch {
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAdmin: user?.role === 'admin',
        initialized,
        loading,
        login,
        setupAdmin,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
