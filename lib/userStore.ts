import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { createMMKV } from 'react-native-mmkv';

/**
 * PICO user account — a zustand store persisted with MMKV so the last-known
 * profile shows INSTANTLY on launch (before the async PICO SDK call resolves),
 * and every subscriber (Tab One top-right, XR account panel) updates the
 * moment the profile arrives.
 */
export interface PicoUser {
  displayName: string;
  avatarUrl: string | null;
  userId: string | null;
  linkStatus: string | null;
  subtitle: string;
}

interface UserStore extends PicoUser {
  setUser: (u: Partial<PicoUser>) => void;
  clearUser: () => void;
}

const DEFAULT: PicoUser = {
  displayName: 'D.E.C.A. User',
  avatarUrl: null,
  userId: null,
  linkStatus: null,
  subtitle: 'connecting…',
};

// MMKV is a nitro native module — guard so a JS-only reload (before the native
// rebuild that links it) falls back to in-memory instead of crashing.
const mmkvStorage = (() => {
  try {
    const storage = createMMKV({ id: 'deca-user' });
    return {
      getItem: (k: string) => storage.getString(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => { storage.remove(k); },
    };
  } catch {
    const mem = new Map<string, string>();
    return {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
      removeItem: (k: string) => { mem.delete(k); },
    };
  }
})();

export const useUserStore = create<UserStore>()(
  persist(
    (set) => ({
      ...DEFAULT,
      setUser: (u) => set((s) => ({ ...s, ...u })),
      clearUser: () => set(DEFAULT),
    }),
    {
      name: 'deca-pico-user',
      storage: createJSONStorage(() => mmkvStorage),
      // Only persist the profile fields, not the actions.
      partialize: (s) => ({
        displayName: s.displayName,
        avatarUrl: s.avatarUrl,
        userId: s.userId,
        linkStatus: s.linkStatus,
        subtitle: s.subtitle,
      }),
    }
  )
);
