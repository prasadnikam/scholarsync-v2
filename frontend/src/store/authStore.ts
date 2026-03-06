import { create } from 'zustand';
import api from '../api/client';

interface User {
    id: number;
    username: string;
    email: string;
}

interface AuthStore {
    user: User | null;
    isAuthenticated: boolean;
    login: (username: string, password: string) => Promise<void>;
    register: (username: string, email: string, password: string) => Promise<void>;
    logout: () => void;
    loadFromStorage: () => void;
}

export const useAuthStore = create<AuthStore>((set) => ({
    user: null,
    isAuthenticated: false,

    loadFromStorage: () => {
        const token = localStorage.getItem('access_token');
        const user = localStorage.getItem('user');
        if (token && user) {
            set({ user: JSON.parse(user), isAuthenticated: true });
        }
    },

    login: async (username, password) => {
        const res = await api.post('/auth/login/', { username, password });
        localStorage.setItem('access_token', res.data.access);
        localStorage.setItem('refresh_token', res.data.refresh);
        localStorage.setItem('user', JSON.stringify(res.data.user));
        set({ user: res.data.user, isAuthenticated: true });
    },

    register: async (username, email, password) => {
        const res = await api.post('/auth/register/', { username, email, password });
        localStorage.setItem('access_token', res.data.access);
        localStorage.setItem('refresh_token', res.data.refresh);
        localStorage.setItem('user', JSON.stringify(res.data.user));
        set({ user: res.data.user, isAuthenticated: true });
    },

    logout: () => {
        localStorage.clear();
        set({ user: null, isAuthenticated: false });
    },
}));
