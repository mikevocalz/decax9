import { create } from 'zustand';

/** One greeting, both lanes — Realtime speaks it online, Kokoro offline. */
export const DECA_GREETING = "Hi, I'm DECA — your Digital Encrypted Computer Assistant.";

export type PanelId = 'slate' | 'mux' | 'response' | 'profile';

type Vec3 = [number, number, number];

export interface PanelAnchor {
  /** Camera world position. */
  position: Vec3;
  /** Camera forward vector. */
  forward: Vec3;
}

// Panel zones in head space: [right, up, distance] (meters). Four angularly
// DISJOINT regions (left / right / top at comfortable-UI distance ~1.8m,
// plus a far-center cinematic tier at 2.8m) sized so widePanel (1.2×0.72)
// footprints can never overlap each other, the orb (pinned left of gaze),
// or the radial menu (lower right). openPanel walks the ring, skipping any
// zone an open panel holds — never the same spot, never a collision.
// Derived from viroreact-spatial-layout tokens: distance.comfortableUI /
// cinematic, spacing.xl clearances.
// [right, up, distance] relative to HEAD height — keep `up` small so nothing
// floats in the sky. All four sit near eye level (‑0.15 .. +0.2 m), spread
// left / right / center / far so widePanel footprints don't overlap.
const SLOT_OFFSETS: [number, number, number][] = [
  [-1.15, 0.05, 1.7],
  [1.15, 0.05, 1.7],
  [0, 0.2, 1.7],
  [0, -0.1, 2.4],
];

// Fallback anchor: scene origin looking down -z (headset spawn pose).
const DEFAULT_ANCHOR: PanelAnchor = { position: [0, 0, 0], forward: [0, 0, -1] };

// Returns position AND a STATIC yaw facing the user — computed once at open.
// (A billboardY behavior distorted movable panels and re-oriented them on
// every store update; a fixed rotation faces the user without that fight.)
function slotPlacement(anchor: PanelAnchor, slot: number): { position: Vec3; rotation: Vec3 } {
  const [fx, , fz] = anchor.forward;
  const len = Math.hypot(fx, fz) || 1;
  // Horizontal forward — looking up/down must not put panels in floor/ceiling.
  const f: Vec3 = [fx / len, 0, fz / len];
  const right: Vec3 = [-f[2], 0, f[0]];
  const [ox, oy, dist] = SLOT_OFFSETS[slot % SLOT_OFFSETS.length]!;
  const position: Vec3 = [
    anchor.position[0] + f[0] * dist + right[0] * ox,
    anchor.position[1] + oy,
    anchor.position[2] + f[2] * dist + right[2] * ox,
  ];
  // Yaw so the panel's +Z faces the head. dir = head → panel (horizontal);
  // panel should face back at the head, i.e. −dir.
  const dx = anchor.position[0] - position[0];
  const dz = anchor.position[2] - position[2];
  const yaw = (Math.atan2(dx, dz) * 180) / Math.PI;
  return { position, rotation: [0, yaw, 0] };
}

interface PanelState {
  open: boolean;
  position: Vec3;
  rotation: Vec3;
  slotIndex: number;
}

interface UiStore {
  passthrough: boolean;
  togglePassthrough: () => void;
  panels: Record<PanelId, PanelState>;
  slotCursor: number;
  /** Rolling transcript of what D.E.C.A. has said (newest last). */
  orbLines: string[];
  /** True while the last line is still streaming in. */
  orbStreaming: boolean;
  pushOrbLine: (line: string) => void;
  /** ChatGPT-style progressive text: partial updates replace the last line. */
  streamOrbLine: (text: string, done: boolean) => void;
  /** Draft in the chat slate's input field. */
  draft: string;
  setDraft: (d: string) => void;
  /** Realtime session down → ExecuTorch fallback answers. */
  offline: boolean;
  setOffline: (v: boolean) => void;
  /** She introduces herself exactly once per session, whichever lane is up. */
  greeted: boolean;
  markGreeted: () => void;
  openPanel: (id: PanelId, anchor?: PanelAnchor) => void;
  closePanel: (id: PanelId) => void;
  togglePanel: (id: PanelId, anchor?: PanelAnchor) => void;
  closeAllPanels: () => void;
}

const closed = (): PanelState => ({ open: false, position: [0, 0, -1.7], rotation: [0, 0, 0], slotIndex: -1 });

export const useUiStore = create<UiStore>((set, get) => ({
  // Default OFF so the scene inits with the 360 background image, not the
  // real-world passthrough. User can enable passthrough from the menu.
  passthrough: false,
  togglePassthrough: () => set((s) => ({ passthrough: !s.passthrough })),

  panels: { slate: closed(), mux: closed(), response: closed(), profile: closed() },
  slotCursor: 0,
  orbLines: [],
  orbStreaming: false,

  pushOrbLine: (line) =>
    set((s) => ({ orbLines: [...s.orbLines.slice(-11), line], orbStreaming: false })),

  streamOrbLine: (text, done) =>
    set((s) => {
      const lines = s.orbStreaming ? s.orbLines.slice(0, -1) : s.orbLines;
      return { orbLines: [...lines.slice(-11), text], orbStreaming: !done };
    }),

  draft: '',
  setDraft: (d) => set({ draft: d }),
  offline: false,
  setOffline: (v) => set({ offline: v }),
  greeted: false,
  markGreeted: () => set({ greeted: true }),

  openPanel: (id, anchor = DEFAULT_ANCHOR) =>
    set((s) => {
      const occupied = new Set(
        (Object.values(s.panels) as PanelState[]).filter((p) => p.open).map((p) => p.slotIndex)
      );
      let i = s.slotCursor;
      for (let n = 0; n < SLOT_OFFSETS.length; n++) {
        if (!occupied.has(i % SLOT_OFFSETS.length)) break;
        i++;
      }
      const slotIndex = i % SLOT_OFFSETS.length;
      const { position, rotation } = slotPlacement(anchor, slotIndex);
      return {
        slotCursor: (i + 1) % SLOT_OFFSETS.length,
        panels: {
          ...s.panels,
          [id]: { open: true, position, rotation, slotIndex },
        },
      };
    }),

  closePanel: (id) =>
    set((s) => ({
      panels: { ...s.panels, [id]: { ...s.panels[id], open: false } },
    })),

  togglePanel: (id, anchor) => {
    const { panels, openPanel, closePanel } = get();
    if (panels[id].open) closePanel(id);
    else openPanel(id, anchor);
  },

  closeAllPanels: () =>
    set((s) => ({
      panels: Object.fromEntries(
        Object.entries(s.panels).map(([k, p]) => [k, { ...p, open: false }])
      ) as Record<PanelId, PanelState>,
    })),
}));
