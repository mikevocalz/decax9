const {
  withProjectBuildGradle,
  withDangerousMod,
  withXcodeProject,
  IOSConfig,
} = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MODEL = 'hey_deca.onnx';
const srcModel = (projectRoot) => path.join(projectRoot, 'assets', 'wakeword', MODEL);

// android/build.gradle: maven repo so RN-wakeword's local libs/ jars resolve.
const withMavenRepo = (config) =>
  withProjectBuildGradle(config, (cfg) => {
    if (cfg.modResults.contents.includes("project(':react-native-wakeword')")) return cfg;
    cfg.modResults.contents = cfg.modResults.contents.replace(
      /allprojects\s*\{\s*repositories\s*\{/,
      (m) =>
        `${m}\n        maven { url "\${project(':react-native-wakeword').projectDir}/libs" }`
    );
    return cfg;
  });

// Copy hey_deca.onnx → android/app/src/main/assets/.
const withAndroidModel = (config) =>
  withDangerousMod(config, [
    'android',
    (cfg) => {
      const src = srcModel(cfg.modRequest.projectRoot);
      if (!fs.existsSync(src)) return cfg;
      const dstDir = path.join(
        cfg.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'assets'
      );
      fs.mkdirSync(dstDir, { recursive: true });
      fs.copyFileSync(src, path.join(dstDir, MODEL));
      return cfg;
    },
  ]);

// Copy + register the model as a bundled Xcode resource.
const withIosModel = (config) => {
  config = withDangerousMod(config, [
    'ios',
    (cfg) => {
      const src = srcModel(cfg.modRequest.projectRoot);
      if (!fs.existsSync(src)) return cfg;
      const dstDir = path.join(
        cfg.modRequest.platformProjectRoot,
        cfg.modRequest.projectName,
        'models'
      );
      fs.mkdirSync(dstDir, { recursive: true });
      fs.copyFileSync(src, path.join(dstDir, MODEL));
      return cfg;
    },
  ]);
  config = withXcodeProject(config, (cfg) => {
    if (!fs.existsSync(srcModel(cfg.modRequest.projectRoot))) return cfg;
    const project = cfg.modResults;
    const groupName = cfg.modRequest.projectName;
    const relPath = `${groupName}/models/${MODEL}`;
    // ponytail: idempotent — skip if already in pbxproj.
    if (project.hasFile && project.hasFile(relPath)) return cfg;
    IOSConfig.XcodeUtils.addResourceFileToGroup({
      filepath: relPath,
      groupName,
      project,
      isBuildFile: true,
      verbose: false,
    });
    return cfg;
  });
  return config;
};

module.exports = (config) => withIosModel(withAndroidModel(withMavenRepo(config)));
