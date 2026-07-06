import { triggerHaptic, VRQuestNavigatorBridge } from '@reactvision/react-viro';

/**
 * Menu/button haptics via native OpenXR controller vibration (baked into Viro:
 * VRModuleOpenXR.triggerHaptic → xrApplyHapticFeedback). Targets the "active"
 * hand — whichever controller last pressed its trigger — so a press buzzes the
 * hand that pressed it, never the idle one.
 *
 * Pulsar can't do this: it drives the Android system vibrator, which the PICO
 * headset doesn't have and can't route to the OpenXR controllers.
 */
function pulse(amplitude: number, durationSec: number): void {
  const tag = VRQuestNavigatorBridge.getViewTag();
  if (tag != null) triggerHaptic(tag, { amplitude, durationSec });
}

export const haptics = {
  open: () => pulse(0.7, 0.04),    // menu blooms open — firm tick
  close: () => pulse(0.4, 0.03),   // menu collapses — soft tick
  focus: () => pulse(0.35, 0.015), // petal hover — light detent tick
  select: () => pulse(0.85, 0.035), // item pressed — crisp confirm
};
