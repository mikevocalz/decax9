import React from 'react';
import * as THREE from 'three';
import { Asset } from 'expo-asset';
// ponytail: EffectComposer/UnrealBloomPass dropped — expo-gl on Quest doesn't
// implement renderbufferStorageMultisample, and EffectComposer always allocates
// MSAA targets on WebGL2. Re-add when the GL backend grows MSAA or when we move
// the panel to react-native-wgpu via ViroGpuPanel + three/webgpu.
import { Orb } from 'orb';
import {
  ViroAmbientLight,
  ViroDirectionalLight,
  ViroMaterials,
  ViroQuad,
  ViroScene,
  ViroThreeJSPanel,
  ViroXRSceneNavigator,
} from '@reactvision/react-viro';
import { BackHandler, StyleSheet } from 'react-native';
import { Stack, router } from 'expo-router';

// D.E.C.A. orb route. ViroVRSceneNavigator (panel mode) so PICO's compositor
// shows passthrough behind the scene. Orb is a three.js artifact rendered
// through ViroThreeJSPanel onto a ViroQuad.

const ORB_GLB = require('../assets/orb.glb');

ViroMaterials.createMaterials({
  decaFloor: {
    diffuseColor: '#1a0e0e',
    lightingModel: 'Constant',
  },
});

function OrbScene() {
  return (
    <ViroScene>
      <ViroAmbientLight color="#ffffff" intensity={300} />
      <ViroDirectionalLight color="#ffd0c0" direction={[0.3, -1, -0.2]} intensity={400} />

      <ViroThreeJSPanel
        three={THREE}
        width={1.6}
        height={1.6}
        position={[0, 1.45, -2.2]}
        resolution={{ width: 1024, height: 1024 }}
        setup={async ({ renderer, width, height }) => {
          renderer.outputColorSpace = THREE.SRGBColorSpace;
          renderer.toneMapping = THREE.ACESFilmicToneMapping;
          renderer.toneMappingExposure = 1.0;
          renderer.setClearColor(0x000000, 0);

          const scene = new THREE.Scene();
          scene.fog = new THREE.FogExp2(0x0a0408, 0.06);

          const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 200);
          camera.position.set(0, 0.3, 6.5);
          camera.lookAt(0, 0, 0);

          scene.add(new THREE.AmbientLight(0x2a0e0e, 0.35));
          const pl1 = new THREE.PointLight(0xff3020, 8, 25, 1.6);
          pl1.position.set(2.6, 1.8, 3);
          scene.add(pl1);
          const pl2 = new THREE.PointLight(0xff5040, 4, 18, 1.8);
          pl2.position.set(-2, -0.8, 4);
          scene.add(pl2);

          const asset = Asset.fromModule(ORB_GLB);
          await asset.downloadAsync();
          const buf = await (await fetch(asset.localUri ?? asset.uri)).arrayBuffer();

          const orb = new Orb();
          await orb.loadFromBuffer(buf);
          scene.add(orb.group);
          orb.playEntrance();

          let elapsed = 0;
          return {
            render(dt) {
              elapsed += dt;
              orb.update(dt);
              // Idle slow orbit until phoneme drive lands.
              orb.group.rotation.y = elapsed * 0.25;
              renderer.render(scene, camera);
            },
            dispose() {
              renderer.dispose();
            },
          };
        }}
        onReady={() => console.log('[orb route] panel ready')}
        onError={(err) => console.error('[orb route] panel error:', err)}
      />
    </ViroScene>
  );
}

export default function OrbRoute() {
  // ponytail: PICO/Quest hardware back exits immersive XR scene back to the
  // 2D tabs route. router.back() pops the expo-router stack; the
  // ViroVRSceneNavigator unmounts and the parent shell takes over.
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      router.back();
      return true; // prevent default (app close)
    });
    return () => sub.remove();
  }, []);

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ViroXRSceneNavigator
        style={StyleSheet.absoluteFill}
        initialScene={{ scene: OrbScene }}
        passthroughEnabled
        // ponytail: Viro's built-in exit input — the PICO/Quest controller menu
        // button routes here through Viro's input layer (the RN BackHandler
        // doesn't see it because PICO's shell consumes the hardware back).
        onExitViro={() => router.back()}
      />
    </>
  );
}
