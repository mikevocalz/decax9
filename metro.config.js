// Learn more https://docs.expo.io/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');
const { withNativewind } = require('nativewind/metro');
const path = require('path');

const { withViroMetro } = require('@reactvision/react-viro/metro');

/** @type {import('expo/metro-config').MetroConfig} */
const config = withViroMetro(getDefaultConfig(__dirname));

// Watch sibling forks so cross-package source edits hot-reload.
const FORKS = ['viro', 'nitro-canvas-in-Vision', 'orb', 'viro-external'];
config.watchFolders = [
  ...(config.watchFolders ?? []),
  ...FORKS.map((f) => path.resolve(__dirname, '..', f)),
];

// Pin singletons — two THREE instances break material identity, two React /
// react-native / nitro-modules instances break the runtime. Resolve every
// duplicated import back to decax9's own node_modules.
const SINGLETONS = [
  'react',
  'react-native',
  'react-native-nitro-modules',
  'three',
  // expo-gl is dynamically `await import()`-ed by nitro-canvas-in-Vision's
  // ThreeJSProducer. Without pinning it to decax9's node_modules, Metro
  // resolves the sibling-watchFolder copy and emits an unreachable path.
  // Pinning forces a single decax9-rooted resolution that bundles cleanly.
  'expo-gl',
  'expo',
  // viro-external gui/core/mux carry their own react-viro + zustand copies —
  // a second react-viro re-registers every VRT* view and crashes the scene.
  '@reactvision/react-viro',
  'zustand',
];
const singletonMap = Object.fromEntries(
  SINGLETONS.map((name) => [name, path.resolve(__dirname, 'node_modules', name)])
);
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules ?? {}),
  ...singletonMap,
};

// D.E.C.A. knowledge files (assets/knowledge/) bundle as raw assets.
config.resolver.assetExts = [...new Set([...config.resolver.assetExts, 'md', 'txt', 'csv'])];
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (singletonMap[moduleName]) {
    return {
      filePath: require.resolve(singletonMap[moduleName]),
      type: 'sourceFile',
    };
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = withNativewind(config, {
  // inline variables break PlatformColor in CSS variables
  inlineVariables: false,
  // we wrap className manually via tw/ wrappers
  globalClassNamePolyfill: false,
});
