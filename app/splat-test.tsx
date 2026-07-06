import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  ViroAmbientLight,
  ViroScene,
  ViroXRSceneNavigator,
  VRQuestNavigatorBridge,
} from '@reactvision/react-viro';
import {
  registerSplatPass,
  isNativeSplatPassAvailable,
  type SplatPassHandle,
} from '@viro-external/splat-pass';
import {
  registerOrbPass,
  isNativeOrbPassAvailable,
  type OrbPassHandle,
} from '@viro-external/orb-pass';
import { Stack } from 'expo-router';

// Splat-pass smoke test on PICO with the activity-split architecture.
//
// MainActivity (this route): 2D button. Tapping it mounts
// ViroXRSceneNavigator which (on PICO and Quest) sets the scene intent
// on the JS-side bridge, calls VRLauncher.launchVRScene() to start
// VRActivity, and renders nothing itself.
//
// VRActivity hosts the auto-registered "VRQuestScene" → ViroQuestEntryPoint
// → ViroVRSceneNavigator(initialScene = SplatScene). The SplatScene below
// runs inside VRActivity's React surface (ReactHostImpl is shared so a
// JS component reference passes by identity across the activity boundary).
// SplatScene subscribes to VRQuestNavigatorBridge.onViewTag() to learn the
// navigator's view tag without a direct ref, then calls registerSplatPass.

const SPZ_URI =
  'file:///sdcard/Android/data/com.dvntproject2.decax9/files/racoonfamily.spz';

function SplatScene(): React.ReactElement {
  const handleRef = useRef<SplatPassHandle | null>(null);
  const orbHandleRef = useRef<OrbPassHandle | null>(null);

  useEffect(() => {
    if (!isNativeSplatPassAvailable()) {
      console.log('[SplatPass-test] native module ViroSplatPass not registered — abort');
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    const attemptRegister = (sceneNavTag: number, attempt: number): void => {
      if (cancelled) return;
      registerSplatPass({
        sceneNavTag,
        source: { uri: SPZ_URI, format: 'spz' },
        quality: { maxSplats: 500_000 },
      })
        .then((h) => {
          if (cancelled) {
            h.release();
            return;
          }
          handleRef.current = h;
          console.log(`[SplatPass-test] registered id=${h.id} count-at-register=${h.splatCount()}`);
          [250, 1000, 3000].forEach((ms) => {
            setTimeout(() => {
              if (cancelled || handleRef.current !== h) return;
              console.log(`[SplatPass-test] count@${ms}ms = ${h.splatCount()}`);
            }, ms);
          });

          // Attach the orb as a second multiplex child. Higher priority so
          // it renders AFTER splat (on top). Proves gate 5 (N>1 coexistence)
          // and shows the three.js-authored ember shader running inside
          // Viro's OpenXR frame.
          if (isNativeOrbPassAvailable()) {
            registerOrbPass({ sceneNavTag, priority: 100 })
              .then((oh) => {
                if (cancelled) { oh.release(); return; }
                orbHandleRef.current = oh;
                console.log(`[Orb-test] registered id=${oh.id}`);
              })
              .catch((err: unknown) => {
                const msg = err instanceof Error ? err.message : String(err);
                console.log(`[Orb-test] register-failed: ${msg}`);
              });
          } else {
            console.log('[Orb-test] native module ViroOrbPass not registered');
          }
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          // Same renderer/choreographer race window as before: VRActivity
          // mounts the navigator, then OpenGL surface creation kicks in.
          if (
            attempt < 40 &&
            /no active renderer|no choreographer|ENO_RENDERER|ENO_CHOREO/.test(msg)
          ) {
            setTimeout(() => attemptRegister(sceneNavTag, attempt + 1), 250);
            return;
          }
          console.log(`[SplatPass-test] register-failed (attempt ${attempt}): ${msg}`);
        });
    };

    unsubscribe = VRQuestNavigatorBridge.onViewTag((tag) => {
      if (cancelled) return;
      if (tag == null) return;
      console.log(`[SplatPass-test] viewTag=${tag}`);
      attemptRegister(tag, 0);
    });

    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
      const h = handleRef.current;
      if (h) {
        console.log(`[SplatPass-test] release id=${h.id}`);
        h.release();
        handleRef.current = null;
      }
      const oh = orbHandleRef.current;
      if (oh) {
        console.log(`[Orb-test] release id=${oh.id}`);
        oh.release();
        orbHandleRef.current = null;
      }
    };
  }, []);

  return (
    <ViroScene>
      <ViroAmbientLight color="#ffffff" intensity={300} />
    </ViroScene>
  );
}

export default function SplatTestRoute(): React.ReactElement {
  const [entered, setEntered] = useState(false);

  // ponytail: auto-enter for six-gate verification. Remove after gates pass.
  useEffect(() => {
    const t = setTimeout(() => setEntered(true), 500);
    return () => clearTimeout(t);
  }, []);

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: 'Splat Pass Smoke Test' }} />
      {!entered ? (
        <Pressable
          style={styles.button}
          onPress={() => setEntered(true)}
        >
          <Text style={styles.buttonText}>Enter Splat Scene (XR) →</Text>
        </Pressable>
      ) : (
        <ViroXRSceneNavigator
          style={StyleSheet.absoluteFill}
          initialScene={{ scene: SplatScene }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 24, justifyContent: 'center' },
  button: {
    backgroundColor: '#164e63',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 16,
  },
  buttonText: { color: '#ecfeff', textAlign: 'center', fontSize: 16, fontWeight: '600' },
});
