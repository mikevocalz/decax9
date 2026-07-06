import { useEffect } from 'react';
import {
  isAccountAvailable,
  getUserProfile,
  getAccountLinkStatus,
  getAccountSdkStatus,
} from '@expo-pico/account';
import { useUserStore, type PicoUser } from './userStore';

/**
 * Fetch the live PICO profile and write it into the persisted zustand user
 * store. Components read `useUserStore` directly, so the top-right info updates
 * the instant the profile arrives (and shows the MMKV-cached value immediately
 * on launch). getUserProfile() returns a rich raw object — avatar falls back
 * avatarUrl ?? headImage ?? smallImageUrl.
 */
export async function syncPicoAccount(): Promise<void> {
  const setUser = useUserStore.getState().setUser;
  if (!isAccountAvailable()) {
    console.log(`[pico-account] SDK unavailable: ${getAccountSdkStatus()}`);
    setUser({ subtitle: 'sign in on PICO' });
    return;
  }
  try {
    const p = (await getUserProfile()) as unknown as Record<string, unknown>;
    const avatar =
      (p.avatarUrl as string) ?? (p.headImage as string) ?? (p.smallImageUrl as string) ?? null;
    const name = (p.displayName as string) || (p.userId as string) || 'D.E.C.A. User';
    let link: string | null = null;
    try { link = await getAccountLinkStatus(); } catch { /* optional */ }
    console.log(`[pico-account] ${name} (${String(p.userId)}) link=${link}`);
    const next: PicoUser = {
      displayName: name,
      avatarUrl: avatar,
      userId: (p.userId as string) ?? null,
      linkStatus: link,
      subtitle: link ? `PICO • ${link}` : 'PICO account',
    };
    setUser(next);
  } catch (e) {
    console.log(`[pico-account] getUserProfile failed: ${String(e)}`);
    setUser({ subtitle: 'account unavailable' });
  }
}

/** Sync the PICO profile once on mount (call app-wide in the root layout). */
export function useSyncPicoAccount(): void {
  useEffect(() => { void syncPicoAccount(); }, []);
}
