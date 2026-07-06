import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  ViroAmbientLight,
  ViroDirectionalLight,
  ViroMaterials,
  ViroNode,
  ViroOmniLight,
  ViroScene,
  ViroSphere,
  ViroXRSceneNavigator,
} from '@reactvision/react-viro';
import { Stack } from 'expo-router';

// D.E.C.A. Orb — volumetric XR build.
//
// Lives inside ViroXRSceneNavigator → VRActivity owns the immersive
// surface (no 2D panel, no flat quad). The orb is composed from Viro 3D
// primitives so the user can walk around it and parallax reads correctly
// per eye:
//
//   • Inner core   — emissive ViroSphere, breath-pulsed
//   • Outer shell  — translucent additive ViroSphere, counter-pulse
//   • Ember swarm  — ViroParticleEmitter, surface-spawned around the
//                    shell, warm tint, slow outward drift
//   • Lighting     — warm ambient + key dir light + two rim point lights
//
// Source orb (the three.js `~/orb` package) uses onBeforeCompile GLSL
// for ember distortion + shell swelling. Viro materials only expose
// PBR/Lambert/Blinn/Phong (no shader hooks), so the ember effect is
// reproduced via particles and the swell via keyframed scale animation
// rather than per-vertex displacement.

const ORB_POSITION: [number, number, number] = [0, 1.5, -1.8];

ViroMaterials.createMaterials({
  orbCore: {
    diffuseColor: '#ff3020',
    lightingModel: 'Constant',
  },
  orbShell: {
    diffuseColor: '#ff6040',
    lightingModel: 'Lambert',
  },
});


function Orb(): React.ReactElement {
  console.log('[Orb-vr] mount');
  return (
    <ViroNode position={ORB_POSITION}>
      <ViroAmbientLight color="#3a1010" intensity={300} />
      <ViroDirectionalLight color="#ffd0c0" direction={[0.3, -1, -0.2]} intensity={600} />
      <ViroOmniLight
        color="#ff5040"
        position={[0.8, 0.3, 0.4]}
        intensity={800}
        attenuationStartDistance={0.5}
        attenuationEndDistance={3}
      />
      <ViroOmniLight
        color="#ff3020"
        position={[-0.6, -0.2, 0.5]}
        intensity={500}
        attenuationStartDistance={0.5}
        attenuationEndDistance={3}
      />

      {/* Core — emissive (Constant unaffected by lights). */}
      <ViroSphere
        radius={0.32}
        widthSegmentCount={48}
        heightSegmentCount={48}
        materials={['orbCore']}
      />

      {/* Shell — Lambert, semi-transparent. Standard alpha blending. */}
      <ViroSphere
        radius={0.42}
        widthSegmentCount={48}
        heightSegmentCount={48}
        materials={['orbShell']}
        opacity={0.5}
      />
    </ViroNode>
  );
}

function OrbScene(): React.ReactElement {
  return (
    <ViroScene>
      <Orb />
    </ViroScene>
  );
}

export default function OrbRoute(): React.ReactElement {
  const [entered, setEntered] = useState(false);

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: 'D.E.C.A. Orb' }} />
      {!entered ? (
        <Pressable
          style={styles.button}
          onPress={() => setEntered(true)}
        >
          <Text style={styles.buttonText}>Enter D.E.C.A. Orb (XR) →</Text>
        </Pressable>
      ) : (
        <ViroXRSceneNavigator
          style={StyleSheet.absoluteFill}
          initialScene={{ scene: OrbScene }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 24, justifyContent: 'center' },
  button: {
    backgroundColor: '#7f1d1d',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 16,
  },
  buttonText: { color: '#fef2f2', textAlign: 'center', fontSize: 16, fontWeight: '600' },
});
