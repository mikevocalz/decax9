import { useCallback, useEffect, useRef } from 'react';
import { useConnection } from '@fishjam-cloud/react-native-client';

/**
 * D.E.C.A. voice over Fishjam. Instead of the app holding the OpenAI socket
 * (lib/orbAgent), the headset joins a Fishjam room and publishes its mic; a
 * server-side Fishjam agent (deca-fishjam-backend) bridges the room audio to
 * OpenAI Realtime and streams DECA's voice back as a track WebRTC auto-plays.
 *
 * The OpenAI key lives on the backend, NOT in the app bundle. Gated on
 * EXPO_PUBLIC_DECA_BACKEND_URL — unset ⇒ this hook no-ops and the direct
 * orbAgent path stays in use.
 */
const BACKEND_URL = process.env.EXPO_PUBLIC_DECA_BACKEND_URL ?? '';

export function fishjamEnabled(): boolean {
  return BACKEND_URL.length > 0;
}

export function useDecaFishjam(active: boolean): void {
  const { joinRoom, leaveRoom } = useConnection();
  const started = useRef(false);

  const connect = useCallback(async () => {
    if (started.current || !fishjamEnabled()) return;
    started.current = true;
    try {
      // Backend creates/reuses the room, spawns the DECA agent, mints a token.
      const res = await fetch(`${BACKEND_URL}/session`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ room: 'deca', name: 'headset' }),
      });
      const { peerToken } = (await res.json()) as { peerToken: string };
      // joinRoom auto-publishes the mic; the agent's voice track auto-plays.
      await joinRoom({ peerToken, peerMetadata: { name: 'headset' } });
      console.log('[deca-fishjam] joined room, mic streaming');
    } catch (e) {
      started.current = false;
      console.log('[deca-fishjam] connect failed:', String(e));
    }
  }, [joinRoom]);

  useEffect(() => {
    if (active) void connect();
    return () => {
      if (started.current) { started.current = false; leaveRoom(); }
    };
  }, [active, connect, leaveRoom]);
}
