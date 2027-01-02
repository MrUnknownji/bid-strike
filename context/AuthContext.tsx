'use client';

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { useRouter } from 'next/navigation';

export interface AuthUser {
    id: string;
    username: string;
    email?: string;
    firstName?: string;
    lastName?: string;
    avatar?: string;
    role?: 'user' | 'admin';
    totalAuctionsWon?: number;
    totalAuctionsListed?: number;
    rating?: number;
}

interface AuthContextType {
    user: AuthUser | null;
    isLoading: boolean;
    login: (token: string, user: AuthUser) => void;
    logout: () => Promise<void>;
    refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<AuthUser | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const router = useRouter();

    const refreshUser = useCallback(async () => {
        const token = localStorage.getItem('accessToken');
        if (!token) {
            setUser(null);
            setIsLoading(false);
            return;
        }

        try {
            const res = await fetch('/api/auth/me', {
                headers: { Authorization: `Bearer ${token}` },
                credentials: 'same-origin',
            });

            if (res.ok) {
                const data = await res.json();
                setUser(data.user);
                localStorage.setItem('user', JSON.stringify(data.user));
                return;
            }

            // Attempt silent token refresh before signing the user out
            if (res.status === 401) {
                const refreshRes = await fetch('/api/auth/refresh', {
                    method: 'POST',
                    credentials: 'same-origin',
                }).catch(() => null);

                if (refreshRes && refreshRes.ok) {
                    const refreshData = await refreshRes.json();
                    if (refreshData.accessToken && refreshData.user) {
                        localStorage.setItem('accessToken', refreshData.accessToken);
                        localStorage.setItem('user', JSON.stringify(refreshData.user));
                        setUser(refreshData.user);
                        return;
                    }
                }
            }

            localStorage.removeItem('accessToken');
            localStorage.removeItem('user');
            setUser(null);
        } catch {
            // Keep existing cached session on transient network failure
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        const loadUser = () => {
            const stored = localStorage.getItem('user');
            const token = localStorage.getItem('accessToken');
            if (stored && token) {
                try {
                    setUser(JSON.parse(stored));
                } catch {
                    setUser(null);
                }
            } else {
                setUser(null);
            }
            if (token) {
                refreshUser();
            } else {
                setIsLoading(false);
            }
        };

        loadUser();

        const handleStorageChange = (e: StorageEvent) => {
            if (e.key === 'user' || e.key === 'accessToken') {
                loadUser();
            }
        };

        window.addEventListener('storage', handleStorageChange);
        window.addEventListener('auth-update', loadUser);

        // Keep 15-minute access token fresh during long bidding sessions
        const interval = setInterval(() => {
            const token = localStorage.getItem('accessToken');
            if (token) refreshUser();
        }, 5 * 60 * 1000);

        return () => {
            window.removeEventListener('storage', handleStorageChange);
            window.removeEventListener('auth-update', loadUser);
            clearInterval(interval);
        };
    }, [refreshUser]);

    const login = useCallback((token: string, userData: AuthUser) => {
        localStorage.setItem('accessToken', token);
        localStorage.setItem('user', JSON.stringify(userData));
        setUser(userData);
    }, []);

    const logout = useCallback(async () => {
        localStorage.removeItem('accessToken');
        localStorage.removeItem('user');
        setUser(null);
        try {
            await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
        } catch {
            // Ignore network error on logout
        }
        router.push('/');
    }, [router]);

    return (
        <AuthContext.Provider value={{ user, isLoading, login, logout, refreshUser }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}
